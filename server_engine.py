"""
INK & IRON: 1943 — Motor Autoritativo de Partida en Servidor (Python 3 stdlib)
Corre la simulación 4v4 a 20 Hz directamente en el servidor para que NINGÚN jugador
se trabe aunque alguien cambie de pestaña, bloquee su iPhone o tenga lag.
"""

import math
import random
import time

WORLD_DEFAULTS = {
    "matchDuration": 600.0,
    "blitzDuration": 120.0,
    "baseIncome": 3.0,
    "startingBolts": 140.0,
    "reinforceCost": 190.0,
    "reinforceCooldown": 30.0,
    "dominationHoldSec": 45.0,
}


def get_economy_mult(duration_sec: float) -> float:
    d = float(duration_sec or 600.0)
    if d <= 360.0:
        return 1.05   # 5 min: Relámpago (rápida)
    if d <= 660.0:
        return 0.55   # 10 min: Estándar táctica
    if d <= 960.0:
        return 0.38   # 15 min: Guerra larga (lenta)
    return 0.28       # 20 min: Campaña total (muy lenta)


SHOP_UPGRADES = {
    "weapon": [220, 440, 760, 1180],
    "armor":  [200, 400, 700, 1100],
    "boots":  [180, 360, 620, 980],
}

SHOP_CALLS = {
    "medics": {"cost": 260, "cd": 26.0},
    "bomber": {"cost": 540, "cd": 38.0},
    "tank":   {"cost": 620, "cd": 44.0},
    "donate": {"cost": 150, "cd": 8.0},
}

HEROES = {
    "pyro": {
        "id": "pyro", "name": 'Pyro "Lanzallamas"', "cost": 900, "hp": 580, "speed": 192.0,
        "fireRate": 0.085, "bulletDmg": 15.0, "bulletSpeed": 420.0, "bulletSpread": 0.24, "bulletCount": 2,
        "bulletRange": 235.0, "bulletSplash": 34.0, "antiArmor": True, "color": "#ff6b1a",
        "headline": "¡PYRO EL LANZALLAMAS ENTRA AL FRENTE!",
    },
    "ghost": {
        "id": "ghost", "name": 'El Fantasma "Sniper"', "cost": 850, "hp": 400, "speed": 224.0,
        "fireRate": 0.82, "bulletDmg": 135.0, "bulletSpeed": 1080.0, "bulletSpread": 0.005, "bulletCount": 1,
        "bulletRange": 740.0, "bulletSplash": 0.0, "antiArmor": True, "color": "#38bdf8",
        "headline": "¡EL FANTASMA FRANCOTIRADOR ACECHA EL MAPA!",
    },
    "colossus": {
        "id": "colossus", "name": 'El Coloso "Blindado"', "cost": 950, "hp": 860, "speed": 148.0,
        "fireRate": 0.12, "bulletDmg": 22.0, "bulletSpeed": 640.0, "bulletSpread": 0.09, "bulletCount": 1,
        "bulletRange": 440.0, "bulletSplash": 0.0, "antiArmor": True, "color": "#f59e0b",
        "headline": "¡EL COLOSO DE VAPOR MARCHA AL COMBATE!",
    },
}

TEAMS = {
    "ally": {"id": "ally", "name": "Equipo Azul"},
    "enemy": {"id": "enemy", "name": "Equipo Rojo"},
}

FACTIONS = {
    "star": {
        "id": "star", "name": "Asalto · Brigada Estrella", "ultName": "Paracaidistas",
        "cmdHp": 250, "cmdSpeed": 218, "fireRate": 0.145, "bulletDmg": 17, "bulletSpeed": 680,
        "bulletSpread": 0.06, "bulletCount": 1, "bulletRange": 430, "bulletSplash": 0.0, "antiArmor": False,
        "captureMult": 1.4, "healAura": 0.0, "genCostMult": 0.8, "factoryCostMult": 1.0,
        "barracksRateMult": 0.88, "structHpMult": 1.0, "buildSpeedMult": 1.05,
        "coinDropMult": 1.0, "waveSize": 3, "spawnMedic": False, "genTurret": False, "tankType": "sherman",
    },
    "iron": {
        "id": "iron", "name": "Bombardero · Legión Hierro", "ultName": "Alfombra Aérea",
        "cmdHp": 300, "cmdSpeed": 174, "fireRate": 0.56, "bulletDmg": 56, "bulletSpeed": 540,
        "bulletSpread": 0.03, "bulletCount": 1, "bulletRange": 510, "bulletSplash": 48.0, "antiArmor": True,
        "captureMult": 0.95, "healAura": 0.0, "genCostMult": 1.0, "factoryCostMult": 1.0,
        "barracksRateMult": 1.0, "structHpMult": 1.25, "buildSpeedMult": 1.0,
        "coinDropMult": 1.0, "waveSize": 3, "spawnMedic": False, "genTurret": False, "tankType": "tiger",
    },
    "winter": {
        "id": "winter", "name": "Blindado · Martillo Invernal", "ultName": "¡Carga Hurra!",
        "cmdHp": 335, "cmdSpeed": 194, "fireRate": 0.25, "bulletDmg": 14, "bulletSpeed": 600,
        "bulletSpread": 0.24, "bulletCount": 3, "bulletRange": 305, "bulletSplash": 0.0, "antiArmor": False,
        "captureMult": 1.05, "healAura": 0.0, "genCostMult": 1.0, "factoryCostMult": 0.8,
        "barracksRateMult": 0.95, "structHpMult": 1.0, "buildSpeedMult": 1.05,
        "coinDropMult": 1.35, "waveSize": 4, "spawnMedic": False, "genTurret": False, "tankType": "katyusha",
    },
    "fog": {
        "id": "fog", "name": "Médico · Guardia de Niebla", "ultName": "Niebla Curativa",
        "cmdHp": 285, "cmdSpeed": 202, "fireRate": 0.34, "bulletDmg": 28, "bulletSpeed": 760,
        "bulletSpread": 0.02, "bulletCount": 1, "bulletRange": 500, "bulletSplash": 0.0, "antiArmor": False,
        "captureMult": 1.15, "healAura": 165.0, "genCostMult": 1.0, "factoryCostMult": 1.0,
        "barracksRateMult": 1.0, "structHpMult": 1.12, "buildSpeedMult": 1.4,
        "coinDropMult": 1.05, "waveSize": 3, "spawnMedic": True, "genTurret": True, "tankType": "churchill",
    },
}

STRUCTURES = {
    "generator": {"cost": 120, "upgradeCost": 240, "lv3Cost": 460, "buildTime": 3.4, "hp": 500, "lv2Hp": 850, "lv3Hp": 1350, "income": 7, "lv2Income": 12, "lv3Income": 18, "onlyGen": True},
    "barracks": {"cost": 140, "upgradeCost": 250, "lv3Cost": 480, "buildTime": 3.8, "hp": 560, "lv2Hp": 880, "lv3Hp": 1300, "spawnInterval": 13.5, "maxAlive": 5},
    "turret": {"cost": 125, "upgradeCost": 220, "lv3Cost": 440, "buildTime": 3.0, "hp": 480, "lv2Hp": 780, "lv3Hp": 1200, "range": 340, "lv2Range": 420, "lv3Range": 480, "fireRate": 0.32, "lv2FireRate": 0.65, "lv3FireRate": 0.48, "dmg": 15, "lv2Dmg": 44, "lv3Dmg": 64},
    "factory": {"cost": 290, "upgradeCost": 440, "lv3Cost": 760, "buildTime": 5.5, "hp": 680, "lv2Hp": 1080, "lv3Hp": 1650, "spawnInterval": 28.0, "maxAlive": 2},
    "bunker": {"cost": 160, "upgradeCost": 260, "lv3Cost": 480, "buildTime": 3.4, "hp": 940, "lv2Hp": 1480, "lv3Hp": 2250, "armorBonus": 0.30, "range": 320},
    "artillery": {"cost": 340, "upgradeCost": 480, "lv3Cost": 790, "buildTime": 6.0, "hp": 540, "lv2Hp": 860, "lv3Hp": 1320, "range": 1080, "fireRate": 12.5, "dmg": 115},
    "medbay": {"cost": 150, "upgradeCost": 250, "lv3Cost": 460, "buildTime": 3.2, "hp": 520, "lv2Hp": 840, "lv3Hp": 1300, "range": 215, "lv2Range": 265, "lv3Range": 320, "healRate": 18.0, "lv2HealRate": 28.0, "lv3HealRate": 40.0},
    "sniper": {"cost": 190, "upgradeCost": 310, "lv3Cost": 560, "buildTime": 3.6, "hp": 340, "lv2Hp": 520, "lv3Hp": 760, "range": 560, "lv2Range": 640, "lv3Range": 700, "fireRate": 2.4, "lv2FireRate": 2.15, "lv3FireRate": 1.9, "dmg": 62, "lv2Dmg": 85, "lv3Dmg": 112},
    "propaganda": {"cost": 175, "upgradeCost": 290, "lv3Cost": 520, "buildTime": 3.4, "hp": 380, "lv2Hp": 600, "lv3Hp": 920, "range": 260, "lv2Range": 320, "lv3Range": 385},
}

TANKS = {
    "sherman": {"hp": 420, "speed": 88, "range": 270, "fireRate": 1.45, "dmg": 44, "splash": 42, "radius": 23, "burst": 1, "healAura": 0},
    "tiger": {"hp": 640, "speed": 65, "range": 315, "fireRate": 2.1, "dmg": 78, "splash": 56, "radius": 27, "burst": 1, "healAura": 0},
    "katyusha": {"hp": 310, "speed": 84, "range": 360, "fireRate": 2.6, "dmg": 26, "splash": 58, "radius": 22, "burst": 3, "healAura": 0},
    "churchill": {"hp": 600, "speed": 68, "range": 250, "fireRate": 1.65, "dmg": 50, "splash": 40, "radius": 26, "burst": 1, "healAura": 135},
}

MAPS = {
    "grandfront": {
        "id": "grandfront", "name": "Gran Frente 1944 (Mapa 4v4)",
        "width": 3600, "height": 2040, "hqHp": 8500, "shieldHp": 1150, "shieldCount": 3, "dominationTarget": 8,
        "sectors": [
            {"id": "base_ally_n", "name": "Base Norte Azul", "x": 640, "y": 610, "owner": "ally", "lane": "north", "pads": [(-95, -85, True), (90, -85, False), (90, 85, False)]},
            {"id": "base_ally_s", "name": "Base Sur Azul", "x": 640, "y": 1430, "owner": "ally", "lane": "south", "pads": [(-95, 85, True), (90, -85, False), (90, 85, False)]},
            {"id": "west_n", "name": "Puente Noroeste", "x": 1280, "y": 360, "owner": "neutral", "lane": "north", "perk": "fuel", "pads": [(0, -88, True), (-105, 60, False), (105, 60, False)]},
            {"id": "west_mid", "name": "Bulevar Oeste", "x": 1220, "y": 1020, "owner": "neutral", "lane": "mid", "pads": [(-95, 0, True), (75, -85, False), (75, 85, False)]},
            {"id": "west_s", "name": "Trinchera Suroeste", "x": 1280, "y": 1680, "owner": "neutral", "lane": "south", "perk": "radio", "pads": [(0, 88, True), (-105, -60, False), (105, -60, False)]},
            {"id": "center", "name": "Gran Plaza 1944", "x": 1800, "y": 1020, "owner": "neutral", "lane": "mid", "isCenter": True, "perk": "industry", "pads": [(0, -112, True), (-120, 0, False), (120, 0, False), (0, 112, False)]},
            {"id": "east_n", "name": "Puente Noreste", "x": 2320, "y": 360, "owner": "neutral", "lane": "north", "perk": "fuel", "pads": [(0, -88, True), (-105, 60, False), (105, 60, False)]},
            {"id": "east_mid", "name": "Bulevar Este", "x": 2380, "y": 1020, "owner": "neutral", "lane": "mid", "pads": [(95, 0, True), (-75, -85, False), (-75, 85, False)]},
            {"id": "east_s", "name": "Trinchera Sureste", "x": 2320, "y": 1680, "owner": "neutral", "lane": "south", "perk": "radio", "pads": [(0, 88, True), (-105, -60, False), (105, -60, False)]},
            {"id": "base_enemy_n", "name": "Base Norte Roja", "x": 2960, "y": 610, "owner": "enemy", "lane": "north", "pads": [(95, -85, True), (-90, -85, False), (-90, 85, False)]},
            {"id": "base_enemy_s", "name": "Base Sur Roja", "x": 2960, "y": 1430, "owner": "enemy", "lane": "south", "pads": [(95, 85, True), (-90, -85, False), (-90, 85, False)]},
        ],
    },
    "clocktower": {
        "id": "clocktower", "name": "Plaza del Reloj (1943)",
        "width": 2400, "height": 1320, "hqHp": 4500, "shieldHp": 950, "shieldCount": 2, "dominationTarget": 5,
        "sectors": [
            {"id": "base_ally", "name": "Patio Aliado", "x": 540, "y": 660, "owner": "ally", "lane": "mid", "pads": [(-95, -85, True), (85, -90, False), (85, 90, False)]},
            {"id": "north", "name": "Ruinas Norte", "x": 1200, "y": 275, "owner": "neutral", "lane": "north", "perk": "fuel", "pads": [(0, -85, True), (-105, 55, False), (105, 55, False)]},
            {"id": "center", "name": "Plaza del Reloj", "x": 1200, "y": 660, "owner": "neutral", "lane": "mid", "isCenter": True, "perk": "industry", "pads": [(0, -105, True), (-115, 0, False), (115, 0, False), (0, 105, False)]},
            {"id": "south", "name": "Trincheras Sur", "x": 1200, "y": 1045, "owner": "neutral", "lane": "south", "perk": "radio", "pads": [(0, 85, True), (-105, -55, False), (105, -55, False)]},
            {"id": "flank_ally", "name": "Puesto Oeste", "x": 850, "y": 400, "owner": "neutral", "lane": "north", "pads": [(-80, -65, True), (85, 55, False)]},
            {"id": "flank_enemy", "name": "Puesto Este", "x": 1550, "y": 920, "owner": "neutral", "lane": "south", "pads": [(80, 65, True), (-85, -55, False)]},
            {"id": "base_enemy", "name": "Patio Rival", "x": 1860, "y": 660, "owner": "enemy", "lane": "mid", "pads": [(95, -85, True), (-85, -90, False), (-85, 90, False)]},
        ],
    },
    "snowforest": {
        "id": "snowforest", "name": "Bosque de Tinta Blanca",
        "width": 2400, "height": 1320, "hqHp": 4500, "shieldHp": 950, "shieldCount": 2, "dominationTarget": 5,
        "sectors": [
            {"id": "base_ally", "name": "Campamento Oeste", "x": 520, "y": 660, "owner": "ally", "lane": "mid", "pads": [(-90, 80, True), (90, -80, False), (90, 80, False)]},
            {"id": "north", "name": "Puente Norte", "x": 1200, "y": 250, "owner": "neutral", "lane": "north", "perk": "fuel", "pads": [(0, -80, True), (-110, 50, False), (110, 50, False)]},
            {"id": "center", "name": "Cruce Helado", "x": 1200, "y": 660, "owner": "neutral", "lane": "mid", "isCenter": True, "perk": "industry", "pads": [(0, -105, True), (-115, 0, False), (115, 0, False), (0, 105, False)]},
            {"id": "south", "name": "Puente Sur", "x": 1200, "y": 1070, "owner": "neutral", "lane": "south", "perk": "radio", "pads": [(0, 80, True), (-110, -50, False), (110, -50, False)]},
            {"id": "flank_ally", "name": "Cabaña Pinos", "x": 840, "y": 920, "owner": "neutral", "lane": "south", "pads": [(-80, 60, True), (85, -55, False)]},
            {"id": "flank_enemy", "name": "Búnker Abeto", "x": 1560, "y": 400, "owner": "neutral", "lane": "north", "pads": [(80, -60, True), (-85, 55, False)]},
            {"id": "base_enemy", "name": "Campamento Este", "x": 1880, "y": 660, "owner": "enemy", "lane": "mid", "pads": [(90, 80, True), (-90, -80, False), (-90, 80, False)]},
        ],
    },
    "harbor44": {
        "id": "harbor44", "name": "Muelle 44 (Nocturno)",
        "width": 2400, "height": 1320, "hqHp": 4500, "shieldHp": 950, "shieldCount": 2, "dominationTarget": 5,
        "sectors": [
            {"id": "base_ally", "name": "Dársena Oeste", "x": 540, "y": 660, "owner": "ally", "lane": "mid", "pads": [(-90, -85, True), (85, -85, False), (85, 85, False)]},
            {"id": "north", "name": "Grúa Norte", "x": 1200, "y": 280, "owner": "neutral", "lane": "north", "perk": "fuel", "pads": [(0, -85, True), (-105, 55, False), (105, 55, False)]},
            {"id": "center", "name": "Aduana Central", "x": 1200, "y": 660, "owner": "neutral", "lane": "mid", "isCenter": True, "perk": "industry", "pads": [(0, -105, True), (-115, 0, False), (115, 0, False), (0, 105, False)]},
            {"id": "south", "name": "Almacén Sur", "x": 1200, "y": 1040, "owner": "neutral", "lane": "south", "perk": "radio", "pads": [(0, 85, True), (-105, -55, False), (105, -55, False)]},
            {"id": "flank_ally", "name": "Faro Oeste", "x": 870, "y": 660, "owner": "neutral", "lane": "mid", "pads": [(0, -85, True), (0, 85, False)]},
            {"id": "flank_enemy", "name": "Faro Este", "x": 1530, "y": 660, "owner": "neutral", "lane": "mid", "pads": [(0, -85, True), (0, 85, False)]},
            {"id": "base_enemy", "name": "Dársena Este", "x": 1860, "y": 660, "owner": "enemy", "lane": "mid", "pads": [(90, -85, True), (-85, -85, False), (-85, 85, False)]},
        ],
    },
}

FACTION_ORDER = ["star", "iron", "winter", "fog"]
BOT_NAMES_ALLY = ["🤖 Sgt. Mac", "🤖 Cap. Pip", "🤖 Com. Katya", "🤖 Cabo Joe"]
BOT_NAMES_ENEMY = ["🤖 Von Clank", "🤖 Barón Otto", "🤖 Cmdt. Ivan", "🤖 Mayor Rex"]
LANE_ROLES = ["mid", "north", "south", "flex"]


def dist(ax, ay, bx, by):
    return math.hypot(bx - ax, by - ay)


def clamp(v, lo, hi):
    return lo if v < lo else (hi if v > hi else v)


def angle_to(ax, ay, bx, by):
    return math.atan2(by - ay, bx - ax)


class ServerMatchEngine:
    """Authoritative 4v4 simulation running cleanly in Python on the server."""

    def __init__(self, map_id: str, difficulty: str, team_size: int, players: list[dict], match_duration: int = 600, game_mode: str = "blitz"):
        self.map_def = MAPS.get(map_id, MAPS["grandfront"])
        self.world_w = self.map_def["width"]
        self.world_h = self.map_def["height"]
        self.difficulty = difficulty if difficulty in ("easy", "normal", "hard") else "normal"
        self.game_mode = game_mode if game_mode in ("blitz", "tactical") else "blitz"
        self.team_size = team_size if team_size in (1, 2, 4) else 4
        self.match_duration = float(match_duration) if match_duration in (300, 600, 900, 1200) else 600.0

        self.time = 0.0
        self.phase = 1
        self.blitz = False
        self.game_over = False
        self.winner = None
        self.win_reason = ""
        self.domination_team = None
        self.domination_timer = 0.0

        self.income_rate = {"ally": 5, "enemy": 5}
        self.supply_timer = 50.0 if self.match_duration <= 360 else (85.0 if self.match_duration <= 660 else (110.0 if self.match_duration <= 960 else 135.0))
        self.next_id = 1

        self.pending_news: list[str] = []
        self.pending_events: list[dict] = []  # explosions, pop texts, sfx cues
        self.world_rev = 1
        self.last_static_sent = 0.0

        self.hqs = {}
        self.shield_nodes = []
        self.sectors = []
        self.pads = []
        self.commanders = []
        self.commanders_by_id = {}
        self.units = []
        self.projectiles = []
        self.coins = []
        self.crates = []
        self.barrels = []
        self.convoys = []
        self.convoy_timer = 72.0
        self.supply_drops = []
        self.smoke_zones = []
        self.mortar_strikes = []
        self.bombers = []
        self.pings = []
        self.inputs: dict[str, dict] = {}

        self._init_world(players)

    def _id(self) -> int:
        self.next_id += 1
        return self.next_id

    def _push_news(self, text: str):
        self.pending_news.append(text)

    def _push_event(self, kind: str, x: float, y: float, **extra):
        if len(self.pending_events) < 24:
            ev = {"k": kind, "x": round(x), "y": round(y)}
            ev.update(extra)
            self.pending_events.append(ev)

    def _init_world(self, players: list[dict]):
        W, H = self.world_w, self.world_h
        hq_hp = self.map_def["hqHp"]
        sh_hp = self.map_def["shieldHp"]
        sh_cnt = self.map_def["shieldCount"]

        self.hqs["ally"] = {"team": "ally", "x": 190.0, "y": H / 2.0, "radius": 66.0, "hp": float(hq_hp), "maxHp": hq_hp}
        self.hqs["enemy"] = {"team": "enemy", "x": W - 190.0, "y": H / 2.0, "radius": 66.0, "hp": float(hq_hp), "maxHp": hq_hp}

        sh_ys = [H * 0.28, H * 0.50, H * 0.72] if sh_cnt == 3 else [H / 2 - 155, H / 2 + 155]
        for sy in sh_ys:
            self.shield_nodes.append({"team": "ally", "x": 315.0, "y": float(sy), "radius": 26.0, "hp": float(sh_hp), "maxHp": sh_hp, "alive": True})
            self.shield_nodes.append({"team": "enemy", "x": W - 315.0, "y": float(sy), "radius": 26.0, "hp": float(sh_hp), "maxHp": sh_hp, "alive": True})

        for sdef in self.map_def["sectors"]:
            sec = {
                "id": sdef["id"], "name": sdef["name"], "lane": sdef.get("lane", "mid"),
                "x": float(sdef["x"]), "y": float(sdef["y"]), "radius": 138.0, "captureRadius": 98.0,
                "owner": sdef["owner"], "isCenter": bool(sdef.get("isCenter", False)),
                "perk": sdef.get("perk"),
                "captureTeam": None if sdef["owner"] == "neutral" else sdef["owner"],
                "captureProgress": 0.0 if sdef["owner"] == "neutral" else 1.0,
                "powered": False, "armorBonus": 0.0, "pads": [],
            }
            for dx, dy, is_gen in sdef["pads"]:
                pad = {
                    "id": len(self.pads), "sector": sec,
                    "x": sec["x"] + dx, "y": sec["y"] + dy,
                    "isGen": is_gen, "radius": 30.0, "structure": None,
                }
                sec["pads"].append(pad)
                self.pads.append(pad)
            self.sectors.append(sec)

        for sec in self.sectors:
            if sec["owner"] in ("ally", "enemy"):
                for p in sec["pads"]:
                    if p["isGen"]:
                        self._place_structure(p, "generator", sec["owner"], "star", instant=True)

        # Build roster + auto-fill AI bots
        ally_list = [dict(p, isBot=False) for p in players if p["team"] == "ally"][:self.team_size]
        enemy_list = [dict(p, isBot=False) for p in players if p["team"] == "enemy"][:self.team_size]

        bi = 0
        while len(ally_list) < self.team_size:
            ally_list.append({"id": f"bot_ally_{len(ally_list)+1}", "name": BOT_NAMES_ALLY[bi % 4], "team": "ally", "factionId": FACTION_ORDER[(len(ally_list)+bi) % 4], "isBot": True})
            bi += 1
        ei = 0
        while len(enemy_list) < self.team_size:
            enemy_list.append({"id": f"bot_enemy_{len(enemy_list)+1}", "name": BOT_NAMES_ENEMY[ei % 4], "team": "enemy", "factionId": FACTION_ORDER[(ei+1) % 4], "isBot": True})
            ei += 1

        for team, squad in (("ally", ally_list), ("enemy", enemy_list)):
            cnt = len(squad)
            spread = min(480.0, cnt * 110.0)
            for idx, p in enumerate(squad):
                fac = FACTIONS.get(p["factionId"], FACTIONS["star"])
                sx = 390.0 if team == "ally" else W - 390.0
                sy = H / 2.0 + (0.0 if cnt == 1 else ((idx / (cnt - 1)) - 0.5) * spread)
                cmd = {
                    "id": self._id(), "playerId": p["id"], "name": p["name"], "kind": "commander",
                    "team": team, "factionId": fac["id"], "fac": fac, "isBot": bool(p["isBot"]),
                    "laneBias": LANE_ROLES[idx % 4],
                    "bolts": WORLD_DEFAULTS["startingBolts"], "reinforceCd": 0.0,
                    "x": sx, "y": sy, "vx": 0.0, "vy": 0.0, "angle": 0.0 if team == "ally" else math.pi,
                    "radius": 20.0, "hp": float(fac["cmdHp"]), "maxHp": fac["cmdHp"], "speed": float(fac["cmdSpeed"]),
                    "fireCd": 0.0, "dashCd": 0.0, "dashTimer": 0.0, "dashAngle": 0.0,
                    "rallyCd": 0.0, "ultCharge": 20.0, "buffTimer": 0.0, "slowTimer": 0.0,
                    "up": {"w": 0, "a": 0, "b": 0},
                    "callCds": {"medics": 0.0, "bomber": 0.0, "tank": 0.0, "donate": 0.0},
                    "heroId": None, "stealthTimer": 0.0,
                    "kills": 0, "structs": 0, "heals": 0.0, "captures": 0,
                    "alive": True, "respawnTimer": 0.0,
                    "ai": {"thinkTimer": 0.3 + random.random() * 0.6, "goalX": sx, "goalY": sy, "targetPad": None, "desiredBuild": None, "strafeDir": 1 if random.random() < 0.5 else -1, "strafeTimer": 1.5},
                }
                self.commanders.append(cmd)
                self.commanders_by_id[cmd["playerId"]] = cmd
                self.units.append(cmd)

        crate_xs = [860, 1520, 1800, 2080, 2740] if W > 3000 else [720, 1020, 1200, 1380, 1680]
        crate_ys = [500, 820, 1220, 1540] if H > 1600 else [450, 870]
        for cx in crate_xs:
            for cy in crate_ys:
                self.crates.append({"x": float(cx + ((cx + cy) % 40) - 20), "y": float(cy), "radius": 17.0, "hp": 45.0, "alive": True})

        if self.is_tactical():
            b_spots = (
                [(W * 0.5 - 155, 360), (W * 0.5 + 155, 360), (W * 0.5 - 210, H * 0.5 - 95), (W * 0.5 + 210, H * 0.5 + 95),
                 (W * 0.5 - 155, 1680), (W * 0.5 + 155, 1680), (1020, H * 0.5), (W - 1020, H * 0.5)]
                if W > 3000 else
                [(W * 0.5 - 210, 290), (W * 0.5 + 210, 290), (W * 0.5 - 195, H * 0.5), (W * 0.5 + 195, H * 0.5),
                 (W * 0.5 - 210, H - 290), (W * 0.5 + 210, H - 290)]
            )
            for idx, (bx, by) in enumerate(b_spots):
                self.barrels.append({"id": idx + 1, "x": float(bx), "y": float(by), "radius": 15.0, "hp": 45.0, "maxHp": 45.0, "alive": True, "respawnTimer": 0.0})

        mode_label = "🎖️ GUERRA TÁCTICA" if self.is_tactical() else "⚡ BLITZKRIEG"
        self._push_news(f"¡{mode_label} {self.team_size}v{self.team_size} en {self.map_def['name']}! Captura sectores y enciende tus Generadores.")

    def is_tactical(self) -> bool:
        return self.game_mode == "tactical"

    def team_has_perk(self, team: str, perk: str) -> bool:
        if not self.is_tactical():
            return False
        return any(s["owner"] == team and s.get("perk") == perk for s in self.sectors)

    def get_domination_hold_sec(self) -> float:
        if not self.is_tactical():
            return WORLD_DEFAULTS["dominationHoldSec"]
        if self.match_duration >= 900.0:
            return 75.0
        if self.match_duration >= 600.0:
            return 55.0
        return 45.0

    def _call_cost(self, call_id: str, team: str) -> int:
        cdef = SHOP_CALLS.get(call_id)
        if not cdef:
            return 0
        cost = cdef["cost"]
        if call_id != "donate" and self.team_has_perk(team, "radio"):
            cost = round(cost * 0.85)
        return cost

    def _call_cd(self, call_id: str, team: str) -> float:
        cdef = SHOP_CALLS.get(call_id)
        if not cdef:
            return 0.0
        cd = cdef["cd"]
        if call_id != "donate" and self.team_has_perk(team, "radio"):
            cd = round(cd * 0.75, 1)
        return cd

    def _hero_cost(self, hero_id: str) -> int:
        hdef = HEROES.get(hero_id)
        if not hdef:
            return 900
        if self.is_tactical() and (self.phase >= 3 or self.blitz):
            return round(hdef["cost"] * 0.85)
        return hdef["cost"]

    def set_player_bot(self, player_id: str, is_bot: bool):
        cmd = self.commanders_by_id.get(player_id)
        if cmd:
            cmd["isBot"] = is_bot

    def set_input(self, player_id: str, inp: dict):
        self.inputs[player_id] = inp

    def has_active_shield(self, team: str) -> bool:
        if self.blitz:
            return False
        return any(s["team"] == team and s["alive"] for s in self.shield_nodes)

    def _struct_cost(self, type_id: str, cmd: dict, target_level: int = 1) -> int:
        sdef = STRUCTURES[type_id]
        if target_level == 3:
            base = sdef["lv3Cost"]
        elif target_level == 2:
            base = sdef["upgradeCost"]
        else:
            base = sdef["cost"]
            if type_id == "generator":
                base = round(base * cmd["fac"]["genCostMult"])
            elif type_id == "factory":
                base = round(base * cmd["fac"]["factoryCostMult"])
        if self.is_tactical():
            is_heavy = type_id in ("factory", "artillery") or target_level >= 2
            if self.phase < 2 and is_heavy:
                if not (type_id == "factory" and self.team_has_perk(cmd["team"], "fuel")):
                    base = round(base * 1.35)
            elif (self.phase >= 3 or self.blitz) and target_level == 3:
                base = round(base * 0.85)
        return base

    def _place_structure(self, pad: dict, type_id: str, team: str, fac_id: str, instant: bool = False):
        sdef = STRUCTURES[type_id]
        fac = FACTIONS.get(fac_id, FACTIONS["star"])
        max_hp = round(sdef["hp"] * fac["structHpMult"])
        build_dur = 0.0 if instant else sdef["buildTime"] / fac["buildSpeedMult"]
        pad["structure"] = {
            "type": type_id, "team": team, "factionId": fac["id"], "fac": fac, "level": 1,
            "hp": float(max_hp if instant else round(max_hp * 0.35)), "maxHp": max_hp,
            "buildTimer": build_dur, "buildTotal": max(0.1, build_dur), "built": instant,
            "powered": True, "actionTimer": sdef.get("spawnInterval", 0.9) * 0.45,
            "turretAngle": 0.0 if team == "ally" else math.pi,
        }

    def _find_nearest_pad(self, cmd: dict, max_d: float = 96.0):
        best, best_d = None, max_d
        for pad in self.pads:
            if pad["sector"]["owner"] != cmd["team"]:
                continue
            d = dist(cmd["x"], cmd["y"], pad["x"], pad["y"])
            if d < best_d:
                best_d, best = d, pad
        return best

    def handle_action(self, player_id: str, msg: dict):
        cmd = self.commanders_by_id.get(player_id)
        if not cmd or not cmd["alive"] or self.game_over:
            return
        act = msg.get("action")
        if act == "dash":
            self._trigger_dash(cmd, float(msg.get("dx", 0)), float(msg.get("dy", 0)))
        elif act == "rally":
            self._trigger_rally(cmd, msg.get("tx"), msg.get("ty"))
        elif act == "ult":
            self._trigger_ult(cmd, msg.get("tx"), msg.get("ty"))
        elif act == "reinforce":
            self._trigger_reinforce(cmd)
        elif act == "buy_upgrade":
            self._buy_upgrade(cmd, str(msg.get("stat", "")))
        elif act == "buy_call":
            self._buy_call(cmd, str(msg.get("callId", "")), msg.get("tx"), msg.get("ty"))
        elif act == "buy_hero":
            self._buy_hero(cmd, str(msg.get("heroId", "")))
        elif act == "radio_ping":
            self._radio_ping(cmd, str(msg.get("kind", "attack")))
        elif act in ("build", "upgrade", "repair", "sell"):
            pad_idx = msg.get("padIdx")
            pad = self.pads[pad_idx] if isinstance(pad_idx, int) and 0 <= pad_idx < len(self.pads) else self._find_nearest_pad(cmd)
            if not pad or pad["sector"]["owner"] != cmd["team"]:
                return
            if act == "build":
                self._build_on_pad(pad, msg.get("typeId", ""), cmd)
            elif act == "upgrade":
                self._upgrade_pad(pad, cmd)
            elif act == "repair":
                self._repair_pad(pad, cmd)
            elif act == "sell":
                self._sell_pad(pad, cmd)

    def has_team_hero(self, team: str) -> bool:
        return any(c["team"] == team and c["alive"] and c["heroId"] is not None for c in self.commanders)

    def _buy_hero(self, cmd: dict, hero_id: str):
        hdef = HEROES.get(hero_id)
        if not hdef or cmd["heroId"] is not None:
            return
        if self.phase < 2 and not self.blitz:
            return
        cost = self._hero_cost(hero_id)
        if self.has_team_hero(cmd["team"]) or cmd["bolts"] < cost:
            return
        cmd["bolts"] -= cost
        cmd["heroId"] = hero_id
        cmd["maxHp"] = hdef["hp"]
        cmd["hp"] = float(hdef["hp"])
        cmd["speed"] = float(hdef["speed"])
        self._push_event("cap", cmd["x"], cmd["y"], tm=cmd["team"], t=f"⭐ {hdef['name'].upper()}!")
        self._push_event("siren", cmd["x"], cmd["y"])
        self._push_news(f"EXTRA|{hdef['headline']}|{cmd['name']} ({TEAMS[cmd['team']]['name']}) entró al campo como Héroe As.")

    def _radio_ping(self, cmd: dict, kind: str):
        labels = {"attack": "⚔️ ¡ATAQUEN AQUÍ!", "medic": "🏥 ¡NECESITO MÉDICO!", "defend": "🛡 ¡DEFIENDAN AQUÍ!"}
        lbl = labels.get(kind, "⚔️ ¡ATAQUEN AQUÍ!")
        self.pings.append({"team": cmd["team"], "x": cmd["x"], "y": cmd["y"], "kind": kind, "label": lbl, "life": 5.5})
        self._push_event("ring", cmd["x"], cmd["y"], tm=cmd["team"])
        self._push_news(f"📻 {cmd['name']}: {lbl}")

    def _buy_upgrade(self, cmd: dict, stat: str):
        costs = SHOP_UPGRADES.get(stat)
        if not costs:
            return
        k = stat[0]  # 'w', 'a', 'b'
        cur = cmd["up"][k]
        if cur >= len(costs):
            return
        cost = costs[cur]
        if cmd["bolts"] < cost:
            return
        cmd["bolts"] -= cost
        cmd["up"][k] = cur + 1
        if stat == "armor" and not cmd["heroId"]:
            cmd["maxHp"] += 75
            cmd["hp"] = min(float(cmd["maxHp"]), cmd["hp"] + 95.0)
        elif stat == "boots" and not cmd["heroId"]:
            cmd["speed"] = round(cmd["fac"]["cmdSpeed"] * (1.0 + 0.10 * cmd["up"]["b"]))
        self._push_event("build", cmd["x"], cmd["y"], t=f"¡{stat.upper()} NV{cur+1}!")

    def _buy_call(self, cmd: dict, call_id: str, tx, ty):
        cdef = SHOP_CALLS.get(call_id)
        if not cdef:
            return
        cost = self._call_cost(call_id, cmd["team"])
        cd = self._call_cd(call_id, cmd["team"])
        if cmd["callCds"].get(call_id, 0.0) > 0 or cmd["bolts"] < cost:
            return
        if call_id == "donate":
            # Prefer a human teammate, fallback to any teammate
            mates = [c for c in self.commanders if c["team"] == cmd["team"] and c["playerId"] != cmd["playerId"]]
            human_mates = [c for c in mates if not c["isBot"]]
            recip = (human_mates or mates)[0] if (human_mates or mates) else None
            if not recip:
                return
            cmd["bolts"] -= cost
            cmd["callCds"][call_id] = cd
            recip["bolts"] += cost
            self._push_event("pop", recip["x"], recip["y"], t=f"+{cost}⚙ de {cmd['name']}")
            self._push_news(f"🤝 {cmd['name']} envió {cost} Bonos a {recip['name']}.")
            return

        cmd["bolts"] -= cost
        cmd["callCds"][call_id] = cd
        if call_id == "medics":
            for i in range(3):
                ang = math.pi * 2 * i / 3
                self._spawn_soldier(cmd["team"], cmd["factionId"], clamp(cmd["x"] + math.cos(ang) * 44, 80, self.world_w - 80), clamp(cmd["y"] + math.sin(ang) * 44, 80, self.world_h - 80), "medic", None, True)
            self._push_event("pop", cmd["x"], cmd["y"], t="¡PELOTÓN MÉDICO!")
        elif call_id == "bomber":
            bx = float(tx) if tx is not None else cmd["x"] + math.cos(cmd["angle"]) * 260
            by = float(ty) if ty is not None else cmd["y"] + math.sin(cmd["angle"]) * 260
            self._launch_bomber_run(cmd["team"], bx, by, 6)
            self._push_news(f"✈️ ¡{cmd['name']} pidió PASADA DE BOMBARDEROS!")
        elif call_id == "tank":
            self._spawn_tank(cmd["team"], cmd["factionId"], clamp(cmd["x"] + (48 if cmd["team"] == "ally" else -48), 90, self.world_w - 90), cmd["y"], 2, None)
            self._push_event("pop", cmd["x"], cmd["y"], t="¡TANQUE EXPRESS!")

    def _launch_bomber_run(self, team: str, tx: float, ty: float, bomb_count: int = 6):
        dir_x = 1.0 if team == "ally" else -1.0
        start_x = clamp(tx - dir_x * 460.0, 20.0, self.world_w - 20.0)
        self.bombers.append({"team": team, "x": start_x, "y": ty, "vx": dir_x * 520.0, "vy": 0.0, "angle": 0.0 if dir_x > 0 else math.pi, "life": 2.4})
        for i in range(bomb_count):
            ox = (i - (bomb_count - 1) / 2.0) * 68.0 * dir_x
            oy = (random.random() - 0.5) * 75.0
            dly = 0.65 + i * 0.20
            self.mortar_strikes.append({"team": team, "x": clamp(tx + ox, 60, self.world_w - 60), "y": clamp(ty + oy, 60, self.world_h - 60), "delay": dly, "maxDelay": dly, "radius": 82.0, "dmg": 165.0})
        self._push_event("siren", tx, ty)

    def _build_on_pad(self, pad: dict, type_id: str, cmd: dict) -> bool:
        if type_id not in STRUCTURES or pad["structure"] is not None:
            return False
        if pad["isGen"] and type_id != "generator":
            return False
        if not pad["isGen"] and type_id == "generator":
            return False
        cost = self._struct_cost(type_id, cmd, 1)
        if cmd["bolts"] < cost:
            return False
        cmd["bolts"] -= cost
        cmd["structs"] += 1
        self._place_structure(pad, type_id, cmd["team"], cmd["factionId"], False)
        self._push_event("build", pad["x"], pad["y"], t=f"-{cost} ⚙")
        return True

    def _upgrade_pad(self, pad: dict, cmd: dict) -> bool:
        st = pad["structure"]
        if not st or st["team"] != cmd["team"] or not st["built"] or st["level"] >= 3:
            return False
        next_lv = st["level"] + 1
        cost = self._struct_cost(st["type"], cmd, next_lv)
        if cmd["bolts"] < cost:
            return False
        cmd["bolts"] -= cost
        st["level"] = next_lv
        hp_key = "lv3Hp" if next_lv == 3 else "lv2Hp"
        new_max = round(STRUCTURES[st["type"]][hp_key] * st["fac"]["structHpMult"])
        st["hp"] += (new_max - st["maxHp"])
        st["maxHp"] = new_max
        self._push_event("build", pad["x"], pad["y"], t=f"¡NIVEL {next_lv}!")
        if st["type"] == "propaganda":
            slogans = {2: "📢 ¡NI UN PASO ATRÁS! ¡FUEGO!", 3: "📢 ¡GLORIA ETERNA AL ENGRANAJE!"}
            self._push_event("prop", pad["x"], pad["y"], lv=next_lv, t=slogans.get(next_lv, "📢 ¡A LAS ARMAS!"))
        return True

    def _repair_pad(self, pad: dict, cmd: dict) -> bool:
        st = pad["structure"]
        if not st or st["team"] != cmd["team"] or not st["built"] or st["hp"] >= st["maxHp"]:
            return False
        cost = max(25, round(80 * (1.0 - st["hp"] / st["maxHp"])))
        if cmd["bolts"] < cost:
            return False
        cmd["bolts"] -= cost
        st["hp"] = float(st["maxHp"])
        self._push_event("build", pad["x"], pad["y"], t="REPARADO")
        return True

    def _sell_pad(self, pad: dict, cmd: dict) -> bool:
        st = pad["structure"]
        if not st or st["team"] != cmd["team"]:
            return False
        refund = round(self._struct_cost(st["type"], cmd, False) * 0.5)
        cmd["bolts"] += refund
        pad["structure"] = None
        self._push_event("pop", pad["x"], pad["y"], t=f"+{refund} ⚙")
        return True

    def _trigger_dash(self, cmd: dict, dx: float, dy: float):
        if cmd["dashCd"] > 0:
            return
        d = math.hypot(dx, dy)
        cmd["dashAngle"] = math.atan2(dy, dx) if d > 0.1 else cmd["angle"]
        cmd["dashTimer"] = 0.22
        cmd["dashCd"] = 2.8
        self._push_event("puff", cmd["x"], cmd["y"])

    def _trigger_rally(self, cmd: dict, tx, ty):
        if cmd["rallyCd"] > 0:
            return
        cmd["rallyCd"] = 5.0
        rx = float(tx) if tx is not None else cmd["x"] + math.cos(cmd["angle"]) * 260
        ry = float(ty) if ty is not None else cmd["y"] + math.sin(cmd["angle"]) * 260
        for u in self.units:
            if u["alive"] and u["team"] == cmd["team"] and u["kind"] != "commander":
                if dist(cmd["x"], cmd["y"], u["x"], u["y"]) < 520:
                    u["rallyX"], u["rallyY"], u["rallyTimer"] = rx, ry, 8.0
        self._push_event("ring", rx, ry, tm=cmd["team"])

    def _trigger_reinforce(self, cmd: dict):
        if cmd["reinforceCd"] > 0 or cmd["bolts"] < WORLD_DEFAULTS["reinforceCost"]:
            return
        cmd["bolts"] -= WORLD_DEFAULTS["reinforceCost"]
        cmd["reinforceCd"] = WORLD_DEFAULTS["reinforceCooldown"]
        for i in range(4):
            ang = math.pi * 2 * i / 4
            self._spawn_soldier(cmd["team"], cmd["factionId"], clamp(cmd["x"] + math.cos(ang) * 48, 80, self.world_w - 80), clamp(cmd["y"] + math.sin(ang) * 48, 80, self.world_h - 80), "bazooka" if i == 0 else "rifle", None, True)
        self._push_event("pop", cmd["x"], cmd["y"], t="¡REFUERZOS!")

    def _trigger_ult(self, cmd: dict, tx, ty):
        if cmd["ultCharge"] < 100.0:
            return
        cmd["ultCharge"] = 0.0
        fid = cmd["factionId"]
        ux = float(tx) if tx is not None else cmd["x"] + math.cos(cmd["angle"]) * 240
        uy = float(ty) if ty is not None else cmd["y"] + math.sin(cmd["angle"]) * 240

        if fid == "star":
            for i in range(5):
                ang = math.pi * 2 * i / 5
                self._spawn_soldier(cmd["team"], fid, clamp(ux + math.cos(ang) * 44, 90, self.world_w - 90), clamp(uy + math.sin(ang) * 44, 90, self.world_h - 90), "bazooka" if i < 2 else "elite", None, True)
            self._push_event("pop", ux, uy, t="¡PARACAIDISTAS!")
        elif fid == "iron":
            self._launch_bomber_run(cmd["team"], ux, uy, 7)
            self._push_event("pop", ux, uy, t="¡ALFOMBRA AÉREA!")
        elif fid == "winter":
            cmd["buffTimer"] = 8.5
            for u in self.units:
                if u["alive"] and u["team"] == cmd["team"] and dist(cmd["x"], cmd["y"], u["x"], u["y"]) < 620:
                    u["buffTimer"] = 8.5
            self._push_event("ring", cmd["x"], cmd["y"], tm=cmd["team"])
            self._push_event("pop", cmd["x"], cmd["y"], t="¡CARGA HURRA!")
        elif fid == "fog":
            self.smoke_zones.append({"team": cmd["team"], "x": clamp(ux, 100, self.world_w - 100), "y": clamp(uy, 100, self.world_h - 100), "radius": 215.0, "timer": 9.5})
            self._push_event("pop", ux, uy, t="¡NIEBLA DE LONDRES!")

        self._push_news(f"¡{cmd['name']} activó {cmd['fac']['ultName'].upper()}!")

    def _spawn_soldier(self, team: str, fac_id: str, x: float, y: float, role: str, pad_id, drop: bool):
        is_baz = role == "bazooka"
        is_el = role == "elite"
        is_med = role == "medic"
        hp = 140.0 if is_el else (115.0 if is_med else (108.0 if is_baz else 92.0))
        self.units.append({
            "id": self._id(), "kind": "infantry", "role": role, "team": team, "factionId": fac_id, "sourcePadId": pad_id,
            "x": x, "y": y, "angle": 0.0 if team == "ally" else math.pi, "radius": 13.0,
            "hp": hp, "maxHp": int(hp), "speed": 112.0 if (is_el or is_med) else 95.0,
            "range": 255.0 if is_baz else 210.0, "fireRate": 1.75 if is_baz else (0.42 if is_el else 0.72),
            "fireCd": random.random() * 0.3, "dmg": 44.0 if is_baz else (15.0 if is_el else (9.0 if is_med else 11.0)),
            "antiArmor": is_baz, "alive": True, "chuteTimer": 1.0 if drop else 0.0,
            "buffTimer": 0.0, "slowTimer": 0.0, "rallyTimer": 0.0, "rallyX": 0.0, "rallyY": 0.0,
        })

    def _spawn_tank(self, team: str, fac_id: str, x: float, y: float, level: int, pad_id):
        fac = FACTIONS.get(fac_id, FACTIONS["star"])
        tkey = fac["tankType"]
        tdef = TANKS[tkey]
        hm = 1.95 if level >= 3 else (1.42 if level == 2 else 1.0)
        dm = 1.55 if level >= 3 else (1.28 if level == 2 else 1.0)
        rad_add = 7 if level >= 3 else (3 if level == 2 else 0)
        hp = round(tdef["hp"] * hm)
        fuel_spd = 1.10 if self.team_has_perk(team, "fuel") else 1.0
        self.units.append({
            "id": self._id(), "kind": "tank", "tankType": tkey, "level": level, "team": team, "factionId": fac_id, "sourcePadId": pad_id,
            "x": x, "y": y, "angle": 0.0 if team == "ally" else math.pi, "turretAngle": 0.0 if team == "ally" else math.pi,
            "radius": float(tdef["radius"] + rad_add), "hp": float(hp), "maxHp": hp,
            "speed": float(round(tdef["speed"] * (0.9 if level >= 3 else 1.0) * fuel_spd)), "range": float(tdef["range"] + (30 if level >= 3 else 0)), "fireRate": float(tdef["fireRate"]),
            "fireCd": 0.4, "dmg": round(tdef["dmg"] * dm),
            "splash": float(tdef["splash"] + (14 if level >= 3 else 0)), "burst": tdef["burst"], "healAura": float(tdef["healAura"]),
            "antiArmor": True, "alive": True, "chuteTimer": 0.0,
            "buffTimer": 0.0, "slowTimer": 0.0, "rallyTimer": 0.0, "rallyX": 0.0, "rallyY": 0.0,
        })
        self._push_event("puff", x, y)

    # =========================================================================
    #  MAIN 20 Hz SERVER TICK
    # =========================================================================
    def tick(self, dt: float):
        if self.game_over:
            return
        dt = min(dt, 0.08)
        self.time += dt

        # Phases scaled proportionally to selected match duration (5, 10, 15, or 20 min!)
        if self.time >= self.match_duration and not self.blitz:
            self.blitz = True
            self.phase = 4
            self._push_news("EXTRA|¡ÚLTIMA EDICIÓN · MUERTE SÚBITA!|¡Cayeron los escudos de los HQ! Ingresos al máximo y velocidad 2x.")
            self._push_event("siren", self.world_w / 2, self.world_h / 2)
        elif self.time >= self.match_duration * 0.62 and self.phase < 3:
            self.phase = 3
            self._push_news("EXTRA|¡FASE 3: ASALTO FINAL AL HQ!|Generadores +20% · Héroes Ases listos en la Tienda (B).")
        elif self.time >= self.match_duration * 0.22 and self.phase < 2:
            self.phase = 2
            self._push_news("EXTRA|¡FASE 2: HÉROES ASES DESBLOQUEADOS!|Ya puedes pedir al Lanzallamas, Francotirador o Coloso en la Tienda (B).")

        self._update_sectors_and_income(dt)
        self._update_supply_drops(dt)
        self._update_tactical_objects(dt)
        self._update_specials(dt)

        for cmd in self.commanders:
            self._tick_cmd_timers(cmd, dt)
            if not cmd["alive"]:
                continue
            if cmd["isBot"]:
                self._update_bot_cmd(cmd, dt)
            else:
                self._update_human_cmd(cmd, dt, self.inputs.get(cmd["playerId"], {}))

        self._update_structures(dt)
        self._update_units(dt)
        self._update_projectiles(dt)
        self._update_coins(dt)
        self._check_win()

    def _update_sectors_and_income(self, dt: float):
        ally_cnt = enemy_cnt = 0
        for sec in self.sectors:
            gen_pad = next((p for p in sec["pads"] if p["isGen"]), None)
            sec["powered"] = bool(gen_pad and gen_pad["structure"] and gen_pad["structure"]["built"] and gen_pad["structure"]["team"] == sec["owner"])
            bunk_lv = max((p["structure"]["level"] for p in sec["pads"] if p["structure"] and p["structure"]["built"] and p["structure"]["type"] == "bunker" and p["structure"]["team"] == sec["owner"]), default=0)
            sec["armorBonus"] = 0.45 if bunk_lv >= 3 else (0.30 if bunk_lv >= 1 else 0.0)
            for p in sec["pads"]:
                if p["structure"]:
                    p["structure"]["powered"] = True if p["isGen"] else sec["powered"]

            aw = ew = 0.0
            for u in self.units:
                if not u["alive"] or u.get("chuteTimer", 0) > 0:
                    continue
                if dist(u["x"], u["y"], sec["x"], sec["y"]) <= sec["captureRadius"]:
                    w = (1.8 * u["fac"]["captureMult"]) if u["kind"] == "commander" else (1.2 if u["kind"] == "tank" else 0.7)
                    if u.get("moralTimer", 0.0) > 0:
                        w *= 1.30
                    if u["team"] == "ally":
                        aw += w
                    else:
                        ew += w

            has_def = any(p["structure"] and p["structure"]["team"] == sec["owner"] and sec["owner"] != "neutral" for p in sec["pads"])
            has_fort = any(p["structure"] and p["structure"]["built"] and p["structure"]["type"] in ("turret", "bunker") and p["structure"]["team"] == sec["owner"] and sec["owner"] != "neutral" for p in sec["pads"])
            def_slow = 0.42 if (self.is_tactical() and has_fort) else (0.55 if has_def else 1.0)
            cap_base = 0.17 if self.is_tactical() else 0.20
            asm = esm = 1.0
            for z in self.smoke_zones:
                if dist(z["x"], z["y"], sec["x"], sec["y"]) < z["radius"]:
                    if z["team"] == "ally":
                        asm = 2.0
                    else:
                        esm = 2.0

            if aw > 0 and ew == 0 and sec["owner"] != "ally":
                spd = cap_base * min(2.4, 0.7 + aw * 0.35) * def_slow * asm
                if sec["owner"] == "enemy":
                    sec["captureProgress"] -= spd * dt
                    if sec["captureProgress"] <= 0:
                        sec["captureProgress"], sec["owner"], sec["captureTeam"] = 0.0, "neutral", "ally"
                else:
                    sec["captureTeam"] = "ally"
                    sec["captureProgress"] = min(1.0, sec["captureProgress"] + spd * dt)
                    if sec["captureProgress"] >= 1.0:
                        self._complete_capture(sec, "ally")
            elif ew > 0 and aw == 0 and sec["owner"] != "enemy":
                spd = cap_base * min(2.4, 0.7 + ew * 0.35) * def_slow * esm
                if sec["owner"] == "ally":
                    sec["captureProgress"] -= spd * dt
                    if sec["captureProgress"] <= 0:
                        sec["captureProgress"], sec["owner"], sec["captureTeam"] = 0.0, "neutral", "enemy"
                else:
                    sec["captureTeam"] = "enemy"
                    sec["captureProgress"] = min(1.0, sec["captureProgress"] + spd * dt)
                    if sec["captureProgress"] >= 1.0:
                        self._complete_capture(sec, "enemy")

            if sec["owner"] == "ally":
                ally_cnt += 1
            elif sec["owner"] == "enemy":
                enemy_cnt += 1

        econ_mult = get_economy_mult(self.match_duration)
        for team in ("ally", "enemy"):
            rate = WORLD_DEFAULTS["baseIncome"]
            for p in self.pads:
                st = p["structure"]
                if st and st["built"] and st["team"] == team and st["type"] == "generator":
                    gdef = STRUCTURES["generator"]
                    ginc = gdef["lv3Income"] if st["level"] >= 3 else (gdef["lv2Income"] if st["level"] == 2 else gdef["income"])
                    if p["sector"]["isCenter"]:
                        ginc *= 1.35 if self.is_tactical() else 1.30
                    if self.team_size >= 4:
                        ginc *= 0.34
                    rate += ginc
            rate *= econ_mult
            if self.phase >= 3:
                rate *= 1.25 if self.is_tactical() else 1.20
            if self.blitz:
                rate *= 1.85
            diff = (enemy_cnt - ally_cnt) if team == "ally" else (ally_cnt - enemy_cnt)
            if diff >= 2:
                rate *= 1.15
            self.income_rate[team] = max(1, round(rate))

        for cmd in self.commanders:
            r = float(self.income_rate[cmd["team"]])
            if cmd["heroId"]:
                r *= 0.50  # Hero trade-off: 50% passive bolts while transformed!
            if cmd["isBot"]:
                tier = self._bot_tier(cmd)
                if tier == "hostile":
                    if self.difficulty == "easy":
                        r *= 0.62
                    elif self.difficulty == "normal":
                        r *= 1.06
                    elif self.difficulty == "hard":
                        r *= 1.26
                elif tier == "friendly":
                    if self.difficulty == "normal":
                        r *= 0.96
                    elif self.difficulty == "hard":
                        r *= 0.94
                else:
                    if self.difficulty == "easy":
                        r *= 0.78
                    elif self.difficulty == "hard":
                        r *= 1.15
            cmd["bolts"] += r * dt

        dom_t = self.map_def["dominationTarget"]
        dom_hold = int(self.get_domination_hold_sec())
        if ally_cnt >= dom_t:
            if self.domination_team != "ally":
                self.domination_team, self.domination_timer = "ally", 0.0
                self._push_news(f"EXTRA|¡DOMINACIÓN DEL EQUIPO AZUL!|Mantener {dom_t} sectores por {dom_hold}s para ganar la guerra.")
            self.domination_timer += dt
        elif enemy_cnt >= dom_t:
            if self.domination_team != "enemy":
                self.domination_team, self.domination_timer = "enemy", 0.0
                self._push_news(f"EXTRA|¡DOMINACIÓN DEL EQUIPO ROJO!|¡Recuperen territorio antes de {dom_hold}s!")
            self.domination_timer += dt
        else:
            self.domination_team, self.domination_timer = None, 0.0

    def _complete_capture(self, sec: dict, team: str):
        sec["owner"], sec["captureTeam"], sec["captureProgress"] = team, team, 1.0
        econ_mult = get_economy_mult(self.match_duration)
        bonus = max(25, round((150 if sec["isCenter"] else 85) * econ_mult))
        for cmd in self.commanders:
            if cmd["team"] != team:
                continue
            near = dist(cmd["x"], cmd["y"], sec["x"], sec["y"]) < 260
            cmd["bolts"] += bonus if near else round(bonus * 0.30)
            if near:
                cmd["captures"] += 1
                cmd["ultCharge"] = min(100.0, cmd["ultCharge"] + 16.0)
        for p in sec["pads"]:
            if p["structure"] and p["structure"]["team"] != team:
                self._push_event("boom", p["x"], p["y"], r=45)
                p["structure"] = None
        if self.is_tactical() and sec.get("perk"):
            perk_msgs = {
                "radio": f"📡 ¡RADAR UAV ACTIVADO ({TEAMS[team]['name']})! Enemigos revelados en minimapa + Apoyos -15%/-25%.",
                "fuel": f"⛽ ¡DEPÓSITO TOMADO ({TEAMS[team]['name']})! Tanques +25% más rápido y sin sobreprecio.",
                "industry": f"🏭 ¡CENTRO INDUSTRIAL ({TEAMS[team]['name']})! Generador +35% Bonos.",
            }
            self._push_news(perk_msgs.get(sec["perk"], f"¡{TEAMS[team]['name']} capturó {sec['name']} (+{bonus} ⚙)!"))
        else:
            self._push_news(f"¡{TEAMS[team]['name']} capturó {sec['name']} (+{bonus} ⚙)!")
        self._push_event("cap", sec["x"], sec["y"], tm=team, t=f"+{bonus} ⚙")

    def _update_supply_drops(self, dt: float):
        econ_mult = get_economy_mult(self.match_duration)
        drop_val = max(60, round(180 * econ_mult))
        self.supply_timer -= dt
        if self.supply_timer <= 0:
            self.supply_timer = 55.0 if self.match_duration <= 360 else (90.0 if self.match_duration <= 660 else (115.0 if self.match_duration <= 960 else 140.0))
            cnt = 2 if self.team_size >= 4 else 1
            ac = sum(1 for s in self.sectors if s["owner"] == "ally")
            ec = sum(1 for s in self.sectors if s["owner"] == "enemy")
            bias = clamp((ec - ac) * -65.0, -180.0, 180.0)
            for k in range(cnt):
                dx = self.world_w / 2.0 + bias + (random.random() - 0.5) * 140
                dy = self.world_h / 2.0 + ((-240 if k == 0 else 240) if cnt == 2 else 0) + (random.random() - 0.5) * 180
                self.supply_drops.append({"x": dx, "y": dy, "altitude": 220.0, "landed": False})
            self._push_news(f"¡CAJAS DE SUMINISTROS EN PARACAÍDAS! Corre al centro por +{drop_val} Bonos.")

        kept = []
        for d in self.supply_drops:
            if not d["landed"]:
                d["altitude"] -= 95.0 * dt
                if d["altitude"] <= 0:
                    d["altitude"], d["landed"] = 0.0, True
                kept.append(d)
            else:
                taken = False
                for cmd in self.commanders:
                    if cmd["alive"] and dist(cmd["x"], cmd["y"], d["x"], d["y"]) < 46:
                        cmd["bolts"] += drop_val
                        cmd["ultCharge"] = min(100.0, cmd["ultCharge"] + 25.0)
                        self._push_event("cap", d["x"], d["y"], tm=cmd["team"], t=f"{cmd['name']} +{drop_val} ⚙")
                        taken = True
                        break
                if not taken:
                    kept.append(d)
        self.supply_drops = kept

    def _update_tactical_objects(self, dt: float):
        if not self.is_tactical():
            return
        for b in self.barrels:
            if not b["alive"]:
                b["respawnTimer"] -= dt
                if b["respawnTimer"] <= 0:
                    b["alive"] = True
                    b["hp"] = b["maxHp"]
                    self._push_event("puff", b["x"], b["y"])

        self.convoy_timer -= dt
        if self.convoy_timer <= 0 and not self.convoys:
            self.convoy_timer = 105.0
            from_top = random.random() < 0.5
            hp = float(480 + (self.phase - 1) * 140)
            sy = 95.0 if from_top else self.world_h - 95.0
            ey = self.world_h - 95.0 if from_top else 95.0
            self.convoys.append({
                "id": self._id(), "x": self.world_w * 0.5, "y": sy, "targetY": ey,
                "dir": 1.0 if from_top else -1.0, "angle": (math.pi / 2) if from_top else (-math.pi / 2),
                "speed": 58.0, "radius": 26.0, "hp": hp, "maxHp": int(hp), "alive": True,
            })
            self._push_news("🚚 ¡CONVOY BLINDADO DE SUMINISTROS CRUZANDO EL CENTRO! Destrúyelo por +240 Bonos y reparación.")

        kept_c = []
        for cv in self.convoys:
            cv["y"] += cv["dir"] * cv["speed"] * dt
            done = (cv["y"] >= cv["targetY"]) if cv["dir"] > 0 else (cv["y"] <= cv["targetY"])
            if cv["alive"] and not done:
                kept_c.append(cv)
        self.convoys = kept_c

    def _detonate_barrel(self, b: dict, attacker_team: str):
        if not b["alive"]:
            return
        b["alive"] = False
        b["respawnTimer"] = 65.0
        self._push_event("boom", b["x"], b["y"], r=105, t="💥 ¡BOOM!")
        for u in self.units:
            if not u["alive"] or u.get("chuteTimer", 0) > 0:
                continue
            d = dist(b["x"], b["y"], u["x"], u["y"])
            if d <= 118.0 + u["radius"]:
                self._damage_unit(u, 190.0 * (1.0 - (d / (118.0 + u["radius"])) * 0.35), attacker_team, None, True)
        for ob in self.barrels:
            if ob["alive"] and ob is not b and dist(b["x"], b["y"], ob["x"], ob["y"]) < 135.0:
                self._detonate_barrel(ob, attacker_team)

    def _destroy_convoy(self, cv: dict, attacker_team: str, owner_cmd):
        if not cv["alive"]:
            return
        cv["alive"] = False
        reward = max(120, round(240 * clamp(get_economy_mult(self.match_duration) + 0.2, 0.55, 1.1)))
        self._push_event("boom", cv["x"], cv["y"], r=78, t=f"🚚 +{reward}⚙ + REPARACIÓN!")
        self._spawn_coins(cv["x"], cv["y"], 8, max(10, round(reward / 8)))
        for cmd in self.commanders:
            if cmd["team"] == attacker_team:
                cmd["bolts"] += round(reward * 0.45)
                cmd["ultCharge"] = min(100.0, cmd["ultCharge"] + 18.0)
        for u in self.units:
            if u["alive"] and u["team"] == attacker_team and dist(cv["x"], cv["y"], u["x"], u["y"]) < 420.0:
                u["hp"] = min(float(u["maxHp"]), u["hp"] + float(u["maxHp"]) * 0.45)
        who = owner_cmd["name"] if owner_cmd else TEAMS[attacker_team]["name"]
        self._push_news(f"🚚 ¡{who} saqueó el Convoy Blindado (+{reward} ⚙ y reparación)!")

    def _update_specials(self, dt: float):
        # Healing Fog heals allies inside!
        for z in self.smoke_zones:
            for u in self.units:
                if u["alive"] and u["team"] == z["team"] and dist(u["x"], u["y"], z["x"], z["y"]) < z["radius"]:
                    u["hp"] = min(float(u["maxHp"]), u["hp"] + 14.0 * dt)
        self.smoke_zones = [z for z in self.smoke_zones if (z.__setitem__("timer", z["timer"] - dt) or z["timer"] > 0)]

        kept_b = []
        for b in self.bombers:
            b["x"] += b["vx"] * dt
            b["y"] += b["vy"] * dt
            b["life"] -= dt
            if b["life"] > 0:
                kept_b.append(b)
        self.bombers = kept_b

        kept_m = []
        for m in self.mortar_strikes:
            m["delay"] -= dt
            if m["delay"] <= 0:
                self._deal_area_damage(m["x"], m["y"], m["radius"], m["dmg"], m["team"], True)
                self._push_event("boom", m["x"], m["y"], r=int(m["radius"]))
            else:
                kept_m.append(m)
        self.mortar_strikes = kept_m
        self.pings = [p for p in self.pings if (p.__setitem__("life", p["life"] - dt) or p["life"] > 0)]

    def _tick_cmd_timers(self, cmd: dict, dt: float):
        for k in ("fireCd", "dashCd", "dashTimer", "rallyCd", "reinforceCd", "buffTimer", "slowTimer", "stealthTimer"):
            cmd[k] = max(0.0, cmd[k] - dt)
        cmd["moralTimer"] = max(0.0, cmd.get("moralTimer", 0.0) - dt)
        cmd["demoralTimer"] = max(0.0, cmd.get("demoralTimer", 0.0) - dt)
        for ck in cmd["callCds"]:
            cmd["callCds"][ck] = max(0.0, cmd["callCds"][ck] - dt)
        if cmd["alive"]:
            radio_ult = 1.25 if self.team_has_perk(cmd["team"], "radio") else 1.0
            cmd["ultCharge"] = min(100.0, cmd["ultCharge"] + dt * 1.45 * radio_ult)
            # Medic Commander healing aura!
            if cmd["fac"]["healAura"] > 0 and not cmd["heroId"]:
                rad = cmd["fac"]["healAura"]
                for ally in self.units:
                    if ally["alive"] and ally["team"] == cmd["team"] and ally["id"] != cmd["id"] and ally["hp"] < ally["maxHp"] and dist(cmd["x"], cmd["y"], ally["x"], ally["y"]) < rad:
                        heal = min(16.0 * dt, float(ally["maxHp"]) - ally["hp"])
                        ally["hp"] += heal
                        cmd["heals"] += heal
                for p in self.pads:
                    st = p["structure"]
                    if st and st["built"] and st["team"] == cmd["team"] and st["hp"] < st["maxHp"] and dist(cmd["x"], cmd["y"], p["x"], p["y"]) < rad:
                        heal = min(18.0 * dt, float(st["maxHp"]) - st["hp"])
                        st["hp"] += heal
                        cmd["heals"] += heal
        else:
            cmd["respawnTimer"] -= dt
            if cmd["respawnTimer"] <= 0:
                cmd["alive"], cmd["hp"] = True, float(cmd["maxHp"])
                hq = self.hqs[cmd["team"]]
                cmd["x"] = hq["x"] + (140.0 if cmd["team"] == "ally" else -140.0)
                cmd["y"] = hq["y"] + (random.random() - 0.5) * 140.0

    def _find_auto_aim(self, cmd: dict) -> float:
        tgt = self._find_best_target(cmd["x"], cmd["y"], cmd["team"], cmd["fac"]["bulletRange"] * 1.15)
        if tgt:
            return angle_to(cmd["x"], cmd["y"], tgt["x"], tgt["y"])
        best_c, best_d = None, 260.0
        for cr in self.crates:
            if cr["alive"]:
                d = dist(cmd["x"], cmd["y"], cr["x"], cr["y"])
                if d < best_d:
                    best_d, best_c = d, cr
        if best_c:
            return angle_to(cmd["x"], cmd["y"], best_c["x"], best_c["y"])
        return cmd["angle"]

    def _update_human_cmd(self, cmd: dict, dt: float, inp: dict):
        mx = float(inp.get("moveX", 0.0))
        my = float(inp.get("moveY", 0.0))
        firing = bool(inp.get("firing", False)) and not bool(inp.get("radialOpen", False))

        if inp.get("autoAim") and firing:
            cmd["angle"] = self._find_auto_aim(cmd)
        elif inp.get("aimAngle") is not None:
            cmd["angle"] = float(inp["aimAngle"])
        elif math.hypot(mx, my) > 0.1:
            cmd["angle"] = math.atan2(my, mx)

        if cmd["dashTimer"] > 0:
            cmd["vx"], cmd["vy"] = math.cos(cmd["dashAngle"]) * 620.0, math.sin(cmd["dashAngle"]) * 620.0
            if cmd["factionId"] == "fog":
                for u in self.units:
                    if u["alive"] and u["team"] != cmd["team"] and dist(cmd["x"], cmd["y"], u["x"], u["y"]) < cmd["radius"] + u["radius"] + 14:
                        self._damage_unit(u, 45.0 * dt * 10, cmd["team"], cmd)
        else:
            d = math.hypot(mx, my)
            moral_spd = (1.0 + 0.08 + 0.04 * cmd.get("moralLv", 1)) if cmd.get("moralTimer", 0.0) > 0 else 1.0
            spd = cmd["speed"] * (1.4 if cmd["buffTimer"] > 0 else 1.0) * moral_spd * (1.18 if self.blitz else 1.0) * (0.72 if cmd["slowTimer"] > 0 else 1.0)
            if d > 0.05:
                norm = min(1.0, d)
                cmd["vx"], cmd["vy"] = (mx / d) * spd * norm, (my / d) * spd * norm
            else:
                cmd["vx"], cmd["vy"] = 0.0, 0.0

        cmd["x"] = clamp(cmd["x"] + cmd["vx"] * dt, 55.0, self.world_w - 55.0)
        cmd["y"] = clamp(cmd["y"] + cmd["vy"] * dt, 55.0, self.world_h - 55.0)

        if firing and cmd["fireCd"] <= 0:
            self._fire_cmd_weapon(cmd)
        if dist(cmd["x"], cmd["y"], self.hqs[cmd["team"]]["x"], self.hqs[cmd["team"]]["y"]) < 190:
            cmd["hp"] = min(float(cmd["maxHp"]), cmd["hp"] + 28.0 * dt)

    def _bot_tier(self, cmd: dict) -> str:
        if not cmd["isBot"]:
            return "human"
        ally_h = any(not c["isBot"] for c in self.commanders if c["team"] == "ally")
        enemy_h = any(not c["isBot"] for c in self.commanders if c["team"] == "enemy")
        if ally_h and not enemy_h:
            return "hostile" if cmd["team"] == "enemy" else "friendly"
        if enemy_h and not ally_h:
            return "hostile" if cmd["team"] == "ally" else "friendly"
        return "pvp_neutral"

    def _fire_cmd_weapon(self, cmd: dict):
        if cmd["heroId"] and cmd["heroId"] in HEROES:
            hdef = HEROES[cmd["heroId"]]
            cmd["fireCd"] = max(0.06, hdef["fireRate"] * (0.78 if cmd["buffTimer"] > 0 else 1.0))
            for _ in range(hdef["bulletCount"]):
                a = cmd["angle"] + (random.random() - 0.5) * hdef["bulletSpread"] * 2
                self.projectiles.append({
                    "team": cmd["team"], "ownerCmd": cmd,
                    "x": cmd["x"] + math.cos(cmd["angle"]) * 24, "y": cmd["y"] + math.sin(cmd["angle"]) * 24,
                    "vx": math.cos(a) * hdef["bulletSpeed"], "vy": math.sin(a) * hdef["bulletSpeed"],
                    "dmg": float(hdef["bulletDmg"]),
                    "radius": 8.5 if cmd["heroId"] == "pyro" else (5.5 if cmd["heroId"] == "ghost" else 5.0),
                    "life": hdef["bulletRange"] / hdef["bulletSpeed"],
                    "splash": float(hdef["bulletSplash"]),
                    "antiArmor": True, "applySlow": False,
                    "color": hdef["color"],
                })
            return

        fac = cmd["fac"]
        w_lv = cmd["up"]["w"]
        tier = self._bot_tier(cmd)
        if tier == "hostile":
            bot_dmg = 0.70 if self.difficulty == "easy" else (0.96 if self.difficulty == "normal" else 1.12)
            bot_rate = 1.55 if self.difficulty == "easy" else (1.08 if self.difficulty == "normal" else 0.92)
            bot_wobble = 0.22 if self.difficulty == "easy" else (0.08 if self.difficulty == "normal" else 0.02)
        elif tier == "friendly":
            bot_dmg = 0.95 if self.difficulty == "hard" else (0.96 if self.difficulty == "normal" else 1.0)
            bot_rate = 1.04 if self.difficulty == "hard" else 1.0
            bot_wobble = 0.05
        elif tier == "pvp_neutral":
            bot_dmg = 0.78 if self.difficulty == "easy" else (0.96 if self.difficulty == "normal" else 1.08)
            bot_rate = 1.35 if self.difficulty == "easy" else (1.05 if self.difficulty == "normal" else 0.94)
            bot_wobble = 0.16 if self.difficulty == "easy" else (0.07 if self.difficulty == "normal" else 0.02)
        else:
            bot_dmg, bot_rate, bot_wobble = 1.0, 1.0, 0.0
        dmg_mult = (1.0 + 0.22 * w_lv) * bot_dmg
        moral_r = (1.0 - 0.16 - 0.05 * cmd.get("moralLv", 1)) if cmd.get("moralTimer", 0.0) > 0 else 1.0
        demoral_r = 1.15 if cmd.get("demoralTimer", 0.0) > 0 else 1.0
        rate_mult = (0.68 if cmd["buffTimer"] > 0 else 1.0) * (1.0 - 0.08 * w_lv) * bot_rate * moral_r * demoral_r
        cmd["fireCd"] = max(0.08, fac["fireRate"] * rate_mult)
        for _ in range(fac["bulletCount"]):
            a = cmd["angle"] + (random.random() - 0.5) * (fac["bulletSpread"] + bot_wobble) * 2
            self.projectiles.append({
                "team": cmd["team"], "ownerCmd": cmd,
                "x": cmd["x"] + math.cos(cmd["angle"]) * 20, "y": cmd["y"] + math.sin(cmd["angle"]) * 20,
                "vx": math.cos(a) * fac["bulletSpeed"], "vy": math.sin(a) * fac["bulletSpeed"],
                "dmg": float(fac["bulletDmg"] * dmg_mult),
                "radius": 6.5 if fac["bulletSplash"] > 0 else (5.5 if fac["bulletDmg"] > 35 else 4.0),
                "life": fac["bulletRange"] / fac["bulletSpeed"],
                "splash": float(fac["bulletSplash"]),
                "antiArmor": bool(fac["antiArmor"]), "applySlow": False,
                "color": "#ff9f1c" if fac["bulletSplash"] > 0 else "#ffd24c",
            })

    def _update_bot_cmd(self, cmd: dict, dt: float):
        ai = cmd["ai"]
        ai["thinkTimer"] -= dt
        ai["strafeTimer"] -= dt
        if ai["strafeTimer"] <= 0:
            ai["strafeDir"] *= -1
            ai["strafeTimer"] = 1.2 + random.random() * 1.4
        tier = self._bot_tier(cmd)
        if ai["thinkTimer"] <= 0:
            if tier == "hostile":
                ai["thinkTimer"] = 0.42 if self.difficulty == "hard" else (0.78 if self.difficulty == "normal" else 1.25)
            else:
                ai["thinkTimer"] = 0.75 if self.difficulty != "easy" else 1.0
            self._ai_choose(cmd)

        if ai["targetPad"] and ai["desiredBuild"]:
            if dist(cmd["x"], cmd["y"], ai["targetPad"]["x"], ai["targetPad"]["y"]) < 64:
                if ai["desiredBuild"] == "UPGRADE":
                    self._upgrade_pad(ai["targetPad"], cmd)
                else:
                    self._build_on_pad(ai["targetPad"], ai["desiredBuild"], cmd)
                ai["targetPad"], ai["desiredBuild"] = None, None

        dg = dist(cmd["x"], cmd["y"], ai["goalX"], ai["goalY"])
        if tier == "hostile":
            spd_mult = 0.76 if self.difficulty == "easy" else (0.98 if self.difficulty == "normal" else 1.07)
        elif tier == "friendly":
            spd_mult = 0.96 if self.difficulty == "hard" else (0.97 if self.difficulty == "normal" else 0.98)
        else:
            spd_mult = 0.85 if self.difficulty == "easy" else (1.04 if self.difficulty == "hard" else 0.95)
        spd = cmd["speed"] * spd_mult
        if cmd["buffTimer"] > 0:
            spd *= 1.4
        if self.blitz:
            spd *= 1.18
        if cmd["slowTimer"] > 0:
            spd *= 0.72

        if cmd["dashTimer"] > 0:
            cmd["vx"], cmd["vy"] = math.cos(cmd["dashAngle"]) * 600.0, math.sin(cmd["dashAngle"]) * 600.0
        elif dg > 26:
            a = angle_to(cmd["x"], cmd["y"], ai["goalX"], ai["goalY"])
            cmd["vx"], cmd["vy"] = math.cos(a) * spd, math.sin(a) * spd
        else:
            cmd["vx"], cmd["vy"] = 0.0, 0.0

        hdef = HEROES.get(cmd["heroId"]) if cmd["heroId"] else None
        w_range = hdef["bulletRange"] if hdef else cmd["fac"]["bulletRange"]
        tgt = self._find_best_target(cmd["x"], cmd["y"], cmd["team"], w_range * 1.05)
        if tgt:
            cmd["angle"] = angle_to(cmd["x"], cmd["y"], tgt["x"], tgt["y"])
            if cmd["fireCd"] <= 0:
                self._fire_cmd_weapon(cmd)
            dtgt = dist(cmd["x"], cmd["y"], tgt["x"], tgt["y"])
            strafe_d = 155 if cmd["heroId"] == "pyro" else (420 if cmd["heroId"] == "ghost" else 280)
            if dtgt < strafe_d and cmd["dashTimer"] <= 0:
                perp = cmd["angle"] + (math.pi / 2) * ai["strafeDir"]
                cmd["vx"] = cmd["vx"] * 0.55 + math.cos(perp) * spd * 0.55
                cmd["vy"] = cmd["vy"] * 0.55 + math.sin(perp) * spd * 0.55
            if cmd["hp"] < cmd["maxHp"] * 0.35 and cmd["dashCd"] <= 0:
                self._trigger_dash(cmd, -1.0 if cmd["team"] == "ally" else 1.0, random.random() - 0.5)
            if cmd["ultCharge"] >= 100.0 and dtgt < 420:
                self._trigger_ult(cmd, tgt["x"], tgt["y"])
        elif dg > 26:
            cmd["angle"] = angle_to(cmd["x"], cmd["y"], ai["goalX"], ai["goalY"])

        cmd["x"] = clamp(cmd["x"] + cmd["vx"] * dt, 55.0, self.world_w - 55.0)
        cmd["y"] = clamp(cmd["y"] + cmd["vy"] * dt, 55.0, self.world_h - 55.0)
        if dist(cmd["x"], cmd["y"], self.hqs[cmd["team"]]["x"], self.hqs[cmd["team"]]["y"]) < 190:
            cmd["hp"] = min(float(cmd["maxHp"]), cmd["hp"] + 26.0 * dt)

    def _ai_choose(self, cmd: dict):
        ai, team = cmd["ai"], cmd["team"]
        enemy_team = "enemy" if team == "ally" else "ally"
        tier = self._bot_tier(cmd)
        ai["targetPad"], ai["desiredBuild"] = None, None

        # 0. Emergency HQ / Shield Defense (Veterano & General actually defend their base!)
        if self.difficulty != "easy" or tier != "hostile":
            hq = self.hqs[team]
            threat = next((u for u in self.units if u["alive"] and u["team"] == enemy_team and dist(u["x"], u["y"], hq["x"], hq["y"]) < 520), None)
            if threat and (cmd["laneBias"] in ("mid", "flex") or dist(cmd["x"], cmd["y"], hq["x"], hq["y"]) < 880):
                ai["goalX"], ai["goalY"] = threat["x"], threat["y"]
                return

        if cmd["hp"] < cmd["maxHp"] * 0.24:
            hq = self.hqs[team]
            ai["goalX"], ai["goalY"] = hq["x"] + (110 if team == "ally" else -110), hq["y"]
            return

        # 0.5 Boss Hero Deployment (Bot-only teams deploy Pyro, Fantasma, or Coloso in Phase 2+!)
        team_has_humans = any(not c["isBot"] for c in self.commanders if c["team"] == team)
        can_bot_hero = (not team_has_humans) and (self.phase >= 2 or self.blitz) and cmd["heroId"] is None and not self.has_team_hero(team) and self.difficulty != "easy"
        saving_for_hero = False
        if can_bot_hero:
            if not ai.get("wantedHero"):
                ai["wantedHero"] = random.choice(["pyro", "ghost", "colossus"])
            hdef = HEROES.get(ai["wantedHero"])
            if hdef and cmd["bolts"] >= hdef["cost"]:
                self._buy_hero(cmd, ai["wantedHero"])
                if cmd["heroId"]:
                    ai["wantedHero"] = None
            elif self.difficulty == "hard" and cmd["laneBias"] in ("mid", "flex"):
                team_gens = sum(1 for p in self.pads if p["structure"] and p["structure"]["team"] == team and p["structure"]["type"] == "generator")
                if team_gens >= 2:
                    saving_for_hero = True

        # 0.7 General Tactical Support Calls (Bomber Runs, Express Tank, Medics)
        if tier == "hostile" and self.difficulty == "hard" and not saving_for_hero and (self.phase >= 2 or self.blitz):
            if cmd["bolts"] >= 620 and cmd["callCds"].get("bomber", 0.0) <= 0:
                tgt_e = next((c for c in self.commanders if c["alive"] and c["team"] == enemy_team and dist(c["x"], c["y"], cmd["x"], cmd["y"]) < 1100), None)
                if tgt_e:
                    self._buy_call(cmd, "bomber", tgt_e["x"], tgt_e["y"])
            elif cmd["bolts"] >= 680 and cmd["callCds"].get("tank", 0.0) <= 0 and random.random() < 0.35:
                self._buy_call(cmd, "tank", None, None)
            elif cmd["bolts"] >= 320 and cmd["hp"] < cmd["maxHp"] * 0.65 and cmd["callCds"].get("medics", 0.0) <= 0 and random.random() < 0.35:
                self._buy_call(cmd, "medics", None, None)

        # 1. Missing generator
        if not saving_for_hero:
            best_g, best_d = None, 1e9
            for sec in self.sectors:
                if sec["owner"] != team:
                    continue
                gp = next((p for p in sec["pads"] if p["isGen"] and p["structure"] is None), None)
                if gp and cmd["bolts"] >= self._struct_cost("generator", cmd):
                    d = dist(cmd["x"], cmd["y"], gp["x"], gp["y"]) - (350 if sec["lane"] == cmd["laneBias"] else 0)
                    if d < best_d:
                        best_d, best_g = d, gp
            if best_g:
                ai["goalX"], ai["goalY"], ai["targetPad"], ai["desiredBuild"] = best_g["x"], best_g["y"], best_g, "generator"
                return

        # 2. Build combat structures
        if not saving_for_hero:
            tb = sum(1 for p in self.pads if p["structure"] and p["structure"]["team"] == team and p["structure"]["type"] == "barracks")
            tf = sum(1 for p in self.pads if p["structure"] and p["structure"]["team"] == team and p["structure"]["type"] == "factory")
            tt = sum(1 for p in self.pads if p["structure"] and p["structure"]["team"] == team and p["structure"]["type"] == "turret")
            tm = sum(1 for p in self.pads if p["structure"] and p["structure"]["team"] == team and p["structure"]["type"] == "medbay")
            ts = sum(1 for p in self.pads if p["structure"] and p["structure"]["team"] == team and p["structure"]["type"] == "sniper")
            tp = sum(1 for p in self.pads if p["structure"] and p["structure"]["team"] == team and p["structure"]["type"] == "propaganda")
            cs = 2 if self.team_size >= 4 else 1
            want = None
            if tb < 2 * cs and cmd["bolts"] >= self._struct_cost("barracks", cmd):
                want = "barracks"
            elif tt < 2 * cs and cmd["bolts"] >= self._struct_cost("turret", cmd):
                want = "turret"
            elif tm < 1 and self.is_tactical() and cmd["bolts"] >= self._struct_cost("medbay", cmd):
                want = "medbay"
            elif tp < 1 and cmd["bolts"] >= self._struct_cost("propaganda", cmd) and random.random() < 0.45:
                want = "propaganda"
            elif ts < 1 and cmd["bolts"] >= self._struct_cost("sniper", cmd) and random.random() < 0.45:
                want = "sniper"
            elif tf < 2 * cs and cmd["bolts"] >= self._struct_cost("factory", cmd):
                want = "factory"
            elif cmd["bolts"] >= self._struct_cost("artillery", cmd):
                want = "artillery" if random.random() < 0.5 else "factory"
            elif cmd["bolts"] >= self._struct_cost("bunker", cmd):
                want = "bunker" if random.random() < 0.5 else "turret"

            if want:
                bp, bd = None, 1e9
                for p in self.pads:
                    if p["sector"]["owner"] == team and not p["isGen"] and p["structure"] is None and p["sector"]["powered"]:
                        d = dist(cmd["x"], cmd["y"], p["x"], p["y"]) - (250 if p["sector"]["lane"] == cmd["laneBias"] else 0)
                        if d < bd:
                            bd, bp = d, p
                if bp:
                    ai["goalX"], ai["goalY"], ai["targetPad"], ai["desiredBuild"] = bp["x"], bp["y"], bp, want
                    return

        # Bots also spend surplus bolts on Commander upgrades (more aggressively on General!)
        up_thresh = 260 if (tier == "hostile" and self.difficulty == "hard") else 380
        if not saving_for_hero and cmd["heroId"] is None and cmd["bolts"] >= up_thresh and (self.difficulty != "easy" or tier != "hostile"):
            margin = 40 if self.difficulty == "hard" else 120
            for stat_name in ("weapon", "armor", "boots"):
                cur_lv = cmd["up"][stat_name[0]]
                costs = SHOP_UPGRADES[stat_name]
                if cur_lv < len(costs) and cmd["bolts"] >= costs[cur_lv] + margin:
                    self._buy_upgrade(cmd, stat_name)
                    break

        if not saving_for_hero and cmd["bolts"] >= 260:
            up = next((p for p in self.pads if p["structure"] and p["structure"]["team"] == team and p["structure"]["built"] and p["structure"]["level"] < 3 and dist(cmd["x"], cmd["y"], p["x"], p["y"]) < 780), None)
            if up and cmd["bolts"] >= self._struct_cost(up["structure"]["type"], cmd, up["structure"]["level"] + 1):
                ai["goalX"], ai["goalY"], ai["targetPad"], ai["desiredBuild"] = up["x"], up["y"], up, "UPGRADE"
                return

        drop = next((d for d in self.supply_drops if d["landed"] and dist(cmd["x"], cmd["y"], d["x"], d["y"]) < 680), None)
        if drop:
            ai["goalX"], ai["goalY"] = drop["x"], drop["y"]
            return

        if tier == "hostile":
            grace = 15.0 if self.difficulty == "easy" else (6.0 if self.difficulty == "normal" else 0.0)
            if self.time < grace:
                home = next((s for s in self.sectors if s["owner"] == team), None)
                if home:
                    ai["goalX"], ai["goalY"] = home["x"] + (random.random() - 0.5) * 90, home["y"] + (random.random() - 0.5) * 90
                    return

        best_s, best_sc = None, 1e9
        for sec in self.sectors:
            if sec["owner"] == team:
                continue
            sc = dist(cmd["x"], cmd["y"], sec["x"], sec["y"]) - (420 if sec["lane"] == cmd["laneBias"] else 0) - (220 if sec["isCenter"] else 0) - (140 if sec["owner"] == "neutral" else 0)
            if sc < best_sc:
                best_sc, best_s = sc, sec
        if best_s:
            ai["goalX"], ai["goalY"] = best_s["x"], best_s["y"]
            return

        sh = next((s for s in self.shield_nodes if s["team"] == enemy_team and s["alive"]), None)
        if sh:
            ai["goalX"], ai["goalY"] = sh["x"] + (-80 if team == "ally" else 80), sh["y"]
        else:
            ehq = self.hqs[enemy_team]
            ai["goalX"], ai["goalY"] = ehq["x"] + (-120 if team == "ally" else 120), ehq["y"]

    def _is_blinded(self, x: float, y: float, team: str) -> bool:
        return any(z["team"] != team and dist(x, y, z["x"], z["y"]) < z["radius"] for z in self.smoke_zones)

    def _update_structures(self, dt: float):
        for pad in self.pads:
            st = pad["structure"]
            if not st:
                continue
            if not st["built"]:
                st["buildTimer"] -= dt
                st["hp"] = min(float(st["maxHp"]), st["hp"] + (st["maxHp"] * 0.65 / st["buildTotal"]) * dt)
                if st["buildTimer"] <= 0:
                    st["built"], st["hp"] = True, float(st["maxHp"])
                    if st["type"] == "propaganda":
                        self._push_event("prop", pad["x"], pad["y"], lv=st["level"], t="📢 ¡A LAS ARMAS, CAMARADAS!")
                continue
            if not st["powered"]:
                continue

            sdef = STRUCTURES[st["type"]]
            fac = st["fac"]
            st["actionTimer"] -= dt

            if st["type"] == "generator" and fac["genTurret"] and st["actionTimer"] <= 0:
                tgt = self._find_best_target(pad["x"], pad["y"], st["team"], 260, True)
                if tgt and not self._is_blinded(pad["x"], pad["y"], st["team"]):
                    st["actionTimer"] = 0.48
                    st["turretAngle"] = angle_to(pad["x"], pad["y"], tgt["x"], tgt["y"])
                    self._fire_struct(pad["x"], pad["y"], st["turretAngle"], st["team"], 13, 620, 0, False, False)

            elif st["type"] == "barracks" and st["actionTimer"] <= 0:
                alive_from = sum(1 for u in self.units if u["alive"] and u.get("sourcePadId") == pad["id"])
                max_a = 4 if self.team_size >= 4 else sdef["maxAlive"]
                total_units = len(self.units)
                if alive_from < max_a and total_units < 48:
                    st["actionTimer"] = sdef["spawnInterval"] * fac["barracksRateMult"] * (0.72 if self.blitz else 1.0)
                    cnt = 3 if self.team_size >= 4 else fac["waveSize"]
                    for i in range(cnt):
                        if (st["level"] >= 3 or fac["spawnMedic"]) and i == cnt - 1:
                            role = "medic"
                        elif st["level"] >= 2 and i == 0:
                            role = "bazooka"
                        elif st["level"] >= 3 and i == 1:
                            role = "elite"
                        else:
                            role = "rifle"
                        ox = (36 if st["team"] == "ally" else -36) + (random.random() - 0.5) * 24
                        oy = (i - (cnt - 1) / 2.0) * 20
                        self._spawn_soldier(st["team"], st["factionId"], pad["x"] + ox, pad["y"] + oy, role, pad["id"], False)
                else:
                    st["actionTimer"] = 2.0

            elif st["type"] == "factory" and st["actionTimer"] <= 0:
                alive_from = sum(1 for u in self.units if u["alive"] and u.get("sourcePadId") == pad["id"])
                if alive_from < sdef["maxAlive"]:
                    fuel_mult = 0.75 if self.team_has_perk(st["team"], "fuel") else 1.0
                    st["actionTimer"] = sdef["spawnInterval"] * fuel_mult * (0.75 if self.blitz else 1.0)
                    self._spawn_tank(st["team"], st["factionId"], pad["x"] + (44 if st["team"] == "ally" else -44), pad["y"], st["level"], pad["id"])
                else:
                    st["actionTimer"] = 2.0

            elif st["type"] == "medbay":
                mrng = sdef["lv3Range"] if st["level"] >= 3 else (sdef["lv2Range"] if st["level"] == 2 else sdef["range"])
                mrate = sdef["lv3HealRate"] if st["level"] >= 3 else (sdef["lv2HealRate"] if st["level"] == 2 else sdef["healRate"])
                for ally in self.units:
                    if ally["alive"] and ally["team"] == st["team"] and ally["hp"] < ally["maxHp"] and dist(pad["x"], pad["y"], ally["x"], ally["y"]) <= mrng:
                        rate = mrate * 1.25 if ally["kind"] == "tank" else mrate
                        ally["hp"] = min(float(ally["maxHp"]), ally["hp"] + rate * dt)
                if st["level"] >= 3:
                    for op in self.pads:
                        ost = op["structure"]
                        if ost and ost["built"] and ost["team"] == st["team"] and ost["hp"] < ost["maxHp"] and dist(pad["x"], pad["y"], op["x"], op["y"]) <= mrng:
                            ost["hp"] = min(float(ost["maxHp"]), ost["hp"] + 16.0 * dt)

            elif st["type"] == "sniper":
                srng = sdef["lv3Range"] if st["level"] >= 3 else (sdef["lv2Range"] if st["level"] == 2 else sdef["range"])
                if self._is_blinded(pad["x"], pad["y"], st["team"]):
                    st["aiming"] = 0
                else:
                    best_u, best_sc = None, 1e9
                    for u in self.units:
                        if not u["alive"] or u["team"] == st["team"] or u.get("chuteTimer", 0) > 0:
                            continue
                        d = dist(pad["x"], pad["y"], u["x"], u["y"])
                        if d <= srng:
                            sc = d + (450 if u["kind"] == "tank" else (-80 if u["kind"] == "commander" else (-60 if u.get("role") == "medic" else 0)))
                            if sc < best_sc:
                                best_sc, best_u = sc, u
                    if best_u and st["actionTimer"] <= 0.55:
                        st["turretAngle"] = angle_to(pad["x"], pad["y"], best_u["x"], best_u["y"])
                        st["aiming"] = 1
                        if st["actionTimer"] <= 0:
                            st["actionTimer"] = sdef["lv3FireRate"] if st["level"] >= 3 else (sdef["lv2FireRate"] if st["level"] == 2 else sdef["fireRate"])
                            st["aiming"] = 0
                            dmg = sdef["lv3Dmg"] if st["level"] >= 3 else (sdef["lv2Dmg"] if st["level"] == 2 else sdef["dmg"])
                            self.projectiles.append({
                                "team": st["team"], "ownerCmd": None,
                                "x": pad["x"] + math.cos(st["turretAngle"]) * 24, "y": pad["y"] + math.sin(st["turretAngle"]) * 24,
                                "vx": math.cos(st["turretAngle"]) * 1180.0, "vy": math.sin(st["turretAngle"]) * 1180.0,
                                "dmg": float(dmg), "radius": 4.5, "life": (srng + 80.0) / 1180.0, "splash": 0.0,
                                "antiArmor": False, "isSniper": True, "applySlow": False, "color": "#f8fafc",
                            })
                            self._push_event("sniper", pad["x"], pad["y"])
                    else:
                        st["aiming"] = 0

            elif st["type"] == "propaganda":
                prng = sdef["lv3Range"] if st["level"] >= 3 else (sdef["lv2Range"] if st["level"] == 2 else sdef["range"])
                for u in self.units:
                    if not u["alive"]:
                        continue
                    if dist(pad["x"], pad["y"], u["x"], u["y"]) <= prng:
                        if u["team"] == st["team"]:
                            u["moralTimer"] = 0.45
                            u["moralLv"] = max(u.get("moralLv", 1), st["level"])
                        elif st["level"] >= 2:
                            u["demoralTimer"] = 0.45

            elif st["type"] == "turret" and st["actionTimer"] <= 0:
                rng = sdef["lv3Range"] if st["level"] >= 3 else (sdef["lv2Range"] if st["level"] == 2 else sdef["range"])
                if not self._is_blinded(pad["x"], pad["y"], st["team"]):
                    tgt = self._find_best_target(pad["x"], pad["y"], st["team"], rng, True)
                    if tgt:
                        st["turretAngle"] = angle_to(pad["x"], pad["y"], tgt["x"], tgt["y"])
                        st["actionTimer"] = sdef["lv3FireRate"] if st["level"] >= 3 else (sdef["lv2FireRate"] if st["level"] == 2 else sdef["fireRate"])
                        dmg = sdef["lv3Dmg"] if st["level"] >= 3 else (sdef["lv2Dmg"] if st["level"] == 2 else sdef["dmg"])
                        slow = st["level"] >= 2 and fac["id"] == "iron"
                        self._fire_struct(pad["x"], pad["y"], st["turretAngle"], st["team"], dmg, 720, 28 if st["level"] >= 2 else 0, st["level"] >= 2, slow)

            elif st["type"] == "bunker" and st["level"] >= 2:
                st["turretAngle"] += dt * 1.1
                for u in self.units:
                    if u["alive"] and u["team"] != st["team"] and dist(pad["x"], pad["y"], u["x"], u["y"]) < sdef["range"]:
                        u["slowTimer"] = max(u["slowTimer"], 0.35)

            elif st["type"] == "artillery" and st["actionTimer"] <= 0:
                tgt = self._find_artillery_target(pad["x"], pad["y"], st["team"], sdef["range"])
                if tgt:
                    st["turretAngle"] = angle_to(pad["x"], pad["y"], tgt["x"], tgt["y"])
                    st["actionTimer"] = sdef["fireRate"] * (0.78 if self.blitz else 1.0)
                    shots = 4 if st["level"] >= 3 else (3 if st["level"] == 2 else 1)
                    for k in range(shots):
                        dly = 1.05 + k * 0.25
                        self.mortar_strikes.append({
                            "team": st["team"],
                            "x": tgt["x"] + (0 if k == 0 else (random.random() - 0.5) * 90),
                            "y": tgt["y"] + (0 if k == 0 else (random.random() - 0.5) * 90),
                            "delay": dly, "maxDelay": dly, "radius": 68.0, "dmg": float(sdef["dmg"]),
                        })

    def _fire_struct(self, x, y, ang, team, dmg, spd, splash, anti, slow):
        self.projectiles.append({
            "team": team, "ownerCmd": None, "x": x + math.cos(ang) * 22, "y": y + math.sin(ang) * 22,
            "vx": math.cos(ang) * spd, "vy": math.sin(ang) * spd, "dmg": float(dmg),
            "radius": 6.0 if anti else 4.0, "life": 0.75, "splash": float(splash),
            "antiArmor": anti, "applySlow": slow, "color": "#ff9f1c" if anti else "#ffd24c",
        })

    def _find_best_target(self, x, y, team, rng, units_first=False):
        best, best_sc = None, 1e9
        for u in self.units:
            if not u["alive"] or u["team"] == team or u.get("chuteTimer", 0) > 0:
                continue
            d = dist(x, y, u["x"], u["y"])
            if d <= rng:
                sc = d - (30 if u["kind"] == "commander" else 0)
                if sc < best_sc:
                    best_sc, best = sc, u
        if best and units_first:
            return best
        for p in self.pads:
            st = p["structure"]
            if not st or st["team"] == team:
                continue
            d = dist(x, y, p["x"], p["y"])
            if d <= rng:
                sc = d + 35 - (40 if st["type"] == "generator" else 0)
                if sc < best_sc:
                    best_sc, best = sc, p
        for sn in self.shield_nodes:
            if sn["alive"] and sn["team"] != team:
                d = dist(x, y, sn["x"], sn["y"])
                if d <= rng and d < best_sc:
                    best_sc, best = d, sn
        ehq = self.hqs["enemy" if team == "ally" else "ally"]
        dhq = dist(x, y, ehq["x"], ehq["y"])
        if dhq <= rng + ehq["radius"] and dhq < best_sc:
            best = ehq
        return best

    def _find_artillery_target(self, x, y, team, rng):
        for sn in self.shield_nodes:
            if sn["alive"] and sn["team"] != team and dist(x, y, sn["x"], sn["y"]) <= rng:
                return sn
        best, bd = None, rng
        for p in self.pads:
            if p["structure"] and p["structure"]["team"] != team:
                d = dist(x, y, p["x"], p["y"])
                if d < bd:
                    bd, best = d, p
        if best:
            return best
        ehq = self.hqs["enemy" if team == "ally" else "ally"]
        return ehq if dist(x, y, ehq["x"], ehq["y"]) <= rng else None

    def _update_units(self, dt: float):
        alive_units = []
        for u in self.units:
            if u["kind"] == "commander":
                alive_units.append(u)
                continue
            if not u["alive"]:
                continue
            alive_units.append(u)
            for k in ("fireCd", "buffTimer", "slowTimer", "rallyTimer"):
                u[k] = max(0.0, u[k] - dt)
            u["moralTimer"] = max(0.0, u.get("moralTimer", 0.0) - dt)
            u["demoralTimer"] = max(0.0, u.get("demoralTimer", 0.0) - dt)
            if u["chuteTimer"] > 0:
                u["chuteTimer"] -= dt
                continue
            if u["kind"] == "infantry" and u.get("role") == "medic":
                # Field Medic squad unit heals nearby allied commanders & soldiers!
                for ally in self.units:
                    if ally["alive"] and ally["team"] == u["team"] and ally["id"] != u["id"] and dist(u["x"], u["y"], ally["x"], ally["y"]) < 135:
                        ally["hp"] = min(float(ally["maxHp"]), ally["hp"] + 18.0 * dt)
            if u["kind"] == "tank" and u["healAura"] > 0:
                for ally in self.units:
                    if ally["alive"] and ally["team"] == u["team"] and ally["kind"] == "infantry" and dist(u["x"], u["y"], ally["x"], ally["y"]) < u["healAura"]:
                        ally["hp"] = min(float(ally["maxHp"]), ally["hp"] + 9.0 * dt)

            tgt = self._find_best_target(u["x"], u["y"], u["team"], u["range"] + 90)
            mx = my = 0.0
            stop = False
            if u["rallyTimer"] > 0 and dist(u["x"], u["y"], u["rallyX"], u["rallyY"]) > 70:
                mx, my = u["rallyX"], u["rallyY"]
            elif tgt:
                dtgt = dist(u["x"], u["y"], tgt["x"], tgt["y"])
                aim = angle_to(u["x"], u["y"], tgt["x"], tgt["y"])
                if u["kind"] == "tank":
                    u["turretAngle"] = aim
                else:
                    u["angle"] = aim
                if dtgt <= u["range"]:
                    stop = u.get("tankType") != "sherman"
                    if u["fireCd"] <= 0:
                        mr = (1.0 - 0.16 - 0.05 * u.get("moralLv", 1)) if u.get("moralTimer", 0.0) > 0 else 1.0
                        dmr = 1.15 if u.get("demoralTimer", 0.0) > 0 else 1.0
                        u["fireCd"] = u["fireRate"] * (0.68 if u["buffTimer"] > 0 else 1.0) * mr * dmr
                        bursts = u.get("burst", 1)
                        for _ in range(bursts):
                            a = aim + (random.random() - 0.5) * (0.24 if bursts > 1 else 0.05)
                            pspd = 540.0 if u["kind"] == "tank" else 580.0
                            self.projectiles.append({
                                "team": u["team"], "ownerCmd": None,
                                "x": u["x"] + math.cos(aim) * (u["radius"] + 6), "y": u["y"] + math.sin(aim) * (u["radius"] + 6),
                                "vx": math.cos(a) * pspd, "vy": math.sin(a) * pspd,
                                "dmg": float(u["dmg"]), "radius": 6.5 if u["kind"] == "tank" else (5.5 if u["antiArmor"] else 3.5),
                                "life": (u["range"] + 70) / 540.0, "splash": float(u.get("splash", 26 if u["antiArmor"] else 0)),
                                "antiArmor": bool(u["antiArmor"]), "applySlow": False,
                                "color": "#ff9f1c" if u["kind"] == "tank" else "#ffd24c",
                            })
                mx, my = tgt["x"], tgt["y"]
            else:
                g = self._march_goal(u)
                mx, my = g["x"], g["y"]

            if not stop and mx != 0:
                spd = u["speed"] * (1.42 if u["buffTimer"] > 0 else 1.0) * (1.2 if self.blitz else 1.0) * (0.65 if u["slowTimer"] > 0 else 1.0)
                a = angle_to(u["x"], u["y"], mx, my)
                u["angle"] = a
                u["x"] = clamp(u["x"] + math.cos(a) * spd * dt, 50.0, self.world_w - 50.0)
                u["y"] = clamp(u["y"] + math.sin(a) * spd * dt, 50.0, self.world_h - 50.0)

            if u["kind"] == "tank":
                for cr in self.crates:
                    if cr["alive"] and dist(u["x"], u["y"], cr["x"], cr["y"]) < u["radius"] + cr["radius"]:
                        self._break_crate(cr)

        self.units = alive_units

    def _march_goal(self, u: dict):
        best, bd = None, 1e9
        for sec in self.sectors:
            if sec["owner"] != u["team"]:
                d = dist(u["x"], u["y"], sec["x"], sec["y"]) - (160 if sec["isCenter"] else 0)
                if d < bd:
                    bd, best = d, sec
        if best:
            return best
        et = "enemy" if u["team"] == "ally" else "ally"
        sh = next((s for s in self.shield_nodes if s["team"] == et and s["alive"]), None)
        return sh if sh else self.hqs[et]

    def _update_projectiles(self, dt: float):
        kept = []
        for p in self.projectiles:
            p["x"] += p["vx"] * dt
            p["y"] += p["vy"] * dt
            p["life"] -= dt
            hit = False

            for cr in self.crates:
                if cr["alive"] and dist(p["x"], p["y"], cr["x"], cr["y"]) < cr["radius"] + p["radius"]:
                    cr["hp"] -= p["dmg"]
                    hit = True
                    if cr["hp"] <= 0:
                        self._break_crate(cr)
                    break

            if not hit and self.barrels:
                for b in self.barrels:
                    if b["alive"] and dist(p["x"], p["y"], b["x"], b["y"]) < b["radius"] + p["radius"]:
                        b["hp"] -= p["dmg"]
                        hit = True
                        if b["hp"] <= 0:
                            self._detonate_barrel(b, p["team"])
                        break

            if not hit and self.convoys:
                for cv in self.convoys:
                    if cv["alive"] and dist(p["x"], p["y"], cv["x"], cv["y"]) < cv["radius"] + p["radius"]:
                        cv["hp"] -= p["dmg"] * (1.25 if p["antiArmor"] else 0.80)
                        hit = True
                        if cv["hp"] <= 0:
                            self._destroy_convoy(cv, p["team"], p["ownerCmd"])
                        break

            if not hit:
                for u in self.units:
                    if not u["alive"] or u["team"] == p["team"] or u.get("chuteTimer", 0) > 0:
                        continue
                    if u["kind"] == "commander" and u["dashTimer"] > 0:
                        continue
                    if dist(p["x"], p["y"], u["x"], u["y"]) < u["radius"] + p["radius"]:
                        hit = True
                        if p["splash"] > 0:
                            self._deal_area_damage(p["x"], p["y"], p["splash"], p["dmg"], p["team"], p["antiArmor"])
                            self._push_event("boom", p["x"], p["y"], r=int(p["splash"] * 0.75))
                        else:
                            self._damage_unit(u, p["dmg"], p["team"], p["ownerCmd"], bool(p["antiArmor"]), bool(p.get("isSniper")))
                            if p["applySlow"]:
                                u["slowTimer"] = max(u["slowTimer"], 1.8)
                        break

            if not hit:
                for pad in self.pads:
                    st = pad["structure"]
                    if st and st["team"] != p["team"] and dist(p["x"], p["y"], pad["x"], pad["y"]) < pad["radius"] + p["radius"]:
                        hit = True
                        if p["splash"] > 0:
                            self._deal_area_damage(p["x"], p["y"], p["splash"], p["dmg"], p["team"], p["antiArmor"])
                            self._push_event("boom", p["x"], p["y"], r=int(p["splash"] * 0.75))
                        else:
                            self._damage_structure(pad, p["dmg"], p["team"], p["antiArmor"], p["ownerCmd"])
                        break

            if not hit:
                for sn in self.shield_nodes:
                    if sn["alive"] and sn["team"] != p["team"] and dist(p["x"], p["y"], sn["x"], sn["y"]) < sn["radius"] + p["radius"]:
                        hit = True
                        self._damage_shield(sn, p["dmg"], p["antiArmor"])
                        break

            if not hit:
                ehq = self.hqs["enemy" if p["team"] == "ally" else "ally"]
                if dist(p["x"], p["y"], ehq["x"], ehq["y"]) < ehq["radius"] + p["radius"]:
                    hit = True
                    self._damage_hq(ehq, p["dmg"], p["team"], p["antiArmor"])

            if not hit and p["life"] > 0 and 0 <= p["x"] <= self.world_w and 0 <= p["y"] <= self.world_h:
                kept.append(p)
        self.projectiles = kept[-90:]

    def _deal_area_damage(self, x, y, rad, dmg, team, anti):
        for u in self.units:
            if not u["alive"] or u["team"] == team or u.get("chuteTimer", 0) > 0:
                continue
            if u["kind"] == "commander" and u["dashTimer"] > 0:
                continue
            d = dist(x, y, u["x"], u["y"])
            if d <= rad + u["radius"]:
                self._damage_unit(u, dmg * (1.0 - (d / (rad + u["radius"])) * 0.4), team, None, bool(anti))
        for pad in self.pads:
            st = pad["structure"]
            if st and st["team"] != team and dist(x, y, pad["x"], pad["y"]) <= rad + pad["radius"]:
                self._damage_structure(pad, dmg, team, anti, None)
        for sn in self.shield_nodes:
            if sn["alive"] and sn["team"] != team and dist(x, y, sn["x"], sn["y"]) <= rad + sn["radius"]:
                self._damage_shield(sn, dmg, anti)
        ehq = self.hqs["enemy" if team == "ally" else "ally"]
        if dist(x, y, ehq["x"], ehq["y"]) <= rad + ehq["radius"]:
            self._damage_hq(ehq, dmg, team, anti)

    def _bunker_cover(self, u: dict) -> float:
        if not self.is_tactical() or u["kind"] == "tank":
            return 0.0
        best = 0.0
        for p in self.pads:
            st = p["structure"]
            if st and st["built"] and st["type"] == "bunker" and st["team"] == u["team"] and dist(u["x"], u["y"], p["x"], p["y"]) <= 215.0:
                best = max(best, 0.45 if st["level"] >= 3 else 0.35)
        return best

    def _damage_unit(self, u: dict, dmg: float, team: str, owner_cmd, anti_armor: bool = False, is_sniper: bool = False):
        final_dmg = dmg
        if is_sniper and u["kind"] == "tank":
            final_dmg *= 0.25
        elif self.is_tactical():
            if u["kind"] == "tank":
                final_dmg *= 1.15 if anti_armor else 0.55
            else:
                cov = self._bunker_cover(u)
                if cov > 0:
                    final_dmg *= (1.0 - cov)
        u["hp"] -= final_dmg
        if owner_cmd:
            owner_cmd["ultCharge"] = min(100.0, owner_cmd["ultCharge"] + 1.2)
        if u["hp"] <= 0:
            u["alive"] = False
            loot_scale = clamp(get_economy_mult(self.match_duration) + 0.12, 0.45, 1.15)
            dm = ((owner_cmd["fac"]["coinDropMult"] if owner_cmd else 1.0) + (0.25 if u["factionId"] == "winter" else 0.0)) * loot_scale
            if u["kind"] == "commander":
                was_hero = u["heroId"]
                u["respawnTimer"] = 6.0
                if was_hero:
                    # Revert Hero back to normal upgraded Commander on death + award +200 bounty!
                    u["heroId"] = None
                    u["maxHp"] = u["fac"]["cmdHp"] + u["up"]["a"] * 75
                    u["speed"] = float(round(u["fac"]["cmdSpeed"] * (1.0 + 0.10 * u["up"]["b"])))
                    self._spawn_coins(u["x"], u["y"], 8, 20)
                    self._push_event("boom", u["x"], u["y"], r=64, t="¡HÉROE CAÍDO!")
                    if owner_cmd:
                        owner_cmd["bolts"] += 200
                        owner_cmd["kills"] += 1
                        owner_cmd["ultCharge"] = min(100.0, owner_cmd["ultCharge"] + 25.0)
                    killer_txt = f"{owner_cmd['name']} cobró +200 ⚙ de botín." if owner_cmd else "El frente respira de nuevo."
                    self._push_news(f"EXTRA|¡CAYÓ {HEROES[was_hero]['name'].upper()}!|{u['name']} fue derrotado. {killer_txt}")
                else:
                    self._spawn_coins(u["x"], u["y"], 5, max(4, round(12 * dm)))
                    self._push_event("boom", u["x"], u["y"], r=46, t="¡K.O.!")
                    if owner_cmd:
                        owner_cmd["kills"] += 1
                        owner_cmd["ultCharge"] = min(100.0, owner_cmd["ultCharge"] + 16.0)
                    self._push_news(f"¡{u['name']} cayó fuera de combate!")
            else:
                is_t = u["kind"] == "tank"
                self._spawn_coins(u["x"], u["y"], 4 if is_t else 2, max(3, round((12 if is_t else 7) * dm)))
                if is_t:
                    self._push_event("boom", u["x"], u["y"], r=42)
                if owner_cmd:
                    owner_cmd["kills"] += 1
                    owner_cmd["ultCharge"] = min(100.0, owner_cmd["ultCharge"] + (10.0 if is_t else 3.0))

    def _damage_structure(self, pad: dict, dmg: float, team: str, anti: bool, owner_cmd):
        st = pad["structure"]
        if not st:
            return
        mult = (1.0 - pad["sector"]["armorBonus"]) * (0.65 if (st["level"] >= 2 and not anti) else 1.0)
        st["hp"] -= dmg * mult
        if st["hp"] <= 0:
            was_gen = st["type"] == "generator"
            pad["structure"] = None
            self._push_event("boom", pad["x"], pad["y"], r=52)
            loot_scale = clamp(get_economy_mult(self.match_duration) + 0.12, 0.45, 1.15)
            self._spawn_coins(pad["x"], pad["y"], 5 if was_gen else 3, max(5, round(14 * loot_scale)))
            if owner_cmd:
                owner_cmd["structs"] += 1
            if was_gen:
                if owner_cmd:
                    owner_cmd["bolts"] += max(35, round(90 * get_economy_mult(self.match_duration)))
                    owner_cmd["ultCharge"] = min(100.0, owner_cmd["ultCharge"] + 14.0)
                self._push_news(f"¡Generador destruido en {pad['sector']['name']}! Defensas apagadas.")

    def _damage_shield(self, sn: dict, dmg: float, anti: bool):
        mult = 1.15 if anti else 0.85
        if self.is_tactical() and self.phase < 2 and not anti:
            mult *= 0.65
        sn["hp"] -= dmg * mult
        if sn["hp"] <= 0:
            sn["alive"] = False
            self._push_event("boom", sn["x"], sn["y"], r=58)
            loot_scale = clamp(get_economy_mult(self.match_duration) + 0.12, 0.45, 1.15)
            self._spawn_coins(sn["x"], sn["y"], 6, max(6, round(16 * loot_scale)))
            up = self.has_active_shield(sn["team"])
            if up:
                self._push_news(f"¡Cayó un Escudo del HQ de {TEAMS[sn['team']]['name']}!")
            else:
                self._push_news(f"EXTRA|¡ESCUDO DEL HQ {TEAMS[sn['team']]['name'].upper()} CAÍDO!|El Cuartel General queda expuesto al ataque directo.")

    def _damage_hq(self, hq: dict, dmg: float, attacker: str, anti: bool):
        sh = self.has_active_shield(hq["team"])
        mult = (0.55 if anti else 0.28) if sh else 1.0
        prev_r = hq["hp"] / hq["maxHp"]
        hq["hp"] = max(0.0, hq["hp"] - dmg * mult)
        new_r = hq["hp"] / hq["maxHp"]
        if prev_r > 0.50 >= new_r > 0:
            self._push_news(f"EXTRA|¡ALERTA! ¡HQ {TEAMS[hq['team']]['name'].upper()} AL 50%!|Las defensas tiemblan bajo fuego pesado.")
        elif prev_r > 0.25 >= new_r > 0:
            self._push_news(f"EXTRA|¡EMERGENCIA! ¡HQ {TEAMS[hq['team']]['name'].upper()} CRÍTICO!|¡A un paso de la demolición total!")
        if hq["hp"] <= 0 and not self.game_over:
            self._push_event("boom", hq["x"], hq["y"], r=100)
            self._finish(attacker, f"¡{TEAMS[attacker]['name']} demolió el Cuartel General de {TEAMS[hq['team']]['name']}!")

    def _break_crate(self, cr: dict):
        cr["alive"] = False
        loot_scale = clamp(get_economy_mult(self.match_duration) + 0.12, 0.45, 1.15)
        self._spawn_coins(cr["x"], cr["y"], 3, max(4, round(10 * loot_scale)))

    def _spawn_coins(self, x, y, count, val):
        if len(self.coins) > 55:
            return
        for _ in range(count):
            a = random.random() * math.pi * 2
            s = 70 + random.random() * 100
            self.coins.append({"x": x, "y": y, "vx": math.cos(a) * s, "vy": math.sin(a) * s, "val": val, "life": 15.0})

    def _update_coins(self, dt: float):
        kept = []
        decay = pow(0.06, dt)
        for c in self.coins:
            c["life"] -= dt
            c["vx"] *= decay
            c["vy"] *= decay
            c["x"] += c["vx"] * dt
            c["y"] += c["vy"] * dt
            taken = False
            for cmd in self.commanders:
                if not cmd["alive"]:
                    continue
                d = dist(c["x"], c["y"], cmd["x"], cmd["y"])
                if d < 150:
                    a = angle_to(c["x"], c["y"], cmd["x"], cmd["y"])
                    c["x"] += math.cos(a) * 440 * dt
                    c["y"] += math.sin(a) * 440 * dt
                if d < 28:
                    cmd["bolts"] += c["val"]
                    taken = True
                    break
            if not taken and c["life"] > 0:
                kept.append(c)
        self.coins = kept

    def _check_win(self):
        dom_hold = self.get_domination_hold_sec()
        if self.domination_team and self.domination_timer >= dom_hold:
            w = self.domination_team
            self._finish(w, f"¡{TEAMS[w]['name']} dominó el mapa durante {int(dom_hold)} segundos!")
            return
        if self.time >= self.match_duration + WORLD_DEFAULTS["blitzDuration"]:
            ar = self.hqs["ally"]["hp"] / self.hqs["ally"]["maxHp"]
            er = self.hqs["enemy"]["hp"] / self.hqs["enemy"]["maxHp"]
            if abs(ar - er) > 0.01:
                w = "ally" if ar >= er else "enemy"
            else:
                ac = sum(1 for s in self.sectors if s["owner"] == "ally")
                ec = sum(1 for s in self.sectors if s["owner"] == "enemy")
                w = "ally" if ac >= ec else "enemy"
            self._finish(w, f"¡Tiempo agotado! {TEAMS[w]['name']} gana por ventaja en su HQ.")

    def _finish(self, winner: str, reason: str):
        self.game_over = True
        self.winner = winner
        self.win_reason = reason

    def get_scoreboard(self) -> list[dict]:
        rows = []
        for c in self.commanders:
            score = c["kills"] * 10 + c["structs"] * 15 + c["captures"] * 20 + int(c["heals"] // 35)
            rows.append({
                "name": c["name"], "team": c["team"], "isBot": c["isBot"], "faction": c["factionId"],
                "heroId": c["heroId"] if (c["alive"] and c["heroId"]) else None,
                "kills": c["kills"], "structs": c["structs"], "captures": c["captures"], "heals": round(c["heals"]),
                "score": score,
            })
        rows.sort(key=lambda r: r["score"], reverse=True)
        return rows

    def get_snapshot(self, full: bool = True) -> dict:
        ev = self.pending_events
        self.pending_events = []
        snap = {
            "t": round(self.time, 1),
            "ph": self.phase,
            "bz": 1 if self.blitz else 0,
            "gm": self.game_mode,
            "dt": self.domination_team,
            "dtm": round(self.domination_timer),
            "inc": self.income_rate,
            "hqs": [round(self.hqs["ally"]["hp"]), round(self.hqs["enemy"]["hp"])],
            "cmds": [
                [
                    c["playerId"], c["name"], 0 if c["team"] == "ally" else 1, c["factionId"], 1 if c["isBot"] else 0,
                    round(c["x"]), round(c["y"]), round(c["angle"], 2),
                    round(c["hp"]), c["maxHp"], 1 if c["alive"] else 0, round(c["respawnTimer"], 1),
                    int(c["bolts"]), round(c["ultCharge"]),
                    round(c["dashCd"], 1), round(c["rallyCd"], 1), round(c["reinforceCd"], 1),
                    1 if c["buffTimer"] > 0 else 0,
                    [c["up"]["w"], c["up"]["a"], c["up"]["b"]],
                    [round(c["callCds"]["medics"], 1), round(c["callCds"]["bomber"], 1), round(c["callCds"]["tank"], 1), round(c["callCds"]["donate"], 1)],
                    c["heroId"] or "",
                ]
                for c in self.commanders
            ],
            "u": [
                [
                    u["id"], 1 if u["kind"] == "tank" else 0, 0 if u["team"] == "ally" else 1, u["factionId"],
                    round(u["x"]), round(u["y"]), round(u["angle"], 2), round(u.get("turretAngle", u["angle"]), 2),
                    round(u["hp"]), u["maxHp"], round(u["radius"]), u.get("tankType") or u.get("role") or "rifle",
                    round(u["chuteTimer"], 1) if u["chuteTimer"] > 0 else 0,
                    1 if u["buffTimer"] > 0 else 0, 1 if u["rallyTimer"] > 0 else 0,
                ]
                for u in self.units if u["alive"] and u["kind"] != "commander"
            ],
            "pr": [[round(p["x"]), round(p["y"]), round(p["vx"]), round(p["vy"]), p["radius"], p["color"]] for p in self.projectiles[:45]],
            "co": [[round(c["x"]), round(c["y"])] for c in self.coins[:32]],
            "sd": [[round(d["x"]), round(d["y"]), round(d["altitude"]), 1 if d["landed"] else 0] for d in self.supply_drops],
            "sm": [[round(z["x"]), round(z["y"]), round(z["radius"]), round(z["timer"], 1)] for z in self.smoke_zones],
            "mo": [[round(m["x"]), round(m["y"]), round(m["radius"]), round(max(0.0, min(m["delay"], m["maxDelay"])), 2), round(m["maxDelay"], 2)] for m in self.mortar_strikes],
            "bm": [[round(b["x"]), round(b["y"]), round(b["angle"], 2), 0 if b["team"] == "ally" else 1] for b in self.bombers],
            "pg": [[round(p["x"]), round(p["y"]), 0 if p["team"] == "ally" else 1, p["kind"], round(p["life"], 1)] for p in self.pings],
            "br": [[b["id"], round(b["x"]), round(b["y"]), round(b["hp"])] for b in self.barrels if b["alive"]],
            "cv": [[c["id"], round(c["x"]), round(c["y"]), round(c["hp"]), c["maxHp"], round(c["angle"], 2)] for c in self.convoys if c["alive"]],
            "ev": ev,
        }
        if full:
            snap["sh"] = [[1 if s["alive"] else 0, round(s["hp"])] for s in self.shield_nodes]
            snap["sec"] = [[s["owner"], s["captureTeam"], round(s["captureProgress"] * 100), 1 if s["powered"] else 0] for s in self.sectors]
            snap["pads"] = [
                [
                    p["structure"]["type"], p["structure"]["team"], p["structure"]["factionId"], p["structure"]["level"],
                    round(p["structure"]["hp"]), p["structure"]["maxHp"], 1 if p["structure"]["built"] else 0,
                    round(p["structure"]["buildTimer"], 1), p["structure"]["buildTotal"], round(p["structure"]["turretAngle"], 2),
                    1 if p["structure"].get("aiming") else 0,
                ] if p["structure"] else None
                for p in self.pads
            ]
            snap["cr"] = [1 if c["alive"] else 0 for c in self.crates]
        return snap
