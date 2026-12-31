window.InkIron = window.InkIron || {};

(function (ns) {
  ns.TEAMS = {
    ally: { id: "ally", name: "Equipo Azul", color: "#2563eb", colorLight: "#60a5fa" },
    enemy: { id: "enemy", name: "Equipo Rojo", color: "#dc2626", colorLight: "#f87171" }
  };

  ns.WORLD = {
    width: 2400,
    height: 1320,
    matchDuration: 600,
    blitzDuration: 120,
    baseIncome: 3,         // Tight passive income scaled by match duration!
    startingBolts: 140,
    reinforceCost: 190,
    reinforceCooldown: 30,
    dominationHoldSec: 45,
    dominationTargetSectors: 5
  };

  ns.getEconomyMult = function (durationSec) {
    const d = Number(durationSec) || 600;
    if (d <= 360) return 1.05;  // 5 min: Relámpago (rápida)
    if (d <= 660) return 0.55;  // 10 min: Estándar táctica
    if (d <= 960) return 0.38;  // 15 min: Guerra larga (lenta)
    return 0.28;                // 20 min: Campaña total (muy lenta)
  };

  // Tactical Field Shop (Permanent Commander upgrades + Expensive Consumable Strikes!)
  ns.SHOP = {
    upgrades: {
      weapon: { id: "weapon", icon: "🔫", name: "Armamento", desc: "+22% daño y cadencia", costs: [220, 440, 760, 1180], maxLv: 4 },
      armor:  { id: "armor",  icon: "🛡", name: "Blindaje",  desc: "+75 vida máx. y cura", costs: [200, 400, 700, 1100], maxLv: 4 },
      boots:  { id: "boots",  icon: "👟", name: "Botas",     desc: "+10% velocidad y dash", costs: [180, 360, 620, 980],  maxLv: 4 }
    },
    calls: {
      medics:  { id: "medics",  icon: "🏥", name: "Pelotón Médico",     cost: 260, cd: 26, desc: "3 Médicos de campo curan aliados en el frente." },
      bomber:  { id: "bomber",  icon: "✈️", name: "Pasada Bombarderos", cost: 540, cd: 38, desc: "Avión suelta 6 bombas sobre búnkeres y escudos." },
      tank:    { id: "tank",    icon: "🚜", name: "Tanque Express",     cost: 620, cd: 44, desc: "Despliega un tanque directo a tu posición." },
      donate:  { id: "donate",  icon: "🤝", name: "Enviar 150⚙ Aliado", cost: 150, cd: 8,  desc: "Transfiere 150 Bonos a un compañero de equipo." }
    }
  };

  // Battlefront-II style WWII Cartoon Heroes ("Ases del Frente" — Fase 2+, max 1 per team!)
  ns.HEROES = {
    pyro: {
      id: "pyro", icon: "🔥", name: 'Pyro "Lanzallamas"', short: "Lanzallamas",
      cost: 900, hp: 580, speed: 192,
      fireRate: 0.085, bulletDmg: 15, bulletSpeed: 420, bulletSpread: 0.24, bulletCount: 2,
      bulletRange: 235, bulletSplash: 34, antiArmor: true, color: "#ff6b1a",
      headline: "¡PYRO EL LANZALLAMAS ENTRA AL FRENTE!",
      desc: "Chorro continuo de fuego que derrite escuadrones y búnkeres. Débil a larga distancia."
    },
    ghost: {
      id: "ghost", icon: "🎯", name: 'El Fantasma "Sniper"', short: "Francotirador",
      cost: 850, hp: 400, speed: 224,
      fireRate: 0.82, bulletDmg: 135, bulletSpeed: 1080, bulletSpread: 0.005, bulletCount: 1,
      bulletRange: 740, bulletSplash: 0, antiArmor: true, color: "#38bdf8",
      headline: "¡EL FANTASMA FRANCOTIRADOR ACECHA EL MAPA!",
      desc: "Disparos perforantes de altísimo alcance contra torretas y comandantes. Poca vida."
    },
    colossus: {
      id: "colossus", icon: "⚙️", name: 'El Coloso "Blindado"', short: "Juggernaut",
      cost: 950, hp: 860, speed: 148,
      fireRate: 0.12, bulletDmg: 22, bulletSpeed: 640, bulletSpread: 0.09, bulletCount: 1,
      bulletRange: 440, bulletSplash: 0, antiArmor: true, color: "#f59e0b",
      headline: "¡EL COLOSO DE VAPOR MARCHA AL COMBATE!",
      desc: "Armadura pesada (860 HP) y ametralladora rotativa. Lento contra artillería y bombarderos."
    }
  };

  // 4 Strongly Asymmetric Classes / Roles with Clear Strengths & Weaknesses!
  ns.FACTIONS = {
    star: {
      id: "star",
      roleTag: "🔫 ASALTO · FLANQUEO",
      name: "Asalto · Brigada Estrella",
      short: "Asalto",
      color: "#2563eb",
      colorLight: "#60a5fa",
      helmetStyle: "m1",
      commanderName: 'Sgt. "Lucky" Mac',
      weaponName: "Subfusil Thompson",
      ultName: "Paracaidistas",
      ultDesc: "Lanza 5 paracaidistas élite detrás de las líneas.",
      perkText: "Veloz · Captura banderas +40% rápido · Generadores -20%. Débil vs blindados.",
      stats: {
        cmdHp: 250,
        cmdSpeed: 218,
        fireRate: 0.145,
        bulletDmg: 17,
        bulletSpeed: 680,
        bulletSpread: 0.06,
        bulletCount: 1,
        bulletRange: 430,
        bulletSplash: 0,
        antiArmor: false,
        captureMult: 1.4,
        healAura: 0,
        genCostMult: 0.8,
        factoryCostMult: 1.0,
        barracksRateMult: 0.88,
        structHpMult: 1.0,
        buildSpeedMult: 1.05,
        coinDropMult: 1.0,
        waveSize: 3,
        spawnMedic: false,
        genTurret: false,
        tankType: "sherman"
      }
    },
    iron: {
      id: "iron",
      roleTag: "💣 BOMBARDERO · ASEDIO",
      name: "Bombardero · Legión Hierro",
      short: "Bombardero",
      color: "#dc2626",
      colorLight: "#f87171",
      helmetStyle: "stahlhelm",
      commanderName: 'Mayor "Von Clank"',
      weaponName: "Lanzagranadas Pesado",
      ultName: "Alfombra Aérea",
      ultDesc: "Escuadrón de bombarderos arrasa la zona objetivo.",
      perkText: "Disparos explosivos anti-búnker · Estructuras +25% vida. Lento a pie.",
      stats: {
        cmdHp: 300,
        cmdSpeed: 174,
        fireRate: 0.56,
        bulletDmg: 56,
        bulletSpeed: 540,
        bulletSpread: 0.03,
        bulletCount: 1,
        bulletRange: 510,
        bulletSplash: 48,
        antiArmor: true,
        captureMult: 0.95,
        healAura: 0,
        genCostMult: 1.0,
        factoryCostMult: 1.0,
        barracksRateMult: 1.0,
        structHpMult: 1.25,
        buildSpeedMult: 1.0,
        coinDropMult: 1.0,
        waveSize: 3,
        spawnMedic: false,
        genTurret: false,
        tankType: "tiger"
      }
    },
    winter: {
      id: "winter",
      roleTag: "🚜 BLINDADO · CHATARRA",
      name: "Blindado · Martillo Invernal",
      short: "Blindado",
      color: "#d97706",
      colorLight: "#fbbf24",
      helmetStyle: "ushanka",
      commanderName: 'Comisaria "Katya"',
      weaponName: "PPSh de Tambor",
      ultName: "¡Carga Hurra!",
      ultDesc: "Acelera +45% velocidad y fuego de tropas cercanas.",
      perkText: "Tanque frontal (335 HP) · +35% Bonos por baja · Talleres -20%. Corto alcance.",
      stats: {
        cmdHp: 335,
        cmdSpeed: 194,
        fireRate: 0.25,
        bulletDmg: 14,
        bulletSpeed: 600,
        bulletSpread: 0.24,
        bulletCount: 3,
        bulletRange: 305,
        bulletSplash: 0,
        antiArmor: false,
        captureMult: 1.05,
        healAura: 0,
        genCostMult: 1.0,
        factoryCostMult: 0.8,
        barracksRateMult: 0.95,
        structHpMult: 1.0,
        buildSpeedMult: 1.05,
        coinDropMult: 1.35,
        waveSize: 4,
        spawnMedic: false,
        genTurret: false,
        tankType: "katyusha"
      }
    },
    fog: {
      id: "fog",
      roleTag: "🏥 MÉDICO · SOPORTE",
      name: "Médico · Guardia de Niebla",
      short: "Médico",
      color: "#15803d",
      colorLight: "#4ade80",
      helmetStyle: "brodie",
      commanderName: 'Doc "Pip"',
      weaponName: "Carabina Médica Sten",
      ultName: "Niebla Curativa",
      ultDesc: "Ciega torretas, cura aliados dentro y captura 2x.",
      perkText: "Cura aliados cercanos (+16 HP/s) · Cuarteles sacan Médicos · Repara +40% rápido.",
      stats: {
        cmdHp: 285,
        cmdSpeed: 202,
        fireRate: 0.34,
        bulletDmg: 28,
        bulletSpeed: 760,
        bulletSpread: 0.02,
        bulletCount: 1,
        bulletRange: 500,
        bulletSplash: 0,
        antiArmor: false,
        captureMult: 1.15,
        healAura: 165,
        genCostMult: 1.0,
        factoryCostMult: 1.0,
        barracksRateMult: 1.0,
        structHpMult: 1.12,
        buildSpeedMult: 1.4,
        coinDropMult: 1.05,
        waveSize: 3,
        spawnMedic: true,
        genTurret: true,
        tankType: "churchill"
      }
    }
  };

  // Structures now scale up to LEVEL 3 (Élite!) for real late-game economy sinks
  ns.STRUCTURES = {
    generator: {
      id: "generator", key: "1", icon: "⚡",
      name: "Generador Dínamo", lv2Name: "Turbina Doble", lv3Name: "Planta Industrial Nv3",
      cost: 120, upgradeCost: 240, lv3Cost: 460,
      buildTime: 3.4, hp: 500, lv2Hp: 850, lv3Hp: 1350,
      income: 7, lv2Income: 12, lv3Income: 18,
      desc: "Energiza el sector y produce Bonos (escala según duración de partida).",
      onlyGeneratorPad: true
    },
    barracks: {
      id: "barracks", key: "2", icon: "⛺",
      name: "Cuartel Infantería", lv2Name: "Cuartel de Asalto", lv3Name: "Cuartel Médico-Élite Nv3",
      cost: 140, upgradeCost: 250, lv3Cost: 480,
      buildTime: 3.8, hp: 560, lv2Hp: 880, lv3Hp: 1300,
      spawnInterval: 13.5, maxAlive: 5,
      desc: "Saca soldados. Nv2 añade Bazuca; Nv3 suma Médico de Pelotón + Élite."
    },
    turret: {
      id: "turret", key: "3", icon: "🎯",
      name: "Torreta Defensiva", lv2Name: "Cañón Flak Nv2", lv3Name: "Torre Antitanque Nv3",
      cost: 125, upgradeCost: 220, lv3Cost: 440,
      buildTime: 3.0, hp: 480, lv2Hp: 780, lv3Hp: 1200,
      range: 340, lv2Range: 420, lv3Range: 480,
      fireRate: 0.32, lv2FireRate: 0.65, lv3FireRate: 0.48,
      dmg: 15, lv2Dmg: 44, lv3Dmg: 64,
      desc: "Ametralladora. Nv2 perfora tanques; Nv3 fuego pesado de largo alcance."
    },
    factory: {
      id: "factory", key: "4", icon: "🚜",
      name: "Taller Blindado", lv2Name: "Fábrica Pesada", lv3Name: "Planta Súper-Tanque Nv3",
      cost: 290, upgradeCost: 440, lv3Cost: 760,
      buildTime: 5.5, hp: 680, lv2Hp: 1080, lv3Hp: 1650,
      spawnInterval: 28, maxAlive: 2,
      desc: "Produce tanques. Nv3 despliega un Súper-Tanque colosal."
    },
    bunker: {
      id: "bunker", key: "5", icon: "🛡",
      name: "Búnker de Escudo", lv2Name: "Fortín Reflector", lv3Name: "Ciudadela de Hierro Nv3",
      cost: 160, upgradeCost: 260, lv3Cost: 480,
      buildTime: 3.4, hp: 940, lv2Hp: 1480, lv3Hp: 2250,
      armorBonus: 0.30, range: 320,
      desc: "Da armadura al sector (+30%/+45% Nv3) y ralentiza atacantes."
    },
    artillery: {
      id: "artillery", key: "6", icon: "💣",
      name: "Cañón Artillería", lv2Name: "Batería de Obuses", lv3Name: "Gran Berta Nv3",
      cost: 340, upgradeCost: 480, lv3Cost: 790,
      buildTime: 6.0, hp: 540, lv2Hp: 860, lv3Hp: 1320,
      range: 1080, fireRate: 12.5, dmg: 115,
      desc: "Bombardea estructuras y escudos. Nv2 salva triple; Nv3 salva de 4 obuses."
    },
    medbay: {
      id: "medbay", key: "7", icon: "🏥",
      name: "Puesto Médico", lv2Name: "Hospital Taller Nv2", lv3Name: "Base Sanitaria Nv3",
      cost: 150, upgradeCost: 250, lv3Cost: 460,
      buildTime: 3.2, hp: 520, lv2Hp: 840, lv3Hp: 1300,
      range: 215, lv2Range: 265, lv3Range: 320,
      healRate: 18, lv2HealRate: 28, lv3HealRate: 40,
      desc: "Cura tropas/comandantes y repara tanques cercanos. Nv3 también repara edificios."
    },
    sniper: {
      id: "sniper", key: "8", icon: "🗼",
      name: "Torre de Franco", lv2Name: "Atalaya Mirilla Nv2", lv3Name: "Nido Águila Nv3",
      cost: 190, upgradeCost: 310, lv3Cost: 560,
      buildTime: 3.6, hp: 340, lv2Hp: 520, lv3Hp: 760,
      range: 560, lv2Range: 640, lv3Range: 700,
      fireRate: 2.4, lv2FireRate: 2.15, lv3FireRate: 1.9,
      dmg: 62, lv2Dmg: 85, lv3Dmg: 112,
      desc: "Largo alcance letal vs infantería/médicos (destello de aviso). Débil vs tanques y madera frágil."
    },
    propaganda: {
      id: "propaganda", key: "9", icon: "📢",
      name: "Est. Propaganda", lv2Name: "Altavoces Fervor Nv2", lv3Name: "Megáfono Supremo Nv3",
      cost: 175, upgradeCost: 290, lv3Cost: 520,
      buildTime: 3.4, hp: 380, lv2Hp: 600, lv3Hp: 920,
      range: 260, lv2Range: 320, lv3Range: 385,
      desc: "Inspira aliados (+cadencia, velocidad y captura). Nv2+ desmoraliza rivales. Sin arma propia."
    }
  };

  ns.GAME_MODES = {
    blitz: {
      id: "blitz",
      name: "⚡ Blitzkrieg",
      desc: "Rápido y explosivo · Todo a precio normal desde el segundo 0."
    },
    tactical: {
      id: "tactical",
      name: "🎖️ Guerra Táctica",
      desc: "Counters WWII, sectores ⛽/📡/🏭, fases sin candados, barriles y convoy."
    }
  };

  ns.SECTOR_PERKS = {
    fuel:     { icon: "⛽", short: "TANQUES+", desc: "Tanques +25% rápido y anula sobreprecio Fase 1" },
    radio:    { icon: "📡", short: "APOYOS+",  desc: "Apoyos -25% espera / -15% costo y Ulti +25%" },
    industry: { icon: "🏭", short: "BONOS+",   desc: "+35% Bonos por segundo en este sector" }
  };

  ns.TANKS = {
    sherman: { name: "Sherman Sonrisa", hp: 420, speed: 92, range: 270, fireRate: 1.4, dmg: 44, splash: 42, radius: 23 },
    tiger: { name: "Coloso Acero", hp: 660, speed: 66, range: 320, fireRate: 2.0, dmg: 82, splash: 58, radius: 27 },
    katyusha: { name: "Órgano de Tinta", hp: 330, speed: 86, range: 365, fireRate: 2.5, dmg: 27, burst: 3, splash: 58, radius: 22 },
    churchill: { name: "Acorazado Bulldog", hp: 620, speed: 70, range: 255, fireRate: 1.6, dmg: 50, splash: 40, healAura: 155, radius: 26 }
  };

  ns.MAPS = {
    grandfront: {
      id: "grandfront",
      name: "Gran Frente 1944 (Río y Puentes · 4v4)",
      desc: "Río central, 3 puentes de piedra, ciudad europea y 11 sectores",
      width: 3600, height: 2040, hqHp: 8500, shieldHp: 1200, shieldCount: 3, dominationTarget: 8,
      audioTheme: "grandfront",
      paperTint: "#ece1c4", roadTint: "#d5c49b", accentTint: "#c1ad81", decorType: "grandriver",
      sectors: [
        { id: "base_ally_n", name: "Base Norte Azul", x: 640, y: 610, owner: "ally", lane: "north", pads: [{ dx: -95, dy: -85, isGen: true }, { dx: 90, dy: -85, isGen: false }, { dx: 90, dy: 85, isGen: false }] },
        { id: "base_ally_s", name: "Base Sur Azul", x: 640, y: 1430, owner: "ally", lane: "south", pads: [{ dx: -95, dy: 85, isGen: true }, { dx: 90, dy: -85, isGen: false }, { dx: 90, dy: 85, isGen: false }] },
        { id: "west_n", name: "Puente Noroeste", x: 1280, y: 360, owner: "neutral", lane: "north", perk: "fuel", pads: [{ dx: 0, dy: -88, isGen: true }, { dx: -105, dy: 60, isGen: false }, { dx: 105, dy: 60, isGen: false }] },
        { id: "west_mid", name: "Bulevar Oeste", x: 1220, y: 1020, owner: "neutral", lane: "mid", pads: [{ dx: -95, dy: 0, isGen: true }, { dx: 75, dy: -85, isGen: false }, { dx: 75, dy: 85, isGen: false }] },
        { id: "west_s", name: "Trinchera Suroeste", x: 1280, y: 1680, owner: "neutral", lane: "south", perk: "radio", pads: [{ dx: 0, dy: 88, isGen: true }, { dx: -105, dy: -60, isGen: false }, { dx: 105, dy: -60, isGen: false }] },
        { id: "center", name: "Isla del Reloj", x: 1800, y: 1020, owner: "neutral", lane: "mid", isCenter: true, perk: "industry", pads: [{ dx: 0, dy: -112, isGen: true }, { dx: -120, dy: 0, isGen: false }, { dx: 120, dy: 0, isGen: false }, { dx: 0, dy: 112, isGen: false }] },
        { id: "east_n", name: "Puente Noreste", x: 2320, y: 360, owner: "neutral", lane: "north", perk: "fuel", pads: [{ dx: 0, dy: -88, isGen: true }, { dx: -105, dy: 60, isGen: false }, { dx: 105, dy: 60, isGen: false }] },
        { id: "east_mid", name: "Bulevar Este", x: 2380, y: 1020, owner: "neutral", lane: "mid", pads: [{ dx: 95, dy: 0, isGen: true }, { dx: -75, dy: -85, isGen: false }, { dx: -75, dy: 85, isGen: false }] },
        { id: "east_s", name: "Trinchera Sureste", x: 2320, y: 1680, owner: "neutral", lane: "south", perk: "radio", pads: [{ dx: 0, dy: 88, isGen: true }, { dx: -105, dy: -60, isGen: false }, { dx: 105, dy: -60, isGen: false }] },
        { id: "base_enemy_n", name: "Base Norte Roja", x: 2960, y: 610, owner: "enemy", lane: "north", pads: [{ dx: 95, dy: -85, isGen: true }, { dx: -90, dy: -85, isGen: false }, { dx: -90, dy: 85, isGen: false }] },
        { id: "base_enemy_s", name: "Base Sur Roja", x: 2960, y: 1430, owner: "enemy", lane: "south", pads: [{ dx: 95, dy: 85, isGen: true }, { dx: -90, dy: -85, isGen: false }, { dx: -90, dy: 85, isGen: false }] }
      ]
    },
    clocktower: {
      id: "clocktower",
      name: "Plaza del Reloj (Pueblo y Trigales)",
      desc: "Pueblo francés adoquinado, rotonda central y campos de trigo",
      width: 2400, height: 1320, hqHp: 4600, shieldHp: 950, shieldCount: 2, dominationTarget: 5,
      audioTheme: "clocktower",
      paperTint: "#eadcb9", roadTint: "#d3be8e", accentTint: "#c2ab78", decorType: "town",
      sectors: [
        { id: "base_ally", name: "Patio Aliado", x: 540, y: 660, owner: "ally", lane: "mid", pads: [{ dx: -95, dy: -85, isGen: true }, { dx: 85, dy: -90, isGen: false }, { dx: 85, dy: 90, isGen: false }] },
        { id: "north", name: "Ruinas Norte", x: 1200, y: 275, owner: "neutral", lane: "north", perk: "fuel", pads: [{ dx: 0, dy: -85, isGen: true }, { dx: -105, dy: 55, isGen: false }, { dx: 105, dy: 55, isGen: false }] },
        { id: "center", name: "Plaza del Reloj", x: 1200, y: 660, owner: "neutral", lane: "mid", isCenter: true, perk: "industry", pads: [{ dx: 0, dy: -105, isGen: true }, { dx: -115, dy: 0, isGen: false }, { dx: 115, dy: 0, isGen: false }, { dx: 0, dy: 105, isGen: false }] },
        { id: "south", name: "Trincheras Sur", x: 1200, y: 1045, owner: "neutral", lane: "south", perk: "radio", pads: [{ dx: 0, dy: 85, isGen: true }, { dx: -105, dy: -55, isGen: false }, { dx: 105, dy: -55, isGen: false }] },
        { id: "flank_ally", name: "Puesto Oeste", x: 850, y: 400, owner: "neutral", lane: "north", pads: [{ dx: -80, dy: -65, isGen: true }, { dx: 85, dy: 55, isGen: false }] },
        { id: "flank_enemy", name: "Puesto Este", x: 1550, y: 920, owner: "neutral", lane: "south", pads: [{ dx: 80, dy: 65, isGen: true }, { dx: -85, dy: -55, isGen: false }] },
        { id: "base_enemy", name: "Patio Rival", x: 1860, y: 660, owner: "enemy", lane: "mid", pads: [{ dx: 95, dy: -85, isGen: true }, { dx: -85, dy: -90, isGen: false }, { dx: -85, dy: 90, isGen: false }] }
      ]
    },
    snowforest: {
      id: "snowforest",
      name: "Bosque de Tinta Blanca (Lago Helado)",
      desc: "Lago congelado agrietado, bosques de pinos nevados y puentes de madera",
      width: 2400, height: 1320, hqHp: 4600, shieldHp: 950, shieldCount: 2, dominationTarget: 5,
      audioTheme: "snowforest",
      paperTint: "#f1f4f6", roadTint: "#dbe3e8", accentTint: "#c4d1da", decorType: "snow",
      sectors: [
        { id: "base_ally", name: "Campamento Oeste", x: 520, y: 660, owner: "ally", lane: "mid", pads: [{ dx: -90, dy: 80, isGen: true }, { dx: 90, dy: -80, isGen: false }, { dx: 90, dy: 80, isGen: false }] },
        { id: "north", name: "Puente Norte", x: 1200, y: 250, owner: "neutral", lane: "north", perk: "fuel", pads: [{ dx: 0, dy: -80, isGen: true }, { dx: -110, dy: 50, isGen: false }, { dx: 110, dy: 50, isGen: false }] },
        { id: "center", name: "Lago Congelado", x: 1200, y: 660, owner: "neutral", lane: "mid", isCenter: true, perk: "industry", pads: [{ dx: 0, dy: -105, isGen: true }, { dx: -115, dy: 0, isGen: false }, { dx: 115, dy: 0, isGen: false }, { dx: 0, dy: 105, isGen: false }] },
        { id: "south", name: "Puente Sur", x: 1200, y: 1070, owner: "neutral", lane: "south", perk: "radio", pads: [{ dx: 0, dy: 80, isGen: true }, { dx: -110, dy: -50, isGen: false }, { dx: 110, dy: -50, isGen: false }] },
        { id: "flank_ally", name: "Cabaña Pinos", x: 840, y: 920, owner: "neutral", lane: "south", pads: [{ dx: -80, dy: 60, isGen: true }, { dx: 85, dy: -55, isGen: false }] },
        { id: "flank_enemy", name: "Búnker Abeto", x: 1560, y: 400, owner: "neutral", lane: "north", pads: [{ dx: 80, dy: -60, isGen: true }, { dx: -85, dy: 55, isGen: false }] },
        { id: "base_enemy", name: "Campamento Este", x: 1880, y: 660, owner: "enemy", lane: "mid", pads: [{ dx: 90, dy: 80, isGen: true }, { dx: -90, dy: -80, isGen: false }, { dx: -90, dy: 80, isGen: false }] }
      ]
    },
    harbor44: {
      id: "harbor44",
      name: "Muelle 44 Nocturno (Barcos y Rieles)",
      desc: "Muelles de madera sobre agua oscura, buques atracados, rieles y grúas",
      width: 2400, height: 1320, hqHp: 4600, shieldHp: 950, shieldCount: 2, dominationTarget: 5,
      audioTheme: "harbor44",
      paperTint: "#5a6674", roadTint: "#465260", accentTint: "#3a4552", decorType: "harbor", isNight: true,
      sectors: [
        { id: "base_ally", name: "Dársena Oeste", x: 540, y: 660, owner: "ally", lane: "mid", pads: [{ dx: -90, dy: -85, isGen: true }, { dx: 85, dy: -85, isGen: false }, { dx: 85, dy: 85, isGen: false }] },
        { id: "north", name: "Grúa Norte", x: 1200, y: 280, owner: "neutral", lane: "north", perk: "fuel", pads: [{ dx: 0, dy: -85, isGen: true }, { dx: -105, dy: 55, isGen: false }, { dx: 105, dy: 55, isGen: false }] },
        { id: "center", name: "Aduana Central", x: 1200, y: 660, owner: "neutral", lane: "mid", isCenter: true, perk: "industry", pads: [{ dx: 0, dy: -105, isGen: true }, { dx: -115, dy: 0, isGen: false }, { dx: 115, dy: 0, isGen: false }, { dx: 0, dy: 105, isGen: false }] },
        { id: "south", name: "Almacén Sur", x: 1200, y: 1040, owner: "neutral", lane: "south", perk: "radio", pads: [{ dx: 0, dy: 85, isGen: true }, { dx: -105, dy: -55, isGen: false }, { dx: 105, dy: -55, isGen: false }] },
        { id: "flank_ally", name: "Faro Oeste", x: 870, y: 660, owner: "neutral", lane: "mid", pads: [{ dx: 0, dy: -85, isGen: true }, { dx: 0, dy: 85, isGen: false }] },
        { id: "flank_enemy", name: "Faro Este", x: 1530, y: 660, owner: "neutral", lane: "mid", pads: [{ dx: 0, dy: -85, isGen: true }, { dx: 0, dy: 85, isGen: false }] },
        { id: "base_enemy", name: "Dársena Este", x: 1860, y: 660, owner: "enemy", lane: "mid", pads: [{ dx: 90, dy: -85, isGen: true }, { dx: -85, dy: -85, isGen: false }, { dx: -85, dy: 85, isGen: false }] }
      ]
    }
  };
})(window.InkIron);
