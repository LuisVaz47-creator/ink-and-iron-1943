window.InkIron = window.InkIron || {};

(function (ns) {
  ns.TEAMS = {
    ally: {
      id: "ally",
      name: "Equipo Azul",
      color: "#2563eb",
      colorLight: "#60a5fa"
    },
    enemy: {
      id: "enemy",
      name: "Equipo Rojo",
      color: "#dc2626",
      colorLight: "#f87171"
    }
  };

  ns.WORLD = {
    width: 2400,
    height: 1320,
    matchDuration: 600, // 10:00 regular
    blitzDuration: 120, // 10:00 - 12:00 sudden death
    baseIncome: 12,
    startingBolts: 240,
    reinforceCost: 180,
    reinforceCooldown: 28,
    dominationHoldSec: 45,
    dominationTargetSectors: 5
  };

  ns.FACTIONS = {
    star: {
      id: "star",
      name: "Brigada Estrella",
      short: "Estrella",
      color: "#2563eb",
      colorLight: "#60a5fa",
      helmetStyle: "m1",
      commanderName: 'Sgt. "Lucky" Mac',
      weaponName: "Subfusil Thompson",
      ultName: "Paracaidistas",
      ultDesc: "Lanza 5 paracaidistas élite en el objetivo.",
      perkText: "Generadores -20% costo · Cuarteles +15% más rápidos · Tanque Sherman ágil.",
      stats: {
        cmdHp: 280,
        cmdSpeed: 202,
        fireRate: 0.16,
        bulletDmg: 18,
        bulletSpeed: 640,
        bulletSpread: 0.07,
        bulletCount: 1,
        bulletRange: 440,
        genCostMult: 0.8,
        barracksRateMult: 0.85,
        structHpMult: 1.0,
        buildSpeedMult: 1.0,
        coinDropMult: 1.0,
        waveSize: 3,
        genTurret: false,
        tankType: "sherman"
      }
    },
    iron: {
      id: "iron",
      name: "Legión de Hierro",
      short: "Hierro",
      color: "#dc2626",
      colorLight: "#f87171",
      helmetStyle: "stahlhelm",
      commanderName: 'Mayor "Von Clank"',
      weaponName: "Carabina Perforante",
      ultName: "Mortero Pesado",
      ultDesc: "Bombardeo devastador sobre el área objetivo.",
      perkText: "Estructuras +25% vida · Torretas Nv2 ralentizan · Tanque Coloso blindado.",
      stats: {
        cmdHp: 320,
        cmdSpeed: 188,
        fireRate: 0.34,
        bulletDmg: 36,
        bulletSpeed: 720,
        bulletSpread: 0.02,
        bulletCount: 1,
        bulletRange: 520,
        genCostMult: 1.0,
        barracksRateMult: 1.0,
        structHpMult: 1.25,
        buildSpeedMult: 1.0,
        coinDropMult: 1.0,
        waveSize: 3,
        genTurret: false,
        tankType: "tiger"
      }
    },
    winter: {
      id: "winter",
      name: "Martillo Invernal",
      short: "Martillo",
      color: "#d97706",
      colorLight: "#fbbf24",
      helmetStyle: "ushanka",
      commanderName: 'Comisaria "Katya"',
      weaponName: "PPSh de Tambor",
      ultName: "¡Carga Hurra!",
      ultDesc: "Acelera +45% velocidad y fuego de tus tropas cercanas.",
      perkText: "+30% Bonos por baja · Cuarteles sacan 4 soldados · Camión lanzacohetes.",
      stats: {
        cmdHp: 285,
        cmdSpeed: 210,
        fireRate: 0.27,
        bulletDmg: 13,
        bulletSpeed: 610,
        bulletSpread: 0.22,
        bulletCount: 3,
        bulletRange: 340,
        genCostMult: 1.0,
        barracksRateMult: 0.95,
        structHpMult: 0.95,
        buildSpeedMult: 1.05,
        coinDropMult: 1.35,
        waveSize: 4,
        genTurret: false,
        tankType: "katyusha"
      }
    },
    fog: {
      id: "fog",
      name: "Guardia de la Niebla",
      short: "Niebla",
      color: "#15803d",
      colorLight: "#4ade80",
      helmetStyle: "brodie",
      commanderName: 'Capitán "Pip"',
      weaponName: "Rifle Táctico Sten",
      ultName: "Niebla Londres",
      ultDesc: "Humo espeso ciega torretas enemigas y captura 2x.",
      perkText: "Construcción +35% veloz · Generadores armados · Tanque Bulldog curativo.",
      stats: {
        cmdHp: 295,
        cmdSpeed: 196,
        fireRate: 0.40,
        bulletDmg: 42,
        bulletSpeed: 800,
        bulletSpread: 0.01,
        bulletCount: 1,
        bulletRange: 560,
        genCostMult: 1.0,
        barracksRateMult: 1.0,
        structHpMult: 1.1,
        buildSpeedMult: 1.35,
        coinDropMult: 1.0,
        waveSize: 3,
        genTurret: true,
        tankType: "churchill"
      }
    }
  };

  ns.STRUCTURES = {
    generator: {
      id: "generator",
      key: "1",
      icon: "⚡",
      name: "Generador Dínamo",
      lv2Name: "Turbina Doble",
      cost: 100,
      upgradeCost: 160,
      buildTime: 3.2,
      hp: 500,
      lv2Hp: 820,
      income: 18,
      lv2Income: 34,
      desc: "Energiza el sector y produce +18 Bonos/s (+34 Nv2).",
      onlyGeneratorPad: true
    },
    barracks: {
      id: "barracks",
      key: "2",
      icon: "⛺",
      name: "Cuartel Infantería",
      lv2Name: "Cuartel de Asalto",
      cost: 120,
      upgradeCost: 190,
      buildTime: 3.8,
      hp: 560,
      lv2Hp: 860,
      spawnInterval: 13.5,
      maxAlive: 6,
      desc: "Entrena escuadrones cada 13.5s. Nv2 añade Bazuca anti-tanque."
    },
    turret: {
      id: "turret",
      key: "3",
      icon: "🎯",
      name: "Torreta Defensiva",
      lv2Name: "Cañón Flak Nv2",
      cost: 110,
      upgradeCost: 170,
      buildTime: 3.0,
      hp: 480,
      lv2Hp: 760,
      range: 340,
      lv2Range: 420,
      fireRate: 0.32,
      lv2FireRate: 0.72,
      dmg: 15,
      lv2Dmg: 44,
      desc: "Ametralladora rápida. Nv2 perfora tanques y edificios."
    },
    factory: {
      id: "factory",
      key: "4",
      icon: "🚜",
      name: "Taller Blindado",
      lv2Name: "Fábrica Pesada",
      cost: 240,
      upgradeCost: 280,
      buildTime: 5.5,
      hp: 680,
      lv2Hp: 1060,
      spawnInterval: 28,
      maxAlive: 2,
      desc: "Produce tanques de tu facción cada 28s. Nv2 despliega blindados pesados."
    },
    bunker: {
      id: "bunker",
      key: "5",
      icon: "🛡",
      name: "Búnker de Escudo",
      lv2Name: "Fortín Reflector",
      cost: 140,
      upgradeCost: 170,
      buildTime: 3.4,
      hp: 920,
      lv2Hp: 1420,
      armorBonus: 0.30,
      range: 310,
      desc: "Otorga +30% armadura a edificios del sector y bloquea fuego."
    },
    artillery: {
      id: "artillery",
      key: "6",
      icon: "💣",
      name: "Cañón Artillería",
      lv2Name: "Batería de Obuses",
      cost: 300,
      upgradeCost: 260,
      buildTime: 6.0,
      hp: 540,
      lv2Hp: 840,
      range: 1050,
      fireRate: 12.5,
      dmg: 110,
      desc: "Bombardea estructuras y escudos enemigos a gran distancia."
    }
  };

  ns.TANKS = {
    sherman: {
      name: "Sherman Sonrisa",
      hp: 420,
      speed: 88,
      range: 270,
      fireRate: 1.45,
      dmg: 44,
      splash: 42,
      radius: 23
    },
    tiger: {
      name: "Coloso Acero",
      hp: 640,
      speed: 65,
      range: 315,
      fireRate: 2.1,
      dmg: 78,
      splash: 56,
      radius: 27
    },
    katyusha: {
      name: "Órgano de Tinta",
      hp: 310,
      speed: 84,
      range: 360,
      fireRate: 2.6,
      dmg: 26,
      burst: 3,
      splash: 58,
      radius: 22
    },
    churchill: {
      name: "Acorazado Bulldog",
      hp: 600,
      speed: 68,
      range: 250,
      fireRate: 1.65,
      dmg: 50,
      splash: 40,
      healAura: 135,
      radius: 26
    }
  };

  ns.MAPS = {
    grandfront: {
      id: "grandfront",
      name: "Gran Frente 1944 (Mapa 4v4)",
      desc: "Mega-arena 3600×2040 · 11 sectores · 3 Escudos por HQ",
      width: 3600,
      height: 2040,
      hqHp: 8500,
      shieldHp: 1150,
      shieldCount: 3,
      dominationTarget: 8,
      audioTheme: "clocktower",
      paperTint: "#ece1c4",
      roadTint: "#d5c49b",
      accentTint: "#c1ad81",
      decorType: "town",
      sectors: [
        // Bases iniciales (2 por bando para que 4 jugadores no se estorben!)
        { id: "base_ally_n", name: "Base Norte Azul", x: 640, y: 610, owner: "ally", lane: "north", pads: [
          { dx: -95, dy: -85, isGen: true },
          { dx: 90, dy: -85, isGen: false },
          { dx: 90, dy: 85, isGen: false }
        ]},
        { id: "base_ally_s", name: "Base Sur Azul", x: 640, y: 1430, owner: "ally", lane: "south", pads: [
          { dx: -95, dy: 85, isGen: true },
          { dx: 90, dy: -85, isGen: false },
          { dx: 90, dy: 85, isGen: false }
        ]},
        // Frente Oeste
        { id: "west_n", name: "Puente Noroeste", x: 1280, y: 360, owner: "neutral", lane: "north", pads: [
          { dx: 0, dy: -88, isGen: true },
          { dx: -105, dy: 60, isGen: false },
          { dx: 105, dy: 60, isGen: false }
        ]},
        { id: "west_mid", name: "Bulevar Oeste", x: 1220, y: 1020, owner: "neutral", lane: "mid", pads: [
          { dx: -95, dy: 0, isGen: true },
          { dx: 75, dy: -85, isGen: false },
          { dx: 75, dy: 85, isGen: false }
        ]},
        { id: "west_s", name: "Trinchera Suroeste", x: 1280, y: 1680, owner: "neutral", lane: "south", pads: [
          { dx: 0, dy: 88, isGen: true },
          { dx: -105, dy: -60, isGen: false },
          { dx: 105, dy: -60, isGen: false }
        ]},
        // GRAN PLAZA CENTRAL
        { id: "center", name: "Gran Plaza 1944", x: 1800, y: 1020, owner: "neutral", lane: "mid", isCenter: true, pads: [
          { dx: 0, dy: -112, isGen: true },
          { dx: -120, dy: 0, isGen: false },
          { dx: 120, dy: 0, isGen: false },
          { dx: 0, dy: 112, isGen: false }
        ]},
        // Frente Este
        { id: "east_n", name: "Puente Noreste", x: 2320, y: 360, owner: "neutral", lane: "north", pads: [
          { dx: 0, dy: -88, isGen: true },
          { dx: -105, dy: 60, isGen: false },
          { dx: 105, dy: 60, isGen: false }
        ]},
        { id: "east_mid", name: "Bulevar Este", x: 2380, y: 1020, owner: "neutral", lane: "mid", pads: [
          { dx: 95, dy: 0, isGen: true },
          { dx: -75, dy: -85, isGen: false },
          { dx: -75, dy: 85, isGen: false }
        ]},
        { id: "east_s", name: "Trinchera Sureste", x: 2320, y: 1680, owner: "neutral", lane: "south", pads: [
          { dx: 0, dy: 88, isGen: true },
          { dx: -105, dy: -60, isGen: false },
          { dx: 105, dy: -60, isGen: false }
        ]},
        // Bases iniciales Rojas
        { id: "base_enemy_n", name: "Base Norte Roja", x: 2960, y: 610, owner: "enemy", lane: "north", pads: [
          { dx: 95, dy: -85, isGen: true },
          { dx: -90, dy: -85, isGen: false },
          { dx: -90, dy: 85, isGen: false }
        ]},
        { id: "base_enemy_s", name: "Base Sur Roja", x: 2960, y: 1430, owner: "enemy", lane: "south", pads: [
          { dx: 95, dy: 85, isGen: true },
          { dx: -90, dy: -85, isGen: false },
          { dx: -90, dy: 85, isGen: false }
        ]}
      ]
    },
    clocktower: {
      id: "clocktower",
      name: "Plaza del Reloj (1943)",
      desc: "Pueblo europeo en ruinas · 7 sectores clásicos",
      width: 2400,
      height: 1320,
      hqHp: 4500,
      shieldHp: 950,
      shieldCount: 2,
      dominationTarget: 5,
      audioTheme: "clocktower",
      paperTint: "#eadfc3",
      roadTint: "#d5c59e",
      accentTint: "#c4b087",
      decorType: "town",
      sectors: [
        { id: "base_ally", name: "Patio Aliado", x: 540, y: 660, owner: "ally", lane: "mid", pads: [
          { dx: -95, dy: -85, isGen: true },
          { dx: 85, dy: -90, isGen: false },
          { dx: 85, dy: 90, isGen: false }
        ]},
        { id: "north", name: "Ruinas Norte", x: 1200, y: 275, owner: "neutral", lane: "north", pads: [
          { dx: 0, dy: -85, isGen: true },
          { dx: -105, dy: 55, isGen: false },
          { dx: 105, dy: 55, isGen: false }
        ]},
        { id: "center", name: "Plaza del Reloj", x: 1200, y: 660, owner: "neutral", lane: "mid", isCenter: true, pads: [
          { dx: 0, dy: -105, isGen: true },
          { dx: -115, dy: 0, isGen: false },
          { dx: 115, dy: 0, isGen: false },
          { dx: 0, dy: 105, isGen: false }
        ]},
        { id: "south", name: "Trincheras Sur", x: 1200, y: 1045, owner: "neutral", lane: "south", pads: [
          { dx: 0, dy: 85, isGen: true },
          { dx: -105, dy: -55, isGen: false },
          { dx: 105, dy: -55, isGen: false }
        ]},
        { id: "flank_ally", name: "Puesto Oeste", x: 850, y: 400, owner: "neutral", lane: "north", pads: [
          { dx: -80, dy: -65, isGen: true },
          { dx: 85, dy: 55, isGen: false }
        ]},
        { id: "flank_enemy", name: "Puesto Este", x: 1550, y: 920, owner: "neutral", lane: "south", pads: [
          { dx: 80, dy: 65, isGen: true },
          { dx: -85, dy: -55, isGen: false }
        ]},
        { id: "base_enemy", name: "Patio Rival", x: 1860, y: 660, owner: "enemy", lane: "mid", pads: [
          { dx: 95, dy: -85, isGen: true },
          { dx: -85, dy: -90, isGen: false },
          { dx: -85, dy: 90, isGen: false }
        ]}
      ]
    },
    snowforest: {
      id: "snowforest",
      name: "Bosque de Tinta Blanca",
      desc: "Trincheras nevadas y puentes · 7 sectores",
      width: 2400,
      height: 1320,
      hqHp: 4500,
      shieldHp: 950,
      shieldCount: 2,
      dominationTarget: 5,
      audioTheme: "snowforest",
      paperTint: "#ecece6",
      roadTint: "#d7d8d0",
      accentTint: "#c2c5ba",
      decorType: "snow",
      sectors: [
        { id: "base_ally", name: "Campamento Oeste", x: 520, y: 660, owner: "ally", lane: "mid", pads: [
          { dx: -90, dy: 80, isGen: true },
          { dx: 90, dy: -80, isGen: false },
          { dx: 90, dy: 80, isGen: false }
        ]},
        { id: "north", name: "Puente Norte", x: 1200, y: 250, owner: "neutral", lane: "north", pads: [
          { dx: 0, dy: -80, isGen: true },
          { dx: -110, dy: 50, isGen: false },
          { dx: 110, dy: 50, isGen: false }
        ]},
        { id: "center", name: "Cruce Helado", x: 1200, y: 660, owner: "neutral", lane: "mid", isCenter: true, pads: [
          { dx: 0, dy: -105, isGen: true },
          { dx: -115, dy: 0, isGen: false },
          { dx: 115, dy: 0, isGen: false },
          { dx: 0, dy: 105, isGen: false }
        ]},
        { id: "south", name: "Puente Sur", x: 1200, y: 1070, owner: "neutral", lane: "south", pads: [
          { dx: 0, dy: 80, isGen: true },
          { dx: -110, dy: -50, isGen: false },
          { dx: 110, dy: -50, isGen: false }
        ]},
        { id: "flank_ally", name: "Cabaña Pinos", x: 840, y: 920, owner: "neutral", lane: "south", pads: [
          { dx: -80, dy: 60, isGen: true },
          { dx: 85, dy: -55, isGen: false }
        ]},
        { id: "flank_enemy", name: "Búnker Abeto", x: 1560, y: 400, owner: "neutral", lane: "north", pads: [
          { dx: 80, dy: -60, isGen: true },
          { dx: -85, dy: 55, isGen: false }
        ]},
        { id: "base_enemy", name: "Campamento Este", x: 1880, y: 660, owner: "enemy", lane: "mid", pads: [
          { dx: 90, dy: 80, isGen: true },
          { dx: -90, dy: -80, isGen: false },
          { dx: -90, dy: 80, isGen: false }
        ]}
      ]
    },
    harbor44: {
      id: "harbor44",
      name: "Muelle 44 (Nocturno)",
      desc: "Puerto noir con reflectores · 7 sectores",
      width: 2400,
      height: 1320,
      hqHp: 4500,
      shieldHp: 950,
      shieldCount: 2,
      dominationTarget: 5,
      audioTheme: "harbor44",
      paperTint: "#d5d3c8",
      roadTint: "#bfbca9",
      accentTint: "#a6a492",
      decorType: "harbor",
      sectors: [
        { id: "base_ally", name: "Dársena Oeste", x: 540, y: 660, owner: "ally", lane: "mid", pads: [
          { dx: -90, dy: -85, isGen: true },
          { dx: 85, dy: -85, isGen: false },
          { dx: 85, dy: 85, isGen: false }
        ]},
        { id: "north", name: "Grúa Norte", x: 1200, y: 280, owner: "neutral", lane: "north", pads: [
          { dx: 0, dy: -85, isGen: true },
          { dx: -105, dy: 55, isGen: false },
          { dx: 105, dy: 55, isGen: false }
        ]},
        { id: "center", name: "Aduana Central", x: 1200, y: 660, owner: "neutral", lane: "mid", isCenter: true, pads: [
          { dx: 0, dy: -105, isGen: true },
          { dx: -115, dy: 0, isGen: false },
          { dx: 115, dy: 0, isGen: false },
          { dx: 0, dy: 105, isGen: false }
        ]},
        { id: "south", name: "Almacén Sur", x: 1200, y: 1040, owner: "neutral", lane: "south", pads: [
          { dx: 0, dy: 85, isGen: true },
          { dx: -105, dy: -55, isGen: false },
          { dx: 105, dy: -55, isGen: false }
        ]},
        { id: "flank_ally", name: "Faro Oeste", x: 870, y: 660, owner: "neutral", lane: "mid", pads: [
          { dx: 0, dy: -85, isGen: true },
          { dx: 0, dy: 85, isGen: false }
        ]},
        { id: "flank_enemy", name: "Faro Este", x: 1530, y: 660, owner: "neutral", lane: "mid", pads: [
          { dx: 0, dy: -85, isGen: true },
          { dx: 0, dy: 85, isGen: false }
        ]},
        { id: "base_enemy", name: "Dársena Este", x: 1860, y: 660, owner: "enemy", lane: "mid", pads: [
          { dx: 90, dy: -85, isGen: true },
          { dx: -85, dy: -85, isGen: false },
          { dx: -85, dy: 85, isGen: false }
        ]}
      ]
    }
  };
})(window.InkIron);
