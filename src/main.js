(function (ns) {
  const $ = (id) => document.getElementById(id);

  const canvas = $("game-canvas");
  const minimap = $("minimap-canvas");
  const renderer = new ns.InkRenderer(canvas, minimap);

  let engine = null;
  let paused = false;
  let radialPad = null;
  let shopOpen = false;
  let activeShopTab = "upgrades";
  let shopOpenedAt = 0;
  let newsTimer = 0;
  let extraTimer = 0;
  let audioSyncTimer = 0;
  let netSyncTimer = 0;
  let hudThrottleTimer = 0;
  let fpsFrames = 0;
  let fpsTimer = 0;
  let currentFps = 60;
  let menuAudioUnlocked = false;
  let howtoStep = 0;
  const HOWTO_TOTAL = 4;

  // "solo" (offline local simulation) | "online" (authoritative Python server!)
  let matchMode = "solo";
  let selectedAllyFaction = "star";
  let selectedMap = "grandfront";
  let isTouchMode = (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) || window.innerWidth <= 860;
  let deferredInstallPrompt = null;

  const input = {
    keys: {},
    mouseX: window.innerWidth / 2,
    mouseY: window.innerHeight / 2,
    worldMouseX: 400,
    worldMouseY: 660,
    mouseDown: false,
    radialOpen: false,
    joyActive: false,
    joyId: null,
    joyX: 0,
    joyY: 0,
    touchFiring: false
  };

  // --- PWA INSTALL & SERVICE WORKER ---
  function initPWA() {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      $("btn-install-app").classList.remove("hidden");
    });
    $("btn-install-app").addEventListener("click", async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      try { await deferredInstallPrompt.userChoice; } catch (_) {}
      deferredInstallPrompt = null;
      $("btn-install-app").classList.add("hidden");
    });

    // Show clean 1-line tip on iPhone Safari when not yet added to Home Screen
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isStandalone = window.navigator.standalone || window.matchMedia("(display-mode: standalone)").matches || window.matchMedia("(display-mode: fullscreen)").matches;
    if (isIOS && !isStandalone) {
      $("ios-install-tip").classList.remove("hidden");
    }
  }

  function applyTouchModeUI() {
    document.body.classList.toggle("touch-mode", isTouchMode);
    if (engine && !engine.gameOver) {
      $("touch-controls").classList.toggle("hidden", !isTouchMode);
    }
    $("btn-touch-toggle").style.background = isTouchMode ? "var(--gold)" : "";
  }

  // --- MENU INITIALIZATION ---
  function initMenuUI() {
    const factionList = $("faction-list");
    const mapList = $("map-list");
    const famFacSelect = $("select-family-faction");
    const famMapSelect = $("select-family-map");

    factionList.innerHTML = "";
    famFacSelect.innerHTML = "";
    Object.values(ns.FACTIONS).forEach((fac) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "faction-card" + (fac.id === selectedAllyFaction ? " selected" : "");
      card.dataset.id = fac.id;
      card.innerHTML = `
        <div class="fc-top">
          <span class="fc-swatch" style="background:${fac.color}"></span>
          <span class="fc-name">${fac.name}</span>
          ${fac.roleTag ? `<span class="fc-role">${fac.roleTag}</span>` : ""}
        </div>
        <div class="fc-cmd">${fac.commanderName} · ${fac.weaponName}</div>
        <p class="fc-perk">${fac.perkText}</p>
      `;
      card.addEventListener("click", () => {
        selectedAllyFaction = fac.id;
        famFacSelect.value = fac.id;
        factionList.querySelectorAll(".faction-card").forEach(c => c.classList.toggle("selected", c.dataset.id === fac.id));
      });
      factionList.appendChild(card);

      const opt = document.createElement("option");
      opt.value = fac.id;
      opt.textContent = `${fac.name} (${fac.commanderName})`;
      if (fac.id === selectedAllyFaction) opt.selected = true;
      famFacSelect.appendChild(opt);
    });

    mapList.innerHTML = "";
    famMapSelect.innerHTML = "";
    Object.values(ns.MAPS).forEach((m) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "map-card" + (m.id === selectedMap ? " selected" : "");
      card.dataset.id = m.id;
      card.innerHTML = `
        <div>
          <div class="map-title">${m.name}</div>
          <div class="map-desc">${m.desc}</div>
        </div>
        <span>🗺</span>
      `;
      card.addEventListener("click", () => {
        selectedMap = m.id;
        famMapSelect.value = m.id;
        mapList.querySelectorAll(".map-card").forEach(c => c.classList.toggle("selected", c.dataset.id === m.id));
      });
      mapList.appendChild(card);

      const opt = document.createElement("option");
      opt.value = m.id;
      opt.textContent = m.name;
      if (m.id === selectedMap) opt.selected = true;
      famMapSelect.appendChild(opt);
    });

    const savedName = localStorage.getItem("inkiron_name") || "";
    $("input-entry-name").value = savedName;
    $("input-player-name").value = savedName;

    // Deep-link support: ?sala=ABCD opens Family tab and auto-fills/joins!
    const params = new URLSearchParams(window.location.search);
    const sala = (params.get("sala") || "").trim().toUpperCase();
    if (sala.length >= 3) {
      $("input-room-code").value = sala;
      switchMenuTab("family");
      if (savedName) {
        ns.Net.joinRoom(sala, savedName, selectedAllyFaction);
      }
    }
  }

  function switchMenuTab(tab) {
    const isFam = tab === "family";
    $("tab-family").classList.toggle("active", isFam);
    $("tab-solo").classList.toggle("active", !isFam);
    $("panel-family").classList.toggle("hidden", !isFam);
    $("panel-solo").classList.toggle("hidden", isFam);
  }

  // --- AUDIO BUTTONS ---
  function syncAudioButtons() {
    const m = ns.Audio.muted;
    const mm = ns.Audio.musicMuted;
    $("btn-mute").textContent = m ? "🔇" : "🔊";
    $("btn-music").textContent = (m || mm) ? "🔇🎧" : "🎧";
    const radio = $("btn-menu-radio");
    if (radio) {
      if (!menuAudioUnlocked) {
        radio.textContent = "📻 RADIO BOOTCAMP: CLIC PARA OÍR";
        radio.classList.remove("off");
      } else if (m || mm) {
        radio.textContent = "📻 RADIO BOOTCAMP: OFF";
        radio.classList.add("off");
      } else {
        radio.textContent = "📻 RADIO BOOTCAMP: ON ♪";
        radio.classList.remove("off");
      }
    }
  }

  function unlockMenuMusic() {
    if (menuAudioUnlocked) return;
    menuAudioUnlocked = true;
    ns.Audio.ensureContext();
    if (!engine) ns.Audio.setMode("menu");
    syncAudioButtons();
  }

  function showNews(text) {
    if (!text) return;
    if (text.startsWith("EXTRA|")) {
      const parts = text.split("|");
      const title = parts[1] || "¡EDICIÓN EXTRAORDINARIA!";
      const sub = parts[2] || "Última hora desde el frente.";
      const box = $("ui-extra-paper");
      $("ui-extra-headline").textContent = title;
      $("ui-extra-sub").textContent = sub;
      box.classList.remove("hidden");
      box.style.animation = "none";
      void box.offsetWidth;
      box.style.animation = "";
      extraTimer = 5.4;
      ns.Audio.playExtraNewsreel(title, engine ? engine.getLocalTeam() : "ally");
      return;
    }
    const banner = $("ui-newsreel");
    $("ui-newsreel-text").textContent = text;
    banner.classList.remove("hidden");
    newsTimer = 4.2;
  }

  // --- START SOLO OR ONLINE AUTHORITATIVE MATCH ---
  function startSoloMatch() {
    matchMode = "solo";
    const teamSize = Number($("select-team-size").value) || 4;
    const diff = $("select-difficulty").value;
    const gMode = $("select-solo-mode") ? $("select-solo-mode").value : "blitz";
    const dur = Number($("select-duration").value) || 600;
    const myName = ($("input-entry-name").value || "").trim() || "Tú";

    launchEngine({
      mapId: selectedMap,
      difficulty: diff,
      gameMode: gMode,
      teamSize,
      matchDuration: dur,
      localPlayerId: "local",
      isClientReplica: false,
      players: [{ id: "local", name: myName, team: "ally", factionId: selectedAllyFaction, isBot: false }]
    });
  }

  function launchEngine(cfg) {
    menuAudioUnlocked = true;
    const mapDef = ns.MAPS[cfg.mapId] || ns.MAPS.grandfront;
    ns.Audio.ensureContext();
    ns.Audio.setMode("battle", mapDef.audioTheme || cfg.mapId);
    ns.Audio.setSituation("skirmish", 0);
    syncAudioButtons();

    paused = false;
    closeRadial();
    $("menu-screen").classList.add("hidden");
    $("pause-screen").classList.add("hidden");
    $("end-screen").classList.add("hidden");
    $("howto-screen").classList.add("hidden");
    $("hud-top").classList.remove("hidden");
    $("hud-bottom").classList.remove("hidden");

    engine = new ns.GameEngine({
      ...cfg,
      onNews: (txt) => showNews(txt),
      onEnd: (res) => showEndScreen(res)
    });

    applyTouchModeUI();

    const lc = engine.getLocalCommander();
    if (lc) {
      $("ui-cmd-badge").style.background = engine.getTeamColor(lc.team);
      $("ui-cmd-name").textContent = lc.name;
      $("ui-cmd-faction").textContent = `${lc.faction.name} · ${lc.faction.weaponName}`;
      $("ui-ult-name").textContent = lc.faction.ultName;
    }

    $("ui-ally-hq").style.background = ns.TEAMS.ally.color;
    $("ui-enemy-hq").style.background = ns.TEAMS.enemy.color;

    const bar = $("ui-sector-bar");
    bar.innerHTML = "";
    engine.sectors.forEach((s) => {
      const pip = document.createElement("div");
      pip.className = "sector-pip" + (s.isCenter ? " center" : "");
      pip.title = s.name;
      bar.appendChild(pip);
    });
  }

  function showEndScreen(res) {
    closeRadial();
    $("touch-controls").classList.add("hidden");
    $("end-screen").classList.remove("hidden");
    ns.Audio.playCameraFlash();

    const mins = Math.floor((res.duration || 0) / 60);
    const secs = Math.floor((res.duration || 0) % 60);
    const durStr = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    const mapTitle = (engine && engine.mapDef && engine.mapDef.name ? engine.mapDef.name.split("(")[0].trim() : "EL FRENTE").toUpperCase();
    const mapMeta = $("end-map-meta");
    if (mapMeta) mapMeta.innerHTML = `${mapTitle} · <b id="end-duration">${durStr}</b> · 2 BONOS ⚙`;
    else if ($("end-duration")) $("end-duration").textContent = durStr;

    const myTeam = engine ? engine.getLocalTeam() : "ally";
    const iWon = res.winner === myTeam;
    const board = res.scoreboard || (engine && engine.getScoreboard ? engine.getScoreboard() : []);
    const winners = Array.isArray(board) ? board.filter(r => r.team === res.winner) : [];
    const losers = Array.isArray(board) ? board.filter(r => r.team !== res.winner) : [];
    // Human winners ALWAYS take newspaper front-page priority over AI bots (and surviving human Hero gets legendary cover!)
    const winningHumans = winners.filter(r => !r.isBot);
    const winningHeroHuman = winningHumans.find(r => !!r.heroId);

    const mvp = winningHeroHuman || winningHumans[0] || winners[0] || board[0] || {
      name: (engine && engine.getLocalCommander() ? engine.getLocalCommander().name : "COMANDANTE"),
      team: res.winner || "ally",
      faction: (engine && engine.getLocalCommander() ? engine.getLocalCommander().factionId : "star"),
      kills: (res.stats && res.stats.kills) || 0,
      structs: (res.stats && res.stats.structuresBuilt) || 0,
      captures: (res.stats && res.stats.sectorsCaptured) || 0,
      heals: 0,
      score: 100
    };
    const loserTarget = losers[losers.length - 1] || losers[0] || null;
    const facKey = (mvp.faction && ns.FACTIONS[mvp.faction]) ? mvp.faction : "star";
    const facDef = ns.FACTIONS[facKey] || ns.FACTIONS.star;
    const heroKey = (mvp.heroId && ns.HEROES && ns.HEROES[mvp.heroId]) ? mvp.heroId : null;
    const heroDef = heroKey ? ns.HEROES[heroKey] : null;
    const cleanMvpName = String(mvp.name || "COMANDANTE").replace(/^🤖\s*/, "").toUpperCase();
    const cleanLoserName = loserTarget ? String(loserTarget.name || "EL RIVAL").replace(/^🤖\s*/, "").toUpperCase() : "EL BANDO RIVAL";

    // Dynamic funny 1943 press headline & stat-driven roast quote!
    let quote = "«¡No fue suerte, fue pura tuerca y puntería!»";
    if (heroKey === "pyro") quote = "«¡Se les quemaron las papas en pleno frente!»";
    else if (heroKey === "ghost") quote = "«Nunca supieron ni de dónde les llegó el disparo.»";
    else if (heroKey === "colossus") quote = "«¡Me tiraron con todo y ni me despeinaron el acero!»";
    else if ((mvp.heals || 0) >= 240) quote = `«¡A todos les puse curita en pleno bombardeo (${mvp.heals} HP sanados)!»`;
    else if ((mvp.kills || 0) >= 12) quote = `«¡${mvp.kills} bajas y ni me despeiné el casco!»`;
    else if ((mvp.captures || 0) >= 4) quote = `«¡Primero tomo las ${mvp.captures} zonas y luego pregunto!»`;
    else if ((mvp.structs || 0) >= 6) quote = `«¡Les levanté ${mvp.structs} obras en sus narices!»`;
    else if (facKey === "iron") quote = "«¿Qué búnker? Yo solo vi polvo y tuercas volando.»";
    else if (facKey === "winter") quote = "«¡Más tanques y menos quejas, camaradas!»";
    else if (facKey === "fog") quote = "«¡Curitas para mi equipo y humo para el rival!»";

    const frontpageEl = document.querySelector(".bw-frontpage");
    if (frontpageEl) frontpageEl.classList.toggle("legendary-hero", !!heroKey);

    $("end-headline").textContent = heroDef
      ? (iWon ? `¡HÉROE INVICTO! ${cleanMvpName} ARRASÓ COMO ${heroDef.name.split(" ")[0].toUpperCase()}` : `¡CAOS EN PORTADA! ${cleanMvpName} SOBREVIVIÓ COMO HÉROE AS`)
      : (iWon ? `¡VICTORIA TOTAL! ${cleanMvpName} CONQUISTA EL FRENTE` : `¡DERROTA EN PORTADA! ${cleanMvpName} SE LLEVA LA FOTO`);
    $("end-subline").textContent = `${quote} — ${res.reason}`;

    // Swap authentic B&W concept-art press photo (Secret Hero Easter Egg if MVP finished alive as Hero, otherwise Faction!)
    const photoKey = heroKey || facKey;
    const imgEl = $("end-press-photo");
    if (imgEl) {
      imgEl.src = `images/press_${photoKey}.jpg?v=28`;
      imgEl.alt = `Foto de prensa de ${heroDef ? heroDef.name : facDef.name}`;
    }
    const wrapEl = imgEl ? imgEl.parentElement : null;
    if (wrapEl) {
      const mapId = (engine && engine.mapDef && engine.mapDef.id) || "grandfront";
      wrapEl.className = `bw-halftone-wrap map-${mapId}`;
    }
    const tagEl = $("end-photo-tag");
    if (tagEl) {
      tagEl.textContent = heroDef
        ? `★ EDICIÓN LEGENDARIA · ${heroDef.name.toUpperCase()}`
        : `FOTO DE PRENSA · ${facDef.short.toUpperCase()}`;
    }

    const flashEl = $("end-camera-flash");
    if (flashEl) {
      flashEl.classList.remove("pop");
      void flashEl.offsetWidth;
      flashEl.classList.add("pop");
    }

    const capEl = $("end-photo-caption");
    if (capEl) {
      const roleLabel = heroDef ? heroDef.name : facDef.short;
      capEl.innerHTML = iWon
        ? `<b>EXCLUSIVA:</b> ${cleanMvpName} (${roleLabel}) posa triunfal tras ${mvp.kills} bajas mientras ${cleanLoserName} y los derrotados sacan banderita blanca al fondo.`
        : `<b>BOCHORNO EN EL FRENTE:</b> ${cleanMvpName} (${roleLabel}) presume su triunfo en primera plana mientras ${cleanLoserName} y su escuadrón terminan viendo estrellitas.`;
    }

    if ($("end-mvp-name")) $("end-mvp-name").textContent = mvp.name;
    if ($("end-mvp-faction")) $("end-mvp-faction").textContent = heroDef ? `⭐ ${heroDef.name} (${facDef.short})` : facDef.name;
    if ($("end-mvp-stamp")) $("end-mvp-stamp").innerHTML = heroDef ? "HÉROE AS<br/>INVICTO" : (iWon ? "MEDALLA<br/>DE TINTA" : "EXIGEN<br/>REVANCHA");

    const showHeals = (mvp.heals || 0) >= 120 || facKey === "fog";
    $("end-stats").innerHTML = `
      <div class="bw-stat-cell"><div class="bw-stat-num">${mvp.kills || 0}</div><div class="bw-stat-lbl">BAJAS</div></div>
      <div class="bw-stat-cell"><div class="bw-stat-num">${mvp.captures || 0}</div><div class="bw-stat-lbl">ZONAS</div></div>
      <div class="bw-stat-cell"><div class="bw-stat-num">${showHeals ? (mvp.heals || 0) : (mvp.structs || 0)}</div><div class="bw-stat-lbl">${showHeals ? "CURAS" : "OBRAS"}</div></div>
      <div class="bw-stat-cell dark"><div class="bw-stat-num">${mvp.score || 0}</div><div class="bw-stat-lbl">PTS</div></div>
    `;

    const mvpWrap = $("end-mvp-wrap");
    const mvpBoard = $("end-mvp-board");
    if (Array.isArray(board) && board.length > 0 && mvpWrap && mvpBoard) {
      mvpWrap.classList.remove("hidden");
      mvpBoard.innerHTML = `<div class="mvp-row head"><span>COMANDANTE</span><span>BAJAS</span><span>OBRAS</span><span>ZONAS</span><span>CURA</span></div>`;
      board.slice(0, 8).forEach((r, idx) => {
        const tag = r.team === "ally" ? "[AZ]" : "[RJ]";
        const crown = r === mvp ? "★ " : "";
        const row = document.createElement("div");
        row.className = "mvp-row" + (r === mvp ? " crown" : "");
        row.innerHTML = `<span>${crown}${tag} ${r.name}</span><span>${r.kills}</span><span>${r.structs}</span><span>${r.captures}</span><span>${r.heals}</span>`;
        mvpBoard.appendChild(row);
      });
    } else if (mvpWrap) {
      mvpWrap.classList.add("hidden");
    }
    $("btn-play-again").classList.toggle("hidden", matchMode === "online" && !ns.Net.isHost);
  }

  // --- 4-LETTER ROOM LOBBY NETWORK WIRING ---
  function showRoomError(msg) {
    const el = $("room-error-msg");
    if (!msg) { el.classList.add("hidden"); return; }
    el.textContent = msg;
    el.classList.remove("hidden");
  }

  function renderFamilyLobby(state) {
    if (!state) return;
    showRoomError("");
    $("room-entry-box").classList.add("hidden");
    $("room-active-box").classList.remove("hidden");
    $("ui-room-code").textContent = state.roomCode || "----";

    const badge = $("ui-lobby-status");
    badge.textContent = ns.Net.isHost
      ? `👑 ERES ANFITRIÓN (${state.players.length}/8)`
      : `🟢 EN SALA (${state.players.length}/8)`;
    badge.classList.remove("offline");

    const myP = state.players.find(p => p.id === ns.Net.playerId);
    if (myP) {
      $("input-player-name").value = myP.name;
      $("select-family-faction").value = myP.factionId;
      $("btn-join-ally").classList.toggle("active", myP.team === "ally");
      $("btn-join-enemy").classList.toggle("active", myP.team === "enemy");
    }

    const renderTeam = (team, elId, cntId) => {
      const box = $(elId);
      const list = state.players.filter(p => p.team === team);
      $(cntId).textContent = String(list.length);
      box.innerHTML = "";
      for (let i = 0; i < state.teamSize; i++) {
        const div = document.createElement("div");
        if (list[i]) {
          const p = list[i];
          const fac = ns.FACTIONS[p.factionId] || ns.FACTIONS.star;
          const hostCrown = p.id === state.hostId ? " 👑" : "";
          div.className = "roster-slot" + (p.id === ns.Net.playerId ? " me" : "");
          div.innerHTML = `<span>${p.name}${hostCrown}</span><span class="slot-fac">${fac.short}</span>`;
        } else {
          div.className = "roster-slot bot";
          div.innerHTML = `<span>🤖 Bot IA (Auto-relleno)</span><span class="slot-fac">Listo</span>`;
        }
        box.appendChild(div);
      }
    };

    renderTeam("ally", "roster-ally", "cnt-ally");
    renderTeam("enemy", "roster-enemy", "cnt-enemy");

    $("select-family-map").value = state.mapId;
    $("select-family-diff").value = state.difficulty;
    if ($("select-family-mode") && state.gameMode) $("select-family-mode").value = state.gameMode;
    if (state.matchDuration) $("select-family-duration").value = String(state.matchDuration);
    $("select-family-map").disabled = !ns.Net.isHost;
    if ($("select-family-mode")) $("select-family-mode").disabled = !ns.Net.isHost;
    $("select-family-diff").disabled = !ns.Net.isHost;
    $("select-family-duration").disabled = !ns.Net.isHost;

    const startBtn = $("btn-family-start");
    if (ns.Net.isHost) {
      startBtn.disabled = false;
      startBtn.textContent = `¡EMPEZAR ${state.teamSize} vs ${state.teamSize}! ▶`;
    } else {
      startBtn.disabled = true;
      startBtn.textContent = "Esperando al Anfitrión...";
    }
  }

  ns.Net.on("lobby_state", renderFamilyLobby);
  ns.Net.on("room_error", (msg) => showRoomError(msg.message || "Sala no encontrada."));
  ns.Net.on("error", (msg) => showRoomError(msg));
  ns.Net.on("reconnecting", () => {
    const b = $("ui-lobby-status");
    b.textContent = "🟡 RECONECTANDO...";
    b.classList.add("offline");
    if (engine) showNews("🟡 Reconectando con el servidor...");
  });
  ns.Net.on("match_started", (msg) => {
    // EVERY player runs as a sleek 60fps interpolated client of the authoritative Python server!
    matchMode = "online";
    launchEngine({
      mapId: msg.mapId,
      difficulty: msg.difficulty,
      gameMode: msg.gameMode || "blitz",
      teamSize: msg.teamSize || 4,
      matchDuration: msg.matchDuration || 600,
      localPlayerId: ns.Net.playerId,
      isClientReplica: true,
      players: msg.players.map(p => ({ ...p, isBot: false }))
    });
  });
  ns.Net.on("state", (msg) => {
    if (engine && matchMode === "online") {
      engine.applySnapshot(msg.s);
    }
  });
  ns.Net.on("news", (msg) => {
    if (msg.text) showNews(msg.text);
  });
  ns.Net.on("match_end", (msg) => {
    if (engine && matchMode === "online") {
      engine.gameOver = true;
      ns.Audio.setMode("silent");
      showEndScreen({ winner: msg.winner, reason: msg.reason, duration: msg.duration, scoreboard: msg.scoreboard });
    }
  });
  ns.Net.on("return_lobby", () => {
    backToMenu(true);
  });

  // --- ACTION DISPATCH (Solo local OR Online Authoritative Server) ---
  function dispatchAction(action, payload = {}) {
    if (!engine || engine.gameOver) return;
    const cmd = engine.getLocalCommander();
    if (!cmd) return;

    if (matchMode === "online") {
      ns.Net.send({ type: "action", action, ...payload });
      if (action === "dash") ns.Audio.playDash();
      if (action === "rally" || action === "radio_ping") ns.Audio.playWhistle();
      if (action === "build" || action === "upgrade" || action === "repair" || action === "buy_upgrade" || action === "buy_call" || action === "buy_hero") ns.Audio.playBuild();
      return;
    }

    if (action === "dash") engine.triggerDash(cmd, payload.dx || 0, payload.dy || 0);
    else if (action === "rally") engine.triggerRally(cmd, payload.tx, payload.ty);
    else if (action === "ult") engine.triggerUltimate(cmd, payload.tx, payload.ty);
    else if (action === "reinforce") engine.triggerReinforce(cmd);
    else if (action === "buy_upgrade") engine.buyUpgrade(cmd, payload.stat);
    else if (action === "buy_call") engine.buyCall(cmd, payload.callId, payload.tx, payload.ty);
    else if (action === "buy_hero") engine.buyHero(cmd, payload.heroId);
    else if (action === "radio_ping") engine.radioPing(cmd, payload.kind);
    else if (action === "build") {
      const pad = (typeof payload.padIdx === "number" ? engine.pads[payload.padIdx] : null) || engine.findNearestPlayerPad();
      if (pad) engine.buildOnPad(pad, payload.typeId, cmd);
    } else if (action === "upgrade") {
      const pad = (typeof payload.padIdx === "number" ? engine.pads[payload.padIdx] : null) || engine.findNearestPlayerPad();
      if (pad) engine.upgradePad(pad, cmd);
    } else if (action === "repair") {
      const pad = (typeof payload.padIdx === "number" ? engine.pads[payload.padIdx] : null) || engine.findNearestPlayerPad();
      if (pad) engine.repairPad(pad, cmd);
    } else if (action === "sell") {
      const pad = (typeof payload.padIdx === "number" ? engine.pads[payload.padIdx] : null) || engine.findNearestPlayerPad();
      if (pad) engine.sellPad(pad, cmd);
    }
  }

  // --- TACTICAL FIELD SHOP (3 Clean Tabs + 320ms Anti-Misclick Guard!) ---
  function switchShopTab(tab) {
    activeShopTab = tab;
    $("shop-tabs").querySelectorAll(".shop-tab").forEach((b) => {
      b.classList.toggle("active", b.dataset.shopTab === tab);
    });
    $("shop-pane-upgrades").classList.toggle("hidden", tab !== "upgrades");
    $("shop-pane-calls").classList.toggle("hidden", tab !== "calls");
    $("shop-pane-heroes").classList.toggle("hidden", tab !== "heroes");
  }

  function openShop() {
    if (!engine || engine.gameOver) return;
    closeRadial();
    shopOpen = true;
    shopOpenedAt = performance.now();
    input.radialOpen = true;
    input.mouseDown = false;
    input.touchFiring = false;
    switchShopTab("upgrades"); // Always opens safely on Upgrades (never accidentally triggers Bomber!)
    renderShopContents();
    $("shop-menu").classList.remove("hidden");
  }

  function closeShop() {
    shopOpen = false;
    if (!radialPad) input.radialOpen = false;
    $("shop-menu").classList.add("hidden");
  }

  function _shopGuardOk() {
    return (performance.now() - shopOpenedAt) > 320;
  }

  function renderShopContents() {
    if (!engine) return;
    const cmd = engine.getLocalCommander();
    if (!cmd) return;
    $("shop-bolts-sub").textContent = `Tus Bonos: ${Math.floor(cmd.bolts)} ⚙`;

    const upGrid = $("shop-upgrades-grid");
    upGrid.innerHTML = "";
    Object.values(ns.SHOP.upgrades).forEach((u) => {
      const k = u.id[0];
      const cur = (cmd.up && cmd.up[k]) || 0;
      const maxed = cur >= u.maxLv;
      const cost = maxed ? 0 : u.costs[cur];
      const btn = document.createElement("button");
      btn.className = "build-option";
      btn.dataset.upStat = u.id;
      btn.disabled = maxed || cmd.bolts < cost;
      btn.innerHTML = `
        <span class="build-icon">${u.icon}</span>
        <div class="build-info">
          <div class="build-name">
            <span class="shop-up-label">${u.name} (${cur}/${u.maxLv})</span>
            <span class="build-cost">${maxed ? "MAX" : cost + " ⚙"}</span>
          </div>
          <div class="build-desc">${u.desc}</div>
        </div>`;
      btn.onclick = (e) => {
        e.stopPropagation();
        if (!_shopGuardOk()) return;
        dispatchAction("buy_upgrade", { stat: u.id });
        setTimeout(renderShopContents, 90);
      };
      upGrid.appendChild(btn);
    });

    const callGrid = $("shop-calls-grid");
    callGrid.innerHTML = "";
    Object.values(ns.SHOP.calls).forEach((c) => {
      const cd = (cmd.callCds && cmd.callCds[c.id]) || 0;
      const callCost = engine.getCallCost ? engine.getCallCost(c.id, cmd.team) : c.cost;
      const btn = document.createElement("button");
      btn.className = "build-option";
      btn.dataset.callId = c.id;
      btn.disabled = cd > 0 || cmd.bolts < callCost;
      btn.innerHTML = `
        <span class="build-icon">${c.icon}</span>
        <div class="build-info">
          <div class="build-name">
            <span>${c.name}</span>
            <span class="build-cost">${cd > 0 ? Math.ceil(cd) + "s" : callCost + " ⚙"}</span>
          </div>
          <div class="build-desc">${c.desc}</div>
        </div>`;
      btn.onclick = (e) => {
        e.stopPropagation();
        if (!_shopGuardOk()) return;
        const a = isTouchMode ? engine.findAutoAimAngle(cmd) : cmd.angle;
        const tx = isTouchMode ? cmd.x + Math.cos(a) * 260 : input.worldMouseX;
        const ty = isTouchMode ? cmd.y + Math.sin(a) * 260 : input.worldMouseY;
        dispatchAction("buy_call", { callId: c.id, tx, ty });
        closeShop();
      };
      callGrid.appendChild(btn);
    });

    const heroGrid = $("shop-heroes-grid");
    if (heroGrid && ns.HEROES) {
      heroGrid.innerHTML = "";
      const unlocked = engine.phase >= 2 || engine.blitzTriggered;
      const teamHasHero = engine.hasTeamHero(cmd.team);
      const banner = $("shop-hero-banner");
      if (banner) {
        if (!unlocked) banner.textContent = "🔒 Héroes Ases se desbloquean en FASE 2 (al 30% de la partida). ¡Ahorra Bonos!";
        else if (cmd.heroId) banner.textContent = `⭐ ¡Ya estás jugando como ${ns.HEROES[cmd.heroId].name}! Al caer volverás a tu Comandante normal.`;
        else if (teamHasHero) banner.textContent = "⏳ Ya hay 1 Héroe As activo en tu equipo (máximo 1 por bando a la vez).";
        else banner.textContent = "⭐ ¡FASE 2+ ACTIVA! Elige tu Héroe As (Máx. 1 por equipo · 50% bonos pasivos · +200 ⚙ botín al enemigo si caes).";
      }
      Object.values(ns.HEROES).forEach((h) => {
        const hCost = engine.getHeroCost ? engine.getHeroCost(h.id) : h.cost;
        const btn = document.createElement("button");
        btn.className = "build-option hero-card";
        btn.dataset.heroId = h.id;
        btn.disabled = !unlocked || teamHasHero || !!cmd.heroId || cmd.bolts < hCost;
        btn.innerHTML = `
          <span class="build-icon">${h.icon}</span>
          <div class="build-info">
            <div class="build-name">
              <span>${h.name}</span>
              <span class="build-cost">${unlocked ? hCost + " ⚙" : "FASE 2"}</span>
            </div>
            <div class="build-desc">${h.desc}</div>
          </div>`;
        btn.onclick = (e) => {
          e.stopPropagation();
          if (!_shopGuardOk()) return;
          dispatchAction("buy_hero", { heroId: h.id });
          closeShop();
        };
        heroGrid.appendChild(btn);
      });
    }
  }

  // --- RADIAL BUILD MENU ---
  function openRadial(pad) {
    if (!engine || !pad) return;
    closeShop();
    radialPad = pad;
    input.radialOpen = true;
    input.mouseDown = false;
    input.touchFiring = false;
    renderRadialContents();
    $("radial-menu").classList.remove("hidden");
  }

  function closeRadial() {
    radialPad = null;
    if (!shopOpen) input.radialOpen = false;
    $("radial-menu").classList.add("hidden");
  }

  function renderRadialContents() {
    if (!radialPad || !engine) return;
    const cmd = engine.getLocalCommander();
    if (!cmd) return;
    const grid = $("radial-grid");
    grid.innerHTML = "";

    const st = radialPad.structure;
    if (st) {
      const def = ns.STRUCTURES[st.type];
      $("radial-title").textContent = st.level >= 3 ? def.lv3Name : st.level === 2 ? def.lv2Name : def.name;
      $("radial-sub").textContent = `${radialPad.sector.name} · Nv${st.level} · Vida ${Math.ceil(st.hp)}/${st.maxHp}`;

      if (st.level < 3 && st.built) {
        const nextLv = st.level + 1;
        const upCost = engine.getStructureCost(st.type, cmd, nextLv);
        const nextName = nextLv === 3 ? def.lv3Name : def.lv2Name;
        const btn = document.createElement("button");
        btn.className = "build-option";
        btn.dataset.cost = String(upCost);
        btn.disabled = cmd.bolts < upCost;
        btn.innerHTML = `
          <span class="build-icon">${nextLv === 3 ? "⭐" : "⬆"}</span>
          <div class="build-info">
            <div class="build-name"><span>Mejorar: ${nextName}</span><span class="build-cost">${upCost} ⚙</span></div>
            <div class="build-desc">${nextLv === 3 ? "Mejora Élite Nivel 3 (máxima potencia y resistencia)." : "Aumenta blindaje, potencia y efectos (Nivel 2)."}</div>
          </div>`;
        btn.onclick = () => { dispatchAction("upgrade", { padIdx: radialPad.idx }); closeRadial(); };
        grid.appendChild(btn);
      }

      if (st.built && st.hp < st.maxHp) {
        const repCost = Math.max(25, Math.round(80 * (1 - st.hp / st.maxHp)));
        const btn = document.createElement("button");
        btn.className = "build-option";
        btn.dataset.cost = String(repCost);
        btn.disabled = cmd.bolts < repCost;
        btn.innerHTML = `
          <span class="build-icon">🔧</span>
          <div class="build-info">
            <div class="build-name"><span>Reparar Completo</span><span class="build-cost">${repCost} ⚙</span></div>
            <div class="build-desc">Restaura el 100% de la vida.</div>
          </div>`;
        btn.onclick = () => { dispatchAction("repair", { padIdx: radialPad.idx }); closeRadial(); };
        grid.appendChild(btn);
      }

      const refund = Math.round(engine.getStructureCost(st.type, cmd, false) * 0.5);
      const sellBtn = document.createElement("button");
      sellBtn.className = "build-option";
      sellBtn.innerHTML = `
        <span class="build-icon">💥</span>
        <div class="build-info">
          <div class="build-name"><span>Desmantelar</span><span class="build-cost">+${refund} ⚙</span></div>
          <div class="build-desc">Libera esta plataforma (+50% Bonos).</div>
        </div>`;
      sellBtn.onclick = () => { dispatchAction("sell", { padIdx: radialPad.idx }); closeRadial(); };
      grid.appendChild(sellBtn);
      return;
    }

    if (radialPad.isGen) {
      $("radial-title").textContent = "PLATAFORMA DE GENERADOR ⚡";
      $("radial-sub").textContent = "Enciende el sector y da ingresos";
      addBuildOption(grid, ns.STRUCTURES.generator, cmd);
    } else {
      $("radial-title").textContent = "PLATAFORMA TÁCTICA";
      $("radial-sub").textContent = radialPad.sector.powered
        ? "Sector energizado · Elige estructura"
        : "⚠ Pon primero el Generador ⚡ del sector para activarla";
      ["barracks", "turret", "factory", "bunker", "artillery", "medbay", "sniper", "propaganda"].forEach((id) => {
        addBuildOption(grid, ns.STRUCTURES[id], cmd);
      });
    }
  }

  function addBuildOption(grid, def, cmd) {
    const cost = engine.getStructureCost(def.id, cmd, false);
    const check = engine.canBuildOnPad(radialPad, def.id, cmd);
    const btn = document.createElement("button");
    btn.className = "build-option";
    btn.dataset.cost = String(cost);
    btn.disabled = !check.ok;
    btn.innerHTML = `
      <span class="build-icon">${def.icon}</span>
      <div class="build-info">
        <div class="build-name">
          <span>${def.name}</span>
          <span class="build-cost">${cost} ⚙</span>
        </div>
        <div class="build-desc">${def.desc}</div>
      </div>`;
    btn.onclick = () => { dispatchAction("build", { padIdx: radialPad.idx, typeId: def.id }); closeRadial(); };
    grid.appendChild(btn);
  }

  // --- THROTTLED HUD UPDATES (12 Hz = Zero DOM lag!) ---
  function updateHUD(nearestPad) {
    if (!engine) return;
    const cmd = engine.getLocalCommander();
    if (!cmd) return;

    $("ui-bolts").textContent = Math.floor(cmd.bolts);
    $("ui-income").textContent = `+${engine.incomeRate[cmd.team]}/s`;

    const phaseEl = $("ui-phase");
    const matchDur = engine.matchDuration || ns.WORLD.matchDuration;
    let displaySec = Math.max(0, matchDur - engine.time);
    if (engine.blitzTriggered) {
      displaySec = Math.max(0, matchDur + ns.WORLD.blitzDuration - engine.time);
      phaseEl.textContent = "¡ÚLTIMA EDICIÓN! · MUERTE SÚBITA (2X)";
      phaseEl.classList.add("blitz");
    } else {
      const modeTag = engine.isTactical && engine.isTactical() ? "🎖️ " : "⚡ ";
      const names = ["", "FASE 1 · ESCARAMUZA", "FASE 2 · GUERRA BLINDADA", "FASE 3 · ASALTO AL HQ"];
      const domHold = engine.getDominationHoldSec ? engine.getDominationHoldSec() : ns.WORLD.dominationHoldSec;
      phaseEl.textContent = engine.dominationTeam
        ? `DOMINACIÓN (${Math.max(0, Math.ceil(domHold - engine.dominationTimer))}s)`
        : (modeTag + names[engine.phase]);
      phaseEl.classList.toggle("blitz", !!engine.dominationTeam);
    }
    const netEl = $("ui-net-stats");
    if (netEl) {
      netEl.classList.remove("hidden");
      let perkStr = "";
      if (engine.isTactical && engine.isTactical()) {
        const pks = [];
        if (engine.teamHasPerk(cmd.team, "fuel")) pks.push("⛽");
        if (engine.teamHasPerk(cmd.team, "radio")) pks.push("📡");
        if (engine.teamHasPerk(cmd.team, "industry")) pks.push("🏭");
        if (pks.length) perkStr = ` · ${pks.join("")}`;
      }
      if (matchMode === "online") {
        const ms = ns.Net.pingMs || 0;
        const dot = !ns.Net.connected ? "🔴" : ms > 220 ? "🟡" : "🟢";
        netEl.textContent = ns.Net.connected ? `${dot} ${ms}ms · ${currentFps} FPS${perkStr}` : "🔴 Reconectando...";
      } else {
        netEl.textContent = `🟢 Local · ${currentFps} FPS${perkStr}`;
      }
    }

    const mins = Math.floor(displaySec / 60);
    const secs = Math.floor(displaySec % 60);
    $("ui-timer").textContent = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;

    const pips = $("ui-sector-bar").children;
    engine.sectors.forEach((s, idx) => {
      if (!pips[idx]) return;
      pips[idx].style.background = s.owner === "neutral" ? "#b8aa8c" : engine.getTeamColor(s.owner);
    });

    $("ui-ally-hq").style.width = `${(engine.hqs.ally.hp / engine.hqs.ally.maxHp) * 100}%`;
    $("ui-enemy-hq").style.width = `${(engine.hqs.enemy.hp / engine.hqs.enemy.maxHp) * 100}%`;

    const hpRatio = Math.max(0, cmd.hp / Math.max(1, cmd.maxHp));
    const hpEl = $("ui-cmd-hp");
    hpEl.style.width = `${hpRatio * 100}%`;
    hpEl.style.background = hpRatio < 0.32 ? "#dc2626" : hpRatio < 0.62 ? "#eab308" : "#16a34a";
    $("ui-cmd-hp-text").textContent = `${Math.max(0, Math.ceil(cmd.hp))}/${cmd.maxHp}`;

    $("cd-dash").style.transform = `scaleY(${cmd.dashCd / 2.8})`;
    $("ab-dash").classList.toggle("ready", cmd.dashCd <= 0);
    $("cd-rally").style.transform = `scaleY(${cmd.rallyCd / 5.0})`;
    $("ab-rally").classList.toggle("ready", cmd.rallyCd <= 0);
    $("ui-ult-fill").style.width = `${cmd.ultCharge}%`;
    $("ab-ult").classList.toggle("ready", cmd.ultCharge >= 100);
    $("cd-drop").style.transform = `scaleY(${cmd.reinforceCd / ns.WORLD.reinforceCooldown})`;
    $("ab-drop").classList.toggle("ready", cmd.reinforceCd <= 0 && cmd.bolts >= ns.WORLD.reinforceCost);

    if (isTouchMode) {
      $("t-ult-pct").textContent = cmd.ultCharge >= 100 ? "¡LISTA!" : `${Math.floor(cmd.ultCharge)}%`;
      $("t-ult").classList.toggle("ready", cmd.ultCharge >= 100);
      $("t-build").classList.toggle("hidden", !(nearestPad && cmd.alive && !input.radialOpen));
      $("t-dash").style.opacity = cmd.dashCd <= 0 ? "1" : "0.55";
      $("t-rally").style.opacity = cmd.rallyCd <= 0 ? "1" : "0.55";
    }

    const respawnEl = $("respawn-banner");
    if (!cmd.alive && !engine.gameOver) {
      respawnEl.classList.remove("hidden");
      $("ui-respawn-sec").textContent = Math.max(0, cmd.respawnTimer).toFixed(1);
    } else {
      respawnEl.classList.add("hidden");
    }

    const prompt = $("ui-pad-prompt");
    if (nearestPad && !input.radialOpen && cmd.alive && !isTouchMode) {
      prompt.classList.remove("hidden");
      prompt.innerHTML = nearestPad.structure
        ? `<kbd>E</kbd> o <kbd>CLIC DER.</kbd> para mejorar / reparar (${ns.STRUCTURES[nearestPad.structure.type].name})`
        : nearestPad.isGen
          ? `<kbd>E</kbd> o <kbd>1</kbd> para construir Generador ⚡ (${engine.getStructureCost("generator", cmd)} ⚙)`
          : `<kbd>E</kbd> o <kbd>CLIC DER.</kbd> para construir aquí`;
    } else {
      prompt.classList.add("hidden");
    }

    if (input.radialOpen && radialPad) {
      $("radial-grid").querySelectorAll("button[data-cost]").forEach((btn) => {
        const cost = Number(btn.dataset.cost);
        if (!Number.isNaN(cost) && cost > 0) btn.disabled = cmd.bolts < cost;
      });
    }
    if (shopOpen) {
      $("shop-bolts-sub").textContent = `Tus Bonos: ${Math.floor(cmd.bolts)} ⚙`;
      $("shop-upgrades-grid").querySelectorAll("button[data-up-stat]").forEach((btn) => {
        const u = ns.SHOP.upgrades[btn.dataset.upStat];
        if (!u) return;
        const cur = (cmd.up && cmd.up[u.id[0]]) || 0;
        const maxed = cur >= u.maxLv;
        const cost = maxed ? 0 : u.costs[cur];
        btn.disabled = maxed || cmd.bolts < cost;
        const lbl = btn.querySelector(".shop-up-label");
        const cst = btn.querySelector(".build-cost");
        if (lbl) lbl.textContent = `${u.name} (${cur}/${u.maxLv})`;
        if (cst) cst.textContent = maxed ? "MAX" : `${cost} ⚙`;
      });
      $("shop-calls-grid").querySelectorAll("button[data-call-id]").forEach((btn) => {
        const c = ns.SHOP.calls[btn.dataset.callId];
        if (!c) return;
        const cd = (cmd.callCds && cmd.callCds[c.id]) || 0;
        const callCost = engine.getCallCost ? engine.getCallCost(c.id, cmd.team) : c.cost;
        btn.disabled = cd > 0 || cmd.bolts < callCost;
        const cst = btn.querySelector(".build-cost");
        if (cst) cst.textContent = cd > 0 ? `${Math.ceil(cd)}s` : `${callCost} ⚙`;
      });
      const unlocked = engine.phase >= 2 || engine.blitzTriggered;
      const teamHasHero = engine.hasTeamHero(cmd.team);
      $("shop-heroes-grid").querySelectorAll("button[data-hero-id]").forEach((btn) => {
        const h = ns.HEROES && ns.HEROES[btn.dataset.heroId];
        if (!h) return;
        const hCost = engine.getHeroCost ? engine.getHeroCost(h.id) : h.cost;
        btn.disabled = !unlocked || teamHasHero || !!cmd.heroId || cmd.bolts < hCost;
        const cst = btn.querySelector(".build-cost");
        if (cst) cst.textContent = unlocked ? `${hCost} ⚙` : "FASE 2";
      });
    }
  }

  // --- MOBILE VIRTUAL JOYSTICK & TOUCH BUTTONS ---
  function initTouchControls() {
    const joyZone = $("joy-zone");
    const joyBase = $("joy-base");
    const joyKnob = $("joy-knob");
    const maxR = 44;

    const updateJoy = (clientX, clientY) => {
      const rect = joyBase.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const d = Math.hypot(dx, dy);
      if (d > maxR) { dx = (dx / d) * maxR; dy = (dy / d) * maxR; }
      joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
      input.joyX = dx / maxR;
      input.joyY = dy / maxR;
    };

    const resetJoy = () => {
      input.joyActive = false;
      input.joyId = null;
      input.joyX = 0;
      input.joyY = 0;
      joyKnob.style.transform = "translate(0px, 0px)";
    };

    joyZone.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      ns.Audio.ensureContext();
      joyZone.setPointerCapture(e.pointerId);
      input.joyActive = true;
      input.joyId = e.pointerId;
      updateJoy(e.clientX, e.clientY);
    });
    joyZone.addEventListener("pointermove", (e) => {
      if (!input.joyActive || e.pointerId !== input.joyId) return;
      e.preventDefault();
      updateJoy(e.clientX, e.clientY);
    });
    joyZone.addEventListener("pointerup", (e) => { if (e.pointerId === input.joyId) resetJoy(); });
    joyZone.addEventListener("pointercancel", resetJoy);

    const fireBtn = $("t-fire");
    fireBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      ns.Audio.ensureContext();
      fireBtn.setPointerCapture(e.pointerId);
      input.touchFiring = true;
      fireBtn.classList.add("pressed");
    });
    const stopFire = () => { input.touchFiring = false; fireBtn.classList.remove("pressed"); };
    fireBtn.addEventListener("pointerup", stopFire);
    fireBtn.addEventListener("pointercancel", stopFire);

    $("t-build").addEventListener("pointerdown", (e) => {
      e.preventDefault();
      const pad = engine && engine.findNearestPlayerPad();
      if (pad) openRadial(pad);
    });
    $("t-dash").addEventListener("pointerdown", (e) => { e.preventDefault(); dispatchAction("dash", { dx: input.joyX, dy: input.joyY }); });
    $("t-rally").addEventListener("pointerdown", (e) => {
      e.preventDefault();
      const cmd = engine && engine.getLocalCommander();
      if (!cmd) return;
      const a = engine.findAutoAimAngle(cmd);
      dispatchAction("rally", { tx: cmd.x + Math.cos(a) * 260, ty: cmd.y + Math.sin(a) * 260 });
    });
    $("t-shop").addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (shopOpen) closeShop(); else openShop();
    });
    $("t-ult").addEventListener("pointerdown", (e) => {
      e.preventDefault();
      const cmd = engine && engine.getLocalCommander();
      if (!cmd) return;
      const a = engine.findAutoAimAngle(cmd);
      dispatchAction("ult", { tx: cmd.x + Math.cos(a) * 240, ty: cmd.y + Math.sin(a) * 240 });
    });
  }

  // --- DESKTOP INPUT LISTENERS ---
  window.addEventListener("resize", () => renderer.resize());

  window.addEventListener("keydown", (e) => {
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "SELECT")) return;
    input.keys[e.code] = true;
    if (!engine || engine.gameOver) return;

    if (e.code === "Escape") {
      if (!$("howto-screen").classList.contains("hidden")) { closeHowTo(); return; }
      if (shopOpen) { closeShop(); return; }
      if (input.radialOpen) closeRadial();
      else togglePause();
      return;
    }
    if (paused) return;

    if (e.code === "KeyB") {
      if (shopOpen) closeShop();
      else openShop();
      return;
    }

    if (e.code === "Space") {
      e.preventDefault();
      let dx = 0, dy = 0;
      if (input.keys["KeyW"] || input.keys["ArrowUp"]) dy -= 1;
      if (input.keys["KeyS"] || input.keys["ArrowDown"]) dy += 1;
      if (input.keys["KeyA"] || input.keys["ArrowLeft"]) dx -= 1;
      if (input.keys["KeyD"] || input.keys["ArrowRight"]) dx += 1;
      dispatchAction("dash", { dx, dy });
    } else if (e.code === "KeyE") {
      if (input.radialOpen) closeRadial();
      else {
        const pad = engine.findNearestPlayerPad();
        if (pad) openRadial(pad);
      }
    } else if (e.code === "KeyQ") {
      dispatchAction("rally", { tx: input.worldMouseX, ty: input.worldMouseY });
    } else if (e.code === "KeyF") {
      dispatchAction("ult", { tx: input.worldMouseX, ty: input.worldMouseY });
    } else if (e.code === "KeyR") {
      dispatchAction("reinforce");
    } else if (/^Digit[1-9]$/.test(e.code)) {
      const keyMap = { Digit1: "generator", Digit2: "barracks", Digit3: "turret", Digit4: "factory", Digit5: "bunker", Digit6: "artillery", Digit7: "medbay", Digit8: "sniper", Digit9: "propaganda" };
      const targetPad = radialPad || engine.findNearestPlayerPad();
      if (targetPad && !targetPad.structure) {
        dispatchAction("build", { padIdx: targetPad.idx, typeId: keyMap[e.code] });
        closeRadial();
      }
    }
  });

  window.addEventListener("keyup", (e) => { input.keys[e.code] = false; });
  canvas.addEventListener("mousemove", (e) => { input.mouseX = e.clientX; input.mouseY = e.clientY; });

  canvas.addEventListener("mousedown", (e) => {
    if (!engine || paused || engine.gameOver || isTouchMode) return;
    ns.Audio.ensureContext();
    if (e.button === 0) {
      if (input.radialOpen) closeRadial();
      else input.mouseDown = true;
    } else if (e.button === 2) {
      const pad = engine.findNearestPlayerPad();
      if (pad) openRadial(pad);
    }
  });
  window.addEventListener("mouseup", (e) => { if (e.button === 0) input.mouseDown = false; });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  // --- HOW-TO-PLAY MODAL ---
  function renderHowToStep() {
    $("howto-tabs").querySelectorAll(".howto-tab").forEach((t) => {
      t.classList.toggle("active", Number(t.dataset.step) === howtoStep);
    });
    document.querySelectorAll(".howto-page").forEach((p) => {
      p.classList.toggle("hidden", Number(p.dataset.step) !== howtoStep);
    });
    $("howto-step-indicator").textContent = `Paso ${howtoStep + 1} de ${HOWTO_TOTAL}`;
    $("btn-howto-prev").disabled = howtoStep === 0;
    $("btn-howto-next").textContent = howtoStep === HOWTO_TOTAL - 1 ? (engine ? "¡Volver al Combate!" : "¡Entendido!") : "Siguiente ▶";
  }
  function openHowTo(startStep = 0) { howtoStep = startStep; renderHowToStep(); $("howto-screen").classList.remove("hidden"); }
  function closeHowTo() { $("howto-screen").classList.add("hidden"); }

  $("btn-howto").addEventListener("click", () => openHowTo(0));
  $("btn-family-howto").addEventListener("click", () => openHowTo(3));
  $("btn-pause-howto").addEventListener("click", () => openHowTo(0));
  $("btn-howto-close").addEventListener("click", closeHowTo);
  $("btn-howto-prev").addEventListener("click", () => { if (howtoStep > 0) { howtoStep--; renderHowToStep(); } });
  $("btn-howto-next").addEventListener("click", () => {
    if (howtoStep < HOWTO_TOTAL - 1) { howtoStep++; renderHowToStep(); }
    else closeHowTo();
  });
  $("howto-tabs").querySelectorAll(".howto-tab").forEach((tab) => {
    tab.addEventListener("click", () => { howtoStep = Number(tab.dataset.step); renderHowToStep(); });
  });
  window.addEventListener("keydown", (e) => {
    if (e.code === "Escape" && !engine && !$("howto-screen").classList.contains("hidden")) closeHowTo();
  });

  // --- LOBBY & ROOM CODE CONTROLS ---
  $("tab-solo").addEventListener("click", () => switchMenuTab("solo"));
  $("tab-family").addEventListener("click", () => switchMenuTab("family"));

  function getEntryName() {
    const raw = ($("input-entry-name").value || $("input-player-name").value || "").trim();
    const nick = raw || `Jugador ${Math.floor(Math.random() * 90 + 10)}`;
    localStorage.setItem("inkiron_name", nick);
    $("input-entry-name").value = nick;
    $("input-player-name").value = nick;
    return nick;
  }

  $("btn-create-room").addEventListener("click", () => {
    showRoomError("");
    ns.Net.createRoom(getEntryName(), selectedAllyFaction);
  });

  $("btn-join-code").addEventListener("click", () => {
    const code = ($("input-room-code").value || "").trim().toUpperCase();
    if (code.length < 3) {
      showRoomError("Escribe el código de 4 letras de la sala.");
      return;
    }
    showRoomError("");
    ns.Net.joinRoom(code, getEntryName(), selectedAllyFaction);
  });

  $("btn-leave-room").addEventListener("click", () => {
    ns.Net.disconnect();
    $("room-active-box").classList.add("hidden");
    $("room-entry-box").classList.remove("hidden");
  });

  $("btn-copy-url").addEventListener("click", () => {
    const code = ns.Net.roomCode || "";
    const shareUrl = `${window.location.origin}/?sala=${code}`;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(shareUrl).then(() => {
        $("btn-copy-url").textContent = `✅ Copiado (${code})`;
        setTimeout(() => { $("btn-copy-url").textContent = "📋 Copiar Link de Invitación"; }, 1800);
      }).catch(() => {});
    }
  });

  $("input-player-name").addEventListener("change", (e) => {
    const v = e.target.value.trim();
    if (v) localStorage.setItem("inkiron_name", v);
    if (ns.Net.connected) ns.Net.send({ type: "update_player", name: v });
  });
  $("select-family-faction").addEventListener("change", (e) => {
    selectedAllyFaction = e.target.value;
    if (ns.Net.connected) ns.Net.send({ type: "update_player", factionId: e.target.value });
  });
  $("btn-join-ally").addEventListener("click", () => { if (ns.Net.connected) ns.Net.send({ type: "update_player", team: "ally" }); });
  $("btn-join-enemy").addEventListener("click", () => { if (ns.Net.connected) ns.Net.send({ type: "update_player", team: "enemy" }); });
  $("select-family-map").addEventListener("change", (e) => {
    if (ns.Net.connected && ns.Net.isHost) ns.Net.send({ type: "update_room", mapId: e.target.value });
  });
  if ($("select-solo-mode")) {
    $("select-solo-mode").addEventListener("change", (e) => {
      if (e.target.value === "tactical" && Number($("select-duration").value) < 600) {
        $("select-duration").value = "900";
      }
    });
  }
  if ($("select-family-mode")) {
    $("select-family-mode").addEventListener("change", (e) => {
      if (ns.Net.connected && ns.Net.isHost) {
        const nextMode = e.target.value;
        const payload = { type: "update_room", gameMode: nextMode };
        if (nextMode === "tactical" && Number($("select-family-duration").value) < 600) {
          $("select-family-duration").value = "900";
          payload.matchDuration = 900;
        }
        ns.Net.send(payload);
      }
    });
  }
  $("select-family-diff").addEventListener("change", (e) => {
    if (ns.Net.connected && ns.Net.isHost) ns.Net.send({ type: "update_room", difficulty: e.target.value });
  });
  $("select-family-duration").addEventListener("change", (e) => {
    if (ns.Net.connected && ns.Net.isHost) ns.Net.send({ type: "update_room", matchDuration: Number(e.target.value) });
  });
  $("btn-family-start").addEventListener("click", () => {
    if (ns.Net.connected && ns.Net.isHost) ns.Net.send({ type: "start_match" });
  });

  // --- HUD & MODAL BUTTONS ---
  $("btn-start").addEventListener("click", startSoloMatch);
  $("radial-close").addEventListener("click", closeRadial);
  $("btn-shop").addEventListener("click", (e) => { e.stopPropagation(); if (shopOpen) closeShop(); else openShop(); });
  $("shop-close").addEventListener("click", (e) => { e.stopPropagation(); closeShop(); });
  $("shop-close-x").addEventListener("click", (e) => { e.stopPropagation(); closeShop(); });
  $("shop-menu").addEventListener("pointerdown", (e) => e.stopPropagation());
  $("shop-tabs").querySelectorAll(".shop-tab").forEach((tabBtn) => {
    tabBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      switchShopTab(tabBtn.dataset.shopTab);
    });
  });
  document.querySelectorAll(".ping-pill").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      dispatchAction("radio_ping", { kind: btn.dataset.ping });
    });
  });
  $("btn-pause").addEventListener("click", togglePause);
  $("btn-resume").addEventListener("click", togglePause);
  $("btn-restart").addEventListener("click", () => {
    if (matchMode === "solo") startSoloMatch();
    else if (matchMode === "online" && ns.Net.isHost) ns.Net.send({ type: "start_match" });
  });
  $("btn-play-again").addEventListener("click", () => {
    if (matchMode === "solo") startSoloMatch();
    else if (matchMode === "online" && ns.Net.isHost) ns.Net.send({ type: "start_match" });
  });
  $("btn-to-menu").addEventListener("click", () => {
    if (matchMode === "online" && ns.Net.isHost) ns.Net.send({ type: "return_lobby" });
    backToMenu(matchMode === "online");
  });
  $("btn-end-menu").addEventListener("click", () => {
    if (matchMode === "online" && ns.Net.isHost) ns.Net.send({ type: "return_lobby" });
    backToMenu(matchMode === "online");
  });

  $("btn-touch-toggle").addEventListener("click", () => { isTouchMode = !isTouchMode; applyTouchModeUI(); });
  $("btn-mute").addEventListener("click", () => { ns.Audio.toggleMute(); syncAudioButtons(); });
  $("btn-music").addEventListener("click", () => { ns.Audio.toggleMusicMute(); syncAudioButtons(); });
  $("btn-grain").addEventListener("click", () => $("film-overlay").classList.toggle("active"));

  $("btn-menu-radio").addEventListener("click", (e) => {
    e.stopPropagation();
    if (!menuAudioUnlocked) { unlockMenuMusic(); return; }
    ns.Audio.toggleMusicMute();
    if (!ns.Audio.musicMuted && !engine) ns.Audio.setMode("menu");
    syncAudioButtons();
  });
  $("menu-screen").addEventListener("pointerdown", (e) => {
    if (e.target && e.target.closest && e.target.closest("#btn-menu-radio")) return;
    unlockMenuMusic();
  }, { passive: true });

  $("ab-dash").addEventListener("click", () => dispatchAction("dash"));
  $("ab-rally").addEventListener("click", () => dispatchAction("rally", { tx: input.worldMouseX, ty: input.worldMouseY }));
  $("ab-ult").addEventListener("click", () => dispatchAction("ult", { tx: input.worldMouseX, ty: input.worldMouseY }));
  $("ab-drop").addEventListener("click", () => dispatchAction("reinforce"));

  function togglePause() {
    if (!engine || engine.gameOver) return;
    if (matchMode === "online") {
      // Online matches keep running on the authoritative server so nobody ever freezes!
      $("pause-screen").classList.toggle("hidden");
      return;
    }
    paused = !paused;
    $("pause-screen").classList.toggle("hidden", !paused);
    if (paused) closeRadial();
  }

  function backToMenu(openFamilyTab = false) {
    paused = false;
    closeRadial();
    closeShop();
    engine = null;
    if (menuAudioUnlocked) ns.Audio.setMode("menu");
    else ns.Audio.setMode("silent");
    syncAudioButtons();
    $("hud-top").classList.add("hidden");
    $("hud-bottom").classList.add("hidden");
    $("touch-controls").classList.add("hidden");
    $("pause-screen").classList.add("hidden");
    $("end-screen").classList.add("hidden");
    $("respawn-banner").classList.add("hidden");
    $("menu-screen").classList.remove("hidden");
    if (openFamilyTab) switchMenuTab("family");
  }

  // --- LOCAL INPUT PACKET ---
  function getLocalInputPacket() {
    let moveX = 0, moveY = 0;
    if (input.joyActive) {
      moveX = input.joyX;
      moveY = input.joyY;
    } else {
      if (input.keys["KeyW"] || input.keys["ArrowUp"]) moveY -= 1;
      if (input.keys["KeyS"] || input.keys["ArrowDown"]) moveY += 1;
      if (input.keys["KeyA"] || input.keys["ArrowLeft"]) moveX -= 1;
      if (input.keys["KeyD"] || input.keys["ArrowRight"]) moveX += 1;
    }

    const cmd = engine && engine.getLocalCommander();
    let aimAngle = cmd ? cmd.angle : 0;
    if (!isTouchMode && cmd) {
      aimAngle = Math.atan2(input.worldMouseY - cmd.y, input.worldMouseX - cmd.x);
    } else if (Math.hypot(moveX, moveY) > 0.15) {
      aimAngle = Math.atan2(moveY, moveX);
    }

    return {
      moveX: Math.round(moveX * 100) / 100,
      moveY: Math.round(moveY * 100) / 100,
      aimAngle: Math.round(aimAngle * 100) / 100,
      firing: isTouchMode ? input.touchFiring : input.mouseDown,
      autoAim: isTouchMode,
      radialOpen: input.radialOpen
    };
  }

  // --- MAIN 60 FPS RENDER & INPUT LOOP (Protected against uncaught frame errors) ---
  let lastTs = performance.now();
  function frame(ts) {
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;
    fpsFrames++;
    fpsTimer += dt;
    if (fpsTimer >= 0.5) {
      currentFps = Math.round(fpsFrames / fpsTimer);
      fpsFrames = 0;
      fpsTimer = 0;
    }

    try {
      if (engine) {
        const wm = renderer.screenToWorld(input.mouseX, input.mouseY, engine);
        input.worldMouseX = wm.x;
        input.worldMouseY = wm.y;

        const localInp = getLocalInputPacket();

        if (!paused || matchMode === "online") {
          engine.update(dt, localInp);

          audioSyncTimer += dt;
          if (audioSyncTimer >= 0.35) {
            audioSyncTimer = 0;
            const st = engine.getAudioState();
            ns.Audio.setSituation(st.situation, st.combatHeat, st.heroActive);
          }

          // Online clients send lightweight droppable input at ~14 Hz (anti-bufferbloat!)
          if (matchMode === "online") {
            netSyncTimer += dt;
            const active = localInp.firing || Math.abs(localInp.moveX) > 0.05 || Math.abs(localInp.moveY) > 0.05;
            if (netSyncTimer >= (active ? 0.07 : 0.25)) {
              netSyncTimer = 0;
              ns.Net.send({ type: "input", inp: localInp }, true);
            }
          }

          if (newsTimer > 0) {
            newsTimer -= dt;
            if (newsTimer <= 0) $("ui-newsreel").classList.add("hidden");
          }
          if (extraTimer > 0) {
            extraTimer -= dt;
            if (extraTimer <= 0) $("ui-extra-paper").classList.add("hidden");
          }
        }

        const nearestPad = engine.findNearestPlayerPad();
        renderer.render(engine, nearestPad, wm, !isTouchMode);

        hudThrottleTimer += dt;
        if (hudThrottleTimer >= 0.1) {
          hudThrottleTimer = 0;
          updateHUD(nearestPad);
        }
      }
    } catch (err) {
      console.error("Frame error:", err);
    }

    requestAnimationFrame(frame);
  }

  initPWA();
  initMenuUI();
  initTouchControls();
  applyTouchModeUI();
  syncAudioButtons();
  requestAnimationFrame(frame);
})(window.InkIron);
