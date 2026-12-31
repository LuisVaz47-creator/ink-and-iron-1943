window.InkIron = window.InkIron || {};

(function (ns) {
  function dist(ax, ay, bx, by) {
    return Math.hypot(bx - ax, by - ay);
  }
  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }
  function angleTo(ax, ay, bx, by) {
    return Math.atan2(by - ay, bx - ax);
  }

  const FACTION_ORDER = ["star", "iron", "winter", "fog"];
  const BOT_NAMES_ALLY = ["🤖 Sgt. Mac", "🤖 Cap. Pip", "🤖 Com. Katya", "🤖 Cabo Joe"];
  const BOT_NAMES_ENEMY = ["🤖 Von Clank", "🤖 Barón Otto", "🤖 Cmdt. Ivan", "🤖 Mayor Rex"];
  const LANE_ROLES = ["mid", "north", "south", "flex"];

  class GameEngine {
    constructor(options) {
      this.mapDef = ns.MAPS[options.mapId] || ns.MAPS.grandfront;
      this.worldW = this.mapDef.width || ns.WORLD.width;
      this.worldH = this.mapDef.height || ns.WORLD.height;
      this.difficulty = options.difficulty || "normal";
      this.gameMode = options.gameMode || "blitz"; // "blitz" or "tactical"
      this.teamSize = options.teamSize || 4; // 1, 2, or 4 per side
      this.matchDuration = options.matchDuration || ns.WORLD.matchDuration;
      this.localPlayerId = options.localPlayerId || "local";
      this.isClientReplica = !!options.isClientReplica;

      this.onNews = options.onNews || (() => {});
      this.onEnd = options.onEnd || (() => {});

      this.time = 0;
      this.phase = 1;
      this.blitzTriggered = false;
      this.gameOver = false;
      this.winner = null;
      this.winReason = "";
      this.dominationTeam = null;
      this.dominationTimer = 0;

      this.incomeRate = { ally: ns.WORLD.baseIncome, enemy: ns.WORLD.baseIncome };
      this.coinCombo = 0;
      this.coinComboTimer = 0;

      this.stats = {
        kills: 0,
        structuresBuilt: 0,
        sectorsCaptured: 0,
        boltsCollected: 0,
        tanksSpawned: 0
      };

      this.nextId = 1;
      this.sectors = [];
      this.pads = [];
      this.hqs = {};
      this.shieldNodes = [];
      this.commanders = [];
      this.commandersById = {};
      this.remoteUnitsById = new Map();
      this.localTracers = [];
      this.units = [];
      this.projectiles = [];
      this.coins = [];
      this.particles = [];
      this.popTexts = [];
      this.crates = [];
      this.barrels = [];
      this.convoys = [];
      this.convoyTimer = 72;
      this.supplyDrops = [];
      this.smokeZones = [];
      this.mortarStrikes = [];
      this.bombers = [];
      this.pings = [];
      this.decor = [];
      this.shake = 0;
      this.supplyTimer = 75;
      this.combatHeat = 0;
      this.dangerTimer = 0;

      this.remoteInputs = {}; // playerId -> { moveX, moveY, aimAngle, firing, worldMouseX, worldMouseY }

      this._initWorld(options);
      const localCmd = this.getLocalCommander();
      this.camera = { x: localCmd ? localCmd.x : 420, y: localCmd ? localCmd.y : this.worldH / 2 };
    }

    _id() {
      return this.nextId++;
    }

    getTeamColor(team) {
      return (ns.TEAMS[team] || ns.TEAMS.ally).color;
    }

    getTeamLightColor(team) {
      return (ns.TEAMS[team] || ns.TEAMS.ally).colorLight;
    }

    isTactical() {
      return this.gameMode === "tactical";
    }

    teamHasPerk(team, perk) {
      if (!this.isTactical()) return false;
      return this.sectors.some(s => s.owner === team && s.perk === perk);
    }

    getDominationHoldSec() {
      if (!this.isTactical()) return ns.WORLD.dominationHoldSec;
      const dur = this.matchDuration || ns.WORLD.matchDuration;
      if (dur >= 900) return 75;
      if (dur >= 600) return 55;
      return 45;
    }

    getCallCost(callId, team) {
      const def = ns.SHOP.calls[callId];
      if (!def) return 0;
      let cost = def.cost;
      if (callId !== "donate" && this.teamHasPerk(team, "radio")) cost = Math.round(cost * 0.85);
      return cost;
    }

    getCallCooldown(callId, team) {
      const def = ns.SHOP.calls[callId];
      if (!def) return 0;
      let cd = def.cd;
      if (callId !== "donate" && this.teamHasPerk(team, "radio")) cd = Math.round(cd * 0.75);
      return cd;
    }

    getHeroCost(heroId) {
      const hdef = ns.HEROES && ns.HEROES[heroId];
      if (!hdef) return 900;
      if (this.isTactical() && (this.phase >= 3 || this.blitzTriggered)) return Math.round(hdef.cost * 0.85);
      return hdef.cost;
    }

    getLocalCommander() {
      return this.commandersById[this.localPlayerId] || this.commanders[0] || null;
    }

    getLocalTeam() {
      const c = this.getLocalCommander();
      return c ? c.team : "ally";
    }

    _initWorld(options) {
      const W = this.worldW;
      const H = this.worldH;
      const hqHp = this.mapDef.hqHp || 4500;
      const shieldHp = this.mapDef.shieldHp || 950;
      const shieldCount = this.mapDef.shieldCount || 2;

      this.hqs.ally = {
        id: this._id(),
        team: "ally",
        x: 190,
        y: H / 2,
        radius: 66,
        hp: hqHp,
        maxHp: hqHp,
        hitFlash: 0
      };
      this.hqs.enemy = {
        id: this._id(),
        team: "enemy",
        x: W - 190,
        y: H / 2,
        radius: 66,
        hp: hqHp,
        maxHp: hqHp,
        hitFlash: 0
      };

      // Shield Pylons (2 on standard maps, 3 on 4v4 mega-map)
      const shieldYs = shieldCount === 3
        ? [H * 0.28, H * 0.50, H * 0.72]
        : [H / 2 - 155, H / 2 + 155];
      for (const sy of shieldYs) {
        this.shieldNodes.push({
          id: this._id(),
          team: "ally",
          x: 315,
          y: sy,
          radius: 26,
          hp: shieldHp,
          maxHp: shieldHp,
          alive: true,
          hitFlash: 0
        });
        this.shieldNodes.push({
          id: this._id(),
          team: "enemy",
          x: W - 315,
          y: sy,
          radius: 26,
          hp: shieldHp,
          maxHp: shieldHp,
          alive: true,
          hitFlash: 0
        });
      }

      // Sectors & Build Pads
      for (const sDef of this.mapDef.sectors) {
        const sector = {
          id: sDef.id,
          name: sDef.name,
          lane: sDef.lane || "mid",
          x: sDef.x,
          y: sDef.y,
          radius: 138,
          captureRadius: 98,
          owner: sDef.owner,
          isCenter: !!sDef.isCenter,
          perk: sDef.perk || null,
          captureTeam: sDef.owner === "neutral" ? null : sDef.owner,
          captureProgress: sDef.owner === "neutral" ? 0 : 1,
          powered: false,
          armorBonus: 0,
          pads: []
        };
        for (const pDef of sDef.pads) {
          const pad = {
            id: this.pads.length,
            idx: this.pads.length,
            sectorId: sector.id,
            sector,
            x: sector.x + pDef.dx,
            y: sector.y + pDef.dy,
            isGen: !!pDef.isGen,
            radius: 30,
            structure: null
          };
          sector.pads.push(pad);
          this.pads.push(pad);
        }
        this.sectors.push(sector);
      }

      // Pre-build 1 Generator in each starting base
      for (const sec of this.sectors) {
        if (sec.owner === "ally" || sec.owner === "enemy") {
          const genPad = sec.pads.find(p => p.isGen);
          if (genPad) {
            this._placeStructure(genPad, "generator", sec.owner, ns.FACTIONS.star, true);
          }
        }
      }

      // Explosive Powder Barrels in Tactical Mode (placed at bridges & key crossroads!)
      if (this.isTactical()) {
        const bSpots = W > 3000
          ? [[W * 0.5 - 155, 360], [W * 0.5 + 155, 360], [W * 0.5 - 210, H * 0.5 - 95], [W * 0.5 + 210, H * 0.5 + 95], [W * 0.5 - 155, 1680], [W * 0.5 + 155, 1680], [1020, H * 0.5], [W - 1020, H * 0.5]]
          : [[W * 0.5 - 210, 290], [W * 0.5 + 210, 290], [W * 0.5 - 195, H * 0.5], [W * 0.5 + 195, H * 0.5], [W * 0.5 - 210, H - 290], [W * 0.5 + 210, H - 290]];
        bSpots.forEach(([bx, by], idx) => {
          this.barrels.push({ id: idx + 1, x: bx, y: by, radius: 15, hp: 45, maxHp: 45, alive: true, respawnTimer: 0 });
        });
      }

      // Build Commander Roster (Human players + Auto-Fill AI Bots up to teamSize per side!)
      const humans = Array.isArray(options.players) && options.players.length > 0
        ? options.players
        : [{
            id: this.localPlayerId,
            name: options.playerName || "Tú",
            team: "ally",
            factionId: options.allyFactionId || "star",
            isBot: false
          }];

      const allyList = humans.filter(p => p.team === "ally").slice(0, this.teamSize);
      const enemyList = humans.filter(p => p.team === "enemy").slice(0, this.teamSize);

      // Auto-fill Ally Bots
      let bi = 0;
      while (allyList.length < this.teamSize) {
        const facId = FACTION_ORDER[(allyList.length + bi) % FACTION_ORDER.length];
        allyList.push({
          id: `bot_ally_${allyList.length + 1}`,
          name: BOT_NAMES_ALLY[bi % BOT_NAMES_ALLY.length],
          team: "ally",
          factionId: facId,
          isBot: true
        });
        bi++;
      }

      // Auto-fill Enemy Bots
      let ei = 0;
      while (enemyList.length < this.teamSize) {
        const facId = (ei === 0 && options.enemyFactionId)
          ? options.enemyFactionId
          : FACTION_ORDER[(ei + 1) % FACTION_ORDER.length];
        enemyList.push({
          id: `bot_enemy_${enemyList.length + 1}`,
          name: BOT_NAMES_ENEMY[ei % BOT_NAMES_ENEMY.length],
          team: "enemy",
          factionId: facId,
          isBot: true
        });
        ei++;
      }

      const spawnSquad = (list, team) => {
        const count = list.length;
        list.forEach((p, idx) => {
          const fac = ns.FACTIONS[p.factionId] || ns.FACTIONS.star;
          const sx = team === "ally" ? 390 : W - 390;
          const spread = Math.min(480, count * 110);
          const sy = H / 2 + (count === 1 ? 0 : ((idx / (count - 1)) - 0.5) * spread);
          const cmd = this._createCommander(p.id, p.name, team, fac, sx, sy, !!p.isBot, LANE_ROLES[idx % LANE_ROLES.length]);
          this.commanders.push(cmd);
          this.commandersById[cmd.playerId] = cmd;
          this.units.push(cmd);
        });
      };

      spawnSquad(allyList, "ally");
      spawnSquad(enemyList, "enemy");

      // Destructible Crates scaled to map
      const crateGridX = W > 3000 ? [860, 1520, 1800, 2080, 2740] : [720, 1020, 1200, 1380, 1680];
      const crateGridY = H > 1600 ? [500, 820, 1220, 1540] : [450, 870];
      for (const cx of crateGridX) {
        for (const cy of crateGridY) {
          this.crates.push({
            id: this._id(),
            x: cx + ((cx + cy) % 40) - 20,
            y: cy,
            radius: 17,
            hp: 45,
            maxHp: 45,
            alive: true
          });
        }
      }

      // Scenery along margins
      const cols = Math.floor(W / 320);
      for (let i = 1; i < cols; i++) {
        const dx = i * 320;
        this.decor.push({ x: dx, y: 120, kind: this.mapDef.decorType, variant: i % 3, scale: 0.9 + (i % 3) * 0.1 });
        this.decor.push({ x: dx, y: H - 120, kind: this.mapDef.decorType, variant: (i + 1) % 3, scale: 0.9 + (i % 3) * 0.1 });
      }

      const modeLabel = `${this.teamSize}v${this.teamSize}`;
      this.onNews(`¡Batalla ${modeLabel} en ${this.mapDef.name}! Captura sectores y enciende tus Generadores.`);
    }

    _createCommander(playerId, name, team, faction, x, y, isBot, laneBias) {
      return {
        id: this._id(),
        playerId,
        name,
        kind: "commander",
        team,
        faction,
        factionId: faction.id,
        isBot,
        laneBias,
        bolts: ns.WORLD.startingBolts,
        reinforceCd: 0,
        x,
        y,
        vx: 0,
        vy: 0,
        angle: team === "ally" ? 0 : Math.PI,
        radius: 20,
        hp: faction.stats.cmdHp,
        maxHp: faction.stats.cmdHp,
        speed: faction.stats.cmdSpeed,
        fireCd: 0,
        dashCd: 0,
        dashTimer: 0,
        dashAngle: 0,
        rallyCd: 0,
        ultCharge: 20,
        buffTimer: 0,
        slowTimer: 0,
        up: { w: 0, a: 0, b: 0 },
        callCds: { medics: 0, bomber: 0, tank: 0, donate: 0 },
        heroId: null,
        kills: 0,
        structs: 0,
        heals: 0,
        captures: 0,
        alive: true,
        respawnTimer: 0,
        animTime: 0,
        hitFlash: 0,
        recoil: 0,
        ai: {
          thinkTimer: 0.3 + Math.random() * 0.6,
          goalX: x,
          goalY: y,
          targetPad: null,
          desiredBuild: null,
          strafeDir: Math.random() < 0.5 ? 1 : -1,
          strafeTimer: 1.5
        }
      };
    }

    getStructureCost(typeId, cmd, targetLevel = 1) {
      const def = ns.STRUCTURES[typeId];
      const fac = (cmd && cmd.faction) || ns.FACTIONS.star;
      const team = (cmd && cmd.team) || "ally";
      let base;
      if (targetLevel === 3) base = def.lv3Cost;
      else if (targetLevel === 2 || targetLevel === true) base = def.upgradeCost;
      else {
        base = def.cost;
        if (typeId === "generator") base = Math.round(base * fac.stats.genCostMult);
        else if (typeId === "factory") base = Math.round(base * (fac.stats.factoryCostMult || 1));
      }
      if (this.isTactical()) {
        const isHeavy = typeId === "factory" || typeId === "artillery" || targetLevel === 2 || targetLevel === 3 || targetLevel === true;
        if (this.phase < 2 && isHeavy) {
          const fuelExempt = typeId === "factory" && this.teamHasPerk(team, "fuel");
          if (!fuelExempt) base = Math.round(base * 1.35);
        } else if ((this.phase >= 3 || this.blitzTriggered) && targetLevel === 3) {
          base = Math.round(base * 0.85);
        }
      }
      return base;
    }

    hasActiveShield(team) {
      if (this.blitzTriggered) return false;
      return this.shieldNodes.some(n => n.team === team && n.alive);
    }

    _placeStructure(pad, typeId, team, faction, instant = false, builderCmd = null) {
      const def = ns.STRUCTURES[typeId];
      const fac = faction || ns.FACTIONS.star;
      const maxHp = Math.round(def.hp * fac.stats.structHpMult);
      const buildDuration = instant ? 0 : def.buildTime / fac.stats.buildSpeedMult;

      pad.structure = {
        id: this._id(),
        type: typeId,
        team,
        factionId: fac.id,
        faction: fac,
        level: 1,
        hp: instant ? maxHp : Math.round(maxHp * 0.35),
        maxHp,
        buildTimer: buildDuration,
        buildTotal: Math.max(0.1, buildDuration),
        built: instant,
        powered: true,
        actionTimer: def.spawnInterval ? def.spawnInterval * 0.45 : 0.4,
        turretAngle: team === "ally" ? 0 : Math.PI,
        animPhase: Math.random() * Math.PI * 2,
        hitFlash: 0,
        recoil: 0
      };
      if (builderCmd && builderCmd.playerId === this.localPlayerId && !instant) {
        this.stats.structuresBuilt++;
      }
      if (!instant) {
        if (!builderCmd || builderCmd.playerId === this.localPlayerId) ns.Audio.playBuild();
        this._spawnPuff(pad.x, pad.y, 10, "#f5e7c4");
      }
    }

    canBuildOnPad(pad, typeId, cmd) {
      if (!pad || !cmd || pad.sector.owner !== cmd.team) return { ok: false, reason: "Captura el sector primero" };
      const def = ns.STRUCTURES[typeId];
      if (!def) return { ok: false, reason: "Inválido" };
      if (pad.structure) return { ok: false, reason: "Ya construida" };
      if (pad.isGen && typeId !== "generator") return { ok: false, reason: "Solo Generador ⚡" };
      if (!pad.isGen && typeId === "generator") return { ok: false, reason: "Usa la plataforma ⚡" };

      const cost = this.getStructureCost(typeId, cmd, false);
      if (cmd.bolts < cost) return { ok: false, reason: `Faltan ${cost - Math.floor(cmd.bolts)} Bonos` };
      return { ok: true, cost };
    }

    buildOnPad(pad, typeId, cmd) {
      const check = this.canBuildOnPad(pad, typeId, cmd);
      if (!check.ok) return false;
      cmd.bolts -= check.cost;
      cmd.structs = (cmd.structs || 0) + 1;
      this._placeStructure(pad, typeId, cmd.team, cmd.faction, false, cmd);
      this._addPopText(pad.x, pad.y - 26, `-${check.cost} ⚙`, "#ffd24c");
      return true;
    }

    upgradePad(pad, cmd) {
      const st = pad && pad.structure;
      if (!st || !cmd || st.team !== cmd.team || !st.built || st.level >= 3) return false;
      const nextLv = st.level + 1;
      const cost = this.getStructureCost(st.type, cmd, nextLv);
      if (cmd.bolts < cost) return false;
      const def = ns.STRUCTURES[st.type];
      const fac = st.faction || cmd.faction;
      cmd.bolts -= cost;
      st.level = nextLv;
      const hpKey = nextLv === 3 ? "lv3Hp" : "lv2Hp";
      const newMax = Math.round(def[hpKey] * fac.stats.structHpMult);
      st.hp += (newMax - st.maxHp);
      st.maxHp = newMax;
      if (cmd.playerId === this.localPlayerId) ns.Audio.playBuild();
      this._spawnPuff(pad.x, pad.y, 14, "#ffd24c");
      this._addPopText(pad.x, pad.y - 30, `¡NIVEL ${nextLv}!`, "#ffd24c");
      if (st.type === "propaganda") {
        this._triggerPropagandaBroadcast(pad, st.level);
      }
      return true;
    }

    _triggerPropagandaBroadcast(pad, level) {
      const slogans = {
        1: "📢 ¡A LAS ARMAS, CAMARADAS!",
        2: "📢 ¡NI UN PASO ATRÁS! ¡FUEGO!",
        3: "📢 ¡GLORIA ETERNA AL ENGRANAJE!"
      };
      this._spawnRing(pad.x, pad.y, "#ffd24c", 95 + level * 35);
      this._addPopText(pad.x, pad.y - 42, slogans[level] || slogans[1], "#ffd24c");
      const lc = this.getLocalCommander();
      if (!lc || dist(pad.x, pad.y, lc.x, lc.y) < 1250 || (pad.structure && pad.structure.team === lc.team)) {
        ns.Audio.playPropagandaSpeech(level);
      }
    }

    buyUpgrade(cmd, stat) {
      const def = ns.SHOP.upgrades[stat];
      if (!cmd || !def) return false;
      const k = stat[0];
      const cur = cmd.up[k] || 0;
      if (cur >= def.maxLv) return false;
      const cost = def.costs[cur];
      if (cmd.bolts < cost) return false;
      cmd.bolts -= cost;
      cmd.up[k] = cur + 1;
      if (stat === "armor" && !cmd.heroId) {
        cmd.maxHp += 75;
        cmd.hp = Math.min(cmd.maxHp, cmd.hp + 95);
      } else if (stat === "boots" && !cmd.heroId) {
        cmd.speed = Math.round(cmd.faction.stats.cmdSpeed * (1 + 0.1 * cmd.up.b));
      }
      if (cmd.playerId === this.localPlayerId) ns.Audio.playBuild();
      this._addPopText(cmd.x, cmd.y - 34, `¡${def.name.toUpperCase()} NV${cur + 1}!`, "#ffd24c");
      return true;
    }

    buyCall(cmd, callId, tx, ty) {
      const def = ns.SHOP.calls[callId];
      if (!cmd || !def || !cmd.alive) return false;
      const cost = this.getCallCost(callId, cmd.team);
      const cd = this.getCallCooldown(callId, cmd.team);
      if ((cmd.callCds[callId] || 0) > 0 || cmd.bolts < cost) return false;
      if (callId === "donate") {
        const mates = this.commanders.filter(c => c.team === cmd.team && c.playerId !== cmd.playerId);
        const recip = mates.find(c => !c.isBot) || mates[0];
        if (!recip) return false;
        cmd.bolts -= cost;
        cmd.callCds[callId] = cd;
        recip.bolts += cost;
        this._addPopText(recip.x, recip.y - 30, `+${cost}⚙`, "#ffd24c");
        this.onNews(`🤝 ${cmd.name} envió ${cost} Bonos a ${recip.name}.`);
        return true;
      }
      cmd.bolts -= cost;
      cmd.callCds[callId] = cd;
      if (callId === "medics") {
        for (let i = 0; i < 3; i++) {
          const ang = (Math.PI * 2 * i) / 3;
          this._spawnSoldier(cmd.team, cmd.faction, clamp(cmd.x + Math.cos(ang) * 44, 80, this.worldW - 80), clamp(cmd.y + Math.sin(ang) * 44, 80, this.worldH - 80), "medic", null, true);
        }
        this._addPopText(cmd.x, cmd.y - 34, "¡PELOTÓN MÉDICO!", "#4ade80");
        ns.Audio.playCapture();
      } else if (callId === "bomber") {
        const bx = tx != null ? tx : cmd.x + Math.cos(cmd.angle) * 260;
        const by = ty != null ? ty : cmd.y + Math.sin(cmd.angle) * 260;
        this._launchBomberRun(cmd.team, bx, by, 6);
        this.onNews(`✈️ ¡${cmd.name} pidió PASADA DE BOMBARDEROS!`);
      } else if (callId === "tank") {
        this._spawnTank(cmd.team, cmd.faction, clamp(cmd.x + (cmd.team === "ally" ? 48 : -48), 90, this.worldW - 90), cmd.y, 2, null);
        this._addPopText(cmd.x, cmd.y - 34, "¡TANQUE EXPRESS!", "#ffd24c");
        ns.Audio.playBuild();
      }
      return true;
    }

    hasTeamHero(team) {
      return this.commanders.some(c => c.team === team && c.alive && !!c.heroId);
    }

    buyHero(cmd, heroId) {
      const hdef = ns.HEROES && ns.HEROES[heroId];
      if (!hdef || !cmd || !cmd.alive || cmd.heroId) return false;
      if (this.phase < 2 && !this.blitzTriggered) return false;
      const cost = this.getHeroCost(heroId);
      if (this.hasTeamHero(cmd.team) || cmd.bolts < cost) return false;
      cmd.bolts -= cost;
      cmd.heroId = heroId;
      cmd.maxHp = hdef.hp;
      cmd.hp = hdef.hp;
      cmd.speed = hdef.speed;
      this._spawnRing(cmd.x, cmd.y, hdef.color, 95);
      this._addPopText(cmd.x, cmd.y - 34, `⭐ ${hdef.name.toUpperCase()}!`, "#ffd24c");
      ns.Audio.playSiren();
      this.onNews(`EXTRA|${hdef.headline}|${cmd.name} (${ns.TEAMS[cmd.team].name}) entró al campo como Héroe As.`);
      return true;
    }

    radioPing(cmd, kind = "attack") {
      if (!cmd) return;
      const labels = { attack: "⚔️ ¡ATAQUEN AQUÍ!", medic: "🏥 ¡NECESITO MÉDICO!", defend: "🛡 ¡DEFIENDAN AQUÍ!" };
      const lbl = labels[kind] || labels.attack;
      this.pings.push({ team: cmd.team, x: cmd.x, y: cmd.y, kind, label: lbl, life: 5.5 });
      this._spawnRing(cmd.x, cmd.y, this.getTeamColor(cmd.team), 78);
      ns.Audio.playWhistle();
      this.onNews(`📻 ${cmd.name}: ${lbl}`);
    }

    getScoreboard() {
      return this.commanders
        .map(c => ({
          name: c.name, team: c.team, isBot: c.isBot, faction: c.factionId,
          heroId: c.alive && c.heroId ? c.heroId : null,
          kills: c.kills || 0, structs: c.structs || 0, captures: c.captures || 0, heals: Math.round(c.heals || 0),
          score: (c.kills || 0) * 10 + (c.structs || 0) * 15 + (c.captures || 0) * 20 + Math.floor((c.heals || 0) / 35)
        }))
        .sort((a, b) => b.score - a.score);
    }

    _launchBomberRun(team, tx, ty, bombCount = 6) {
      const dirX = team === "ally" ? 1 : -1;
      const startX = clamp(tx - dirX * 460, 20, this.worldW - 20);
      this.bombers.push({ team, x: startX, y: ty, vx: dirX * 520, vy: 0, angle: dirX > 0 ? 0 : Math.PI, life: 2.4 });
      for (let i = 0; i < bombCount; i++) {
        const ox = (i - (bombCount - 1) / 2) * 68 * dirX;
        const oy = (Math.random() - 0.5) * 75;
        const dly = 0.65 + i * 0.2;
        this.mortarStrikes.push({ team, x: clamp(tx + ox, 60, this.worldW - 60), y: clamp(ty + oy, 60, this.worldH - 60), delay: dly, maxDelay: dly, radius: 82, dmg: 165 });
      }
      ns.Audio.playSiren();
    }

    repairPad(pad, cmd) {
      const st = pad && pad.structure;
      if (!st || !cmd || st.team !== cmd.team || !st.built || st.hp >= st.maxHp) return false;
      const missingRatio = 1 - st.hp / st.maxHp;
      const cost = Math.max(25, Math.round(80 * missingRatio));
      if (cmd.bolts < cost) return false;
      cmd.bolts -= cost;
      st.hp = st.maxHp;
      if (cmd.playerId === this.localPlayerId) ns.Audio.playBuild();
      this._spawnPuff(pad.x, pad.y, 10, "#4ade80");
      this._addPopText(pad.x, pad.y - 26, "REPARADO", "#4ade80");
      return true;
    }

    sellPad(pad, cmd) {
      const st = pad && pad.structure;
      if (!st || !cmd || st.team !== cmd.team) return false;
      const refund = Math.round(this.getStructureCost(st.type, cmd, false) * 0.5);
      cmd.bolts += refund;
      pad.structure = null;
      this._spawnPuff(pad.x, pad.y, 10, "#d5c59e");
      this._addPopText(pad.x, pad.y - 22, `+${refund} ⚙`, "#ffd24c");
      return true;
    }

    findNearestPadFor(cmd, maxDist = 92) {
      if (!cmd || !cmd.alive) return null;
      let best = null;
      let bestD = maxDist;
      for (const pad of this.pads) {
        if (pad.sector.owner !== cmd.team) continue;
        const d = dist(cmd.x, cmd.y, pad.x, pad.y);
        if (d < bestD) {
          bestD = d;
          best = pad;
        }
      }
      return best;
    }

    findNearestPlayerPad(maxDist = 92) {
      return this.findNearestPadFor(this.getLocalCommander(), maxDist);
    }

    findAutoAimAngle(cmd) {
      const tgt = this._findBestTarget(cmd.x, cmd.y, cmd.team, cmd.faction.stats.bulletRange * 1.15);
      if (tgt) return angleTo(cmd.x, cmd.y, tgt.x, tgt.y);
      // Otherwise check nearby crates
      let bestCr = null;
      let bestD = 260;
      for (const cr of this.crates) {
        if (!cr.alive) continue;
        const d = dist(cmd.x, cmd.y, cr.x, cr.y);
        if (d < bestD) { bestD = d; bestCr = cr; }
      }
      if (bestCr) return angleTo(cmd.x, cmd.y, bestCr.x, bestCr.y);
      return cmd.angle;
    }

    triggerDash(cmd, dirX, dirY) {
      if (!cmd || !cmd.alive || cmd.dashCd > 0) return false;
      const len = Math.hypot(dirX, dirY);
      cmd.dashAngle = len > 0.1 ? Math.atan2(dirY, dirX) : cmd.angle;
      cmd.dashTimer = 0.22;
      cmd.dashCd = 2.8;
      if (cmd.playerId === this.localPlayerId) ns.Audio.playDash();
      this._spawnPuff(cmd.x, cmd.y, 8, "#f2e8cf");
      return true;
    }

    triggerRally(cmd, targetX, targetY) {
      if (!cmd || !cmd.alive || cmd.rallyCd > 0) return false;
      cmd.rallyCd = 5.0;
      const tx = targetX != null ? targetX : cmd.x + Math.cos(cmd.angle) * 260;
      const ty = targetY != null ? targetY : cmd.y + Math.sin(cmd.angle) * 260;
      let count = 0;
      for (const u of this.units) {
        if (u.alive && u.team === cmd.team && u.kind !== "commander") {
          if (dist(cmd.x, cmd.y, u.x, u.y) < 520) {
            u.rallyX = tx;
            u.rallyY = ty;
            u.rallyTimer = 8.0;
            count++;
          }
        }
      }
      if (cmd.playerId === this.localPlayerId) {
        ns.Audio.playWhistle();
        this._addPopText(cmd.x, cmd.y - 34, count > 0 ? `¡AL ATAQUE! (${count})` : "¡SILBATO!", "#ffd24c");
      }
      this._spawnRing(tx, ty, this.getTeamColor(cmd.team), 46);
      return true;
    }

    triggerReinforce(cmd) {
      if (!cmd || !cmd.alive || cmd.reinforceCd > 0) return false;
      if (cmd.bolts < ns.WORLD.reinforceCost) return false;
      cmd.bolts -= ns.WORLD.reinforceCost;
      cmd.reinforceCd = ns.WORLD.reinforceCooldown;

      for (let i = 0; i < 4; i++) {
        const ang = (Math.PI * 2 * i) / 4;
        this._spawnSoldier(
          cmd.team,
          cmd.faction,
          clamp(cmd.x + Math.cos(ang) * 48, 80, this.worldW - 80),
          clamp(cmd.y + Math.sin(ang) * 48, 80, this.worldH - 80),
          i === 0 ? "bazooka" : "rifle",
          null,
          true
        );
      }
      if (cmd.playerId === this.localPlayerId) {
        ns.Audio.playCapture();
        this._addPopText(cmd.x, cmd.y - 36, "¡REFUERZOS EN CAMINO!", "#ffd24c");
      }
      return true;
    }

    triggerUltimate(cmd, targetX, targetY) {
      if (!cmd || !cmd.alive || cmd.ultCharge < 100) return false;
      cmd.ultCharge = 0;
      const fac = cmd.faction;
      const tx = targetX != null ? targetX : cmd.x + Math.cos(cmd.angle) * 240;
      const ty = targetY != null ? targetY : cmd.y + Math.sin(cmd.angle) * 240;

      if (fac.id === "star") {
        for (let i = 0; i < 5; i++) {
          const ang = (Math.PI * 2 * i) / 5;
          const px = clamp(tx + Math.cos(ang) * 44, 90, this.worldW - 90);
          const py = clamp(ty + Math.sin(ang) * 44, 90, this.worldH - 90);
          this._spawnSoldier(cmd.team, fac, px, py, i < 2 ? "bazooka" : "elite", null, true);
        }
        this._addPopText(tx, ty - 35, "¡PARACAIDISTAS!", this.getTeamLightColor(cmd.team));
        if (cmd.playerId === this.localPlayerId) ns.Audio.playCapture();
      } else if (fac.id === "iron") {
        this._launchBomberRun(cmd.team, tx, ty, 7);
        this._addPopText(tx, ty - 35, "¡ALFOMBRA AÉREA!", "#f87171");
      } else if (fac.id === "winter") {
        cmd.buffTimer = 8.5;
        for (const u of this.units) {
          if (u.alive && u.team === cmd.team && dist(cmd.x, cmd.y, u.x, u.y) < 620) {
            u.buffTimer = 8.5;
          }
        }
        this._spawnRing(cmd.x, cmd.y, "#fbbf24", 180);
        this._addPopText(cmd.x, cmd.y - 38, "¡CARGA HURRA!", "#fbbf24");
        if (cmd.playerId === this.localPlayerId) ns.Audio.playWhistle();
      } else if (fac.id === "fog") {
        this.smokeZones.push({
          team: cmd.team,
          x: clamp(tx, 100, this.worldW - 100),
          y: clamp(ty, 100, this.worldH - 100),
          radius: 215,
          timer: 9.5,
          maxTimer: 9.5
        });
        this._addPopText(tx, ty - 35, "¡NIEBLA DE LONDRES!", "#4ade80");
        if (cmd.playerId === this.localPlayerId) ns.Audio.playDash();
      }

      this.onNews(`¡${cmd.name} activó ${fac.ultName.toUpperCase()}!`);
      return true;
    }

    handleRemoteAction(playerId, msg) {
      const cmd = this.commandersById[playerId];
      if (!cmd) return;
      const act = msg.action;
      if (act === "dash") this.triggerDash(cmd, msg.dx || 0, msg.dy || 0);
      else if (act === "rally") this.triggerRally(cmd, msg.tx, msg.ty);
      else if (act === "ult") this.triggerUltimate(cmd, msg.tx, msg.ty);
      else if (act === "reinforce") this.triggerReinforce(cmd);
      else if (act === "build") {
        const pad = this.pads.find(p => p.id === msg.padId) || this.findNearestPadFor(cmd);
        if (pad) this.buildOnPad(pad, msg.typeId, cmd);
      } else if (act === "upgrade") {
        const pad = this.pads.find(p => p.id === msg.padId) || this.findNearestPadFor(cmd);
        if (pad) this.upgradePad(pad, cmd);
      } else if (act === "repair") {
        const pad = this.pads.find(p => p.id === msg.padId) || this.findNearestPadFor(cmd);
        if (pad) this.repairPad(pad, cmd);
      } else if (act === "sell") {
        const pad = this.pads.find(p => p.id === msg.padId) || this.findNearestPadFor(cmd);
        if (pad) this.sellPad(pad, cmd);
      }
    }

    _spawnSoldier(team, faction, x, y, role = "rifle", sourcePadId = null, dropChute = false) {
      const isBazooka = role === "bazooka";
      const isElite = role === "elite";
      const isMedic = role === "medic";
      const hp = isElite ? 140 : isMedic ? 115 : isBazooka ? 108 : 92;
      const unit = {
        id: this._id(),
        kind: "infantry",
        role,
        team,
        faction: faction || ns.FACTIONS.star,
        factionId: (faction || ns.FACTIONS.star).id,
        sourcePadId,
        x, y, vx: 0, vy: 0,
        angle: team === "ally" ? 0 : Math.PI,
        radius: 13,
        hp, maxHp: hp,
        speed: (isElite || isMedic) ? 112 : 95,
        range: isBazooka ? 255 : 210,
        fireRate: isBazooka ? 1.75 : isElite ? 0.42 : 0.72,
        fireCd: Math.random() * 0.3,
        dmg: isBazooka ? 44 : isElite ? 15 : isMedic ? 9 : 11,
        antiArmor: isBazooka,
        alive: true,
        chuteTimer: dropChute ? 1.0 : 0,
        buffTimer: 0, slowTimer: 0, rallyTimer: 0, rallyX: 0, rallyY: 0,
        animTime: Math.random() * 10, hitFlash: 0
      };
      this.units.push(unit);
      return unit;
    }

    _spawnTank(team, faction, x, y, level = 1, sourcePadId = null) {
      const fac = faction || ns.FACTIONS.star;
      const tDef = ns.TANKS[fac.stats.tankType];
      const hm = level >= 3 ? 1.95 : level === 2 ? 1.42 : 1.0;
      const dm = level >= 3 ? 1.55 : level === 2 ? 1.28 : 1.0;
      const radAdd = level >= 3 ? 7 : level === 2 ? 3 : 0;
      const fuelSpeed = this.teamHasPerk(team, "fuel") ? 1.10 : 1.0;
      const tank = {
        id: this._id(),
        kind: "tank",
        tankType: fac.stats.tankType,
        level,
        team,
        faction: fac,
        factionId: fac.id,
        sourcePadId,
        x, y, vx: 0, vy: 0,
        angle: team === "ally" ? 0 : Math.PI,
        turretAngle: team === "ally" ? 0 : Math.PI,
        radius: tDef.radius + radAdd,
        hp: Math.round(tDef.hp * hm),
        maxHp: Math.round(tDef.hp * hm),
        speed: Math.round(tDef.speed * (level >= 3 ? 0.9 : 1) * fuelSpeed),
        range: tDef.range + (level >= 3 ? 30 : 0),
        fireRate: tDef.fireRate,
        fireCd: 0.4,
        dmg: Math.round(tDef.dmg * dm),
        splash: tDef.splash + (level >= 3 ? 14 : 0),
        burst: tDef.burst || 1,
        healAura: tDef.healAura || 0,
        antiArmor: true, alive: true,
        buffTimer: 0, slowTimer: 0, rallyTimer: 0, rallyX: 0, rallyY: 0,
        animTime: Math.random() * 10, hitFlash: 0, recoil: 0
      };
      this.units.push(tank);
      if (team === this.getLocalTeam()) this.stats.tanksSpawned++;
      this._spawnPuff(x, y, 12, "#e4d5b2");
      return tank;
    }

    update(dt, localInput) {
      if (this.gameOver) return;
      dt = Math.min(dt, 0.05);

      if (this.isClientReplica) {
        // INSTANT CLIENT-SIDE PREDICTION for local Commander (0ms input lag feel!)
        const lc = this.getLocalCommander();
        if (lc && lc.alive && localInput) {
          const mx = localInput.moveX || 0;
          const my = localInput.moveY || 0;
          const len = Math.hypot(mx, my);
          if (localInput.autoAim && localInput.firing) {
            lc.angle = this.findAutoAimAngle(lc);
          } else if (typeof localInput.aimAngle === "number" && !Number.isNaN(localInput.aimAngle)) {
            lc.angle = localInput.aimAngle;
          } else if (len > 0.1) {
            lc.angle = Math.atan2(my, mx);
          }
          let spd = lc.speed * (lc.buffTimer > 0 ? 1.4 : 1) * (this.blitzTriggered ? 1.18 : 1);
          if (len > 0.05) {
            const norm = Math.min(1, len);
            lc.x = clamp(lc.x + (mx / len) * spd * norm * dt, 55, this.worldW - 55);
            lc.y = clamp(lc.y + (my / len) * spd * norm * dt, 55, this.worldH - 55);
            lc.animTime += dt * 11;
          } else {
            lc.animTime += dt * 2.5;
          }
          // Gentle server reconciliation so there is zero rubber-banding
          if (lc.tx !== undefined) {
            const err = Math.hypot(lc.tx - lc.x, lc.ty - lc.y);
            if (err > 180) {
              lc.x = lc.tx; lc.y = lc.ty;
            } else if (err > 6) {
              const pull = Math.min(1, dt * 7);
              lc.x += (lc.tx - lc.x) * pull;
              lc.y += (lc.ty - lc.y) * pull;
            }
          }
          // Immediate local firing feel (sound, recoil & instant visual bullet tracer!)
          lc.fireCd = Math.max(0, lc.fireCd - dt);
          lc.recoil = Math.max(0, (lc.recoil || 0) - dt * 16);
          if (localInput.firing && !localInput.radialOpen && lc.fireCd <= 0) {
            const hdef = lc.heroId && ns.HEROES[lc.heroId];
            const fst = hdef || lc.faction.stats;
            lc.fireCd = fst.fireRate * (lc.buffTimer > 0 ? 0.68 : 1);
            lc.recoil = 1.0;
            ns.Audio.playShot(fst.bulletDmg > 35 || lc.heroId === "ghost");
            for (let b = 0; b < fst.bulletCount; b++) {
              const a = lc.angle + (Math.random() - 0.5) * fst.bulletSpread * 2;
              this.localTracers.push({
                x: lc.x + Math.cos(lc.angle) * 22,
                y: lc.y + Math.sin(lc.angle) * 22,
                vx: Math.cos(a) * fst.bulletSpeed,
                vy: Math.sin(a) * fst.bulletSpeed,
                radius: lc.heroId === "pyro" ? 8.5 : (fst.bulletDmg > 35 ? 5.5 : 4),
                life: lc.heroId === "pyro" ? 0.45 : 0.28,
                color: hdef ? hdef.color : "#fff2a8"
              });
            }
          }
          for (let i = this.localTracers.length - 1; i >= 0; i--) {
            const tr = this.localTracers[i];
            tr.x += tr.vx * dt; tr.y += tr.vy * dt; tr.life -= dt;
            if (tr.life <= 0) this.localTracers.splice(i, 1);
          }
        }

        // Smooth 60 FPS interpolation for all remote commanders & soldiers/tanks!
        const lerp = Math.min(1, dt * 13);
        for (const c of this.commanders) {
          if (c.playerId === this.localPlayerId) continue;
          if (c.tx !== undefined) {
            c.x += (c.tx - c.x) * lerp;
            c.y += (c.ty - c.y) * lerp;
            const moved = Math.hypot(c.tx - c.x, c.ty - c.y);
            c.animTime += dt * (moved > 1.2 ? 11 : 2.5);
          }
        }
        for (const u of this.units) {
          if (u.kind !== "commander" && u.tx !== undefined) {
            u.x += (u.tx - u.x) * lerp;
            u.y += (u.ty - u.y) * lerp;
            u.animTime += dt * (u.kind === "tank" ? 7 : 10);
          }
        }
        for (const p of this.projectiles) {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
        }
        this._updateVFX(dt);
        this.shake = Math.max(0, this.shake - dt * 28);
        this._updateCamera(dt);
        return;
      }

      this.time += dt;
      this.shake = Math.max(0, this.shake - dt * 28);
      this.combatHeat = Math.max(0, this.combatHeat - dt * 0.22);
      this.dangerTimer = Math.max(0, this.dangerTimer - dt);
      if (this.coinComboTimer > 0) {
        this.coinComboTimer -= dt;
        if (this.coinComboTimer <= 0) this.coinCombo = 0;
      }

      this._updateMatchPhases(dt);
      this._updateSectorsAndIncome(dt);
      this._updateSupplyDrops(dt);
      this._updateTacticalMapObjects(dt);
      this._updateSpecialEffects(dt);

      // Update all 2..8 Commanders (Human Local, Human Remote, and AI Bots!)
      for (const cmd of this.commanders) {
        this._tickCommanderTimers(cmd, dt);
        if (!cmd.alive) continue;
        if (cmd.isBot) {
          this._updateBotCommander(cmd, dt);
        } else if (cmd.playerId === this.localPlayerId) {
          this._updateHumanCommander(cmd, dt, localInput);
        } else {
          const rem = this.remoteInputs[cmd.playerId] || { moveX: 0, moveY: 0, firing: false, aimAngle: cmd.angle };
          this._updateHumanCommander(cmd, dt, rem);
        }
      }

      this._updateStructures(dt);
      this._updateUnits(dt);
      this._updateProjectiles(dt);
      this._updateCoins(dt);
      this._updateVFX(dt);
      this._updateCamera(dt);
      this._checkWinConditions();
    }

    _updateCamera(dt) {
      const cmd = this.getLocalCommander();
      if (!cmd) return;
      const halfW = Math.min(window.innerWidth / 2, this.worldW / 2);
      const halfH = Math.min(window.innerHeight / 2, this.worldH / 2);
      const camTargetX = clamp(cmd.x, halfW * 0.65, this.worldW - halfW * 0.65);
      const camTargetY = clamp(cmd.y, halfH * 0.65, this.worldH - halfH * 0.65);
      this.camera.x += (camTargetX - this.camera.x) * Math.min(1, dt * 7.5);
      this.camera.y += (camTargetY - this.camera.y) * Math.min(1, dt * 7.5);
    }

    getAudioState() {
      const localTeam = this.getLocalTeam();
      const enemyTeam = localTeam === "ally" ? "enemy" : "ally";
      const cmd = this.getLocalCommander();
      const mySectors = this.sectors.filter(s => s.owner === localTeam).length;
      const nearbyEnemies = cmd ? this.units.filter(u =>
        u.alive && u.team !== localTeam && dist(u.x, u.y, cmd.x, cmd.y) < 440
      ).length : 0;
      const heat = Math.min(1, this.combatHeat + Math.min(0.45, nearbyEnemies * 0.14) + Math.min(0.3, this.projectiles.length * 0.025));

      let situation = "skirmish";
      if (this.blitzTriggered) {
        situation = "blitz";
      } else if (this.dangerTimer > 0 || this.hqs[localTeam].hp < this.hqs[localTeam].maxHp * 0.52 || this.dominationTeam === enemyTeam) {
        situation = "danger";
      } else if (mySectors >= Math.ceil(this.sectors.length * 0.57) || this.hqs[enemyTeam].hp < this.hqs[enemyTeam].maxHp * 0.58 || this.dominationTeam === localTeam) {
        situation = "advantage";
      } else if (heat > 0.32) {
        situation = "combat";
      }
      const heroActive = this.commanders.some(c => c.alive && !!c.heroId);
      return { situation, combatHeat: heat, heroActive };
    }

    _updateMatchPhases(dt) {
      const dur = this.matchDuration || ns.WORLD.matchDuration;
      if (this.time >= dur && !this.blitzTriggered) {
        this.blitzTriggered = true;
        this.phase = 4;
        ns.Audio.playSiren();
        this.onNews("EXTRA|¡ÚLTIMA EDICIÓN · MUERTE SÚBITA!|¡Cayeron los escudos de los HQ! Ingresos al máximo y velocidad 2x.");
        this.shake = 12;
      } else if (this.time >= dur * 0.62 && this.phase < 3) {
        this.phase = 3;
        this.onNews("EXTRA|¡FASE 3: ASALTO FINAL AL HQ!|Generadores +20% · Héroes Ases listos en la Tienda (B).");
      } else if (this.time >= dur * 0.22 && this.phase < 2) {
        this.phase = 2;
        this.onNews("EXTRA|¡FASE 2: HÉROES ASES DESBLOQUEADOS!|Ya puedes pedir al Lanzallamas, Francotirador o Coloso en la Tienda (B).");
      }
    }

    _updateSectorsAndIncome(dt) {
      let allySecCount = 0;
      let enemySecCount = 0;

      for (const sec of this.sectors) {
        const genPad = sec.pads.find(p => p.isGen);
        sec.powered = !!(genPad && genPad.structure && genPad.structure.built && genPad.structure.team === sec.owner);
        const hasBunker = sec.pads.some(p => p.structure && p.structure.built && p.structure.type === "bunker" && p.structure.team === sec.owner);
        sec.armorBonus = hasBunker ? 0.30 : 0;

        for (const p of sec.pads) {
          if (p.structure) p.structure.powered = p.isGen ? true : sec.powered;
        }

        let allyWeight = 0;
        let enemyWeight = 0;
        for (const u of this.units) {
          if (!u.alive || u.chuteTimer > 0) continue;
          if (dist(u.x, u.y, sec.x, sec.y) <= sec.captureRadius) {
            let w = u.kind === "commander" ? 1.8 : u.kind === "tank" ? 1.2 : 0.7;
            if ((u.moralTimer || 0) > 0) w *= 1.30;
            if (u.team === "ally") allyWeight += w;
            else enemyWeight += w;
          }
        }
        const hasEnemyDef = sec.pads.some(p => p.structure && p.structure.team === sec.owner && sec.owner !== "neutral");
        const hasFortDef = sec.pads.some(p => p.structure && p.structure.built && (p.structure.type === "turret" || p.structure.type === "bunker") && p.structure.team === sec.owner && sec.owner !== "neutral");
        const defSlow = this.isTactical() && hasFortDef ? 0.42 : (hasEnemyDef ? 0.55 : 1);

        let allySmokeMult = 1;
        let enemySmokeMult = 1;
        for (const z of this.smokeZones) {
          if (dist(z.x, z.y, sec.x, sec.y) < z.radius) {
            if (z.team === "ally") allySmokeMult = 2.0;
            else enemySmokeMult = 2.0;
          }
        }

        const capSpeedBase = this.isTactical() ? 0.17 : 0.20;
        if (allyWeight > 0 && enemyWeight === 0 && sec.owner !== "ally") {
          const speed = capSpeedBase * Math.min(2.4, 0.7 + allyWeight * 0.35) * defSlow * allySmokeMult;
          if (sec.owner === "enemy") {
            sec.captureProgress -= speed * dt;
            if (sec.captureProgress <= 0) { sec.captureProgress = 0; sec.owner = "neutral"; sec.captureTeam = "ally"; }
          } else {
            sec.captureTeam = "ally";
            sec.captureProgress = Math.min(1, sec.captureProgress + speed * dt);
            if (sec.captureProgress >= 1) this._completeSectorCapture(sec, "ally");
          }
        } else if (enemyWeight > 0 && allyWeight === 0 && sec.owner !== "enemy") {
          const speed = capSpeedBase * Math.min(2.4, 0.7 + enemyWeight * 0.35) * defSlow * enemySmokeMult;
          if (sec.owner === "ally") {
            sec.captureProgress -= speed * dt;
            if (sec.captureProgress <= 0) { sec.captureProgress = 0; sec.owner = "neutral"; sec.captureTeam = "enemy"; }
          } else {
            sec.captureTeam = "enemy";
            sec.captureProgress = Math.min(1, sec.captureProgress + speed * dt);
            if (sec.captureProgress >= 1) this._completeSectorCapture(sec, "enemy");
          }
        }

        if (sec.owner === "ally") allySecCount++;
        if (sec.owner === "enemy") enemySecCount++;
      }

      // Team generator income scaled by match duration (longer matches = slower, deeper economy!)
      const econMult = ns.getEconomyMult(this.matchDuration);
      for (const team of ["ally", "enemy"]) {
        let rate = ns.WORLD.baseIncome;
        let genCount = 0;
        for (const pad of this.pads) {
          const st = pad.structure;
          if (st && st.built && st.team === team && st.type === "generator") {
            genCount++;
            const def = ns.STRUCTURES.generator;
            let genInc = st.level >= 3 ? def.lv3Income : st.level === 2 ? def.lv2Income : def.income;
            if (pad.sector.isCenter) genInc *= this.isTactical() ? 1.35 : 1.30;
            if (this.teamSize >= 4) genInc *= 0.34;
            rate += genInc;
          }
        }
        rate *= econMult;
        if (this.phase >= 3) rate *= this.isTactical() ? 1.25 : 1.20;
        if (this.blitzTriggered) rate *= 1.85;

        const diff = team === "ally" ? enemySecCount - allySecCount : allySecCount - enemySecCount;
        if (diff >= 2) rate *= 1.15;

        this.incomeRate[team] = Math.max(1, Math.round(rate));
      }

      for (const cmd of this.commanders) {
        let r = this.incomeRate[cmd.team];
        if (cmd.heroId) r *= 0.5;
        if (cmd.isBot) {
          const isHostileBot = cmd.team !== this.getLocalTeam();
          if (isHostileBot) {
            if (this.difficulty === "easy") r *= 0.62;
            else if (this.difficulty === "normal") r *= 1.06;
            else if (this.difficulty === "hard") r *= 1.26;
          } else {
            if (this.difficulty === "normal") r *= 0.96;
            else if (this.difficulty === "hard") r *= 0.94;
          }
        }
        cmd.bolts += r * dt;
      }

      const domTarget = this.mapDef.dominationTarget || ns.WORLD.dominationTargetSectors;
      const domHold = this.getDominationHoldSec();
      if (allySecCount >= domTarget) {
        if (this.dominationTeam !== "ally") {
          this.dominationTeam = "ally";
          this.dominationTimer = 0;
          this.onNews(`EXTRA|¡DOMINACIÓN DEL EQUIPO AZUL!|Mantener ${domTarget} sectores por ${domHold}s para ganar la guerra.`);
        }
        this.dominationTimer += dt;
      } else if (enemySecCount >= domTarget) {
        if (this.dominationTeam !== "enemy") {
          this.dominationTeam = "enemy";
          this.dominationTimer = 0;
          this.onNews(`EXTRA|¡DOMINACIÓN DEL EQUIPO ROJO!|¡Recupera territorio antes de ${domHold}s!`);
        }
        this.dominationTimer += dt;
      } else {
        this.dominationTeam = null;
        this.dominationTimer = 0;
      }
    }

    _completeSectorCapture(sec, team) {
      sec.owner = team;
      sec.captureTeam = team;
      sec.captureProgress = 1;
      const econMult = ns.getEconomyMult(this.matchDuration);
      const bonus = Math.max(25, Math.round((sec.isCenter ? 150 : 85) * econMult));

      // Award bonus to nearby teammates (30% for distant teammates)
      for (const cmd of this.commanders) {
        if (cmd.team !== team) continue;
        const near = dist(cmd.x, cmd.y, sec.x, sec.y) < 260;
        cmd.bolts += near ? bonus : Math.round(bonus * 0.30);
        if (near) {
          cmd.captures = (cmd.captures || 0) + 1;
          cmd.ultCharge = Math.min(100, cmd.ultCharge + 16);
        }
      }

      for (const pad of sec.pads) {
        if (pad.structure && pad.structure.team !== team) {
          this._spawnExplosion(pad.x, pad.y, 45);
          pad.structure = null;
        }
      }

      if (team === this.getLocalTeam()) {
        this.stats.sectorsCaptured++;
        ns.Audio.playCapture();
        this._addPopText(sec.x, sec.y - 40, `¡SECTOR CAPTURADO! +${bonus} ⚙`, "#ffd24c");
      }
      if (this.isTactical() && sec.perk) {
        const perkAlerts = {
          radio: `📡 ¡RADAR UAV ACTIVADO (${ns.TEAMS[team].name})! Enemigos revelados en minimapa + Apoyos -15%/-25%.`,
          fuel: `⛽ ¡DEPÓSITO TOMADO (${ns.TEAMS[team].name})! Tanques +25% más rápido y sin sobreprecio.`,
          industry: `🏭 ¡CENTRO INDUSTRIAL (${ns.TEAMS[team].name})! Generador +35% Bonos.`
        };
        this.onNews(perkAlerts[sec.perk] || `¡${ns.TEAMS[team].name} capturó ${sec.name} (+${bonus} ⚙)!`);
      } else {
        this.onNews(`¡${ns.TEAMS[team].name} capturó ${sec.name} (+${bonus} ⚙)!`);
      }
      this._spawnRing(sec.x, sec.y, this.getTeamColor(team), 95);
    }

    _updateSupplyDrops(dt) {
      const econMult = ns.getEconomyMult(this.matchDuration);
      const dropVal = Math.max(60, Math.round(180 * econMult));
      this.supplyTimer -= dt;
      if (this.supplyTimer <= 0) {
        this.supplyTimer = this.matchDuration <= 360 ? 55 : this.matchDuration <= 660 ? 90 : this.matchDuration <= 960 ? 115 : 140;
        const count = this.teamSize >= 4 ? 2 : 1;
        const allyCnt = this.sectors.filter(s => s.owner === "ally").length;
        const enemyCnt = this.sectors.filter(s => s.owner === "enemy").length;
        const bias = clamp((enemyCnt - allyCnt) * -65, -180, 180);

        for (let k = 0; k < count; k++) {
          const dropX = this.worldW / 2 + bias + (Math.random() - 0.5) * 140;
          const dropY = this.worldH / 2 + (count === 2 ? (k === 0 ? -240 : 240) : 0) + (Math.random() - 0.5) * 180;
          this.supplyDrops.push({
            id: this._id(),
            x: dropX,
            y: dropY,
            altitude: 220,
            landed: false,
            collected: false,
            pulse: 0
          });
        }
        this.onNews(`¡CAJAS DE SUMINISTROS EN PARACAÍDAS! Corre al centro por +${dropVal} Bonos.`);
      }

      for (let i = this.supplyDrops.length - 1; i >= 0; i--) {
        const drop = this.supplyDrops[i];
        drop.pulse += dt * 4;
        if (!drop.landed) {
          drop.altitude -= 95 * dt;
          if (drop.altitude <= 0) {
            drop.altitude = 0;
            drop.landed = true;
            this._spawnPuff(drop.x, drop.y, 10, "#ffd24c");
          }
        } else {
          for (const cmd of this.commanders) {
            if (cmd.alive && dist(cmd.x, cmd.y, drop.x, drop.y) < 46) {
              drop.collected = true;
              cmd.bolts += dropVal;
              cmd.ultCharge = Math.min(100, cmd.ultCharge + 25);
              if (cmd.playerId === this.localPlayerId) {
                this.stats.boltsCollected += dropVal;
                ns.Audio.playCapture();
              }
              this._addPopText(drop.x, drop.y - 26, `${cmd.name} +${dropVal} ⚙`, "#ffd24c");
              this._spawnPuff(drop.x, drop.y, 12, "#ffd24c");
              break;
            }
          }
        }
        if (drop.collected) this.supplyDrops.splice(i, 1);
      }
    }

    _updateTacticalMapObjects(dt) {
      if (!this.isTactical()) return;
      for (const b of this.barrels) {
        if (!b.alive) {
          b.respawnTimer -= dt;
          if (b.respawnTimer <= 0) {
            b.alive = true;
            b.hp = b.maxHp;
            this._spawnPuff(b.x, b.y, 6, "#f2e8cf");
          }
        }
      }

      // Neutral Armored Supply Convoy crossing the center road!
      this.convoyTimer -= dt;
      if (this.convoyTimer <= 0 && this.convoys.length === 0) {
        this.convoyTimer = 105;
        const fromTop = Math.random() < 0.5;
        const hp = 480 + (this.phase - 1) * 140;
        const startY = fromTop ? 95 : this.worldH - 95;
        const endY = fromTop ? this.worldH - 95 : 95;
        this.convoys.push({
          id: this._id(),
          x: this.worldW * 0.5,
          y: startY,
          targetY: endY,
          dir: fromTop ? 1 : -1,
          angle: fromTop ? Math.PI / 2 : -Math.PI / 2,
          speed: 58,
          radius: 26,
          hp,
          maxHp: hp,
          alive: true,
          hitFlash: 0
        });
        this.onNews("🚚 ¡CONVOY BLINDADO DE SUMINISTROS CRUZANDO EL CENTRO! Destrúyelo por +240 Bonos y reparación.");
        ns.Audio.playWhistle();
      }

      for (let i = this.convoys.length - 1; i >= 0; i--) {
        const cv = this.convoys[i];
        cv.hitFlash = Math.max(0, cv.hitFlash - dt * 5);
        cv.y += cv.dir * cv.speed * dt;
        const done = cv.dir > 0 ? cv.y >= cv.targetY : cv.y <= cv.targetY;
        if (!cv.alive || done) {
          this.convoys.splice(i, 1);
        }
      }
    }

    _detonateBarrel(b, attackerTeam) {
      if (!b.alive) return;
      b.alive = false;
      b.respawnTimer = 65;
      this._spawnExplosion(b.x, b.y, 105);
      this._addPopText(b.x, b.y - 28, "💥 ¡BOOM!", "#ff9f1c");
      const lc = this.getLocalCommander();
      if (lc && dist(b.x, b.y, lc.x, lc.y) < 900) {
        ns.Audio.playExplosion(true);
        this.shake = Math.max(this.shake, 10);
      }
      // Damages units of BOTH sides near the blast (true tactical hazard!)
      for (const u of this.units) {
        if (!u.alive || u.chuteTimer > 0) continue;
        const d = dist(b.x, b.y, u.x, u.y);
        if (d <= 118 + u.radius) {
          this._damageUnit(u, 190 * (1 - (d / (118 + u.radius)) * 0.35), attackerTeam, null, true);
        }
      }
      // Chain-detonate any adjacent barrels!
      for (const ob of this.barrels) {
        if (ob.alive && ob !== b && dist(b.x, b.y, ob.x, ob.y) < 135) {
          this._detonateBarrel(ob, attackerTeam);
        }
      }
    }

    _destroyConvoy(cv, attackerTeam, ownerCmd) {
      if (!cv.alive) return;
      cv.alive = false;
      this._spawnExplosion(cv.x, cv.y, 78);
      ns.Audio.playExplosion(true);
      this.shake = Math.max(this.shake, 9);
      const reward = Math.max(120, Math.round(240 * clamp(ns.getEconomyMult(this.matchDuration) + 0.2, 0.55, 1.1)));
      this._spawnCoins(cv.x, cv.y, 8, Math.round(reward / 8));
      for (const cmd of this.commanders) {
        if (cmd.team === attackerTeam) {
          cmd.bolts += Math.round(reward * 0.45);
          cmd.ultCharge = Math.min(100, cmd.ultCharge + 18);
        }
      }
      // Field repair burst for nearby winning team units & tanks!
      for (const u of this.units) {
        if (u.alive && u.team === attackerTeam && dist(cv.x, cv.y, u.x, u.y) < 420) {
          u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.45);
        }
      }
      this._addPopText(cv.x, cv.y - 34, `🚚 +${reward} ⚙ + REPARACIÓN!`, "#4ade80");
      this.onNews(`🚚 ¡${ownerCmd ? ownerCmd.name : ns.TEAMS[attackerTeam].name} saqueó el Convoy Blindado (+${reward} ⚙ y reparación)!`);
    }

    _updateSpecialEffects(dt) {
      // Healing Fog + Bomber planes
      for (const z of this.smokeZones) {
        for (const u of this.units) {
          if (u.alive && u.team === z.team && dist(u.x, u.y, z.x, z.y) < z.radius) {
            u.hp = Math.min(u.maxHp, u.hp + 14 * dt);
          }
        }
      }
      for (let i = this.smokeZones.length - 1; i >= 0; i--) {
        this.smokeZones[i].timer -= dt;
        if (this.smokeZones[i].timer <= 0) this.smokeZones.splice(i, 1);
      }
      for (let i = this.bombers.length - 1; i >= 0; i--) {
        const b = this.bombers[i];
        b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
        if (b.life <= 0) this.bombers.splice(i, 1);
      }
      for (let i = this.mortarStrikes.length - 1; i >= 0; i--) {
        const m = this.mortarStrikes[i];
        m.delay -= dt;
        if (m.delay <= 0) {
          this._dealAreaDamage(m.x, m.y, m.radius, m.dmg, m.team, true);
          this._spawnExplosion(m.x, m.y, m.radius * 0.9);
          const lc = this.getLocalCommander();
          if (lc && dist(m.x, m.y, lc.x, lc.y) < 900) {
            ns.Audio.playExplosion(true);
            this.shake = Math.max(this.shake, 9);
          }
          this.mortarStrikes.splice(i, 1);
        }
      }
    }

    _updateHumanCommander(cmd, dt, inp) {
      const mx = inp.moveX || 0;
      const my = inp.moveY || 0;

      if (inp.autoAim && inp.firing) {
        cmd.angle = this.findAutoAimAngle(cmd);
      } else if (typeof inp.aimAngle === "number" && !Number.isNaN(inp.aimAngle)) {
        cmd.angle = inp.aimAngle;
      } else if (Math.hypot(mx, my) > 0.1) {
        cmd.angle = Math.atan2(my, mx);
      }

      if (cmd.dashTimer > 0) {
        const dashSpeed = 620;
        cmd.vx = Math.cos(cmd.dashAngle) * dashSpeed;
        cmd.vy = Math.sin(cmd.dashAngle) * dashSpeed;
        if (cmd.faction.id === "fog") {
          for (const u of this.units) {
            if (u.alive && u.team !== cmd.team && dist(cmd.x, cmd.y, u.x, u.y) < cmd.radius + u.radius + 14) {
              this._damageUnit(u, 45 * dt * 10, cmd.team, cmd);
            }
          }
        }
      } else {
        const len = Math.hypot(mx, my);
        let spd = cmd.speed;
        if (cmd.buffTimer > 0) spd *= 1.4;
        if ((cmd.moralTimer || 0) > 0) spd *= 1 + 0.08 + 0.04 * (cmd.moralLv || 1);
        if (this.blitzTriggered) spd *= 1.18;
        if (cmd.slowTimer > 0) spd *= 0.72;
        if (len > 0.05) {
          const norm = Math.min(1, len);
          cmd.vx = (mx / len) * spd * norm;
          cmd.vy = (my / len) * spd * norm;
          cmd.animTime += dt * 11;
        } else {
          cmd.vx = 0;
          cmd.vy = 0;
          cmd.animTime += dt * 2.5;
        }
      }

      cmd.x = clamp(cmd.x + cmd.vx * dt, 55, this.worldW - 55);
      cmd.y = clamp(cmd.y + cmd.vy * dt, 55, this.worldH - 55);

      if (inp.firing && !inp.radialOpen && cmd.fireCd <= 0) {
        this._fireCommanderWeapon(cmd);
      }

      const myHq = this.hqs[cmd.team];
      if (dist(cmd.x, cmd.y, myHq.x, myHq.y) < 190) {
        cmd.hp = Math.min(cmd.maxHp, cmd.hp + 28 * dt);
      }
    }

    _tickCommanderTimers(cmd, dt) {
      cmd.fireCd = Math.max(0, cmd.fireCd - dt);
      cmd.dashCd = Math.max(0, cmd.dashCd - dt);
      cmd.dashTimer = Math.max(0, cmd.dashTimer - dt);
      cmd.rallyCd = Math.max(0, cmd.rallyCd - dt);
      cmd.reinforceCd = Math.max(0, cmd.reinforceCd - dt);
      cmd.buffTimer = Math.max(0, cmd.buffTimer - dt);
      cmd.slowTimer = Math.max(0, cmd.slowTimer - dt);
      cmd.moralTimer = Math.max(0, (cmd.moralTimer || 0) - dt);
      cmd.demoralTimer = Math.max(0, (cmd.demoralTimer || 0) - dt);
      cmd.hitFlash = Math.max(0, cmd.hitFlash - dt * 5);
      cmd.recoil = Math.max(0, cmd.recoil - dt * 16);
      if (cmd.callCds) {
        for (const k of Object.keys(cmd.callCds)) cmd.callCds[k] = Math.max(0, cmd.callCds[k] - dt);
      }

      if (cmd.alive) {
        const radioUlt = this.teamHasPerk(cmd.team, "radio") ? 1.25 : 1.0;
        cmd.ultCharge = Math.min(100, cmd.ultCharge + dt * 1.45 * radioUlt);
        if (cmd.faction.stats.healAura > 0 && !cmd.heroId) {
          const rad = cmd.faction.stats.healAura;
          for (const ally of this.units) {
            if (ally.alive && ally.team === cmd.team && ally.id !== cmd.id && ally.hp < ally.maxHp && dist(cmd.x, cmd.y, ally.x, ally.y) < rad) {
              const heal = Math.min(16 * dt, ally.maxHp - ally.hp);
              ally.hp += heal;
              cmd.heals = (cmd.heals || 0) + heal;
            }
          }
          for (const p of this.pads) {
            const st = p.structure;
            if (st && st.built && st.team === cmd.team && st.hp < st.maxHp && dist(cmd.x, cmd.y, p.x, p.y) < rad) {
              const heal = Math.min(18 * dt, st.maxHp - st.hp);
              st.hp += heal;
              cmd.heals = (cmd.heals || 0) + heal;
            }
          }
        }
      } else {
        cmd.respawnTimer -= dt;
        if (cmd.respawnTimer <= 0) {
          cmd.alive = true;
          cmd.hp = cmd.maxHp;
          const hq = this.hqs[cmd.team];
          cmd.x = hq.x + (cmd.team === "ally" ? 140 : -140);
          cmd.y = hq.y + (Math.random() - 0.5) * 140;
          this._spawnPuff(cmd.x, cmd.y, 14, "#ffd24c");
        }
      }
    }

    _fireCommanderWeapon(cmd) {
      if (cmd.heroId && ns.HEROES[cmd.heroId]) {
        const h = ns.HEROES[cmd.heroId];
        cmd.fireCd = Math.max(0.06, h.fireRate * (cmd.buffTimer > 0 ? 0.78 : 1));
        cmd.recoil = 1.0;
        for (let i = 0; i < h.bulletCount; i++) {
          const a = cmd.angle + (Math.random() - 0.5) * h.bulletSpread * 2;
          this.projectiles.push({
            id: this._id(), team: cmd.team, ownerCmd: cmd,
            x: cmd.x + Math.cos(cmd.angle) * 24, y: cmd.y + Math.sin(cmd.angle) * 24,
            vx: Math.cos(a) * h.bulletSpeed, vy: Math.sin(a) * h.bulletSpeed,
            dmg: h.bulletDmg,
            radius: cmd.heroId === "pyro" ? 8.5 : (cmd.heroId === "ghost" ? 5.5 : 5),
            life: h.bulletRange / h.bulletSpeed,
            splash: h.bulletSplash || 0, antiArmor: true, color: h.color
          });
        }
        if (cmd.playerId === this.localPlayerId) ns.Audio.playShot(cmd.heroId === "ghost");
        return;
      }

      const st = cmd.faction.stats;
      const wLv = (cmd.up && cmd.up.w) || 0;
      const isHostileBot = cmd.isBot && cmd.team !== this.getLocalTeam();
      const isFriendlyBot = cmd.isBot && cmd.team === this.getLocalTeam();
      const botDmgScale = isHostileBot
        ? (this.difficulty === "easy" ? 0.70 : this.difficulty === "normal" ? 0.96 : 1.12)
        : (isFriendlyBot ? (this.difficulty === "hard" ? 0.95 : this.difficulty === "normal" ? 0.96 : 1.0) : 1.0);
      const botRateScale = isHostileBot
        ? (this.difficulty === "easy" ? 1.55 : this.difficulty === "normal" ? 1.08 : 0.92)
        : (isFriendlyBot ? (this.difficulty === "hard" ? 1.04 : 1.0) : 1.0);
      const botAimWobble = isHostileBot
        ? (this.difficulty === "easy" ? 0.22 : this.difficulty === "normal" ? 0.08 : 0.02)
        : (isFriendlyBot ? 0.05 : 0);
      const dmgMult = (1 + 0.22 * wLv) * botDmgScale;
      const moralRate = (cmd.moralTimer || 0) > 0 ? (1 - 0.16 - 0.05 * (cmd.moralLv || 1)) : 1.0;
      const demoralRate = (cmd.demoralTimer || 0) > 0 ? 1.15 : 1.0;
      const rateMult = (cmd.buffTimer > 0 ? 0.68 : 1.0) * (1 - 0.08 * wLv) * botRateScale * moralRate * demoralRate;
      cmd.fireCd = Math.max(0.08, st.fireRate * rateMult);
      cmd.recoil = 1.0;

      for (let i = 0; i < st.bulletCount; i++) {
        const spread = (Math.random() - 0.5) * (st.bulletSpread + botAimWobble) * 2;
        const a = cmd.angle + spread;
        this.projectiles.push({
          id: this._id(),
          team: cmd.team,
          ownerCmd: cmd,
          x: cmd.x + Math.cos(cmd.angle) * 20,
          y: cmd.y + Math.sin(cmd.angle) * 20,
          vx: Math.cos(a) * st.bulletSpeed,
          vy: Math.sin(a) * st.bulletSpeed,
          dmg: st.bulletDmg * dmgMult,
          radius: st.bulletSplash > 0 ? 6.5 : st.bulletDmg > 35 ? 5.5 : 4,
          life: st.bulletRange / st.bulletSpeed,
          splash: st.bulletSplash || 0,
          antiArmor: !!st.antiArmor,
          color: st.bulletSplash > 0 ? "#ff9f1c" : "#ffd24c"
        });
      }
      if (cmd.playerId === this.localPlayerId) {
        ns.Audio.playShot(st.bulletSplash > 0 || st.bulletDmg > 35);
      }
    }

    _updateBotCommander(cmd, dt) {
      const ai = cmd.ai;
      ai.thinkTimer -= dt;
      ai.strafeTimer -= dt;
      if (ai.strafeTimer <= 0) {
        ai.strafeDir *= -1;
        ai.strafeTimer = 1.2 + Math.random() * 1.4;
      }

      const isHostileBot = cmd.team !== this.getLocalTeam();
      if (ai.thinkTimer <= 0) {
        ai.thinkTimer = isHostileBot
          ? (this.difficulty === "hard" ? 0.42 : this.difficulty === "normal" ? 0.78 : 1.25)
          : 0.75;
        this._aiChooseObjective(cmd);
      }

      if (ai.targetPad && ai.desiredBuild) {
        if (dist(cmd.x, cmd.y, ai.targetPad.x, ai.targetPad.y) < 64) {
          if (ai.desiredBuild === "UPGRADE") this.upgradePad(ai.targetPad, cmd);
          else this.buildOnPad(ai.targetPad, ai.desiredBuild, cmd);
          ai.targetPad = null;
          ai.desiredBuild = null;
        }
      }

      const dGoal = dist(cmd.x, cmd.y, ai.goalX, ai.goalY);
      let spd = cmd.speed * (isHostileBot
        ? (this.difficulty === "easy" ? 0.76 : this.difficulty === "normal" ? 0.98 : 1.07)
        : (this.difficulty === "hard" ? 0.96 : this.difficulty === "normal" ? 0.97 : 0.98));
      if (cmd.buffTimer > 0) spd *= 1.4;
      if (this.blitzTriggered) spd *= 1.18;
      if (cmd.slowTimer > 0) spd *= 0.72;

      if (cmd.dashTimer > 0) {
        cmd.vx = Math.cos(cmd.dashAngle) * 600;
        cmd.vy = Math.sin(cmd.dashAngle) * 600;
      } else if (dGoal > 26) {
        const a = angleTo(cmd.x, cmd.y, ai.goalX, ai.goalY);
        cmd.vx = Math.cos(a) * spd;
        cmd.vy = Math.sin(a) * spd;
        cmd.animTime += dt * 10;
      } else {
        cmd.vx = 0;
        cmd.vy = 0;
        cmd.animTime += dt * 2.5;
      }

      const hdef = cmd.heroId && ns.HEROES[cmd.heroId];
      const wRange = hdef ? hdef.bulletRange : cmd.faction.stats.bulletRange;
      const target = this._findBestTarget(cmd.x, cmd.y, cmd.team, wRange * 1.05);
      if (target) {
        cmd.angle = angleTo(cmd.x, cmd.y, target.x, target.y);
        if (cmd.fireCd <= 0) this._fireCommanderWeapon(cmd);
        const dtgt = dist(cmd.x, cmd.y, target.x, target.y);
        const strafeDist = cmd.heroId === "pyro" ? 155 : (cmd.heroId === "ghost" ? 420 : 280);
        if (dtgt < strafeDist && cmd.dashTimer <= 0) {
          const perp = cmd.angle + (Math.PI / 2) * ai.strafeDir;
          cmd.vx = cmd.vx * 0.55 + Math.cos(perp) * spd * 0.55;
          cmd.vy = cmd.vy * 0.55 + Math.sin(perp) * spd * 0.55;
        }
        if (cmd.hp < cmd.maxHp * 0.35 && cmd.dashCd <= 0) {
          this.triggerDash(cmd, cmd.team === "ally" ? -1 : 1, (Math.random() - 0.5));
        }
        if (cmd.ultCharge >= 100 && dtgt < 420) {
          this.triggerUltimate(cmd, target.x, target.y);
        }
      } else if (dGoal > 26) {
        cmd.angle = angleTo(cmd.x, cmd.y, ai.goalX, ai.goalY);
      }

      cmd.x = clamp(cmd.x + cmd.vx * dt, 55, this.worldW - 55);
      cmd.y = clamp(cmd.y + cmd.vy * dt, 55, this.worldH - 55);

      const myHq = this.hqs[cmd.team];
      if (dist(cmd.x, cmd.y, myHq.x, myHq.y) < 190) {
        cmd.hp = Math.min(cmd.maxHp, cmd.hp + 26 * dt);
      }
    }

    _aiChooseObjective(cmd) {
      const ai = cmd.ai;
      const team = cmd.team;
      const enemyTeam = team === "ally" ? "enemy" : "ally";
      const isHostileBot = team !== this.getLocalTeam();
      ai.targetPad = null;
      ai.desiredBuild = null;

      // 0. Emergency HQ / Shield Defense (Veterano & General actually defend their base!)
      if (this.difficulty !== "easy" || !isHostileBot) {
        const myHq = this.hqs[team];
        const baseThreat = this.units.find(u =>
          u.alive && u.team === enemyTeam && dist(u.x, u.y, myHq.x, myHq.y) < 520
        );
        if (baseThreat && (cmd.laneBias === "mid" || cmd.laneBias === "flex" || dist(cmd.x, cmd.y, myHq.x, myHq.y) < 880)) {
          ai.goalX = baseThreat.x;
          ai.goalY = baseThreat.y;
          return;
        }
      }

      if (cmd.hp < cmd.maxHp * 0.24) {
        const myHq = this.hqs[team];
        ai.goalX = myHq.x + (team === "ally" ? 110 : -110);
        ai.goalY = myHq.y;
        return;
      }

      // 0.5 Boss Hero Deployment (Enemy bot team deploys Pyro, Fantasma, or Coloso in Phase 2+!)
      const teamHasHumans = this.commanders.some(c => c.team === team && !c.isBot);
      const canBotHero = !teamHasHumans && (this.phase >= 2 || this.blitzTriggered) && !cmd.heroId && !this.hasTeamHero(team) && this.difficulty !== "easy";
      let savingForHero = false;
      if (canBotHero) {
        if (!ai.wantedHero) {
          const heroIds = ["pyro", "ghost", "colossus"];
          ai.wantedHero = heroIds[Math.floor(Math.random() * heroIds.length)];
        }
        const hdef = ns.HEROES[ai.wantedHero];
        if (hdef && cmd.bolts >= hdef.cost) {
          if (this.buyHero(cmd, ai.wantedHero)) {
            ai.wantedHero = null;
          }
        } else if (this.difficulty === "hard" && (cmd.laneBias === "mid" || cmd.laneBias === "flex")) {
          const teamGens = this.pads.filter(p => p.structure && p.structure.team === team && p.structure.type === "generator").length;
          if (teamGens >= 2) savingForHero = true;
        }
      }

      // 0.7 General Tactical Support Calls (Bomber Runs, Express Tank, Medics)
      if (isHostileBot && this.difficulty === "hard" && !savingForHero && (this.phase >= 2 || this.blitzTriggered)) {
        if (cmd.bolts >= 620 && (cmd.callCds.bomber || 0) <= 0) {
          const targetEnemy = this.commanders.find(c => c.alive && c.team === enemyTeam && dist(c.x, c.y, cmd.x, cmd.y) < 1100);
          if (targetEnemy) {
            this.buyCall(cmd, "bomber", targetEnemy.x, targetEnemy.y);
          }
        } else if (cmd.bolts >= 680 && (cmd.callCds.tank || 0) <= 0 && Math.random() < 0.35) {
          this.buyCall(cmd, "tank");
        } else if (cmd.bolts >= 320 && cmd.hp < cmd.maxHp * 0.65 && (cmd.callCds.medics || 0) <= 0 && Math.random() < 0.35) {
          this.buyCall(cmd, "medics");
        }
      }

      // 1. Missing Generator in owned sector (prefer own lane)
      if (!savingForHero) {
        let bestGen = null;
        let bestGenD = Infinity;
        for (const sec of this.sectors) {
          if (sec.owner !== team) continue;
          const genPad = sec.pads.find(p => p.isGen && !p.structure);
          if (genPad && cmd.bolts >= this.getStructureCost("generator", cmd)) {
            const d = dist(cmd.x, cmd.y, genPad.x, genPad.y) - (sec.lane === cmd.laneBias ? 350 : 0);
            if (d < bestGenD) { bestGenD = d; bestGen = genPad; }
          }
        }
        if (bestGen) {
          ai.goalX = bestGen.x;
          ai.goalY = bestGen.y;
          ai.targetPad = bestGen;
          ai.desiredBuild = "generator";
          return;
        }
      }

      // 2. Build Barracks / Turret / Factory / Artillery
      if (!savingForHero) {
        const teamBarracks = this.pads.filter(p => p.structure && p.structure.team === team && p.structure.type === "barracks").length;
        const teamFactories = this.pads.filter(p => p.structure && p.structure.team === team && p.structure.type === "factory").length;
        const teamTurrets = this.pads.filter(p => p.structure && p.structure.team === team && p.structure.type === "turret").length;
        const teamMedbays = this.pads.filter(p => p.structure && p.structure.team === team && p.structure.type === "medbay").length;
        const teamSnipers = this.pads.filter(p => p.structure && p.structure.team === team && p.structure.type === "sniper").length;
        const teamProps = this.pads.filter(p => p.structure && p.structure.team === team && p.structure.type === "propaganda").length;
        const capScale = this.teamSize >= 4 ? 2 : 1;

        let wantType = null;
        if (teamBarracks < 2 * capScale && cmd.bolts >= this.getStructureCost("barracks", cmd)) wantType = "barracks";
        else if (teamTurrets < 2 * capScale && cmd.bolts >= this.getStructureCost("turret", cmd)) wantType = "turret";
        else if (teamMedbays < 1 && this.isTactical() && cmd.bolts >= this.getStructureCost("medbay", cmd)) wantType = "medbay";
        else if (teamProps < 1 && cmd.bolts >= this.getStructureCost("propaganda", cmd) && Math.random() < 0.45) wantType = "propaganda";
        else if (teamSnipers < 1 && cmd.bolts >= this.getStructureCost("sniper", cmd) && Math.random() < 0.45) wantType = "sniper";
        else if (teamFactories < 2 * capScale && cmd.bolts >= this.getStructureCost("factory", cmd)) wantType = "factory";
        else if (cmd.bolts >= this.getStructureCost("artillery", cmd)) wantType = Math.random() < 0.5 ? "artillery" : "factory";
        else if (cmd.bolts >= this.getStructureCost("bunker", cmd)) wantType = Math.random() < 0.5 ? "bunker" : "turret";

        if (wantType) {
          let bestPad = null;
          let bestD = Infinity;
          for (const pad of this.pads) {
            if (pad.sector.owner === team && !pad.isGen && !pad.structure && pad.sector.powered) {
              const d = dist(cmd.x, cmd.y, pad.x, pad.y) - (pad.sector.lane === cmd.laneBias ? 250 : 0);
              if (d < bestD) { bestD = d; bestPad = pad; }
            }
          }
          if (bestPad) {
            ai.goalX = bestPad.x;
            ai.goalY = bestPad.y;
            ai.targetPad = bestPad;
            ai.desiredBuild = wantType;
            return;
          }
        }
      }

      // 2.5 Commander Shop Upgrades (Weapon / Armor / Boots)
      const upThreshold = (isHostileBot && this.difficulty === "hard") ? 260 : 380;
      if (!savingForHero && !cmd.heroId && cmd.bolts >= upThreshold && (this.difficulty !== "easy" || !isHostileBot)) {
        for (const stat of ["weapon", "armor", "boots"]) {
          const def = ns.SHOP.upgrades[stat];
          const cur = (cmd.up && cmd.up[stat[0]]) || 0;
          if (cur < def.maxLv && cmd.bolts >= def.costs[cur] + (this.difficulty === "hard" ? 40 : 120)) {
            this.buyUpgrade(cmd, stat);
            break;
          }
        }
      }

      // 3. Upgrade structures to Level 2 & Level 3 if wealthy
      if (!savingForHero && cmd.bolts >= 260) {
        const upPad = this.pads.find(p => p.structure && p.structure.team === team && p.structure.built && p.structure.level < 3 && dist(cmd.x, cmd.y, p.x, p.y) < 780);
        if (upPad && cmd.bolts >= this.getStructureCost(upPad.structure.type, cmd, upPad.structure.level + 1)) {
          ai.goalX = upPad.x;
          ai.goalY = upPad.y;
          ai.targetPad = upPad;
          ai.desiredBuild = "UPGRADE";
          return;
        }
      }

      // 4. Supply drop
      const drop = this.supplyDrops.find(d => d.landed && dist(cmd.x, cmd.y, d.x, d.y) < 680);
      if (drop) {
        ai.goalX = drop.x;
        ai.goalY = drop.y;
        return;
      }

      // Opening grace period for enemy bots on Recluta/Veterano so they don't bum-rush at second 0!
      const graceSec = isHostileBot ? (this.difficulty === "easy" ? 15 : this.difficulty === "normal" ? 6 : 0) : 0;
      if (this.time < graceSec) {
        const homeSec = this.sectors.find(s => s.owner === team);
        if (homeSec) {
          ai.goalX = homeSec.x + (Math.random() - 0.5) * 90;
          ai.goalY = homeSec.y + (Math.random() - 0.5) * 90;
          return;
        }
      }

      // 5. Capture nearest sector matching lane role
      let bestSec = null;
      let bestScore = Infinity;
      for (const sec of this.sectors) {
        if (sec.owner === team) continue;
        const d = dist(cmd.x, cmd.y, sec.x, sec.y);
        const laneBonus = sec.lane === cmd.laneBias ? 420 : 0;
        const score = d - laneBonus - (sec.isCenter ? 220 : 0) - (sec.owner === "neutral" ? 140 : 0);
        if (score < bestScore) { bestScore = score; bestSec = sec; }
      }
      if (bestSec) {
        ai.goalX = bestSec.x;
        ai.goalY = bestSec.y;
        return;
      }

      // 6. Assault Enemy Shield Nodes / HQ
      const shield = this.shieldNodes.find(s => s.team === enemyTeam && s.alive);
      if (shield) {
        ai.goalX = shield.x + (team === "ally" ? -80 : 80);
        ai.goalY = shield.y;
      } else {
        const enemyHq = this.hqs[enemyTeam];
        ai.goalX = enemyHq.x + (team === "ally" ? -120 : 120);
        ai.goalY = enemyHq.y;
      }
    }

    _isBlindedBySmoke(x, y, team) {
      for (const z of this.smokeZones) {
        if (z.team !== team && dist(x, y, z.x, z.y) < z.radius) return true;
      }
      return false;
    }

    _updateStructures(dt) {
      for (const pad of this.pads) {
        const st = pad.structure;
        if (!st) continue;
        st.hitFlash = Math.max(0, st.hitFlash - dt * 5);
        st.recoil = Math.max(0, st.recoil - dt * 10);
        st.animPhase += dt * (st.powered ? 6 : 1.5);

        if (!st.built) {
          st.buildTimer -= dt;
          st.hp = Math.min(st.maxHp, st.hp + (st.maxHp * 0.65 / st.buildTotal) * dt);
          if (st.buildTimer <= 0) {
            st.built = true;
            st.hp = st.maxHp;
            this._spawnPuff(pad.x, pad.y, 12, "#ffd24c");
            if (st.type === "propaganda") {
              this._triggerPropagandaBroadcast(pad, st.level);
            }
          }
          continue;
        }
        if (!st.powered) continue;

        const def = ns.STRUCTURES[st.type];
        const fac = st.faction || ns.FACTIONS.star;
        st.actionTimer -= dt;

        if (st.type === "generator" && fac.stats.genTurret && st.actionTimer <= 0) {
          const tgt = this._findBestTarget(pad.x, pad.y, st.team, 260, true);
          if (tgt && !this._isBlindedBySmoke(pad.x, pad.y, st.team)) {
            st.actionTimer = 0.48;
            st.turretAngle = angleTo(pad.x, pad.y, tgt.x, tgt.y);
            this._fireStructureShot(pad.x, pad.y, st.turretAngle, st.team, 13, 620, 0, false);
          }
        }

        if (st.type === "barracks" && st.actionTimer <= 0) {
          const aliveFromPad = this.units.filter(u => u.alive && u.sourcePadId === pad.id).length;
          if (aliveFromPad < def.maxAlive) {
            st.actionTimer = def.spawnInterval * fac.stats.barracksRateMult * (this.blitzTriggered ? 0.72 : 1.0);
            const count = fac.stats.waveSize;
            for (let i = 0; i < count; i++) {
              let role = "rifle";
              if ((st.level >= 3 || fac.stats.spawnMedic) && i === count - 1) role = "medic";
              else if (st.level >= 2 && i === 0) role = "bazooka";
              else if (st.level >= 3 && i === 1) role = "elite";
              const ox = (st.team === "ally" ? 36 : -36) + (Math.random() - 0.5) * 24;
              const oy = (i - (count - 1) / 2) * 20;
              this._spawnSoldier(st.team, fac, pad.x + ox, pad.y + oy, role, pad.id, false);
            }
            this._spawnPuff(pad.x + (st.team === "ally" ? 28 : -28), pad.y, 6, "#f2e8cf");
          } else {
            st.actionTimer = 1.5;
          }
        }

        if (st.type === "factory" && st.actionTimer <= 0) {
          const aliveFromPad = this.units.filter(u => u.alive && u.sourcePadId === pad.id).length;
          if (aliveFromPad < def.maxAlive) {
            const fuelMult = this.teamHasPerk(st.team, "fuel") ? 0.75 : 1.0;
            st.actionTimer = def.spawnInterval * fuelMult * (this.blitzTriggered ? 0.75 : 1.0);
            this._spawnTank(st.team, fac, pad.x + (st.team === "ally" ? 44 : -44), pad.y, st.level, pad.id);
          } else {
            st.actionTimer = 2.0;
          }
        }

        if (st.type === "medbay") {
          const mRange = st.level >= 3 ? def.lv3Range : st.level === 2 ? def.lv2Range : def.range;
          const mRate = st.level >= 3 ? def.lv3HealRate : st.level === 2 ? def.lv2HealRate : def.healRate;
          for (const ally of this.units) {
            if (ally.alive && ally.team === st.team && ally.hp < ally.maxHp && dist(pad.x, pad.y, ally.x, ally.y) <= mRange) {
              const rate = ally.kind === "tank" ? mRate * 1.25 : mRate;
              ally.hp = Math.min(ally.maxHp, ally.hp + rate * dt);
            }
          }
          if (st.level >= 3) {
            for (const op of this.pads) {
              const ost = op.structure;
              if (ost && ost.built && ost.team === st.team && ost.hp < ost.maxHp && dist(pad.x, pad.y, op.x, op.y) <= mRange) {
                ost.hp = Math.min(ost.maxHp, ost.hp + 16 * dt);
              }
            }
          }
        }

        if (st.type === "sniper") {
          const sRange = st.level >= 3 ? def.lv3Range : st.level === 2 ? def.lv2Range : def.range;
          const blinded = this._isBlindedBySmoke(pad.x, pad.y, st.team);
          if (blinded) {
            st.aiming = 0;
          } else {
            // Prioritize enemy Commanders & Infantry/Medics (avoid wasting sniper shots on tanks!)
            let bestU = null, bestSc = Infinity;
            for (const u of this.units) {
              if (!u.alive || u.team === st.team || u.chuteTimer > 0) continue;
              const d = dist(pad.x, pad.y, u.x, u.y);
              if (d <= sRange) {
                const sc = d + (u.kind === "tank" ? 450 : (u.kind === "commander" ? -80 : (u.role === "medic" ? -60 : 0)));
                if (sc < bestSc) { bestSc = sc; bestU = u; }
              }
            }
            if (bestU && st.actionTimer <= 0.55) {
              st.turretAngle = angleTo(pad.x, pad.y, bestU.x, bestU.y);
              st.aiming = 1;
              if (st.actionTimer <= 0) {
                st.actionTimer = st.level >= 3 ? def.lv3FireRate : st.level === 2 ? def.lv2FireRate : def.fireRate;
                st.recoil = 1.2;
                st.aiming = 0;
                const dmg = st.level >= 3 ? def.lv3Dmg : st.level === 2 ? def.lv2Dmg : def.dmg;
                this.projectiles.push({
                  id: this._id(), team: st.team, ownerCmd: null,
                  x: pad.x + Math.cos(st.turretAngle) * 24, y: pad.y + Math.sin(st.turretAngle) * 24,
                  vx: Math.cos(st.turretAngle) * 1180, vy: Math.sin(st.turretAngle) * 1180,
                  dmg, radius: 4.5, life: (sRange + 80) / 1180, splash: 0,
                  antiArmor: false, isSniper: true, color: "#f8fafc"
                });
                const lc = this.getLocalCommander();
                if (!lc || dist(pad.x, pad.y, lc.x, lc.y) < 880) ns.Audio.playSniperCrack();
              }
            } else {
              st.aiming = 0;
            }
          }
        }

        if (st.type === "propaganda") {
          const pRange = st.level >= 3 ? def.lv3Range : st.level === 2 ? def.lv2Range : def.range;
          for (const u of this.units) {
            if (!u.alive) continue;
            if (dist(pad.x, pad.y, u.x, u.y) <= pRange) {
              if (u.team === st.team) {
                u.moralTimer = 0.45;
                u.moralLv = Math.max(u.moralLv || 1, st.level);
              } else if (st.level >= 2) {
                u.demoralTimer = 0.45;
              }
            }
          }
        }

        if (st.type === "turret" && st.actionTimer <= 0) {
          const range = st.level >= 3 ? def.lv3Range : st.level === 2 ? def.lv2Range : def.range;
          if (!this._isBlindedBySmoke(pad.x, pad.y, st.team)) {
            const tgt = this._findBestTarget(pad.x, pad.y, st.team, range, true);
            if (tgt) {
              st.turretAngle = angleTo(pad.x, pad.y, tgt.x, tgt.y);
              st.actionTimer = st.level >= 3 ? def.lv3FireRate : st.level === 2 ? def.lv2FireRate : def.fireRate;
              st.recoil = 1.0;
              const dmg = st.level >= 3 ? def.lv3Dmg : st.level === 2 ? def.lv2Dmg : def.dmg;
              const slow = st.level >= 2 && fac.id === "iron";
              this._fireStructureShot(pad.x, pad.y, st.turretAngle, st.team, dmg, 720, st.level >= 2 ? 28 : 0, st.level >= 2, slow);
            }
          }
        }

        if (st.type === "bunker" && st.level >= 2) {
          st.turretAngle += dt * 1.1;
          for (const u of this.units) {
            if (u.alive && u.team !== st.team && dist(pad.x, pad.y, u.x, u.y) < def.range) {
              u.slowTimer = Math.max(u.slowTimer, 0.35);
            }
          }
        }

        if (st.type === "artillery" && st.actionTimer <= 0) {
          const tgt = this._findArtilleryTarget(pad.x, pad.y, st.team, def.range);
          if (tgt) {
            st.turretAngle = angleTo(pad.x, pad.y, tgt.x, tgt.y);
            st.actionTimer = def.fireRate * (this.blitzTriggered ? 0.78 : 1.0);
            st.recoil = 1.2;
            const shots = st.level >= 3 ? 4 : st.level === 2 ? 3 : 1;
            for (let k = 0; k < shots; k++) {
              this.mortarStrikes.push({
                team: st.team,
                x: tgt.x + (k === 0 ? 0 : (Math.random() - 0.5) * 90),
                y: tgt.y + (k === 0 ? 0 : (Math.random() - 0.5) * 90),
                delay: 1.05 + k * 0.25,
                maxDelay: 1.05 + k * 0.25,
                radius: 68,
                dmg: def.dmg
              });
            }
            this._spawnPuff(pad.x + Math.cos(st.turretAngle) * 28, pad.y + Math.sin(st.turretAngle) * 28, 12, "#222");
          }
        }
      }
    }

    _fireStructureShot(x, y, angle, team, dmg, speed, splash, antiArmor, applySlow = false) {
      this.projectiles.push({
        id: this._id(),
        team,
        ownerCmd: null,
        x: x + Math.cos(angle) * 22,
        y: y + Math.sin(angle) * 22,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        dmg,
        radius: antiArmor ? 6 : 4,
        life: 0.75,
        splash,
        antiArmor,
        applySlow,
        color: antiArmor ? "#ff9f1c" : "#ffd24c"
      });
    }

    _findBestTarget(x, y, team, range, unitsFirst = false) {
      let best = null;
      let bestScore = Infinity;

      for (const u of this.units) {
        if (!u.alive || u.team === team || u.chuteTimer > 0) continue;
        const d = dist(x, y, u.x, u.y);
        if (d <= range) {
          const score = d - (u.kind === "commander" ? 30 : 0);
          if (score < bestScore) { bestScore = score; best = { type: "unit", ref: u, x: u.x, y: u.y }; }
        }
      }
      if (best && unitsFirst) return best;

      for (const pad of this.pads) {
        const st = pad.structure;
        if (!st || st.team === team) continue;
        const d = dist(x, y, pad.x, pad.y);
        if (d <= range) {
          const score = d + 35 - (st.type === "generator" ? 40 : 0);
          if (score < bestScore) { bestScore = score; best = { type: "structure", ref: pad, x: pad.x, y: pad.y }; }
        }
      }

      for (const sn of this.shieldNodes) {
        if (!sn.alive || sn.team === team) continue;
        const d = dist(x, y, sn.x, sn.y);
        if (d <= range && d < bestScore) { bestScore = d; best = { type: "shield", ref: sn, x: sn.x, y: sn.y }; }
      }

      const enemyHq = this.hqs[team === "ally" ? "enemy" : "ally"];
      const dHq = dist(x, y, enemyHq.x, enemyHq.y);
      if (dHq <= range + enemyHq.radius && dHq < bestScore) {
        best = { type: "hq", ref: enemyHq, x: enemyHq.x, y: enemyHq.y };
      }
      return best;
    }

    _findArtilleryTarget(x, y, team, range) {
      for (const sn of this.shieldNodes) {
        if (sn.alive && sn.team !== team && dist(x, y, sn.x, sn.y) <= range) return { x: sn.x, y: sn.y };
      }
      let best = null;
      let bestD = range;
      for (const pad of this.pads) {
        if (pad.structure && pad.structure.team !== team) {
          const d = dist(x, y, pad.x, pad.y);
          if (d < bestD) { bestD = d; best = { x: pad.x, y: pad.y }; }
        }
      }
      if (best) return best;
      const enemyHq = this.hqs[team === "ally" ? "enemy" : "ally"];
      if (dist(x, y, enemyHq.x, enemyHq.y) <= range) return { x: enemyHq.x, y: enemyHq.y };
      return null;
    }

    _updateUnits(dt) {
      for (let i = this.units.length - 1; i >= 0; i--) {
        const u = this.units[i];
        if (u.kind === "commander") continue;
        if (!u.alive) { this.units.splice(i, 1); continue; }

        u.hitFlash = Math.max(0, u.hitFlash - dt * 5);
        u.fireCd = Math.max(0, u.fireCd - dt);
        u.buffTimer = Math.max(0, u.buffTimer - dt);
        u.slowTimer = Math.max(0, u.slowTimer - dt);
        u.rallyTimer = Math.max(0, u.rallyTimer - dt);
        u.moralTimer = Math.max(0, (u.moralTimer || 0) - dt);
        u.demoralTimer = Math.max(0, (u.demoralTimer || 0) - dt);
        if (u.recoil) u.recoil = Math.max(0, u.recoil - dt * 10);

        if (u.chuteTimer > 0) { u.chuteTimer -= dt; continue; }

        if (u.kind === "infantry" && u.role === "medic") {
          for (const ally of this.units) {
            if (ally.alive && ally.team === u.team && ally.id !== u.id && dist(u.x, u.y, ally.x, ally.y) < 135) {
              ally.hp = Math.min(ally.maxHp, ally.hp + 18 * dt);
            }
          }
        }
        if (u.kind === "tank" && u.healAura > 0) {
          for (const ally of this.units) {
            if (ally.alive && ally.team === u.team && ally.kind === "infantry" && dist(u.x, u.y, ally.x, ally.y) < u.healAura) {
              ally.hp = Math.min(ally.maxHp, ally.hp + 9 * dt);
            }
          }
        }

        const tgt = this._findBestTarget(u.x, u.y, u.team, u.range + 90);
        let moveX = 0;
        let moveY = 0;
        let wantStop = false;

        if (u.rallyTimer > 0 && dist(u.x, u.y, u.rallyX, u.rallyY) > 70) {
          moveX = u.rallyX;
          moveY = u.rallyY;
        } else if (tgt) {
          const dTgt = dist(u.x, u.y, tgt.x, tgt.y);
          const aim = angleTo(u.x, u.y, tgt.x, tgt.y);
          if (u.kind === "tank") u.turretAngle = aim;
          else u.angle = aim;

          if (dTgt <= u.range) {
            wantStop = u.tankType !== "sherman";
            if (u.fireCd <= 0) {
              const mRate = (u.moralTimer || 0) > 0 ? (1 - 0.16 - 0.05 * (u.moralLv || 1)) : 1.0;
              const dmRate = (u.demoralTimer || 0) > 0 ? 1.15 : 1.0;
              const rateMult = (u.buffTimer > 0 ? 0.68 : 1.0) * mRate * dmRate;
              u.fireCd = u.fireRate * rateMult;
              if (u.kind === "tank") u.recoil = 1.0;
              const bursts = u.burst || 1;
              for (let b = 0; b < bursts; b++) {
                const a = aim + (bursts > 1 ? (Math.random() - 0.5) * 0.24 : (Math.random() - 0.5) * 0.05);
                this.projectiles.push({
                  id: this._id(),
                  team: u.team,
                  ownerCmd: null,
                  x: u.x + Math.cos(aim) * (u.radius + 6),
                  y: u.y + Math.sin(aim) * (u.radius + 6),
                  vx: Math.cos(a) * (u.kind === "tank" ? 540 : 580),
                  vy: Math.sin(a) * (u.kind === "tank" ? 540 : 580),
                  dmg: u.dmg,
                  radius: u.kind === "tank" ? 6.5 : u.antiArmor ? 5.5 : 3.5,
                  life: (u.range + 70) / 540,
                  splash: u.splash || (u.antiArmor ? 26 : 0),
                  antiArmor: !!u.antiArmor,
                  color: u.kind === "tank" ? "#ff9f1c" : "#ffd24c"
                });
              }
            }
          }
          moveX = tgt.x;
          moveY = tgt.y;
        } else {
          const goal = this._getMarchGoal(u);
          moveX = goal.x;
          moveY = goal.y;
        }

        if (!wantStop && moveX !== 0) {
          let spd = u.speed;
          if (u.buffTimer > 0) spd *= 1.42;
          if (this.blitzTriggered) spd *= 1.2;
          if (u.slowTimer > 0) spd *= 0.65;

          const a = angleTo(u.x, u.y, moveX, moveY);
          u.angle = a;
          u.vx = Math.cos(a) * spd;
          u.vy = Math.sin(a) * spd;
          u.x = clamp(u.x + u.vx * dt, 50, this.worldW - 50);
          u.y = clamp(u.y + u.vy * dt, 50, this.worldH - 50);
          u.animTime += dt * (u.kind === "tank" ? 7 : 10);
        }

        for (let j = i - 1; j >= 0; j--) {
          const o = this.units[j];
          if (!o.alive || o.chuteTimer > 0) continue;
          const dx = u.x - o.x;
          const dy = u.y - o.y;
          const minD = u.radius + o.radius;
          const dSq = dx * dx + dy * dy;
          if (dSq > 0.01 && dSq < minD * minD) {
            const d = Math.sqrt(dSq);
            const push = (minD - d) * 0.35;
            u.x += (dx / d) * push;
            u.y += (dy / d) * push;
            if (o.kind !== "commander") { o.x -= (dx / d) * push; o.y -= (dy / d) * push; }
          }
        }

        if (u.kind === "tank") {
          for (const cr of this.crates) {
            if (cr.alive && dist(u.x, u.y, cr.x, cr.y) < u.radius + cr.radius) this._breakCrate(cr);
          }
        }
      }
    }

    _getMarchGoal(u) {
      let best = null;
      let bestD = Infinity;
      for (const sec of this.sectors) {
        if (sec.owner !== u.team) {
          const d = dist(u.x, u.y, sec.x, sec.y) - (sec.isCenter ? 160 : 0);
          if (d < bestD) { bestD = d; best = sec; }
        }
      }
      if (best) return best;
      const enemyTeam = u.team === "ally" ? "enemy" : "ally";
      const shield = this.shieldNodes.find(s => s.team === enemyTeam && s.alive);
      if (shield) return shield;
      return this.hqs[enemyTeam];
    }

    _updateProjectiles(dt) {
      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const p = this.projectiles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
        let hit = false;

        for (const cr of this.crates) {
          if (cr.alive && dist(p.x, p.y, cr.x, cr.y) < cr.radius + p.radius) {
            cr.hp -= p.dmg;
            hit = true;
            if (cr.hp <= 0) this._breakCrate(cr);
            break;
          }
        }

        if (!hit && this.barrels.length > 0) {
          for (const b of this.barrels) {
            if (b.alive && dist(p.x, p.y, b.x, b.y) < b.radius + p.radius) {
              b.hp -= p.dmg;
              hit = true;
              this._spawnPuff(p.x, p.y, 4, "#ff9f1c");
              if (b.hp <= 0) this._detonateBarrel(b, p.team);
              break;
            }
          }
        }

        if (!hit && this.convoys.length > 0) {
          for (const cv of this.convoys) {
            if (cv.alive && dist(p.x, p.y, cv.x, cv.y) < cv.radius + p.radius) {
              cv.hp -= p.dmg * (p.antiArmor ? 1.25 : 0.8);
              cv.hitFlash = 1;
              hit = true;
              this._spawnPuff(p.x, p.y, 4, "#ffd24c");
              if (cv.hp <= 0) this._destroyConvoy(cv, p.team, p.ownerCmd);
              break;
            }
          }
        }

        if (!hit) {
          for (const u of this.units) {
            if (!u.alive || u.team === p.team || u.chuteTimer > 0) continue;
            if (u.kind === "commander" && u.dashTimer > 0) continue;
            if (dist(p.x, p.y, u.x, u.y) < u.radius + p.radius) {
              hit = true;
              if (p.splash > 0) {
                this._dealAreaDamage(p.x, p.y, p.splash, p.dmg, p.team, p.antiArmor);
                this._spawnExplosion(p.x, p.y, p.splash * 0.75);
              } else {
                this._damageUnit(u, p.dmg, p.team, p.ownerCmd, !!p.antiArmor, !!p.isSniper);
                if (p.applySlow) u.slowTimer = Math.max(u.slowTimer, 1.8);
                this._spawnPuff(p.x, p.y, 3, "#ffd24c");
              }
              break;
            }
          }
        }

        if (!hit) {
          for (const pad of this.pads) {
            const st = pad.structure;
            if (!st || st.team === p.team) continue;
            if (dist(p.x, p.y, pad.x, pad.y) < pad.radius + p.radius) {
              hit = true;
              if (p.splash > 0) {
                this._dealAreaDamage(p.x, p.y, p.splash, p.dmg, p.team, p.antiArmor);
                this._spawnExplosion(p.x, p.y, p.splash * 0.75);
              } else {
                this._damageStructure(pad, p.dmg, p.team, p.antiArmor, p.ownerCmd);
                this._spawnPuff(p.x, p.y, 4, "#f2e8cf");
              }
              break;
            }
          }
        }

        if (!hit) {
          for (const sn of this.shieldNodes) {
            if (!sn.alive || sn.team === p.team) continue;
            if (dist(p.x, p.y, sn.x, sn.y) < sn.radius + p.radius) {
              hit = true;
              this._damageShieldNode(sn, p.dmg, p.team, p.antiArmor);
              this._spawnPuff(p.x, p.y, 5, "#60a5fa");
              break;
            }
          }
        }

        if (!hit) {
          const enemyHq = this.hqs[p.team === "ally" ? "enemy" : "ally"];
          if (dist(p.x, p.y, enemyHq.x, enemyHq.y) < enemyHq.radius + p.radius) {
            hit = true;
            this._damageHQ(enemyHq, p.dmg, p.team, p.antiArmor);
            this._spawnPuff(p.x, p.y, 5, "#ffd24c");
          }
        }

        if (hit || p.life <= 0 || p.x < 0 || p.x > this.worldW || p.y < 0 || p.y > this.worldH) {
          this.projectiles.splice(i, 1);
        }
      }
    }

    _dealAreaDamage(x, y, radius, dmg, attackerTeam, antiArmor) {
      for (const u of this.units) {
        if (!u.alive || u.team === attackerTeam || u.chuteTimer > 0) continue;
        if (u.kind === "commander" && u.dashTimer > 0) continue;
        const d = dist(x, y, u.x, u.y);
        if (d <= radius + u.radius) {
          this._damageUnit(u, dmg * (1 - (d / (radius + u.radius)) * 0.4), attackerTeam, null, !!antiArmor);
        }
      }
      for (const pad of this.pads) {
        const st = pad.structure;
        if (st && st.team !== attackerTeam && dist(x, y, pad.x, pad.y) <= radius + pad.radius) {
          this._damageStructure(pad, dmg, attackerTeam, antiArmor, null);
        }
      }
      for (const sn of this.shieldNodes) {
        if (sn.alive && sn.team !== attackerTeam && dist(x, y, sn.x, sn.y) <= radius + sn.radius) {
          this._damageShieldNode(sn, dmg, attackerTeam, antiArmor);
        }
      }
      const enemyHq = this.hqs[attackerTeam === "ally" ? "enemy" : "ally"];
      if (dist(x, y, enemyHq.x, enemyHq.y) <= radius + enemyHq.radius) {
        this._damageHQ(enemyHq, dmg, attackerTeam, antiArmor);
      }
    }

    isInBunkerCover(u) {
      if (!this.isTactical() || !u || u.kind === "tank") return 0;
      let best = 0;
      for (const pad of this.pads) {
        const st = pad.structure;
        if (st && st.built && st.type === "bunker" && st.team === u.team && dist(u.x, u.y, pad.x, pad.y) <= 215) {
          best = Math.max(best, st.level >= 3 ? 0.45 : 0.35);
        }
      }
      return best;
    }

    _damageUnit(u, dmg, attackerTeam, ownerCmd = null, antiArmor = false, isSniper = false) {
      let finalDmg = dmg;
      if (isSniper && u.kind === "tank") {
        // Rock-paper-scissors balance: Sniper Tower bullets bounce off heavy tank armor!
        finalDmg *= 0.25;
        if (Math.random() < 0.35) this._addPopText(u.x, u.y - 24, "🛡 REBOTE", "#cbd5e1");
      } else if (this.isTactical()) {
        if (u.kind === "tank") {
          if (antiArmor) finalDmg *= 1.15;
          else {
            finalDmg *= 0.55;
            if (Math.random() < 0.14) this._addPopText(u.x, u.y - 24, "🛡 BLINDADO", "#cbd5e1");
          }
        } else {
          const cover = this.isInBunkerCover(u);
          if (cover > 0) finalDmg *= (1 - cover);
        }
      }
      u.hp -= finalDmg;
      u.hitFlash = 1;
      this.combatHeat = Math.min(1, this.combatHeat + 0.07);
      if (ownerCmd) ownerCmd.ultCharge = Math.min(100, ownerCmd.ultCharge + 1.2);
      if (u.hp <= 0) {
        u.alive = false;
        const lootScale = clamp(ns.getEconomyMult(this.matchDuration) + 0.12, 0.45, 1.15);
        const dropMult = (((ownerCmd && ownerCmd.faction.stats.coinDropMult) || 1) + (u.faction.id === "winter" ? 0.25 : 0)) * lootScale;

        if (u.kind === "commander") {
          const wasHero = u.heroId;
          u.respawnTimer = 6.0;
          if (wasHero && ns.HEROES[wasHero]) {
            u.heroId = null;
            u.maxHp = u.faction.stats.cmdHp + ((u.up && u.up.a) || 0) * 75;
            u.speed = Math.round(u.faction.stats.cmdSpeed * (1 + 0.1 * ((u.up && u.up.b) || 0)));
            this._spawnExplosion(u.x, u.y, 64);
            this._spawnCoins(u.x, u.y, 8, 20);
            this._addPopText(u.x, u.y - 34, "¡HÉROE CAÍDO!", "#ffd24c");
            if (ownerCmd) {
              ownerCmd.bolts += 200;
              ownerCmd.kills = (ownerCmd.kills || 0) + 1;
              ownerCmd.ultCharge = Math.min(100, ownerCmd.ultCharge + 25);
            }
            this.onNews(`EXTRA|¡CAYÓ ${ns.HEROES[wasHero].name.toUpperCase()}!|${u.name} fue derribado. ${ownerCmd ? ownerCmd.name + " cobró +200 ⚙." : ""}`);
          } else {
            this._spawnExplosion(u.x, u.y, 46);
            this._spawnCoins(u.x, u.y, 5, Math.max(4, Math.round(12 * dropMult)));
            this._addPopText(u.x, u.y - 30, "¡K.O.!", "#ffd24c");
            if (ownerCmd) {
              ownerCmd.kills = (ownerCmd.kills || 0) + 1;
              ownerCmd.ultCharge = Math.min(100, ownerCmd.ultCharge + 16);
            }
            if (attackerTeam === this.getLocalTeam()) this.stats.kills++;
            if (u.playerId === this.localPlayerId) {
              ns.Audio.playExplosion(true);
              this.shake = 10;
            } else {
              this.onNews(`¡${u.name} cayó fuera de combate!`);
            }
          }
        } else {
          const isTank = u.kind === "tank";
          this._spawnExplosion(u.x, u.y, isTank ? 42 : 18);
          this._spawnCoins(u.x, u.y, isTank ? 4 : 2, Math.max(3, Math.round((isTank ? 12 : 7) * dropMult)));
          if (ownerCmd) {
            ownerCmd.kills = (ownerCmd.kills || 0) + 1;
            ownerCmd.ultCharge = Math.min(100, ownerCmd.ultCharge + (isTank ? 10 : 3));
          }
          if (attackerTeam === this.getLocalTeam()) this.stats.kills++;
        }
      }
    }

    _damageStructure(pad, dmg, attackerTeam, antiArmor, ownerCmd = null) {
      const st = pad.structure;
      if (!st) return;
      let mult = 1 - pad.sector.armorBonus;
      if (st.level >= 2 && !antiArmor) mult *= 0.65;
      st.hp -= dmg * mult;
      st.hitFlash = 1;
      if (st.hp <= 0) {
        const wasGen = st.type === "generator";
        const victimTeam = st.team;
        pad.structure = null;
        this._spawnExplosion(pad.x, pad.y, 52);
        const lootScale = clamp(ns.getEconomyMult(this.matchDuration) + 0.12, 0.45, 1.15);
        this._spawnCoins(pad.x, pad.y, wasGen ? 5 : 3, Math.max(5, Math.round(14 * lootScale)));
        const lc = this.getLocalCommander();
        if (lc && dist(pad.x, pad.y, lc.x, lc.y) < 750) {
          ns.Audio.playExplosion(true);
          this.shake = Math.max(this.shake, 7);
        }
        if (wasGen) {
          if (ownerCmd) {
            ownerCmd.bolts += Math.max(35, Math.round(90 * ns.getEconomyMult(this.matchDuration)));
            ownerCmd.ultCharge = Math.min(100, ownerCmd.ultCharge + 14);
          }
          if (victimTeam === this.getLocalTeam()) {
            this.dangerTimer = Math.max(this.dangerTimer, 7.5);
          }
          this._addPopText(pad.x, pad.y - 34, "¡GENERADOR APAGADO!", "#ffd24c");
          this.onNews(`¡Generador destruido en ${pad.sector.name}! Defensas sin energía.`);
        }
      }
    }

    _damageShieldNode(sn, dmg, attackerTeam, antiArmor) {
      let mult = antiArmor ? 1.15 : 0.85;
      if (this.isTactical() && this.phase < 2 && !antiArmor) mult *= 0.65;
      sn.hp -= dmg * mult;
      sn.hitFlash = 1;
      if (sn.hp <= 0) {
        sn.alive = false;
        this._spawnExplosion(sn.x, sn.y, 58);
        const lootScale = clamp(ns.getEconomyMult(this.matchDuration) + 0.12, 0.45, 1.15);
        this._spawnCoins(sn.x, sn.y, 6, Math.max(6, Math.round(16 * lootScale)));
        ns.Audio.playExplosion(true);
        this.shake = 12;
        const stillUp = this.hasActiveShield(sn.team);
        if (stillUp) {
          this.onNews(`¡Cayó un Escudo del HQ de ${ns.TEAMS[sn.team].name}!`);
        } else {
          this.onNews(`EXTRA|¡ESCUDO DEL HQ ${ns.TEAMS[sn.team].name.toUpperCase()} CAÍDO!|El Cuartel General queda expuesto al ataque directo.`);
        }
      }
    }

    _damageHQ(hq, dmg, attackerTeam, antiArmor) {
      const shielded = this.hasActiveShield(hq.team);
      const mult = shielded ? (antiArmor ? 0.55 : 0.28) : 1.0;
      const prevRatio = hq.hp / hq.maxHp;
      hq.hp = Math.max(0, hq.hp - dmg * mult);
      const newRatio = hq.hp / hq.maxHp;
      hq.hitFlash = 1;
      this.combatHeat = Math.min(1, this.combatHeat + 0.14);
      if (hq.team === this.getLocalTeam()) this.dangerTimer = Math.max(this.dangerTimer, 6.0);
      if (prevRatio > 0.50 && newRatio <= 0.50 && newRatio > 0) {
        this.onNews(`EXTRA|¡ALERTA! ¡HQ ${ns.TEAMS[hq.team].name.toUpperCase()} AL 50%!|Las defensas tiemblan bajo fuego pesado.`);
      } else if (prevRatio > 0.25 && newRatio <= 0.25 && newRatio > 0) {
        this.onNews(`EXTRA|¡EMERGENCIA! ¡HQ ${ns.TEAMS[hq.team].name.toUpperCase()} CRÍTICO!|¡A un paso de la demolición total!`);
      }
      if (hq.hp <= 0 && !this.gameOver) {
        this._spawnExplosion(hq.x, hq.y, 110);
        ns.Audio.playExplosion(true);
        this.shake = 18;
        this._finishMatch(attackerTeam, `¡${ns.TEAMS[attackerTeam].name} demolió el Cuartel General de ${ns.TEAMS[hq.team].name}!`);
      }
    }

    _breakCrate(cr) {
      cr.alive = false;
      this._spawnPuff(cr.x, cr.y, 8, "#d5c59e");
      const lootScale = clamp(ns.getEconomyMult(this.matchDuration) + 0.12, 0.45, 1.15);
      this._spawnCoins(cr.x, cr.y, 3, Math.max(4, Math.round(10 * lootScale)));
    }

    _spawnCoins(x, y, count, valueEach) {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 70 + Math.random() * 110;
        this.coins.push({
          x, y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          value: valueEach,
          life: 16,
          spin: Math.random() * Math.PI * 2
        });
      }
    }

    _updateCoins(dt) {
      for (let i = this.coins.length - 1; i >= 0; i--) {
        const c = this.coins[i];
        c.life -= dt;
        c.spin += dt * 9;
        c.vx *= Math.pow(0.06, dt);
        c.vy *= Math.pow(0.06, dt);
        c.x += c.vx * dt;
        c.y += c.vy * dt;

        let collected = false;
        for (const cmd of this.commanders) {
          if (!cmd.alive) continue;
          const d = dist(c.x, c.y, cmd.x, cmd.y);
          if (d < 150) {
            const a = angleTo(c.x, c.y, cmd.x, cmd.y);
            c.x += Math.cos(a) * 440 * dt;
            c.y += Math.sin(a) * 440 * dt;
          }
          if (d < 28) {
            cmd.bolts += c.value;
            if (cmd.playerId === this.localPlayerId) {
              this.stats.boltsCollected += c.value;
              this.coinCombo++;
              this.coinComboTimer = 0.8;
              ns.Audio.playCoin(this.coinCombo);
            }
            collected = true;
            break;
          }
        }
        if (collected || c.life <= 0) this.coins.splice(i, 1);
      }
    }

    _spawnPuff(x, y, count, color) {
      if (this.particles.length > 75) return;
      const n = Math.min(count, 10);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 30 + Math.random() * 90;
        this.particles.push({ kind: "puff", x, y, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, r: 6 + Math.random() * 11, life: 0.35 + Math.random() * 0.35, maxLife: 0.7, color });
      }
    }

    _spawnExplosion(x, y, radius) {
      this._spawnPuff(x, y, Math.min(10, Math.round(radius / 5)), "#f5e7c4");
      this._spawnPuff(x, y, Math.min(6, Math.round(radius / 8)), "#ff9f1c");
      this._spawnRing(x, y, "#171512", radius);
      if (radius >= 45 && this.popTexts.length < 14) {
        const words = ["¡BOOM!", "¡POW!", "¡ZAP!", "¡KRASH!"];
        this._addPopText(x, y - 16, words[Math.floor(Math.random() * words.length)], "#ffd24c");
      }
    }

    _spawnRing(x, y, color, maxR) {
      if (this.particles.length > 85) return;
      this.particles.push({ kind: "ring", x, y, r: 8, maxR, life: 0.42, maxLife: 0.42, color });
    }

    _addPopText(x, y, text, color) {
      if (this.popTexts.length > 16) this.popTexts.shift();
      this.popTexts.push({ x, y, text, color, life: 1.15, maxLife: 1.15 });
    }

    _updateVFX(dt) {
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life -= dt;
        if (p.kind === "puff") {
          p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.94; p.vy *= 0.94; p.r += dt * 8;
        } else if (p.kind === "ring") {
          p.r = 8 + (p.maxR - 8) * (1 - p.life / p.maxLife);
        }
        if (p.life <= 0) this.particles.splice(i, 1);
      }
      for (let i = this.popTexts.length - 1; i >= 0; i--) {
        const t = this.popTexts[i];
        t.life -= dt;
        t.y -= 32 * dt;
        if (t.life <= 0) this.popTexts.splice(i, 1);
      }
      for (let i = this.pings.length - 1; i >= 0; i--) {
        this.pings[i].life -= dt;
        if (this.pings[i].life <= 0) this.pings.splice(i, 1);
      }
    }

    _checkWinConditions() {
      const domHold = this.getDominationHoldSec();
      if (this.dominationTeam && this.dominationTimer >= domHold) {
        const w = this.dominationTeam;
        this._finishMatch(w, `¡${ns.TEAMS[w].name} dominó el mapa durante ${domHold} segundos!`);
        return;
      }
      if (this.time >= (this.matchDuration || ns.WORLD.matchDuration) + ns.WORLD.blitzDuration) {
        const allyRatio = this.hqs.ally.hp / this.hqs.ally.maxHp;
        const enemyRatio = this.hqs.enemy.hp / this.hqs.enemy.maxHp;
        let w = "ally";
        if (Math.abs(allyRatio - enemyRatio) > 0.01) w = allyRatio >= enemyRatio ? "ally" : "enemy";
        else {
          const allySec = this.sectors.filter(s => s.owner === "ally").length;
          const enemySec = this.sectors.filter(s => s.owner === "enemy").length;
          w = allySec >= enemySec ? "ally" : "enemy";
        }
        this._finishMatch(w, `¡Tiempo agotado! ${ns.TEAMS[w].name} gana por ventaja en su Cuartel General.`);
      }
    }

    _finishMatch(winner, reason) {
      if (this.gameOver) return;
      this.gameOver = true;
      this.winner = winner;
      this.winReason = reason;
      ns.Audio.setMode("silent");
      ns.Audio.playCapture();
      this.onEnd({ winner, reason, duration: this.time, stats: this.stats, scoreboard: this.getScoreboard() });
    }

    // =========================================================================
    //  COMPACT LAN MULTIPLAYER SNAPSHOT SYNC (Host -> Phones ~18Hz)
    // =========================================================================
    getSnapshot() {
      return {
        t: Math.round(this.time * 10) / 10,
        ph: this.phase,
        bz: this.blitzTriggered ? 1 : 0,
        dt: this.dominationTeam,
        dtm: Math.round(this.dominationTimer),
        inc: this.incomeRate,
        hqs: [Math.round(this.hqs.ally.hp), Math.round(this.hqs.enemy.hp)],
        sh: this.shieldNodes.map(s => [s.alive ? 1 : 0, Math.round(s.hp)]),
        sec: this.sectors.map(s => [s.owner, s.captureTeam, Math.round(s.captureProgress * 100), s.powered ? 1 : 0]),
        pads: this.pads.map(p => p.structure ? [
          p.structure.type, p.structure.team, p.structure.factionId, p.structure.level,
          Math.round(p.structure.hp), p.structure.maxHp, p.structure.built ? 1 : 0,
          Math.round(p.structure.buildTimer * 10) / 10, p.structure.buildTotal,
          Math.round(p.structure.turretAngle * 100) / 100
        ] : null),
        cmds: this.commanders.map(c => ({
          pid: c.playerId, n: c.name, tm: c.team, f: c.factionId, b: c.isBot ? 1 : 0,
          x: Math.round(c.x), y: Math.round(c.y), a: Math.round(c.angle * 100) / 100,
          hp: Math.round(c.hp), mhp: c.maxHp, al: c.alive ? 1 : 0, rt: Math.round(c.respawnTimer * 10) / 10,
          bt: Math.floor(c.bolts), uc: Math.round(c.ultCharge),
          dc: Math.round(c.dashCd * 10) / 10, rc: Math.round(c.rallyCd * 10) / 10, rfc: Math.round(c.reinforceCd * 10) / 10,
          bf: c.buffTimer > 0 ? 1 : 0
        })),
        u: this.units.filter(u => u.alive && u.kind !== "commander").map(u => [
          u.kind === "tank" ? 1 : 0, u.team === "ally" ? 0 : 1, u.factionId,
          Math.round(u.x), Math.round(u.y), Math.round(u.angle * 100) / 100,
          Math.round((u.turretAngle || u.angle) * 100) / 100,
          Math.round(u.hp), u.maxHp, u.radius, u.tankType || u.role || "rifle",
          u.chuteTimer > 0 ? Math.round(u.chuteTimer * 10) / 10 : 0,
          u.buffTimer > 0 ? 1 : 0, u.rallyTimer > 0 ? 1 : 0
        ]),
        pr: this.projectiles.slice(0, 70).map(p => [Math.round(p.x), Math.round(p.y), Math.round(p.vx), Math.round(p.vy), p.radius, p.color]),
        co: this.coins.slice(0, 45).map(c => [Math.round(c.x), Math.round(c.y)]),
        cr: this.crates.map(c => c.alive ? 1 : 0),
        sd: this.supplyDrops.map(d => [Math.round(d.x), Math.round(d.y), Math.round(d.altitude), d.landed ? 1 : 0]),
        sm: this.smokeZones.map(z => [Math.round(z.x), Math.round(z.y), z.radius, Math.round(z.timer * 10) / 10]),
        mo: this.mortarStrikes.map(m => [Math.round(m.x), Math.round(m.y), m.radius, Math.round(m.delay * 10) / 10, m.maxDelay])
      };
    }

    applySnapshot(s) {
      if (!s) return;
      this.time = s.t;
      this.phase = s.ph;
      this.blitzTriggered = !!s.bz;
      if (s.gm) this.gameMode = s.gm;
      this.dominationTeam = s.dt;
      this.dominationTimer = s.dtm;
      this.incomeRate = s.inc;
      this.hqs.ally.hp = s.hqs[0];
      this.hqs.enemy.hp = s.hqs[1];

      if (Array.isArray(s.sh)) {
        s.sh.forEach((arr, i) => {
          if (this.shieldNodes[i]) {
            this.shieldNodes[i].alive = !!arr[0];
            this.shieldNodes[i].hp = arr[1];
          }
        });
      }

      if (Array.isArray(s.sec)) {
        s.sec.forEach((arr, i) => {
          if (this.sectors[i]) {
            this.sectors[i].owner = arr[0];
            this.sectors[i].captureTeam = arr[1];
            this.sectors[i].captureProgress = arr[2] / 100;
            this.sectors[i].powered = !!arr[3];
          }
        });
      }

      if (Array.isArray(s.pads)) {
        s.pads.forEach((arr, i) => {
          const pad = this.pads[i];
          if (!pad) return;
          if (!arr) { pad.structure = null; return; }
          const fac = ns.FACTIONS[arr[2]] || ns.FACTIONS.star;
          pad.structure = {
            type: arr[0], team: arr[1], factionId: arr[2], faction: fac, level: arr[3],
            hp: arr[4], maxHp: arr[5], built: !!arr[6], buildTimer: arr[7], buildTotal: arr[8],
            turretAngle: arr[9], aiming: arr[10] ? 1 : 0, powered: pad.isGen ? true : pad.sector.powered,
            animPhase: this.time * 6, hitFlash: 0, recoil: 0
          };
        });
      }

      // Sync commanders (compact array format!) with smooth interpolation targets
      const syncedCmds = [];
      for (const raw of s.cmds) {
        const pid = Array.isArray(raw) ? raw[0] : raw.pid;
        const name = Array.isArray(raw) ? raw[1] : raw.n;
        const team = Array.isArray(raw) ? (raw[2] === 0 ? "ally" : "enemy") : raw.tm;
        const facId = Array.isArray(raw) ? raw[3] : raw.f;
        const isBot = Array.isArray(raw) ? !!raw[4] : !!raw.b;
        const cx = Array.isArray(raw) ? raw[5] : raw.x;
        const cy = Array.isArray(raw) ? raw[6] : raw.y;
        const ang = Array.isArray(raw) ? raw[7] : raw.a;
        const hp = Array.isArray(raw) ? raw[8] : raw.hp;
        const mhp = Array.isArray(raw) ? raw[9] : raw.mhp;
        const al = Array.isArray(raw) ? !!raw[10] : !!raw.al;
        const rt = Array.isArray(raw) ? raw[11] : raw.rt;
        const bt = Array.isArray(raw) ? raw[12] : raw.bt;
        const uc = Array.isArray(raw) ? raw[13] : raw.uc;
        const dc = Array.isArray(raw) ? raw[14] : raw.dc;
        const rc = Array.isArray(raw) ? raw[15] : raw.rc;
        const rfc = Array.isArray(raw) ? raw[16] : raw.rfc;
        const bf = Array.isArray(raw) ? !!raw[17] : !!raw.bf;

        let existing = this.commandersById[pid];
        if (!existing) {
          existing = this._createCommander(pid, name, team, ns.FACTIONS[facId] || ns.FACTIONS.star, cx, cy, isBot, "mid");
          existing.tx = cx;
          existing.ty = cy;
          this.commandersById[pid] = existing;
        } else {
          if (Math.hypot(cx - existing.x, cy - existing.y) > 220 || (!existing.alive && al)) {
            existing.x = cx;
            existing.y = cy;
          }
          existing.tx = cx;
          existing.ty = cy;
        }
        existing.name = name;
        existing.isBot = isBot;
        if (pid !== this.localPlayerId) existing.angle = ang;
        existing.hp = hp;
        existing.maxHp = mhp;
        existing.alive = al;
        existing.respawnTimer = rt;
        existing.bolts = bt;
        existing.ultCharge = uc;
        existing.dashCd = dc;
        existing.rallyCd = rc;
        existing.reinforceCd = rfc;
        existing.buffTimer = bf ? 1 : 0;
        if (Array.isArray(raw) && Array.isArray(raw[18])) {
          existing.up = { w: raw[18][0], a: raw[18][1], b: raw[18][2] };
          existing.speed = Math.round(existing.faction.stats.cmdSpeed * (1 + 0.1 * existing.up.b));
        }
        if (Array.isArray(raw) && Array.isArray(raw[19])) {
          existing.callCds = { medics: raw[19][0], bomber: raw[19][1], tank: raw[19][2], donate: raw[19][3] };
        }
        if (Array.isArray(raw) && raw.length > 20) {
          existing.heroId = raw[20] || null;
          if (existing.heroId && ns.HEROES[existing.heroId]) {
            existing.speed = ns.HEROES[existing.heroId].speed;
          }
        }
        syncedCmds.push(existing);
      }
      this.commanders = syncedCmds;

      // Sync non-commander units BY ID for silky 60 FPS interpolation & low GC!
      const seenIds = new Set();
      const otherUnits = [];
      for (const u of s.u) {
        const uid = u[0];
        seenIds.add(uid);
        let obj = this.remoteUnitsById.get(uid);
        if (!obj) {
          obj = {
            id: uid,
            kind: u[1] ? "tank" : "infantry",
            team: u[2] === 0 ? "ally" : "enemy",
            factionId: u[3],
            faction: ns.FACTIONS[u[3]] || ns.FACTIONS.star,
            x: u[4], y: u[5], tx: u[4], ty: u[5],
            angle: u[6], turretAngle: u[7],
            hp: u[8], maxHp: u[9], radius: u[10],
            tankType: u[1] ? u[11] : null,
            role: u[1] ? null : u[11],
            chuteTimer: u[12],
            buffTimer: u[13] ? 1 : 0,
            rallyTimer: u[14] ? 1 : 0,
            alive: true, animTime: Math.random() * 10, hitFlash: 0, recoil: 0,
            healAura: u[11] === "churchill" ? 135 : 0
          };
          this.remoteUnitsById.set(uid, obj);
        } else {
          obj.tx = u[4];
          obj.ty = u[5];
          obj.angle = u[6];
          obj.turretAngle = u[7];
          obj.hp = u[8];
          obj.chuteTimer = u[12];
          obj.buffTimer = u[13] ? 1 : 0;
          obj.rallyTimer = u[14] ? 1 : 0;
        }
        otherUnits.push(obj);
      }
      for (const id of this.remoteUnitsById.keys()) {
        if (!seenIds.has(id)) this.remoteUnitsById.delete(id);
      }
      this.units = [...this.commanders, ...otherUnits];

      this.projectiles = [
        ...s.pr.map(p => ({ x: p[0], y: p[1], vx: p[2], vy: p[3], radius: p[4], color: p[5] })),
        ...this.localTracers
      ];
      this.coins = s.co.map((c, i) => ({ x: c[0], y: c[1], spin: this.time * 8 + i }));
      if (Array.isArray(s.cr)) {
        s.cr.forEach((al, i) => { if (this.crates[i]) this.crates[i].alive = !!al; });
      }
      this.supplyDrops = s.sd.map(d => ({ x: d[0], y: d[1], altitude: d[2], landed: !!d[3], pulse: this.time * 4 }));
      this.smokeZones = s.sm.map(z => ({ x: z[0], y: z[1], radius: z[2], timer: z[3] }));
      this.mortarStrikes = s.mo.map(m => ({ x: m[0], y: m[1], radius: m[2], delay: m[3], maxDelay: m[4] }));
      this.bombers = Array.isArray(s.bm) ? s.bm.map(b => ({ x: b[0], y: b[1], angle: b[2], team: b[3] === 0 ? "ally" : "enemy" })) : [];
      this.pings = Array.isArray(s.pg) ? s.pg.map(p => ({ x: p[0], y: p[1], team: p[2] === 0 ? "ally" : "enemy", kind: p[3], life: p[4] })) : [];
      this.barrels = Array.isArray(s.br) ? s.br.map(b => ({ id: b[0], x: b[1], y: b[2], hp: b[3], maxHp: 45, radius: 15, alive: true })) : [];
      this.convoys = Array.isArray(s.cv) ? s.cv.map(c => ({ id: c[0], x: c[1], y: c[2], hp: c[3], maxHp: c[4], angle: c[5], radius: 26, alive: true, hitFlash: 0 })) : [];

      // Play server-triggered VFX & SFX cleanly on every client!
      if (Array.isArray(s.ev) && s.ev.length > 0) {
        const lc = this.getLocalCommander();
        for (const ev of s.ev) {
          const near = !lc || dist(lc.x, lc.y, ev.x, ev.y) < 820;
          if (ev.k === "boom") {
            this._spawnExplosion(ev.x, ev.y, ev.r || 42);
            if (ev.t) this._addPopText(ev.x, ev.y - 26, ev.t, "#ffd24c");
            if (near) {
              ns.Audio.playExplosion((ev.r || 40) >= 50);
              this.shake = Math.max(this.shake, (ev.r || 40) >= 55 ? 8 : 4);
            }
          } else if (ev.k === "cap") {
            this._spawnRing(ev.x, ev.y, this.getTeamColor(ev.tm || "ally"), 95);
            if (ev.t) this._addPopText(ev.x, ev.y - 34, ev.t, "#ffd24c");
            if (near) ns.Audio.playCapture();
          } else if (ev.k === "build") {
            this._spawnPuff(ev.x, ev.y, 10, "#ffd24c");
            if (ev.t) this._addPopText(ev.x, ev.y - 26, ev.t, "#ffd24c");
            if (near) ns.Audio.playBuild();
          } else if (ev.k === "pop" && ev.t) {
            this._addPopText(ev.x, ev.y - 28, ev.t, "#ffd24c");
          } else if (ev.k === "ring") {
            this._spawnRing(ev.x, ev.y, this.getTeamColor(ev.tm || "ally"), 56);
          } else if (ev.k === "puff") {
            this._spawnPuff(ev.x, ev.y, 8, "#f2e8cf");
          } else if (ev.k === "siren") {
            ns.Audio.playSiren();
            this.shake = 10;
          } else if (ev.k === "prop") {
            this._spawnRing(ev.x, ev.y, "#ffd24c", 95 + (ev.lv || 1) * 35);
            if (ev.t) this._addPopText(ev.x, ev.y - 42, ev.t, "#ffd24c");
            if (near) ns.Audio.playPropagandaSpeech(ev.lv || 1);
          } else if (ev.k === "sniper") {
            if (near) ns.Audio.playSniperCrack();
          }
        }
      }
    }
  }

  ns.GameEngine = GameEngine;
})(window.InkIron);
