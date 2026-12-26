window.InkIron = window.InkIron || {};

(function (ns) {
  class FamilyNetClient {
    constructor() {
      this.ws = null;
      this.connected = false;
      this.playerId = null;
      this.roomCode = null;
      this.isHost = false;
      this.lobbyState = null;
      this.handlers = {};

      // Auto-reconnect & heartbeat memory
      this.lastJoin = null;
      this.reconnectTimer = null;
      this.pingTimer = null;
      this.pingMs = 0;
      this.manualDisconnect = false;
    }

    on(event, fn) {
      this.handlers[event] = fn;
    }

    _emit(event, data) {
      if (this.handlers[event]) this.handlers[event](data);
    }

    async fetchServerInfo() {
      try {
        const res = await fetch("/api/server-info");
        if (!res.ok) return null;
        return await res.json();
      } catch (_) {
        return null;
      }
    }

    _openSocket(onReady) {
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        onReady();
        return;
      }
      if (this.ws) {
        try { this.ws.close(); } catch (_) {}
      }
      this.manualDisconnect = false;
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const url = `${proto}//${window.location.host}/ws`;
      try {
        this.ws = new WebSocket(url);
      } catch (_) {
        this._emit("error", "No se pudo conectar al servidor. Revisa tu conexión.");
        return;
      }

      this.ws.onopen = () => {
        this.connected = true;
        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => {
          this.send({ type: "ping", ts: Date.now() });
        }, 5000);
        this.send({ type: "ping", ts: Date.now() });
        onReady();
      };

      this.ws.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch (_) { return; }
        if (msg.type === "pong") {
          if (msg.ts) this.pingMs = Math.max(1, Date.now() - msg.ts);
          return;
        }
        if (msg.type === "welcome") {
          this.playerId = msg.playerId;
          this.roomCode = msg.roomCode || this.roomCode;
          this.isHost = !!msg.isHost;
          if (this.lastJoin) this.lastJoin.roomCode = this.roomCode;
          this._emit("welcome", msg);
        } else if (msg.type === "promoted_host") {
          this.isHost = true;
          this._emit("promoted_host", msg);
        } else if (msg.type === "lobby_state") {
          this.lobbyState = msg;
          this.roomCode = msg.roomCode || this.roomCode;
          this.isHost = msg.hostId === this.playerId;
          if (this.lastJoin) this.lastJoin.roomCode = this.roomCode;
          this._emit("lobby_state", msg);
        } else {
          this._emit(msg.type, msg);
        }
      };

      this.ws.onclose = () => {
        this.connected = false;
        this.ws = null;
        if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
        this._emit("disconnect");
        if (!this.manualDisconnect && this.lastJoin && this.lastJoin.roomCode) {
          this._emit("reconnecting");
          this.reconnectTimer = setTimeout(() => {
            const j = this.lastJoin;
            if (j && j.roomCode) {
              this.joinRoom(j.roomCode, j.name, j.factionId, j.team);
            }
          }, 1800);
        }
      };

      this.ws.onerror = () => {
        this._emit("error", "Sin conexión con el servidor.");
      };
    }

    createRoom(name, factionId) {
      this.lastJoin = { name, factionId, roomCode: null, team: null };
      this._openSocket(() => {
        this.send({ type: "create_room", name, factionId });
      });
    }

    joinRoom(roomCode, name, factionId, team = null) {
      const code = (roomCode || "").trim().toUpperCase();
      this.lastJoin = { name, factionId, roomCode: code, team };
      this._openSocket(() => {
        this.send({ type: "join_room", roomCode: code, name, factionId, team });
      });
    }

    disconnect() {
      this.manualDisconnect = true;
      this.lastJoin = null;
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      if (this.ws) {
        try { this.ws.close(); } catch (_) {}
        this.ws = null;
      }
      this.connected = false;
      this.playerId = null;
      this.roomCode = null;
      this.isHost = false;
    }

    send(obj) {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify(obj));
      }
    }
  }

  ns.Net = new FamilyNetClient();
})(window.InkIron);
