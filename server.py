"""
INK & IRON: 1943 — Servidor Autoritativo Multi-Sala (Códigos de 4 letras · iOS/Android/PC)
Cero dependencias externas (Python 3.12 stdlib). Listo para PC local, Cloudflare o Render/Railway.
"""

import asyncio
import base64
import hashlib
import json
import mimetypes
import os
import random
import socket
import struct
import sys
import time
from pathlib import Path

from server_engine import ServerMatchEngine

PORT = int(os.environ.get("PORT", "8093"))
ROOT = Path(__file__).resolve().parent
WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("application/manifest+json", ".webmanifest")
mimetypes.add_type("application/json", ".json")
mimetypes.add_type("image/png", ".png")
mimetypes.add_type("image/jpeg", ".jpg")
mimetypes.add_type("image/jpeg", ".jpeg")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("audio/mpeg", ".mp3")


def get_lan_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.settimeout(0.3)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        if ip and not ip.startswith("127."):
            return ip
    except Exception:
        pass
    try:
        hip = socket.gethostbyname(socket.gethostname())
        if hip and not hip.startswith("127."):
            return hip
    except Exception:
        pass
    return "127.0.0.1"


class WSClient:
    """Non-blocking RFC 6455 WebSocket client with fragment reassembly & bounded send queue."""

    def __init__(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter, client_id: str):
        self.reader = reader
        self.writer = writer
        self.id = client_id
        self.room_code: str | None = None
        self.closed = False
        self._queue: asyncio.Queue[bytes] = asyncio.Queue(maxsize=8)
        self._sender_task = asyncio.create_task(self._sender_loop())

    async def _sender_loop(self):
        try:
            while not self.closed:
                frame = await self._queue.get()
                if self.closed:
                    break
                self.writer.write(frame)
                await asyncio.wait_for(self.writer.drain(), timeout=8.0)
        except Exception:
            self.closed = True
        finally:
            try:
                self.writer.close()
            except Exception:
                pass

    @staticmethod
    def encode_text_frame(text: str) -> bytes:
        payload = text.encode("utf-8")
        header = bytearray([0x81])
        length = len(payload)
        if length < 126:
            header.append(length)
        elif length < 65536:
            header.append(126)
            header.extend(struct.pack("!H", length))
        else:
            header.append(127)
            header.extend(struct.pack("!Q", length))
        return bytes(header) + payload

    def enqueue_frame(self, frame: bytes, droppable: bool = False):
        if self.closed:
            return
        # Never let droppable state snapshots pile up into a lag buffer!
        if droppable and self._queue.qsize() >= 2:
            return
        if self._queue.full():
            if droppable:
                return
            try:
                self._queue.get_nowait()
            except asyncio.QueueEmpty:
                pass
        try:
            self._queue.put_nowait(frame)
        except asyncio.QueueFull:
            pass

    def send_json(self, obj: dict, droppable: bool = False):
        self.enqueue_frame(self.encode_text_frame(json.dumps(obj, separators=(",", ":"))), droppable=droppable)

    def send_pong(self, payload: bytes):
        if self.closed:
            return
        frame = bytes([0x8A, len(payload) & 0x7F]) + payload[:125]
        self.enqueue_frame(frame, droppable=True)

    async def read_message(self):
        """Reads a complete WebSocket message, reassembling fragmented frames cleanly."""
        fragments = bytearray()
        msg_opcode = None

        while True:
            head = await self.reader.readexactly(2)
            b1, b2 = head[0], head[1]
            fin = (b1 & 0x80) != 0
            opcode = b1 & 0x0F
            masked = (b2 & 0x80) != 0
            length = b2 & 0x7F

            if length == 126:
                length = struct.unpack("!H", await self.reader.readexactly(2))[0]
            elif length == 127:
                length = struct.unpack("!Q", await self.reader.readexactly(8))[0]

            if length > 2 * 1024 * 1024:
                raise ValueError("Frame too large")

            mask_key = await self.reader.readexactly(4) if masked else None
            payload = await self.reader.readexactly(length)
            if masked and mask_key:
                payload = bytes(b ^ mask_key[i & 3] for i, b in enumerate(payload))

            # Control frames (can appear mid-fragment)
            if opcode == 0x8:
                return 0x8, b""
            if opcode == 0x9:
                self.send_pong(payload)
                continue
            if opcode == 0xA:
                continue

            if opcode != 0x0:
                msg_opcode = opcode
                fragments = bytearray(payload)
            else:
                fragments.extend(payload)

            if fin:
                return msg_opcode or 0x1, bytes(fragments)

    def close(self):
        self.closed = True
        if not self._sender_task.done():
            self._sender_task.cancel()
        try:
            self.writer.close()
        except Exception:
            pass


class GameRoom:
    def __init__(self, code: str):
        self.code = code
        self.clients: dict[str, WSClient] = {}
        self.players: dict[str, dict] = {}
        self.host_id: str | None = None
        self.map_id: str = "grandfront"
        self.difficulty: str = "normal"
        self.game_mode: str = "blitz"
        self.team_size: int = 4
        self.match_duration: int = 600
        self.in_game: bool = False
        self.engine: ServerMatchEngine | None = None
        self.loop_task: asyncio.Task | None = None
        self.last_active = time.monotonic()

    def _pick_team(self, preferred: str | None = None) -> str:
        ac = sum(1 for p in self.players.values() if p["team"] == "ally")
        ec = sum(1 for p in self.players.values() if p["team"] == "enemy")
        if preferred in ("ally", "enemy"):
            if (preferred == "ally" and ac < self.team_size) or (preferred == "enemy" and ec < self.team_size):
                return preferred
        if ac <= ec and ac < self.team_size:
            return "ally"
        if ec < self.team_size:
            return "enemy"
        return "ally"

    def lobby_payload(self) -> dict:
        return {
            "type": "lobby_state",
            "roomCode": self.code,
            "hostId": self.host_id,
            "inGame": self.in_game,
            "mapId": self.map_id,
            "difficulty": self.difficulty,
            "gameMode": self.game_mode,
            "teamSize": self.team_size,
            "matchDuration": self.match_duration,
            "players": list(self.players.values()),
            "lanIp": get_lan_ip(),
            "port": PORT,
        }

    def broadcast(self, obj: dict, droppable: bool = False):
        frame = WSClient.encode_text_frame(json.dumps(obj, separators=(",", ":")))
        for cl in list(self.clients.values()):
            if not cl.closed:
                cl.enqueue_frame(frame, droppable=droppable)

    def add_player(self, ws: WSClient, name: str, faction_id: str, preferred_team: str | None):
        self.last_active = time.monotonic()
        clean_name = (name or "").strip()[:16] or f"Jugador {len(self.players) + 1}"
        fac = faction_id if faction_id in ("star", "iron", "winter", "fog") else "star"

        # Seamless mid-match reconnect if player rejoins with same name!
        if self.in_game and self.engine:
            for existing_pid, p in self.players.items():
                if p["name"].lower() == clean_name.lower() and existing_pid not in self.clients:
                    ws.id = existing_pid
                    self.clients[ws.id] = ws
                    ws.room_code = self.code
                    self.engine.set_player_bot(ws.id, False)
                    ws.send_json({"type": "welcome", "playerId": ws.id, "roomCode": self.code, "isHost": ws.id == self.host_id})
                    ws.send_json({
                        "type": "match_started",
                        "roomCode": self.code,
                        "mapId": self.map_id,
                        "difficulty": self.difficulty,
                        "gameMode": self.game_mode,
                        "teamSize": self.team_size,
                        "matchDuration": self.match_duration,
                        "players": list(self.players.values()),
                        "authoritative": True,
                    })
                    ws.send_json({"type": "state", "s": self.engine.get_snapshot()})
                    return

        self.clients[ws.id] = ws
        ws.room_code = self.code
        if not self.host_id or self.host_id not in self.clients:
            self.host_id = ws.id

        team = self._pick_team(preferred_team)
        self.players[ws.id] = {
            "id": ws.id,
            "name": clean_name,
            "factionId": fac,
            "team": team,
            "online": True,
        }

        ws.send_json({"type": "welcome", "playerId": ws.id, "roomCode": self.code, "isHost": ws.id == self.host_id})

        # If match already running, let latecomer take over a bot commander seamlessly!
        if self.in_game and self.engine:
            bot_cmd = next((c for c in self.engine.commanders if c["isBot"] and c["team"] == team), None)
            if not bot_cmd:
                bot_cmd = next((c for c in self.engine.commanders if c["isBot"]), None)
            if bot_cmd:
                old_pid = bot_cmd["playerId"]
                del self.engine.commanders_by_id[old_pid]
                bot_cmd["playerId"] = ws.id
                bot_cmd["name"] = clean_name
                bot_cmd["isBot"] = False
                self.engine.commanders_by_id[ws.id] = bot_cmd
                self.players[ws.id]["team"] = bot_cmd["team"]
                self.players[ws.id]["factionId"] = bot_cmd["factionId"]
            ws.send_json({
                "type": "match_started",
                "roomCode": self.code,
                "mapId": self.map_id,
                "difficulty": self.difficulty,
                "gameMode": self.game_mode,
                "teamSize": self.team_size,
                "players": list(self.players.values()),
                "authoritative": True,
            })
            ws.send_json({"type": "state", "s": self.engine.get_snapshot()})
            return

        self.broadcast(self.lobby_payload())

    def remove_player(self, client_id: str):
        cl = self.clients.pop(client_id, None)
        if cl:
            cl.close()

        if self.in_game and self.engine:
            # Keep commander alive with temporary Bot IA takeover so teammates never freeze or lose a player!
            self.engine.set_player_bot(client_id, True)
            if client_id in self.players:
                self.players[client_id]["online"] = False
            if not self.clients:
                self.stop_match()
        else:
            self.players.pop(client_id, None)

        if self.host_id == client_id:
            self.host_id = next(iter(self.clients.keys()), None)
            if self.host_id and self.host_id in self.clients:
                self.clients[self.host_id].send_json({"type": "promoted_host"})

        if self.clients and not self.in_game:
            self.broadcast(self.lobby_payload())

    def start_match(self):
        self.stop_match()
        # Drop disconnected lobby ghosts before starting
        self.players = {pid: p for pid, p in self.players.items() if pid in self.clients}
        self.in_game = True
        self.engine = ServerMatchEngine(self.map_id, self.difficulty, self.team_size, list(self.players.values()), self.match_duration, self.game_mode)
        self.broadcast({
            "type": "match_started",
            "roomCode": self.code,
            "mapId": self.map_id,
            "difficulty": self.difficulty,
            "gameMode": self.game_mode,
            "teamSize": self.team_size,
            "matchDuration": self.match_duration,
            "players": list(self.players.values()),
            "authoritative": True,
        })
        self.loop_task = asyncio.create_task(self._run_match_loop())

    def stop_match(self):
        self.in_game = False
        if self.loop_task and not self.loop_task.done():
            self.loop_task.cancel()
        self.loop_task = None
        self.engine = None

    async def _run_match_loop(self):
        tick_dt = 0.05  # 20 Hz server simulation
        net_interval = 0.082  # ~12 Hz ultra-light snapshots + 60 FPS client prediction/lerp
        net_accum = 0.0
        snap_seq = 0
        print(f"[Room {self.code}] Match started ({self.map_id}, {len(self.clients)} humans)", flush=True)
        try:
            last = time.monotonic()
            while self.in_game and self.engine and self.clients:
                now = time.monotonic()
                dt = min(0.08, max(0.01, now - last))
                last = now

                self.engine.tick(dt)
                self.last_active = now

                if self.engine.pending_news:
                    for text in self.engine.pending_news:
                        self.broadcast({"type": "news", "text": text}, droppable=False)
                    self.engine.pending_news.clear()

                net_accum += dt
                if net_accum >= net_interval or self.engine.game_over:
                    net_accum = 0.0
                    is_full = (snap_seq % 4 == 0) or self.engine.game_over
                    snap_seq += 1
                    self.broadcast({"type": "state", "s": self.engine.get_snapshot(full=is_full)}, droppable=True)

                if self.engine.game_over:
                    self.in_game = False
                    self.broadcast({
                        "type": "match_end",
                        "winner": self.engine.winner,
                        "reason": self.engine.win_reason,
                        "duration": self.engine.time,
                        "scoreboard": self.engine.get_scoreboard(),
                    }, droppable=False)
                    break

                elapsed = time.monotonic() - now
                await asyncio.sleep(max(0.005, tick_dt - elapsed))
        except asyncio.CancelledError:
            pass
        except Exception as exc:
            print(f"[Room {self.code}] Match loop error: {exc}", flush=True)
            self.in_game = False


class RoomManager:
    def __init__(self):
        self.rooms: dict[str, GameRoom] = {}
        self.counter = 0

    def next_client_id(self) -> str:
        self.counter += 1
        return f"p{self.counter}"

    def _gen_code(self) -> str:
        for _ in range(50):
            code = "".join(random.choice(CODE_ALPHABET) for _ in range(4))
            if code not in self.rooms:
                return code
        return f"R{random.randint(100, 999)}"

    def create_room(self) -> GameRoom:
        self.cleanup_empty()
        code = self._gen_code()
        room = GameRoom(code)
        self.rooms[code] = room
        return room

    def get_or_default_room(self, code: str | None) -> GameRoom | None:
        if not code:
            # Join any existing waiting room or create one
            for r in self.rooms.values():
                if not r.in_game and len(r.clients) < r.team_size * 2:
                    return r
            return self.create_room()
        norm = code.strip().upper()[:6]
        return self.rooms.get(norm)

    def cleanup_empty(self):
        now = time.monotonic()
        stale = [c for c, r in self.rooms.items() if not r.clients and (now - r.last_active) > 120]
        for c in stale:
            self.rooms[c].stop_match()
            del self.rooms[c]

    def handle_message(self, ws: WSClient, msg: dict):
        mtype = msg.get("type")

        if mtype == "ping":
            ws.send_json({"type": "pong", "ts": msg.get("ts", 0)}, droppable=False)
            return

        if mtype in ("create_room", "join_room", "join"):
            # Detach from previous room if any
            if ws.room_code and ws.room_code in self.rooms:
                self.rooms[ws.room_code].remove_player(ws.id)

            if mtype == "create_room":
                room = self.create_room()
            elif mtype == "join_room":
                code = str(msg.get("roomCode", "")).strip().upper()
                room = self.rooms.get(code)
                if not room:
                    ws.send_json({"type": "room_error", "message": f"No existe la sala '{code}'. Verifica las 4 letras."})
                    return
            else:
                room = self.get_or_default_room(msg.get("roomCode"))

            room.add_player(ws, str(msg.get("name", "")), str(msg.get("factionId", "star")), msg.get("team"))
            return

        if not ws.room_code or ws.room_code not in self.rooms:
            return
        room = self.rooms[ws.room_code]

        if mtype == "update_player" and ws.id in room.players and not room.in_game:
            p = room.players[ws.id]
            if "name" in msg:
                cleaned = str(msg["name"]).strip()[:16]
                if cleaned:
                    p["name"] = cleaned
            if "factionId" in msg and msg["factionId"] in ("star", "iron", "winter", "fog"):
                p["factionId"] = msg["factionId"]
            if "team" in msg and msg["team"] in ("ally", "enemy"):
                target = msg["team"]
                if target != p["team"]:
                    cnt = sum(1 for x in room.players.values() if x["team"] == target)
                    if cnt < room.team_size:
                        p["team"] = target
            room.broadcast(room.lobby_payload())

        elif mtype == "update_room" and ws.id == room.host_id and not room.in_game:
            if msg.get("mapId") in ("grandfront", "clocktower", "snowforest", "harbor44"):
                room.map_id = msg["mapId"]
            if msg.get("difficulty") in ("easy", "normal", "hard"):
                room.difficulty = msg["difficulty"]
            if msg.get("gameMode") in ("blitz", "tactical"):
                room.game_mode = msg["gameMode"]
            if msg.get("teamSize") in (1, 2, 4):
                room.team_size = msg["teamSize"]
            if msg.get("matchDuration") in (300, 600, 900, 1200):
                room.match_duration = msg["matchDuration"]
            room.broadcast(room.lobby_payload())

        elif mtype == "start_match" and ws.id == room.host_id:
            room.start_match()

        elif mtype == "input" and room.in_game and room.engine:
            room.engine.set_input(ws.id, msg.get("inp", {}))

        elif mtype == "action" and room.in_game and room.engine:
            room.engine.handle_action(ws.id, msg)

        elif mtype == "return_lobby" and ws.id == room.host_id:
            room.stop_match()
            room.broadcast({"type": "return_lobby"})
            room.broadcast(room.lobby_payload())

    def disconnect(self, ws: WSClient):
        if ws.room_code and ws.room_code in self.rooms:
            room = self.rooms[ws.room_code]
            room.remove_player(ws.id)
        ws.close()
        self.cleanup_empty()


MANAGER = RoomManager()


async def send_http_response(writer: asyncio.StreamWriter, status: str, content_type: str, body: bytes):
    headers = (
        f"HTTP/1.1 {status}\r\n"
        f"Content-Type: {content_type}\r\n"
        f"Content-Length: {len(body)}\r\n"
        f"Cache-Control: no-cache, no-store, must-revalidate\r\n"
        f"Connection: close\r\n"
        f"\r\n"
    ).encode("utf-8")
    writer.write(headers + body)
    await writer.drain()


async def handle_connection(reader: asyncio.StreamReader, writer: asyncio.StreamWriter):
    try:
        raw_req = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), timeout=10.0)
    except Exception:
        writer.close()
        return

    lines = raw_req.decode("utf-8", errors="replace").split("\r\n")
    if not lines or " " not in lines[0]:
        writer.close()
        return

    parts = lines[0].split(" ")
    method = parts[0]
    raw_path = parts[1].split("?")[0]
    headers = {}
    for line in lines[1:]:
        if ":" in line:
            k, v = line.split(":", 1)
            headers[k.strip().lower()] = v.strip()

    # WebSocket upgrade on /ws
    if raw_path == "/ws" and headers.get("upgrade", "").lower() == "websocket":
        # Disable Nagle's algorithm (TCP_NODELAY) to eliminate 40-200ms artificial packet stalls!
        try:
            sock = writer.get_extra_info("socket")
            if sock is not None:
                sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        except Exception:
            pass
        key = headers.get("sec-websocket-key", "")
        accept = base64.b64encode(hashlib.sha1((key + WS_GUID).encode("utf-8")).digest()).decode("utf-8")
        handshake = (
            "HTTP/1.1 101 Switching Protocols\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Accept: {accept}\r\n"
            "\r\n"
        ).encode("utf-8")
        writer.write(handshake)
        await writer.drain()

        ws = WSClient(reader, writer, MANAGER.next_client_id())
        try:
            while not ws.closed:
                opcode, payload = await asyncio.wait_for(ws.read_message(), timeout=14.0)
                if opcode == 0x8:
                    break
                if opcode == 0x1:
                    try:
                        data = json.loads(payload.decode("utf-8"))
                        MANAGER.handle_message(ws, data)
                    except Exception:
                        pass
        except Exception:
            pass
        finally:
            if ws.room_code:
                print(f"[Room {ws.room_code}] Player {ws.id} disconnected", flush=True)
            MANAGER.disconnect(ws)
        return

    if raw_path == "/api/server-info":
        ip = get_lan_ip()
        active_rooms = [
            {"code": r.code, "players": len(r.clients), "inGame": r.in_game, "mapId": r.map_id}
            for r in MANAGER.rooms.values() if r.clients
        ]
        body = json.dumps({
            "ip": ip,
            "port": PORT,
            "lanUrl": f"http://{ip}:{PORT}",
            "authoritative": True,
            "rooms": active_rooms,
        }).encode("utf-8")
        await send_http_response(writer, "200 OK", "application/json; charset=utf-8", body)
        writer.close()
        return

    if raw_path == "/healthz":
        await send_http_response(writer, "200 OK", "text/plain", b"ok")
        writer.close()
        return

    if method not in ("GET", "HEAD"):
        await send_http_response(writer, "405 Method Not Allowed", "text/plain", b"Method Not Allowed")
        writer.close()
        return

    rel = "index.html" if raw_path in ("/", "") else raw_path.lstrip("/")
    target = (ROOT / rel).resolve()
    try:
        target.relative_to(ROOT)
    except ValueError:
        await send_http_response(writer, "403 Forbidden", "text/plain", b"Forbidden")
        writer.close()
        return

    if not target.is_file():
        await send_http_response(writer, "404 Not Found", "text/plain", b"Not Found")
        writer.close()
        return

    ctype, _ = mimetypes.guess_type(str(target))
    if not ctype:
        ctype = "application/octet-stream"
    if ctype.startswith("text/") or "javascript" in ctype or "json" in ctype:
        ctype += "; charset=utf-8"

    body = target.read_bytes() if method == "GET" else b""
    await send_http_response(writer, "200 OK", ctype, body)
    writer.close()


async def main():
    server = await asyncio.start_server(handle_connection, "0.0.0.0", PORT)
    ip = get_lan_ip()
    print("=" * 64)
    print("  INK & IRON: 1943 — Servidor Autoritativo 4v4 (Códigos de Sala)")
    print(f"  En esta PC:      http://127.0.0.1:{PORT}")
    print(f"  En red local:    http://{ip}:{PORT}")
    print("  Motor 20 Hz en servidor · Anti-congelamiento · iOS/Android/PC")
    print("=" * 64)
    sys.stdout.flush()
    async with server:
        await server.serve_forever()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
