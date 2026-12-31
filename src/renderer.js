window.InkIron = window.InkIron || {};

(function (ns) {
  const INK = "#171512";

  class InkRenderer {
    constructor(canvas, minimapCanvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d", { alpha: false });
      this.miniCanvas = minimapCanvas;
      this.miniCtx = minimapCanvas.getContext("2d", { alpha: false });
      this.mapCache = null;
      this.cachedMapKey = null;
      this.zoom = 1;
      this.frameCount = 0;
      this.resize();
    }

    resize() {
      const isSmall = window.innerWidth <= 900 || window.innerHeight <= 560;
      this.dpr = Math.min(window.devicePixelRatio || 1, isSmall ? 1.25 : 1.5);
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

      if (this.width < 680 || this.height < 520) {
        this.zoom = 0.72;
      } else if (this.width < 960) {
        this.zoom = 0.85;
      } else {
        this.zoom = 1.0;
      }
    }

    // Pre-bake static paper texture, cobblestones, wide dashed roads, border & decor ONCE per map!
    _ensureMapCache(engine) {
      const key = `${engine.mapDef.id}_${engine.worldW}x${engine.worldH}`;
      if (this.mapCache && this.cachedMapKey === key) return;
      this.cachedMapKey = key;

      const W = engine.worldW;
      const H = engine.worldH;
      const off = document.createElement("canvas");
      off.width = W;
      off.height = H;
      const g = off.getContext("2d", { alpha: false });

      // Tileable warm vintage newsprint with subtle pen-and-ink crosshatching
      const tile = document.createElement("canvas");
      tile.width = 160;
      tile.height = 160;
      const tg = tile.getContext("2d");
      tg.fillStyle = engine.mapDef.paperTint;
      tg.fillRect(0, 0, 160, 160);
      // Crosshatch pen strokes
      tg.strokeStyle = "rgba(23, 21, 18, 0.055)";
      tg.lineWidth = 1;
      for (let i = 0; i < 36; i++) {
        const x = (i * 47) % 160;
        const y = (i * 83) % 160;
        tg.beginPath();
        tg.moveTo(x, y);
        tg.lineTo(x + 10, y + 5);
        tg.stroke();
        if (i % 3 === 0) {
          tg.beginPath();
          tg.moveTo(x + 10, y);
          tg.lineTo(x, y + 5);
          tg.stroke();
        }
      }
      // Subtle ink stipple & old stone tiles
      tg.fillStyle = "rgba(23, 21, 18, 0.07)";
      for (let i = 0; i < 64; i++) {
        tg.fillRect((i * 29) % 160, (i * 53) % 160, 2, 2);
      }
      tg.strokeStyle = "rgba(23, 21, 18, 0.065)";
      tg.lineWidth = 1.1;
      tg.strokeRect(4, 4, 72, 34);
      tg.strokeRect(82, 4, 72, 34);
      tg.strokeRect(40, 44, 76, 34);
      tg.strokeRect(10, 86, 68, 34);
      tg.strokeRect(86, 86, 68, 34);
      tg.strokeRect(24, 126, 74, 28);

      const pat = g.createPattern(tile, "repeat");
      g.fillStyle = pat;
      g.fillRect(0, 0, W, H);

      // DISTINCT BIOME LANDMARKS (Pre-baked once -> 0 FPS overhead!)
      this._bakeBiomeTerrain(g, engine, W, H);

      // Hand-inked cobblestone roads with stone curb edges!
      g.save();
      g.lineCap = "round";
      g.lineJoin = "round";
      // Curb dark ink outline
      g.strokeStyle = "rgba(23, 21, 18, 0.55)";
      g.lineWidth = W > 3000 ? 132 : 112;
      this._traceRoadPaths(g, W, H);
      g.stroke();

      // Sidewalk rim
      g.strokeStyle = engine.mapDef.accentTint || "#c1ad81";
      g.lineWidth = W > 3000 ? 124 : 104;
      this._traceRoadPaths(g, W, H);
      g.stroke();

      // Main cobblestone roadbed
      g.strokeStyle = engine.mapDef.roadTint;
      g.lineWidth = W > 3000 ? 106 : 88;
      this._traceRoadPaths(g, W, H);
      g.stroke();

      // Inked cobblestone pattern clipped neatly along the roads!
      const cobTile = document.createElement("canvas");
      cobTile.width = 48;
      cobTile.height = 48;
      const cg = cobTile.getContext("2d");
      cg.strokeStyle = "rgba(23, 21, 18, 0.22)";
      cg.lineWidth = 1.4;
      cg.strokeRect(2, 2, 20, 12);
      cg.strokeRect(25, 2, 20, 12);
      cg.strokeRect(12, 17, 22, 12);
      cg.strokeRect(36, 17, 10, 12);
      cg.strokeRect(2, 17, 8, 12);
      cg.strokeRect(4, 32, 19, 13);
      cg.strokeRect(26, 32, 19, 13);
      g.strokeStyle = g.createPattern(cobTile, "repeat");
      g.lineWidth = W > 3000 ? 104 : 86;
      this._traceRoadPaths(g, W, H);
      g.stroke();

      // Faint vintage lane dashes
      g.strokeStyle = "rgba(23, 21, 18, 0.16)";
      g.lineWidth = 2.6;
      g.setLineDash([16, 18]);
      this._traceRoadPaths(g, W, H);
      g.stroke();
      g.restore();

      // Biome overlay features drawn OVER roads (bridges, rail ties, craters, sandbags, plazas)
      this._bakeBiomeOverlays(g, engine, W, H);

      // Comic panel double border
      g.strokeStyle = INK;
      g.lineWidth = 10;
      g.strokeRect(8, 8, W - 16, H - 16);
      g.lineWidth = 2.5;
      g.strokeRect(19, 19, W - 38, H - 38);

      // Bake static 3/4-view ruins / pines / harbor cranes & props
      this._drawDecor(g, engine);

      this.mapCache = off;
    }

    _bakeBiomeTerrain(g, engine, W, H) {
      const kind = engine.mapDef.decorType;
      g.save();
      if (kind === "grandriver") {
        // Meandering ink-blue WWII river cutting North->South with central Island!
        g.fillStyle = "#6c93a8";
        g.strokeStyle = INK;
        g.lineWidth = 5;
        g.beginPath();
        g.moveTo(W * 0.5 - 125, 0);
        g.bezierCurveTo(W * 0.5 - 210, H * 0.3, W * 0.5 - 90, H * 0.7, W * 0.5 - 140, H);
        g.lineTo(W * 0.5 + 140, H);
        g.bezierCurveTo(W * 0.5 + 90, H * 0.7, W * 0.5 + 210, H * 0.3, W * 0.5 + 125, 0);
        g.closePath();
        g.fill();
        g.stroke();
        // Water shimmer & foam ink lines
        g.strokeStyle = "rgba(255,255,255,0.28)";
        g.lineWidth = 2.4;
        for (let y = 70; y < H; y += 95) {
          g.beginPath();
          g.moveTo(W * 0.5 - 75, y);
          g.quadraticCurveTo(W * 0.5, y + 12, W * 0.5 + 75, y);
          g.stroke();
        }
        g.strokeStyle = "rgba(23,21,18,0.22)";
        g.lineWidth = 1.8;
        for (let y = 112; y < H; y += 95) {
          g.beginPath();
          g.moveTo(W * 0.5 - 55, y);
          g.quadraticCurveTo(W * 0.5, y - 9, W * 0.5 + 55, y);
          g.stroke();
        }
        // Central stone island "Isla del Reloj"
        g.fillStyle = "#dfd2b0";
        g.strokeStyle = INK;
        g.lineWidth = 4;
        g.beginPath();
        g.ellipse(W * 0.5, H * 0.5, 250, 215, 0, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      } else if (kind === "town") {
        // Golden ink-hatched French wheat fields along outer flanks
        const fields = [[220, 60, 420, 200], [1740, 60, 440, 200], [220, H - 260, 420, 200], [1740, H - 260, 440, 200]];
        for (const [fx, fy, fw, fh] of fields) {
          g.fillStyle = "#dfc682";
          g.strokeStyle = INK;
          g.lineWidth = 3;
          g.fillRect(fx, fy, fw, fh);
          g.strokeRect(fx, fy, fw, fh);
          g.strokeStyle = "rgba(120, 86, 28, 0.35)";
          g.lineWidth = 2;
          for (let lx = fx + 14; lx < fx + fw; lx += 16) {
            g.beginPath(); g.moveTo(lx, fy + 6); g.lineTo(lx, fy + fh - 6); g.stroke();
          }
        }
      } else if (kind === "snow") {
        // Frozen cracked ice lake right under center & flanks!
        g.fillStyle = "#cfe2ec";
        g.strokeStyle = INK;
        g.lineWidth = 4;
        g.beginPath();
        g.ellipse(W * 0.5, H * 0.5, 340, 235, 0, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        // Hand-inked ice cracks & frosty shine
        g.strokeStyle = "rgba(255,255,255,0.65)";
        g.lineWidth = 6;
        g.beginPath(); g.moveTo(W * 0.5 - 160, H * 0.5 - 80); g.lineTo(W * 0.5 - 40, H * 0.5 - 140); g.stroke();
        g.strokeStyle = "rgba(37, 74, 102, 0.45)";
        g.lineWidth = 2.2;
        for (let i = 0; i < 6; i++) {
          const a = (Math.PI * 2 * i) / 6;
          g.beginPath();
          g.moveTo(W * 0.5, H * 0.5);
          g.lineTo(W * 0.5 + Math.cos(a) * 140, H * 0.5 + Math.sin(a) * 90);
          g.lineTo(W * 0.5 + Math.cos(a + 0.25) * 260, H * 0.5 + Math.sin(a + 0.25) * 170);
          g.stroke();
        }
      } else if (kind === "harbor") {
        // Deep midnight noir harbor ocean strips along North & South piers
        g.fillStyle = "#182433";
        g.fillRect(0, 0, W, 168);
        g.fillRect(0, H - 168, W, 168);
        // Silvery moonlight wave glints on dark ocean water
        g.strokeStyle = "rgba(186, 220, 255, 0.22)";
        g.lineWidth = 2;
        for (let wx = 70; wx < W; wx += 140) {
          g.beginPath(); g.moveTo(wx, 42); g.lineTo(wx + 48, 42); g.stroke();
          g.beginPath(); g.moveTo(wx + 35, 118); g.lineTo(wx + 82, 118); g.stroke();
          g.beginPath(); g.moveTo(wx + 15, H - 48); g.lineTo(wx + 65, H - 48); g.stroke();
          g.beginPath(); g.moveTo(wx + 50, H - 118); g.lineTo(wx + 95, H - 118); g.stroke();
        }
        // Dark wet wooden dock pier edge planks
        g.fillStyle = "#54493b";
        g.strokeStyle = INK;
        g.lineWidth = 3.5;
        g.fillRect(0, 152, W, 24); g.strokeRect(0, 152, W, 24);
        g.fillRect(0, H - 176, W, 24); g.strokeRect(0, H - 176, W, 24);
        // Docked noir WWII cargo ships with glowing warm yellow portholes!
        const ships = [[460, 78], [1560, 78], [760, H - 78], [1860, H - 78]];
        for (const [sx, sy] of ships) {
          g.fillStyle = "#36414d";
          g.beginPath();
          g.moveTo(sx - 135, sy - 34);
          g.lineTo(sx + 105, sy - 34);
          g.lineTo(sx + 150, sy);
          g.lineTo(sx + 105, sy + 34);
          g.lineTo(sx - 135, sy + 34);
          g.closePath();
          g.fill(); g.stroke();
          g.fillStyle = "#535f6b";
          g.fillRect(sx - 85, sy - 20, 62, 40); g.strokeRect(sx - 85, sy - 20, 62, 40);
          g.fillStyle = "#1b1e23";
          g.beginPath(); g.arc(sx - 55, sy, 11, 0, Math.PI * 2); g.fill();
          // Glowing golden cabin portholes & stern lantern
          g.fillStyle = "#ffd97d";
          for (const px of [sx - 75, sx - 62, sx - 42, sx - 29]) {
            g.beginPath(); g.arc(px, sy - 12, 3.2, 0, Math.PI * 2); g.fill();
            g.beginPath(); g.arc(px, sy + 12, 3.2, 0, Math.PI * 2); g.fill();
          }
          const lg = g.createRadialGradient(sx + 132, sy, 2, sx + 132, sy, 52);
          lg.addColorStop(0, "rgba(255, 224, 130, 0.45)");
          lg.addColorStop(1, "rgba(255, 224, 130, 0)");
          g.fillStyle = lg;
          g.beginPath(); g.arc(sx + 132, sy, 52, 0, Math.PI * 2); g.fill();
        }
      }
      g.restore();
    }

    _drawSandbagCluster(g, x, y, angle = 0, count = 4) {
      g.save();
      g.translate(x, y);
      g.rotate(angle);
      g.strokeStyle = INK;
      g.lineWidth = 2;
      for (let row = 0; row < 2; row++) {
        const n = row === 0 ? count : count - 1;
        for (let i = 0; i < n; i++) {
          const bx = (i - (n - 1) / 2) * 14;
          const by = row * -6;
          g.fillStyle = row === 0 ? "#bfa97a" : "#d2be92";
          g.beginPath();
          g.ellipse(bx, by, 8, 4.8, 0, 0, Math.PI * 2);
          g.fill();
          g.stroke();
        }
      }
      g.restore();
    }

    _bakeBiomeOverlays(g, engine, W, H) {
      const kind = engine.mapDef.decorType;
      g.save();
      // Shell craters with radial ink cracks + muddy puddles across the battlefield
      const craters = [[W * 0.34, H * 0.42], [W * 0.66, H * 0.58], [W * 0.43, H * 0.72], [W * 0.57, H * 0.28], [W * 0.28, H * 0.68], [W * 0.72, H * 0.32]];
      for (const [cx, cy] of craters) {
        g.fillStyle = "rgba(23,21,18,0.18)";
        g.beginPath(); g.ellipse(cx, cy, 34, 23, 0.2, 0, Math.PI * 2); g.fill();
        g.fillStyle = "rgba(23,21,18,0.12)";
        g.beginPath(); g.ellipse(cx + 3, cy + 2, 18, 12, 0.2, 0, Math.PI * 2); g.fill();
        g.strokeStyle = "rgba(23,21,18,0.38)"; g.lineWidth = 2;
        g.beginPath(); g.ellipse(cx, cy, 34, 23, 0.2, 0, Math.PI * 2); g.stroke();
        for (let a = 0; a < 6; a++) {
          const ang = a * 1.05 + 0.3;
          g.beginPath();
          g.moveTo(cx + Math.cos(ang) * 28, cy + Math.sin(ang) * 19);
          g.lineTo(cx + Math.cos(ang) * 44, cy + Math.sin(ang) * 31);
          g.stroke();
        }
      }

      // Authentic WWII sandbag barricades & wooden barrels baked around every sector!
      for (const sec of engine.sectors) {
        const r = sec.radius + 10;
        this._drawSandbagCluster(g, sec.x - r * 0.78, sec.y - r * 0.52, -0.55, 4);
        this._drawSandbagCluster(g, sec.x + r * 0.78, sec.y + r * 0.52, 2.55, 4);
        // Little wooden supply barrel + broken planks near sector edge
        const bx = sec.x + r * 0.68, by = sec.y - r * 0.65;
        g.fillStyle = "#8c6b43"; g.strokeStyle = INK; g.lineWidth = 2;
        g.beginPath(); g.arc(bx, by, 8, 0, Math.PI * 2); g.fill(); g.stroke();
        g.fillStyle = "#627382";
        g.beginPath(); g.arc(bx + 15, by + 6, 7.5, 0, Math.PI * 2); g.fill(); g.stroke();
      }

      if (kind === "grandriver") {
        // 3 Arched Stone Bridges with heavy stone parapets & brick joints over the river
        const bridgeYs = [360, 1020, 1680];
        for (const by of bridgeYs) {
          g.fillStyle = "#b8ab8c";
          g.strokeStyle = INK;
          g.lineWidth = 3.5;
          g.fillRect(W * 0.5 - 165, by - 72, 330, 15); g.strokeRect(W * 0.5 - 165, by - 72, 330, 15);
          g.fillRect(W * 0.5 - 165, by + 57, 330, 15); g.strokeRect(W * 0.5 - 165, by + 57, 330, 15);
          g.lineWidth = 2;
          for (let px = W * 0.5 - 140; px <= W * 0.5 + 140; px += 35) {
            g.beginPath(); g.moveTo(px, by - 72); g.lineTo(px, by - 57); g.stroke();
            g.beginPath(); g.moveTo(px, by + 57); g.lineTo(px, by + 72); g.stroke();
          }
        }
      } else if (kind === "town") {
        // Vintage Clocktower compass mosaic in the central town square!
        g.strokeStyle = "rgba(23,21,18,0.34)";
        g.lineWidth = 3;
        g.beginPath(); g.arc(W * 0.5, H * 0.5, 165, 0, Math.PI * 2); g.stroke();
        g.beginPath(); g.arc(W * 0.5, H * 0.5, 118, 0, Math.PI * 2); g.stroke();
        for (let i = 0; i < 12; i++) {
          const a = (Math.PI * 2 * i) / 12;
          g.beginPath();
          g.moveTo(W * 0.5 + Math.cos(a) * 124, H * 0.5 + Math.sin(a) * 124);
          g.lineTo(W * 0.5 + Math.cos(a) * 158, H * 0.5 + Math.sin(a) * 158);
          g.stroke();
        }
      } else if (kind === "harbor") {
        // Steel harbor railroad tracks running across docks!
        for (const ry of [430, H - 430]) {
          g.strokeStyle = "rgba(23,21,18,0.52)";
          g.lineWidth = 3;
          g.beginPath(); g.moveTo(160, ry - 9); g.lineTo(W - 160, ry - 9); g.stroke();
          g.beginPath(); g.moveTo(160, ry + 9); g.lineTo(W - 160, ry + 9); g.stroke();
          g.lineWidth = 4;
          for (let rx = 180; rx < W - 180; rx += 26) {
            g.beginPath(); g.moveTo(rx, ry - 14); g.lineTo(rx, ry + 14); g.stroke();
          }
        }
        // Warm harbor pier streetlamps casting golden pools across the dark docks!
        const lamps = [
          [320, 195], [870, 195], [1200, 195], [1530, 195], [2080, 195],
          [320, H - 195], [870, H - 195], [1200, H - 195], [1530, H - 195], [2080, H - 195],
          [870, H * 0.5], [1530, H * 0.5]
        ];
        for (const [lx, ly] of lamps) {
          const glow = g.createRadialGradient(lx, ly, 4, lx, ly, 115);
          glow.addColorStop(0, "rgba(255, 224, 138, 0.36)");
          glow.addColorStop(0.5, "rgba(255, 200, 96, 0.14)");
          glow.addColorStop(1, "rgba(255, 200, 96, 0)");
          g.fillStyle = glow;
          g.beginPath(); g.arc(lx, ly, 115, 0, Math.PI * 2); g.fill();
          g.fillStyle = "#232830"; g.strokeStyle = INK; g.lineWidth = 2;
          g.beginPath(); g.arc(lx, ly, 6, 0, Math.PI * 2); g.fill(); g.stroke();
          g.fillStyle = "#fff1b8";
          g.beginPath(); g.arc(lx, ly, 3.2, 0, Math.PI * 2); g.fill();
        }
      }
      g.restore();
    }

    screenToWorld(sx, sy, engine) {
      return {
        x: (sx - this.width / 2) / this.zoom + engine.camera.x,
        y: (sy - this.height / 2) / this.zoom + engine.camera.y
      };
    }

    render(engine, nearestPad, worldMouse, showCrosshair = true) {
      const ctx = this.ctx;
      this._ensureMapCache(engine);
      this.frameCount++;

      // Always reset transform & alpha so a canvas state can NEVER leak across frames!
      ctx.setTransform(this.dpr || 1, 0, 0, this.dpr || 1, 0, 0);
      ctx.globalAlpha = 1;

      const halfW = (this.width / 2) / this.zoom;
      const halfH = (this.height / 2) / this.zoom;
      const shakeX = engine.shake > 0 ? (Math.random() - 0.5) * engine.shake : 0;
      const shakeY = engine.shake > 0 ? (Math.random() - 0.5) * engine.shake : 0;
      const camX = Math.round(engine.camera.x);
      const camY = Math.round(engine.camera.y);

      const view = {
        left: camX - halfW - 150,
        right: camX + halfW + 150,
        top: camY - halfH - 150,
        bottom: camY + halfH + 150
      };

      ctx.fillStyle = INK;
      ctx.fillRect(0, 0, this.width, this.height);

      ctx.save();
      try {
        ctx.translate(this.width / 2 + shakeX, this.height / 2 + shakeY);
        ctx.scale(this.zoom, this.zoom);
        ctx.translate(-camX, -camY);

        const sx = Math.max(0, Math.floor(camX - halfW - 20));
        const sy = Math.max(0, Math.floor(camY - halfH - 20));
        const sw = Math.min(engine.worldW - sx, Math.ceil(halfW * 2 + 40));
        const sh = Math.min(engine.worldH - sy, Math.ceil(halfH * 2 + 40));
        if (sw > 0 && sh > 0) {
          ctx.drawImage(this.mapCache, sx, sy, sw, sh, sx, sy, sw, sh);
        }

        this._drawSectors(ctx, engine, view);
        this._drawPadsAndStructures(ctx, engine, nearestPad, view);
        this._drawCrates(ctx, engine, view);
        this._drawBarrels(ctx, engine, view);
        this._drawHQsAndShields(ctx, engine, view);
        this._drawCoins(ctx, engine, view);
        this._drawMortarTelegraphs(ctx, engine, view);
        this._drawConvoys(ctx, engine, view);
        this._drawUnits(ctx, engine, view);
        this._drawSupplyDrops(ctx, engine, view);
        this._drawProjectiles(ctx, engine, view);
        this._drawSmokeZones(ctx, engine, view);
        this._drawBombers(ctx, engine, view);
        this._drawPings(ctx, engine, view);
        this._drawParticles(ctx, engine, view);
        this._drawPopTexts(ctx, engine, view);
        if (showCrosshair) this._drawCrosshairHint(ctx, engine, worldMouse);
      } finally {
        ctx.restore();
        ctx.globalAlpha = 1;
      }

      this._drawMapAtmosphere(ctx, engine, camX, camY);

      if (this.frameCount % 5 === 0) {
        this._drawMinimap(engine);
      }
    }

    _drawMapAtmosphere(ctx, engine, camX, camY) {
      const kind = engine.mapDef.decorType;
      const W = this.width;
      const H = this.height;
      const t = engine.time || (this.frameCount * 0.016);
      ctx.save();

      if (kind === "harbor") {
        // 1943 Noir Midnight Overlay: deep indigo-navy atmosphere + sweeping WWII searchlights + coastal rain!
        ctx.fillStyle = "rgba(10, 19, 36, 0.34)";
        ctx.fillRect(0, 0, W, H);

        // Soft warm glow punch-outs around player, powered generators, and HQs!
        ctx.globalCompositeOperation = "lighter";
        const toScreenX = (wx) => (wx - camX) * this.zoom + W / 2;
        const toScreenY = (wy) => (wy - camY) * this.zoom + H / 2;

        // Player flashlight / lantern aura so hero & combat stay super crisp at night
        const lc = engine.getLocalCommander && engine.getLocalCommander();
        if (lc && lc.alive) {
          const px = toScreenX(lc.x), py = toScreenY(lc.y);
          const pr = 190 * this.zoom;
          const pg = ctx.createRadialGradient(px, py, 10, px, py, pr);
          pg.addColorStop(0, "rgba(255, 232, 168, 0.22)");
          pg.addColorStop(0.6, "rgba(255, 214, 130, 0.08)");
          pg.addColorStop(1, "rgba(255, 214, 130, 0)");
          ctx.fillStyle = pg;
          ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.fill();
        }

        // Powered generators & HQs glow like warm wartime beacons in the dark!
        for (const pad of engine.pads) {
          const st = pad.structure;
          if (!st || !st.built || !st.powered) continue;
          if (st.type !== "generator" && st.type !== "bunker") continue;
          const sx = toScreenX(pad.x), sy = toScreenY(pad.y);
          if (sx < -140 || sx > W + 140 || sy < -140 || sy > H + 140) continue;
          const rr = (st.type === "generator" ? 130 : 105) * this.zoom;
          const gg = ctx.createRadialGradient(sx, sy, 6, sx, sy, rr);
          gg.addColorStop(0, st.type === "generator" ? "rgba(255, 224, 118, 0.28)" : "rgba(140, 215, 255, 0.20)");
          gg.addColorStop(1, "rgba(255, 224, 118, 0)");
          ctx.fillStyle = gg;
          ctx.beginPath(); ctx.arc(sx, sy, rr, 0, Math.PI * 2); ctx.fill();
        }

        // 2 Sweeping Anti-Air Harbor Searchlights panning across the night docks!
        const beams = [
          { ox: W * 0.14, oy: H + 30, ang: -1.15 + Math.sin(t * 0.52) * 0.42 },
          { ox: W * 0.86, oy: -30, ang: 1.98 + Math.cos(t * 0.44 + 1.2) * 0.38 }
        ];
        for (const b of beams) {
          const len = Math.max(W, H) * 1.15;
          const spread = 0.14;
          const x1 = b.ox + Math.cos(b.ang - spread) * len;
          const y1 = b.oy + Math.sin(b.ang - spread) * len;
          const x2 = b.ox + Math.cos(b.ang + spread) * len;
          const y2 = b.oy + Math.sin(b.ang + spread) * len;
          const bg = ctx.createLinearGradient(b.ox, b.oy, (x1 + x2) / 2, (y1 + y2) / 2);
          bg.addColorStop(0, "rgba(255, 245, 200, 0.19)");
          bg.addColorStop(0.55, "rgba(220, 238, 255, 0.08)");
          bg.addColorStop(1, "rgba(220, 238, 255, 0)");
          ctx.fillStyle = bg;
          ctx.beginPath();
          ctx.moveTo(b.ox, b.oy);
          ctx.lineTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.closePath();
          ctx.fill();
        }

        ctx.globalCompositeOperation = "source-over";
        // Light diagonal nocturnal drizzle streaks
        ctx.strokeStyle = "rgba(190, 220, 255, 0.16)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (let i = 0; i < 34; i++) {
          const rx = ((i * 197 + t * 180) % (W + 120)) - 60;
          const ry = ((i * 131 + t * 520) % (H + 120)) - 60;
          ctx.moveTo(rx, ry);
          ctx.lineTo(rx - 7, ry + 18);
        }
        ctx.stroke();

        // Deep noir midnight edge vignette
        const vig = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.28, W / 2, H / 2, Math.max(W, H) * 0.72);
        vig.addColorStop(0, "rgba(6, 12, 24, 0)");
        vig.addColorStop(1, "rgba(6, 12, 24, 0.56)");
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, W, H);
      } else if (kind === "snow") {
        // Gentle drifting Ardennes snowfall + frosty blue corner tint
        ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
        for (let i = 0; i < 32; i++) {
          const fx = ((i * 173 + t * (28 + (i % 4) * 10) + Math.sin(t * 1.4 + i) * 24) % (W + 40)) - 20;
          const fy = ((i * 109 + t * (52 + (i % 3) * 18)) % (H + 40)) - 20;
          const r = 1.6 + (i % 3) * 0.85;
          ctx.beginPath(); ctx.arc(fx, fy, r, 0, Math.PI * 2); ctx.fill();
        }
        const vig = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
        vig.addColorStop(0, "rgba(180, 215, 238, 0)");
        vig.addColorStop(1, "rgba(120, 165, 198, 0.22)");
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, W, H);
      } else if (kind === "town") {
        // Warm golden afternoon Normandy sunlight glow along top edge
        const sun = ctx.createLinearGradient(0, 0, W * 0.7, H * 0.6);
        sun.addColorStop(0, "rgba(255, 216, 130, 0.13)");
        sun.addColorStop(1, "rgba(255, 216, 130, 0)");
        ctx.fillStyle = sun;
        ctx.fillRect(0, 0, W, H);
      } else if (kind === "grandriver") {
        // Subtle drifting wartime embers on the Grand Front
        ctx.fillStyle = "rgba(255, 190, 95, 0.42)";
        for (let i = 0; i < 16; i++) {
          const ex = ((i * 211 + t * (34 + (i % 3) * 12)) % (W + 40)) - 20;
          const ey = H - (((i * 149 + t * (26 + (i % 4) * 8)) % (H + 40)) - 20);
          ctx.beginPath(); ctx.arc(ex, ey, 1.8, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.restore();
    }

    _inView(x, y, pad, view) {
      return x >= view.left - pad && x <= view.right + pad && y >= view.top - pad && y <= view.bottom + pad;
    }

    _traceRoadPaths(ctx, W, H) {
      ctx.beginPath();
      ctx.moveTo(190, H / 2);
      ctx.lineTo(W - 190, H / 2);
      const nY = W > 3000 ? 360 : 275;
      const sY = H - nY;
      const baseX = W > 3000 ? 640 : 540;
      const midX1 = W > 3000 ? 1260 : 850;
      const midX2 = W - midX1;

      ctx.moveTo(190, H / 2);
      ctx.lineTo(baseX, W > 3000 ? 610 : H / 2);
      ctx.lineTo(midX1, nY);
      ctx.lineTo(midX2, nY);
      ctx.lineTo(W - baseX, W > 3000 ? 610 : H / 2);
      ctx.lineTo(W - 190, H / 2);

      ctx.moveTo(190, H / 2);
      ctx.lineTo(baseX, W > 3000 ? H - 610 : H / 2);
      ctx.lineTo(midX1, sY);
      ctx.lineTo(midX2, sY);
      ctx.lineTo(W - baseX, W > 3000 ? H - 610 : H / 2);
      ctx.lineTo(W - 190, H / 2);

      ctx.moveTo(W / 2, nY);
      ctx.lineTo(W / 2, sY);

      if (W > 3000) {
        ctx.moveTo(midX1, nY);
        ctx.lineTo(midX1, sY);
        ctx.moveTo(midX2, nY);
        ctx.lineTo(midX2, sY);
      }
    }

    _drawDecor(ctx, engine) {
      for (const d of engine.decor) {
        ctx.save();
        ctx.translate(d.x, d.y);
        ctx.scale(d.scale, d.scale);
        ctx.lineWidth = 2.6;
        ctx.strokeStyle = INK;

        if (d.kind === "town" || d.kind === "grandriver") {
          // 3/4-view bombed-out European comic town house with jagged ruined roof & rubble!
          ctx.fillStyle = "rgba(23,21,18,0.22)";
          ctx.fillRect(-42, -16, 98, 66);
          // Main plaster facade
          ctx.fillStyle = d.variant === 1 ? "#d5c6a3" : "#c9b893";
          ctx.fillRect(-48, -32, 96, 66);
          ctx.strokeRect(-48, -32, 96, 66);
          // Sloped roof with jagged blast hole on variant 0/2 (warmer terracotta roofs in Normandy town!)
          ctx.fillStyle = (d.kind === "town" && d.variant !== 2) ? "#a66346" : "#8d7c5e";
          ctx.beginPath();
          ctx.moveTo(-52, -32);
          ctx.lineTo(52, -32);
          ctx.lineTo(44, -52);
          if (d.variant !== 1) {
            ctx.lineTo(16, -52); ctx.lineTo(6, -38); ctx.lineTo(-4, -46); ctx.lineTo(-14, -36); ctx.lineTo(-24, -52);
          }
          ctx.lineTo(-44, -52);
          ctx.closePath();
          ctx.fill(); ctx.stroke();
          // Windows (2 rows) with cross mullions
          ctx.fillStyle = "#2b251e";
          for (const wy of [-22, 2]) {
            for (const wx of [-36, -8, 20]) {
              ctx.fillRect(wx, wy, 14, 16);
              ctx.strokeRect(wx, wy, 14, 16);
            }
          }
          // Brick rubble & sandbags at base
          ctx.fillStyle = "#a89571";
          for (const [rx, ry, rw, rh] of [[-46, 36, 12, 8], [-28, 39, 10, 6], [28, 36, 14, 8], [48, 22, 10, 8]]) {
            ctx.fillRect(rx, ry, rw, rh); ctx.strokeRect(rx, ry, rw, rh);
          }
        } else if (d.kind === "snow") {
          // Cluster of 3 inked snow-capped evergreens + wooden timber barricade
          for (const [ox, oy, sc] of [[-26, 8, 0.82], [24, 10, 0.86], [0, -2, 1.08]]) {
            ctx.save();
            ctx.translate(ox, oy);
            ctx.scale(sc, sc);
            ctx.fillStyle = "rgba(23,21,18,0.18)";
            ctx.beginPath(); ctx.ellipse(5, 13, 30, 13, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "#394a3f";
            ctx.beginPath(); ctx.moveTo(0, -38); ctx.lineTo(27, 12); ctx.lineTo(-27, 12); ctx.closePath();
            ctx.fill(); ctx.stroke();
            ctx.fillStyle = "#f7fafc";
            ctx.beginPath(); ctx.moveTo(0, -38); ctx.lineTo(15, -13); ctx.lineTo(4, -18); ctx.lineTo(-4, -12); ctx.lineTo(-15, -14); ctx.closePath();
            ctx.fill(); ctx.stroke();
            ctx.restore();
          }
        } else {
          // Harbor corrugated iron warehouse (dark noir steel + lit warm golden windows!)
          ctx.fillStyle = "rgba(10,14,22,0.38)";
          ctx.fillRect(-38, -16, 84, 50);
          ctx.fillStyle = "#48535e";
          ctx.fillRect(-44, -26, 84, 48);
          ctx.strokeRect(-44, -26, 84, 48);
          ctx.fillStyle = "#333d47";
          ctx.fillRect(-44, -26, 84, 14);
          ctx.strokeRect(-44, -26, 84, 14);
          ctx.lineWidth = 1.6;
          for (let rx = -32; rx <= 28; rx += 12) {
            ctx.beginPath(); ctx.moveTo(rx, -12); ctx.lineTo(rx, 22); ctx.stroke();
          }
          // Glowing warm amber harbor warehouse skylights/windows
          ctx.fillStyle = "#ffd370";
          ctx.fillRect(-32, -4, 14, 9); ctx.strokeRect(-32, -4, 14, 9);
          ctx.fillRect(10, -4, 14, 9); ctx.strokeRect(10, -4, 14, 9);
          ctx.fillStyle = "#8f6d3d";
          ctx.lineWidth = 2.2;
          ctx.fillRect(44, 0, 18, 18); ctx.strokeRect(44, 0, 18, 18);
        }
        ctx.restore();
      }
    }

    _drawSectors(ctx, engine, view) {
      for (const sec of engine.sectors) {
        if (!this._inView(sec.x, sec.y, sec.radius + 40, view)) continue;
        const ownerColor = sec.owner === "neutral" ? "#6b6456" : engine.getTeamColor(sec.owner);

        ctx.save();
        ctx.beginPath();
        ctx.arc(sec.x, sec.y, sec.radius, 0, Math.PI * 2);
        ctx.fillStyle = sec.owner === "neutral" ? "rgba(23,21,18,0.04)" : ownerColor + "18";
        ctx.fill();
        ctx.lineWidth = sec.isCenter ? 3.5 : 2.5;
        ctx.strokeStyle = ownerColor;
        ctx.stroke();

        const genPad = sec.pads.find(p => p.isGen);
        if (genPad) {
          for (const p of sec.pads) {
            if (p === genPad) continue;
            ctx.beginPath();
            ctx.moveTo(genPad.x, genPad.y);
            ctx.lineTo(p.x, p.y);
            ctx.lineWidth = sec.powered ? 4 : 2.5;
            ctx.strokeStyle = sec.powered ? "#e8a71a" : "rgba(23,21,18,0.28)";
            ctx.stroke();
          }
        }

        if (sec.captureProgress > 0.01) {
          ctx.beginPath();
          ctx.arc(sec.x, sec.y, 44, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * sec.captureProgress);
          ctx.lineWidth = 7;
          ctx.strokeStyle = sec.captureTeam ? engine.getTeamColor(sec.captureTeam) : "#888";
          ctx.stroke();
        }

        ctx.beginPath();
        ctx.arc(sec.x, sec.y, 16, 0, Math.PI * 2);
        ctx.fillStyle = "#f2e8cf";
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = INK;
        ctx.stroke();

        const wave = Math.sin(engine.time * 6 + sec.x) * 4;
        ctx.beginPath();
        ctx.moveTo(sec.x, sec.y);
        ctx.lineTo(sec.x, sec.y - 48);
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = INK;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(sec.x, sec.y - 47);
        ctx.quadraticCurveTo(sec.x + 16, sec.y - 52 + wave, sec.x + 34, sec.y - 42 + wave);
        ctx.lineTo(sec.x + 28, sec.y - 34 + wave);
        ctx.lineTo(sec.x + 34, sec.y - 26 + wave);
        ctx.quadraticCurveTo(sec.x + 16, sec.y - 30 + wave, sec.x, sec.y - 28);
        ctx.closePath();
        ctx.fillStyle = ownerColor;
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.stroke();

        // Tactical Mode: iconic physical landmark props on Special Sectors (Rotating Radar Dish / Fuel Tanks)!
        if (engine.isTactical && engine.isTactical() && sec.perk) {
          ctx.save();
          if (sec.perk === "radio") {
            ctx.translate(sec.x - 42, sec.y - 10);
            ctx.strokeStyle = INK; ctx.lineWidth = 2;
            ctx.fillStyle = "#5c646d";
            ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.rotate(engine.time * 2.1);
            // Sweeping green UAV radar wedge
            ctx.fillStyle = sec.owner === "neutral" ? "rgba(100,116,139,0.18)" : "rgba(34,197,94,0.22)";
            ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 44, -0.35, 0.35); ctx.closePath(); ctx.fill();
            // Parabolic dish arc
            ctx.strokeStyle = "#f2e8cf"; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(4, 0, 9, -1.1, 1.1); ctx.stroke();
          } else if (sec.perk === "fuel") {
            ctx.translate(sec.x - 46, sec.y - 8);
            ctx.strokeStyle = INK; ctx.lineWidth = 2;
            ctx.fillStyle = "#b45309";
            ctx.fillRect(-10, -10, 11, 20); ctx.strokeRect(-10, -10, 11, 20);
            ctx.fillRect(3, -10, 11, 20); ctx.strokeRect(3, -10, 11, 20);
            ctx.fillStyle = "#ffd86b";
            ctx.fillRect(-9, -2, 9, 4); ctx.fillRect(4, -2, 9, 4);
          }
          ctx.restore();
        }

        const isNight = !!engine.mapDef.isNight;
        ctx.font = "bold 12px 'Courier New', monospace";
        ctx.textAlign = "center";
        if (isNight) {
          ctx.lineWidth = 3.2;
          ctx.strokeStyle = "#0e131b";
          ctx.strokeText(sec.name.toUpperCase(), sec.x, sec.y + 34);
          ctx.fillStyle = "#f4e9cc";
          ctx.fillText(sec.name.toUpperCase(), sec.x, sec.y + 34);
        } else {
          ctx.fillStyle = INK;
          ctx.fillText(sec.name.toUpperCase(), sec.x, sec.y + 34);
        }
        if (engine.isTactical && engine.isTactical() && sec.perk && ns.SECTOR_PERKS && ns.SECTOR_PERKS[sec.perk]) {
          const pk = ns.SECTOR_PERKS[sec.perk];
          const lbl = `${pk.icon} ${pk.short}`;
          if (isNight) {
            ctx.strokeText(lbl, sec.x, sec.y + 49);
            ctx.fillStyle = "#ffd86b";
          } else {
            ctx.fillStyle = sec.perk === "fuel" ? "#b45309" : (sec.perk === "radio" ? "#1d4ed8" : "#92400e");
          }
          ctx.fillText(lbl, sec.x, sec.y + 49);
        } else if (sec.isCenter) {
          if (isNight) {
            ctx.strokeText("★ BONO EXTRA ★", sec.x, sec.y + 49);
            ctx.fillStyle = "#ffd86b";
          } else {
            ctx.fillStyle = "#b45309";
          }
          ctx.fillText("★ BONO EXTRA ★", sec.x, sec.y + 49);
        }
        ctx.restore();
      }
    }

    _drawPadsAndStructures(ctx, engine, nearestPad, view) {
      for (const pad of engine.pads) {
        if (!this._inView(pad.x, pad.y, 75, view)) continue;
        const isHighlight = nearestPad && nearestPad.id === pad.id;
        const ownerColor = pad.sector.owner === "neutral" ? "#777" : engine.getTeamColor(pad.sector.owner);

        ctx.save();
        ctx.translate(pad.x, pad.y);

        const pulse = isHighlight ? 1 + Math.sin(engine.time * 10) * 0.08 : 1;
        if (isHighlight) ctx.scale(pulse, pulse);

        // Ground shadow
        ctx.fillStyle = "rgba(23,21,18,0.22)";
        ctx.beginPath();
        ctx.ellipse(2, 5, pad.radius + 2, pad.radius * 0.85, 0, 0, Math.PI * 2);
        ctx.fill();

        // Concept-Art riveted heavy iron circular baseplate
        ctx.beginPath();
        ctx.arc(0, 0, pad.radius, 0, Math.PI * 2);
        ctx.fillStyle = pad.isGen ? "#b8a98a" : "#98a0a8";
        ctx.fill();
        ctx.lineWidth = isHighlight ? 4.2 : 3;
        ctx.strokeStyle = isHighlight ? "#ffd24c" : INK;
        ctx.stroke();

        // Outer metal rivets (6 bolts)
        ctx.fillStyle = "#5b6268";
        for (let i = 0; i < 6; i++) {
          const a = (Math.PI * 2 * i) / 6;
          ctx.beginPath();
          ctx.arc(Math.cos(a) * (pad.radius - 4.5), Math.sin(a) * (pad.radius - 4.5), 2.1, 0, Math.PI * 2);
          ctx.fill();
        }

        // Inner glowing energy ring (LEGO / Concept-Art holo-pad style!)
        ctx.beginPath();
        ctx.arc(0, 0, pad.radius - 9, 0, Math.PI * 2);
        ctx.fillStyle = pad.structure
          ? "#cfc1a0"
          : pad.isGen
            ? "rgba(255, 210, 76, 0.35)"
            : (pad.sector.owner === "neutral" ? "#d6cab0" : ownerColor + "30");
        ctx.fill();
        ctx.strokeStyle = isHighlight ? "#ffd24c" : (pad.isGen ? "#e8a71a" : ownerColor);
        ctx.lineWidth = 2.6;
        ctx.stroke();

        if (!pad.structure) {
          // Comic radial energy rays when player can build on this pad!
          if (isHighlight) {
            ctx.strokeStyle = "#ffd24c";
            ctx.lineWidth = 2.4;
            for (let i = 0; i < 8; i++) {
              const a = (Math.PI * 2 * i) / 8 + engine.time * 1.4;
              ctx.beginPath();
              ctx.moveTo(Math.cos(a) * (pad.radius + 3), Math.sin(a) * (pad.radius + 3));
              ctx.lineTo(Math.cos(a) * (pad.radius + 11), Math.sin(a) * (pad.radius + 11));
              ctx.stroke();
            }
          }
          ctx.font = "bold 18px sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = pad.isGen ? "#b45309" : INK;
          ctx.fillText(pad.isGen ? "⚡" : "+", 0, 1);
        } else {
          try {
            this._drawStructure(ctx, pad.structure, engine);
          } catch (_) {}
        }

        ctx.restore();
      }
    }

    _drawStructure(ctx, st, engine) {
      const teamCol = engine.getTeamColor(st.team);
      const bounce = st.built && st.powered ? 1 + Math.sin(st.animPhase) * 0.032 : 1;

      ctx.save();
      ctx.scale(bounce, 2 - bounce);
      if (!st.built) ctx.globalAlpha = 0.65;

      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      const fillMain = st.hitFlash > 0.2 ? "#fff8d6" : "#c7baa0";

      if (st.type === "generator") {
        // Concept-Art Riveted Iron Tesla Dynamo with Dual Glowing Coils & Exhaust Pipe!
        const glow = st.powered && st.built;
        ctx.fillStyle = "rgba(23,21,18,0.22)";
        ctx.fillRect(-20, -10, 46, 30);
        // Side exhaust chimney
        ctx.fillStyle = "#5a554c";
        ctx.fillRect(-24, -22, 8, 22); ctx.strokeRect(-24, -22, 8, 22);
        if (glow) {
          const puff = (engine.time * 1.8) % 1;
          ctx.fillStyle = `rgba(245,238,220,${(1 - puff) * 0.7})`;
          ctx.beginPath(); ctx.arc(-20 - puff * 6, -26 - puff * 18, 4 + puff * 6, 0, Math.PI * 2); ctx.fill();
        }
        // Main heavy iron dynamo hull
        ctx.fillStyle = st.hitFlash > 0.2 ? "#fff8d6" : "#8b877c";
        ctx.fillRect(-18, -14, 40, 30); ctx.strokeRect(-18, -14, 40, 30);
        // Meter panel + team stripe
        ctx.fillStyle = "#f2e8cf";
        ctx.fillRect(-6, -9, 16, 8); ctx.strokeRect(-6, -9, 16, 8);
        ctx.fillStyle = teamCol;
        ctx.fillRect(-16, 7, 36, 6); ctx.strokeRect(-16, 7, 36, 6);
        // Dual Golden Tesla Coils on top!
        for (const cx of [-8, 12]) {
          ctx.fillStyle = glow ? "#ffd24c" : "#7c7465";
          ctx.fillRect(cx - 4, -26, 8, 13); ctx.strokeRect(cx - 4, -26, 8, 13);
          ctx.beginPath(); ctx.arc(cx, -27, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        if (glow) {
          ctx.strokeStyle = "#fff6b0";
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(-8, -27);
          ctx.lineTo(2, -33 + Math.sin(engine.time * 32) * 5);
          ctx.lineTo(12, -27);
          ctx.stroke();
        }
      } else if (st.type === "barracks") {
        // Concept-Art 3/4 Peaked Army Canvas Tent + Front Sandbag Wall!
        ctx.fillStyle = "rgba(23,21,18,0.22)";
        ctx.beginPath(); ctx.ellipse(2, 14, 28, 10, 0, 0, Math.PI * 2); ctx.fill();
        // Tent body
        ctx.fillStyle = st.hitFlash > 0.2 ? "#fff8d6" : "#d9cca8";
        ctx.beginPath();
        ctx.moveTo(-25, 13); ctx.lineTo(-20, -13); ctx.lineTo(0, -25); ctx.lineTo(20, -13); ctx.lineTo(25, 13);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
        // Canvas side fold shading
        ctx.fillStyle = "#bfb18c";
        ctx.beginPath(); ctx.moveTo(0, -25); ctx.lineTo(20, -13); ctx.lineTo(25, 13); ctx.lineTo(5, 13); ctx.closePath(); ctx.fill(); ctx.stroke();
        // Dark tent doorway
        ctx.fillStyle = INK;
        ctx.beginPath(); ctx.moveTo(-8, 13); ctx.lineTo(-2, -5); ctx.lineTo(7, 13); ctx.closePath(); ctx.fill();
        // Team stripe + roof pennant
        ctx.fillStyle = teamCol;
        ctx.fillRect(-16, -15, 32, 5); ctx.strokeRect(-16, -15, 32, 5);
        // Front sandbag row!
        ctx.fillStyle = "#b8a074";
        for (const sx of [-16, -5, 6, 16]) {
          ctx.beginPath(); ctx.ellipse(sx, 16, 6.5, 3.8, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
      } else if (st.type === "turret") {
        // Concept-Art Riveted Rounded Steel Dome Pillbox Turret + Sandbags!
        ctx.fillStyle = "#b8a074";
        for (const sx of [-15, 0, 15]) {
          ctx.beginPath(); ctx.ellipse(sx, 19, 8, 4.2, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        ctx.fillStyle = st.hitFlash > 0.2 ? "#fff8d6" : "#9c978b";
        ctx.beginPath(); ctx.arc(0, 0, 20, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        // Inner dome bevel
        ctx.fillStyle = "#bbb4a4";
        ctx.beginPath(); ctx.arc(-2, -3, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.save();
        ctx.rotate(st.turretAngle);
        const kick = (st.recoil || 0) * 5;
        ctx.fillStyle = "#48443d";
        if (st.level >= 2) {
          ctx.fillRect(6 - kick, -8, 24, 5.5); ctx.strokeRect(6 - kick, -8, 24, 5.5);
          ctx.fillRect(6 - kick, 2.5, 24, 5.5); ctx.strokeRect(6 - kick, 2.5, 24, 5.5);
        } else {
          ctx.fillRect(6 - kick, -4.5, 22, 9); ctx.strokeRect(6 - kick, -4.5, 22, 9);
        }
        ctx.fillStyle = teamCol;
        ctx.beginPath(); ctx.arc(0, 0, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.restore();
      } else if (st.type === "factory") {
        // Corrugated Iron Tank Hangar with Ribbed Roof & Garage Bay
        ctx.fillStyle = "rgba(23,21,18,0.22)";
        ctx.fillRect(-22, -16, 52, 42);
        ctx.fillStyle = st.hitFlash > 0.2 ? "#fff8d6" : "#9d988c";
        ctx.fillRect(-25, -21, 50, 40); ctx.strokeRect(-25, -21, 50, 40);
        // Corrugated roof ribs
        ctx.lineWidth = 1.6;
        for (let rx = -17; rx <= 17; rx += 8.5) {
          ctx.beginPath(); ctx.moveTo(rx, -21); ctx.lineTo(rx, -5); ctx.stroke();
        }
        ctx.lineWidth = 2.4;
        // Dark tank bay entrance
        ctx.fillStyle = "#2b2722";
        ctx.fillRect(-16, -4, 32, 21); ctx.strokeRect(-16, -4, 32, 21);
        // Team gear badge
        ctx.fillStyle = teamCol;
        ctx.beginPath(); ctx.arc(0, -13, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      } else if (st.type === "bunker") {
        // Tactical Trench Cover aura ring (visual cue for -35% incoming damage!)
        if (st.built && engine.isTactical && engine.isTactical()) {
          ctx.save();
          ctx.strokeStyle = st.team === "enemy" ? "rgba(220, 38, 38, 0.28)" : "rgba(37, 99, 235, 0.28)";
          ctx.lineWidth = 2;
          ctx.setLineDash([7, 7]);
          ctx.beginPath(); ctx.arc(0, 0, 215, 0, Math.PI * 2); ctx.stroke();
          ctx.restore();
        }
        // Concept-Art Concrete Sloped WWII Pillbox Fortress + Sweeping Spotlight Cone!
        if (st.powered && st.built) {
          ctx.save();
          ctx.rotate(st.turretAngle);
          const beamLen = st.level >= 2 ? 225 : 155;
          const beamHalf = st.level >= 2 ? 0.28 : 0.18;
          ctx.fillStyle = st.team === "enemy" ? "rgba(220, 38, 38, 0.22)" : "rgba(37, 99, 235, 0.20)";
          ctx.beginPath(); ctx.moveTo(10, 0); ctx.arc(0, 0, beamLen, -beamHalf, beamHalf); ctx.closePath(); ctx.fill();
          ctx.strokeStyle = st.team === "enemy" ? "rgba(220, 38, 38, 0.55)" : "rgba(37, 99, 235, 0.55)";
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
        }
        // Sloped concrete base
        ctx.fillStyle = fillMain;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (Math.PI / 4) * i + Math.PI / 8;
          if (i === 0) ctx.moveTo(Math.cos(a) * 25, Math.sin(a) * 25);
          else ctx.lineTo(Math.cos(a) * 25, Math.sin(a) * 25);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // Top concrete cap bevel
        ctx.fillStyle = "#ddd2b8";
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (Math.PI / 4) * i + Math.PI / 8;
          if (i === 0) ctx.moveTo(Math.cos(a) * 16, Math.sin(a) * 16 - 3);
          else ctx.lineTo(Math.cos(a) * 16, Math.sin(a) * 16 - 3);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // Dark embrasure slit + team emblem
        ctx.fillStyle = INK;
        ctx.fillRect(-13, 3, 26, 6);
        ctx.fillStyle = teamCol;
        ctx.beginPath(); ctx.arc(0, -3, 6.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      } else if (st.type === "artillery") {
        // Sandbagged Heavy Howitzer Pit
        ctx.fillStyle = "#b8a074";
        for (let i = 0; i < 7; i++) {
          const a = (Math.PI * 2 * i) / 7;
          ctx.beginPath(); ctx.ellipse(Math.cos(a) * 22, Math.sin(a) * 22, 7.5, 4.5, a + Math.PI / 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        ctx.fillStyle = "#7d7566";
        ctx.beginPath(); ctx.arc(0, 0, 17, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.save();
        ctx.rotate(st.turretAngle);
        const kick = (st.recoil || 0) * 7;
        ctx.fillStyle = "#3c372f";
        ctx.fillRect(-4 - kick, -6, 36, 12); ctx.strokeRect(-4 - kick, -6, 36, 12);
        // Muzzle brake
        ctx.fillStyle = "#26231e";
        ctx.fillRect(28 - kick, -8, 6, 16); ctx.strokeRect(28 - kick, -8, 6, 16);
        ctx.fillStyle = teamCol;
        ctx.fillRect(-10, -11, 16, 22); ctx.strokeRect(-10, -11, 16, 22);
        ctx.restore();
      } else if (st.type === "medbay") {
        // Field Hospital & Tank Repair Bay Tent (Cures troops & repairs tanks!)
        if (st.built && st.powered) {
          const mdef = ns.STRUCTURES.medbay;
          const mRad = st.level >= 3 ? mdef.lv3Range : st.level === 2 ? mdef.lv2Range : mdef.range;
          const pulse = 0.08 + Math.sin(engine.time * 4) * 0.03;
          ctx.fillStyle = `rgba(34, 197, 94, ${pulse})`;
          ctx.beginPath(); ctx.arc(0, 0, mRad, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = "rgba(22, 163, 74, 0.45)";
          ctx.lineWidth = 2;
          ctx.setLineDash([6, 6]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.fillStyle = "rgba(23,21,18,0.22)";
        ctx.fillRect(-22, -14, 48, 34);
        // Clean white-cream medical canvas tent
        ctx.fillStyle = st.hitFlash > 0.2 ? "#fff8d6" : "#f5f1e6";
        ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
        ctx.fillRect(-23, -18, 46, 34); ctx.strokeRect(-23, -18, 46, 34);
        // Peaked roof ridge & team stripe
        ctx.fillStyle = teamCol;
        ctx.fillRect(-23, -18, 46, 7); ctx.strokeRect(-23, -18, 46, 7);
        // Bold Red Cross Emblem in center
        ctx.fillStyle = "#dc2626";
        ctx.fillRect(-9, -3, 18, 6);
        ctx.fillRect(-3, -9, 6, 18);
        ctx.strokeStyle = INK; ctx.lineWidth = 1.4;
        ctx.strokeRect(-9, -3, 18, 6);
      } else if (st.type === "sniper") {
        // WWII Wooden Sniper Watchtower + Sandbag Crow's Nest + Scope Glint Warning Telegraph!
        if (st.built && st.powered && st.aiming) {
          const sdef = ns.STRUCTURES.sniper;
          const sRad = st.level >= 3 ? sdef.lv3Range : st.level === 2 ? sdef.lv2Range : sdef.range;
          ctx.save();
          ctx.rotate(st.turretAngle);
          ctx.strokeStyle = "rgba(220, 38, 38, 0.55)";
          ctx.lineWidth = 1.6;
          ctx.setLineDash([7, 5]);
          ctx.beginPath(); ctx.moveTo(22, 0); ctx.lineTo(sRad, 0); ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
        ctx.fillStyle = "rgba(23,21,18,0.24)";
        ctx.fillRect(-18, -14, 42, 36);
        // Wooden watchtower frame & cross braces
        ctx.fillStyle = st.hitFlash > 0.2 ? "#fff8d6" : "#a37b4b";
        ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
        ctx.fillRect(-19, -19, 38, 38); ctx.strokeRect(-19, -19, 38, 38);
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(-19, -19); ctx.lineTo(19, 19); ctx.moveTo(19, -19); ctx.lineTo(-19, 19); ctx.stroke();
        // Elevated sandbagged crow's nest platform
        ctx.fillStyle = "#c9b385"; ctx.lineWidth = 2.2;
        ctx.fillRect(-14, -14, 28, 28); ctx.strokeRect(-14, -14, 28, 28);
        // Rotating long sniper rifle + white telescopic glint when locking on!
        ctx.save();
        ctx.rotate(st.turretAngle);
        const kick = (st.recoil || 0) * 6;
        ctx.fillStyle = "#2b2824";
        ctx.fillRect(4 - kick, -2.5, 32, 5); ctx.strokeRect(4 - kick, -2.5, 32, 5);
        ctx.fillStyle = teamCol;
        ctx.beginPath(); ctx.arc(0, 0, 9.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        if (st.aiming) {
          ctx.fillStyle = "#ffffff";
          ctx.beginPath(); ctx.arc(16, -4, 4.5 + Math.sin(engine.time * 36) * 1.5, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      } else if (st.type === "propaganda") {
        // 1943 Vintage Megaphone Loudspeaker Tower + Pulsing Morale Waves & Notes!
        if (st.built && st.powered) {
          const pdef = ns.STRUCTURES.propaganda;
          const pRad = st.level >= 3 ? pdef.lv3Range : st.level === 2 ? pdef.lv2Range : pdef.range;
          const wave = ((engine.time * 85) % pRad);
          ctx.save();
          ctx.strokeStyle = `rgba(245, 158, 11, ${Math.max(0.06, 0.34 * (1 - wave / pRad))})`;
          ctx.lineWidth = 2.4;
          ctx.beginPath(); ctx.arc(0, 0, wave, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = "rgba(245, 158, 11, 0.28)";
          ctx.lineWidth = 1.6;
          ctx.setLineDash([6, 6]);
          ctx.beginPath(); ctx.arc(0, 0, pRad, 0, Math.PI * 2); ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
        ctx.fillStyle = "rgba(23,21,18,0.22)";
        ctx.beginPath(); ctx.ellipse(2, 12, 20, 10, 0, 0, Math.PI * 2); ctx.fill();
        // Octagonal concrete speaker pedestal
        ctx.fillStyle = st.hitFlash > 0.2 ? "#fff8d6" : "#b8b09c";
        ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.arc(0, 0, 17, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        // 3 Flared Vintage Megaphones radiating outward!
        for (let m = 0; m < 3; m++) {
          const ma = (Math.PI * 2 * m) / 3 + engine.time * 0.45;
          ctx.save();
          ctx.rotate(ma);
          ctx.fillStyle = m === 0 ? "#ffd24c" : "#e5dec9";
          ctx.beginPath();
          ctx.moveTo(4, -3); ctx.lineTo(22, -9); ctx.lineTo(22, 9); ctx.lineTo(4, 3); ctx.closePath();
          ctx.fill(); ctx.stroke();
          ctx.restore();
        }
        ctx.fillStyle = teamCol;
        ctx.beginPath(); ctx.arc(0, 0, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        if (st.built && st.powered) {
          ctx.fillStyle = "#ffd24c"; ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
          ctx.font = "bold 13px sans-serif"; ctx.textAlign = "center";
          const ny = -20 - ((engine.time * 18) % 14);
          const nx = Math.sin(engine.time * 4) * 8;
          ctx.strokeText(st.level >= 2 ? "♫" : "♪", nx, ny);
          ctx.fillText(st.level >= 2 ? "♫" : "♪", nx, ny);
        }
      }

      ctx.restore();

      if (st.level >= 2) {
        const stars = st.level >= 3 ? "★★★" : "★★";
        ctx.font = "bold 12px sans-serif";
        ctx.textAlign = "center";
        ctx.fillStyle = st.level >= 3 ? "#fff29c" : "#ffd24c";
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
        ctx.strokeText(stars, 0, -24);
        ctx.fillText(stars, 0, -24);
      }
      if (st.built && !st.powered) {
        ctx.font = "bold 11px 'Courier New', monospace";
        ctx.textAlign = "center";
        ctx.fillStyle = "#dc2626";
        ctx.fillText("SIN ENERGÍA", 0, 34);
      }
      if (!st.built) {
        this._drawSmallBar(ctx, 0, -30, 42, 1 - st.buildTimer / st.buildTotal, "#ffd24c");
      } else if (st.hp < st.maxHp) {
        this._drawSmallBar(ctx, 0, -30, 42, st.hp / st.maxHp, teamCol);
      }
    }

    _drawBarrels(ctx, engine, view) {
      if (!engine.barrels || engine.barrels.length === 0) return;
      for (const b of engine.barrels) {
        if (!b.alive || !this._inView(b.x, b.y, 40, view)) continue;
        ctx.save();
        ctx.translate(b.x, b.y);
        // Ground shadow
        ctx.fillStyle = "rgba(23,21,18,0.28)";
        ctx.beginPath(); ctx.ellipse(2, 5, 14, 9, 0, 0, Math.PI * 2); ctx.fill();
        // Red inked cartoon TNT barrel
        ctx.fillStyle = "#dc2626";
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        // Yellow hazard band & top lid
        ctx.fillStyle = "#ffd86b";
        ctx.beginPath(); ctx.arc(0, 0, 8.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = INK;
        ctx.font = "bold 9px 'Courier New', monospace";
        ctx.textAlign = "center";
        ctx.fillText("TNT", 0, 3);
        // Sputtering spark if damaged!
        if (b.hp < b.maxHp) {
          ctx.fillStyle = (Math.floor(engine.time * 18) % 2 === 0) ? "#fff59d" : "#ff6b1a";
          ctx.beginPath(); ctx.arc(8, -10, 4.5, 0, Math.PI * 2); ctx.fill();
          this._drawSmallBar(ctx, 0, -21, 28, b.hp / b.maxHp, "#ff9f1c");
        }
        ctx.restore();
      }
    }

    _drawConvoys(ctx, engine, view) {
      if (!engine.convoys || engine.convoys.length === 0) return;
      for (const cv of engine.convoys) {
        if (!cv.alive || !this._inView(cv.x, cv.y, 70, view)) continue;
        ctx.save();
        ctx.translate(cv.x, cv.y);
        ctx.rotate(cv.angle);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.6;
        // Shadow
        ctx.fillStyle = "rgba(23,21,18,0.28)";
        ctx.fillRect(-30, -16, 62, 36);
        // Wheels
        ctx.fillStyle = "#2b2824";
        for (const [wx, wy] of [[-18, -20], [14, -20], [-18, 13], [14, 13]]) {
          ctx.fillRect(wx, wy, 12, 7); ctx.strokeRect(wx, wy, 12, 7);
        }
        // Armored cargo flatbed
        ctx.fillStyle = cv.hitFlash > 0.2 ? "#fff8d6" : "#8b7a5a";
        ctx.fillRect(-28, -16, 40, 32); ctx.strokeRect(-28, -16, 40, 32);
        // Golden supply crates inside truck bed
        ctx.fillStyle = "#f5b82e";
        ctx.fillRect(-23, -11, 14, 10); ctx.strokeRect(-23, -11, 14, 10);
        ctx.fillRect(-23, 1, 14, 10); ctx.strokeRect(-23, 1, 14, 10);
        ctx.fillRect(-6, -10, 14, 20); ctx.strokeRect(-6, -10, 14, 20);
        // Armored cab
        ctx.fillStyle = "#6e7b62";
        ctx.fillRect(12, -14, 18, 28); ctx.strokeRect(12, -14, 18, 28);
        // Windshield & glowing warm headlights
        ctx.fillStyle = "#d9ecf5";
        ctx.fillRect(19, -10, 6, 20); ctx.strokeRect(19, -10, 6, 20);
        ctx.fillStyle = "#fff3a6";
        ctx.beginPath(); ctx.arc(30, -9, 3.5, 0, Math.PI * 2); ctx.arc(30, 9, 3.5, 0, Math.PI * 2); ctx.fill();
        ctx.restore();

        // Floating Convoy tag & HP bar (unrotated)
        ctx.save();
        ctx.translate(cv.x, cv.y);
        this._drawSmallBar(ctx, 0, -34, 52, cv.hp / cv.maxHp, "#ffd24c");
        ctx.font = "bold 10px 'Courier New', monospace";
        ctx.textAlign = "center";
        ctx.lineWidth = 3;
        ctx.strokeStyle = INK;
        ctx.strokeText("🚚 CONVOY", 0, -40);
        ctx.fillStyle = "#ffd86b";
        ctx.fillText("🚚 CONVOY", 0, -40);
        ctx.restore();
      }
    }

    _drawHQsAndShields(ctx, engine, view) {
      for (const sn of engine.shieldNodes) {
        if (!sn.alive) continue;
        const hq = engine.hqs[sn.team];
        if (!this._inView(sn.x, sn.y, 180, view) && !this._inView(hq.x, hq.y, 180, view)) continue;
        const light = engine.getTeamLightColor(sn.team);

        if (!engine.blitzTriggered) {
          ctx.beginPath();
          ctx.moveTo(sn.x, sn.y);
          ctx.lineTo(hq.x, hq.y);
          ctx.strokeStyle = light;
          ctx.lineWidth = 3.5;
          ctx.stroke();
        }

        ctx.save();
        ctx.translate(sn.x, sn.y);
        ctx.beginPath();
        ctx.arc(0, 0, sn.radius, 0, Math.PI * 2);
        ctx.fillStyle = sn.hitFlash > 0.2 ? "#fff" : "#cfc2a3";
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = INK;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, 0, 12 + Math.sin(engine.time * 8) * 2, 0, Math.PI * 2);
        ctx.fillStyle = light;
        ctx.fill();
        ctx.stroke();

        ctx.font = "bold 10px 'Courier New', monospace";
        ctx.textAlign = "center";
        ctx.fillStyle = INK;
        ctx.fillText("ESCUDO", 0, 38);
        if (sn.hp < sn.maxHp) this._drawSmallBar(ctx, 0, -34, 46, sn.hp / sn.maxHp, light);
        ctx.restore();
      }

      for (const team of ["ally", "enemy"]) {
        const hq = engine.hqs[team];
        if (!this._inView(hq.x, hq.y, 120, view)) continue;
        const col = engine.getTeamColor(team);
        const light = engine.getTeamLightColor(team);
        const shielded = engine.hasActiveShield(team);

        ctx.save();
        ctx.translate(hq.x, hq.y);

        ctx.fillStyle = "rgba(23,21,18,0.22)";
        ctx.beginPath();
        ctx.ellipse(8, 12, 68, 56, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = hq.hitFlash > 0.2 ? "#fff6d1" : "#cfc09d";
        ctx.strokeStyle = INK;
        ctx.lineWidth = 4;
        ctx.fillRect(-54, -48, 108, 96);
        ctx.strokeRect(-54, -48, 108, 96);

        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(0, 0, 27, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#f2e8cf";
        ctx.font = "bold 18px Impact, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("HQ", 0, 1);

        if (shielded) {
          ctx.beginPath();
          ctx.arc(0, 0, hq.radius + 14, 0, Math.PI * 2);
          ctx.fillStyle = light + "24";
          ctx.fill();
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = light;
          ctx.stroke();
        }

        this._drawSmallBar(ctx, 0, -66, 98, hq.hp / hq.maxHp, col);
        ctx.font = "bold 12px 'Courier New', monospace";
        ctx.fillStyle = INK;
        ctx.fillText(team === "ally" ? "HQ EQUIPO AZUL" : "HQ EQUIPO ROJO", 0, 64);
        ctx.restore();
      }
    }

    _drawCrates(ctx, engine, view) {
      ctx.fillStyle = "#c9a86a";
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      for (const cr of engine.crates) {
        if (!cr.alive || !this._inView(cr.x, cr.y, 24, view)) continue;
        ctx.fillRect(cr.x - 14, cr.y - 14, 28, 28);
        ctx.strokeRect(cr.x - 14, cr.y - 14, 28, 28);
      }
    }

    _drawCoins(ctx, engine, view) {
      for (const c of engine.coins) {
        if (!this._inView(c.x, c.y, 18, view)) continue;
        ctx.save();
        ctx.translate(c.x, c.y);
        // Warm golden halo like the floating concept-art brass gears!
        ctx.fillStyle = "rgba(255, 210, 76, 0.30)";
        ctx.beginPath(); ctx.arc(0, 0, 12.5, 0, Math.PI * 2); ctx.fill();
        ctx.rotate(c.spin * 0.45);
        ctx.fillStyle = "#ffd24c";
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        for (let i = 0; i < 12; i++) {
          const a = (Math.PI * 2 * i) / 12;
          const r = i % 2 === 0 ? 9.5 : 6.8;
          if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#f2e8cf";
        ctx.beginPath(); ctx.arc(0, 0, 3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.restore();
      }
    }

    _drawMortarTelegraphs(ctx, engine, view) {
      for (const m of engine.mortarStrikes) {
        if (!this._inView(m.x, m.y, m.radius + 10, view)) continue;
        const maxD = Math.max(0.05, m.maxDelay || 1);
        const prog = Math.max(0.02, Math.min(1, 1 - m.delay / maxD));
        const rOuter = Math.max(4, m.radius || 40);
        const rInner = Math.max(2, rOuter * prog);
        ctx.save();
        ctx.translate(m.x, m.y);
        ctx.beginPath();
        ctx.arc(0, 0, rOuter, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(220, 38, 38, 0.16)";
        ctx.fill();
        ctx.strokeStyle = "#dc2626";
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, rInner, 0, Math.PI * 2);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }
    }

    _drawUnits(ctx, engine, view) {
      const visible = [];
      for (const u of engine.units) {
        if (u.alive && this._inView(u.x, u.y, 70, view)) visible.push(u);
      }
      visible.sort((a, b) => a.y - b.y);
      for (const u of visible) {
        if (u.kind === "tank") this._drawTank(ctx, u, engine);
        else this._drawCartoonSoldier(ctx, u, engine);
      }
    }

    _drawCartoonSoldier(ctx, u, engine) {
      const isCmd = u.kind === "commander";
      const isMe = isCmd && u.playerId === engine.localPlayerId;
      const heroId = isCmd ? u.heroId : null;
      const teamCol = engine.getTeamColor(u.team);
      const scale = heroId === "colossus" ? 1.66 : heroId ? 1.48 : isCmd ? 1.38 : u.role === "elite" ? 1.08 : 0.94;
      const frame = Math.floor(u.animTime * 2) / 2;
      const bob = Math.abs(Math.sin(frame)) * 3.5;
      const step = Math.sin(frame) * 5;

      ctx.save();
      ctx.translate(u.x, u.y);

      if (u.chuteTimer > 0) {
        const alt = u.chuteTimer * 95;
        ctx.fillStyle = "rgba(23,21,18,0.22)";
        ctx.beginPath(); ctx.ellipse(0, 0, 14, 7, 0, 0, Math.PI * 2); ctx.fill();
        ctx.translate(0, -alt);
        ctx.strokeStyle = INK; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-16, -24); ctx.lineTo(0, -4); ctx.lineTo(16, -24); ctx.stroke();
        ctx.fillStyle = "#f2e8cf";
        ctx.beginPath(); ctx.arc(0, -24, 18, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
      }

      ctx.fillStyle = "rgba(23,21,18,0.24)";
      ctx.beginPath();
      ctx.ellipse(0, 10 * scale, 12 * scale, 5.5 * scale, 0, 0, Math.PI * 2);
      ctx.fill();

      if (u.buffTimer > 0) {
        ctx.beginPath(); ctx.arc(0, 0, 22 * scale, 0, Math.PI * 2);
        ctx.strokeStyle = "#fbbf24"; ctx.lineWidth = 3; ctx.stroke();
      }

      // Medic Healing Aura (Doc Pip Commander OR Field Medic Squad Soldier!)
      const isMedicUnit = u.role === "medic" || (isCmd && !heroId && u.faction && u.faction.stats.healAura > 0);
      if (isMedicUnit) {
        const rad = isCmd ? u.faction.stats.healAura : 120;
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(34, 197, 94, 0.06)";
        ctx.fill();
        ctx.strokeStyle = "rgba(22, 163, 74, 0.32)";
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }

      if (isCmd) {
        if (heroId && ns.HEROES && ns.HEROES[heroId]) {
          // Iconic Battlefront-style glowing Hero aura ring!
          ctx.beginPath(); ctx.arc(0, 4, 29, 0, Math.PI * 2);
          ctx.fillStyle = ns.HEROES[heroId].color + "26";
          ctx.fill();
          ctx.strokeStyle = ns.HEROES[heroId].color;
          ctx.lineWidth = 4;
          ctx.stroke();
        } else {
          ctx.beginPath(); ctx.arc(0, 4, 24, 0, Math.PI * 2);
          ctx.strokeStyle = isMe ? "#ffd24c" : teamCol;
          ctx.lineWidth = isMe ? 4 : 2.8;
          ctx.stroke();
        }
      }

      ctx.save();
      ctx.scale(scale, scale);
      ctx.translate(0, -bob);

      // Pyro fuel backpack tank OR Colossus steam boiler chimney!
      if (heroId === "pyro") {
        ctx.fillStyle = "#dc2626";
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.fillRect(-13, -7, 7, 15); ctx.strokeRect(-13, -7, 7, 15);
        ctx.fillStyle = "#ffd24c";
        ctx.fillRect(-12, -3, 5, 4);
      } else if (heroId === "colossus") {
        ctx.fillStyle = "#57534e";
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.fillRect(-11, -24, 5, 13); ctx.strokeRect(-11, -24, 5, 13);
      }

      // Rubber-hose legs & chunky 1930s black boots!
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-4, 5); ctx.lineTo(-5 + step * 0.7, 10);
      ctx.moveTo(4, 5); ctx.lineTo(5 - step * 0.7, 10);
      ctx.stroke();
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.ellipse(-5 + step * 0.7, 10.5, 4.8, 3, 0, 0, Math.PI * 2);
      ctx.ellipse(5 - step * 0.7, 10.5, 4.8, 3, 0, 0, Math.PI * 2);
      ctx.fill();

      // Uniform torso + belt (or Armored Boiler Suit for Colossus / Stealth Cloak for Ghost!)
      ctx.fillStyle = u.hitFlash > 0.2 ? "#fff"
        : heroId === "colossus" ? "#78716c"
        : heroId === "ghost" ? "#27333e"
        : heroId === "pyro" ? "#a16207"
        : (isCmd ? "#cfc19b" : teamCol);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.ellipse(0, 1, heroId === "colossus" ? 12 : 9.2, heroId === "colossus" ? 11.5 : 9.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = heroId === "colossus" ? teamCol : "#4b3c2a";
      ctx.fillRect(-8, 3, 16, 3.2);

      // Cream 1930s cartoon head + Pie-Cut Eyes (or Gas Mask / Iron Visor for Heroes!)
      ctx.fillStyle = heroId === "colossus" ? "#9ca3af" : "#faf2dd";
      ctx.beginPath(); ctx.arc(0, -10.5, 8.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      const lookX = Math.cos(u.angle) * 2.5;
      const lookY = Math.sin(u.angle) * 1.4;
      if (heroId === "colossus") {
        // Glowing boiler-knight eye slit!
        ctx.fillStyle = INK;
        ctx.fillRect(-6 + lookX * 0.6, -12.5 + lookY * 0.6, 12, 4.5);
        ctx.fillStyle = "#ffd24c";
        ctx.fillRect(-4 + lookX * 0.6, -11.5 + lookY * 0.6, 8, 2.3);
      } else if (heroId === "pyro") {
        // Brass goggles + gas mask snout
        ctx.fillStyle = "#fbbf24";
        ctx.beginPath(); ctx.arc(-2.8 + lookX, -11 + lookY, 2.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.arc(2.8 + lookX, -11 + lookY, 2.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#3f3f46";
        ctx.beginPath(); ctx.arc(lookX, -6.5 + lookY, 3.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      } else {
        ctx.fillStyle = INK;
        for (const ex of [-2.8, 2.8]) {
          ctx.beginPath();
          ctx.ellipse(ex + lookX, -11 + lookY, 2.1, 3.2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#faf2dd";
          ctx.beginPath();
          ctx.moveTo(ex + lookX, -11 + lookY);
          ctx.lineTo(ex + lookX + 2.2, -13 + lookY);
          ctx.lineTo(ex + lookX + 2.2, -10.6 + lookY);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = INK;
        }
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(lookX, -7.2 + lookY, 3.4, 0.05 * Math.PI, 0.95 * Math.PI);
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // Faction WWII Helmet (or Sniper Hood!)
      ctx.fillStyle = heroId === "ghost" ? "#1f2937" : heroId === "colossus" ? "#57534e" : teamCol;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      const hStyle = (u.faction && u.faction.helmetStyle) || "m1";
      if (heroId === "ghost") {
        ctx.moveTo(-10, -12); ctx.lineTo(0, -23); ctx.lineTo(10, -12);
      } else if (hStyle === "brodie") {
        ctx.arc(0, -14.5, 9.2, Math.PI, 0); ctx.lineTo(13.5, -13.5); ctx.lineTo(-13.5, -13.5);
      } else if (hStyle === "stahlhelm") {
        ctx.arc(0, -13.5, 9.6, Math.PI, 0); ctx.lineTo(11.5, -10.5); ctx.lineTo(-11.5, -10.5);
      } else {
        ctx.arc(0, -13.5, 9.6, Math.PI, 0);
      }
      ctx.closePath(); ctx.fill(); ctx.stroke();

      // White armband + crisp Red Cross on Medics!
      if (isMedicUnit) {
        ctx.fillStyle = "#ffffff";
        ctx.beginPath(); ctx.arc(0, -16.5, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#dc2626";
        ctx.fillRect(-1.2, -19.5, 2.4, 6);
        ctx.fillRect(-3, -17.7, 6, 2.4);
      }

      // Distinct WWII Weapon + Hero Super-Weapons!
      ctx.save();
      ctx.rotate(u.angle);
      const kick = (u.recoil || 0) * 4.5;
      ctx.fillStyle = "#2b2824";
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      const fid = u.faction && u.faction.id;
      let muzzleX = 19;
      if (heroId === "pyro") {
        // Brass-tipped heavy WWII Flamethrower nozzle!
        ctx.fillRect(0 - kick, -3.5, 22, 7); ctx.strokeRect(0 - kick, -3.5, 22, 7);
        ctx.fillStyle = "#f97316";
        ctx.fillRect(19 - kick, -5, 5, 10); ctx.strokeRect(19 - kick, -5, 5, 10);
        muzzleX = 25;
      } else if (heroId === "ghost") {
        // Extra-long scoped sniper rifle!
        ctx.fillRect(0 - kick, -2, 29, 4); ctx.strokeRect(0 - kick, -2, 29, 4);
        ctx.fillStyle = "#38bdf8";
        ctx.fillRect(7 - kick, -5.5, 10, 3); ctx.strokeRect(7 - kick, -5.5, 10, 3);
        muzzleX = 30;
      } else if (heroId === "colossus") {
        // Twin rotary heavy minigun!
        ctx.fillRect(2 - kick, -6, 23, 4.5); ctx.strokeRect(2 - kick, -6, 23, 4.5);
        ctx.fillRect(2 - kick, 1.5, 23, 4.5); ctx.strokeRect(2 - kick, 1.5, 23, 4.5);
        ctx.fillStyle = "#d97706";
        ctx.fillRect(15 - kick, -7, 4, 14); ctx.strokeRect(15 - kick, -7, 4, 14);
        muzzleX = 26;
      } else if (u.role === "bazooka") {
        ctx.fillRect(-6 - kick, -3.5, 26, 6.5); ctx.strokeRect(-6 - kick, -3.5, 26, 6.5);
        muzzleX = 21;
      } else if (isCmd && fid === "iron") {
        ctx.fillRect(0 - kick, -4, 19, 8); ctx.strokeRect(0 - kick, -4, 19, 8);
        ctx.fillStyle = "#6e6556";
        ctx.fillRect(5 - kick, -5, 6, 10); ctx.strokeRect(5 - kick, -5, 6, 10);
        muzzleX = 20;
      } else if (isCmd && (fid === "star" || fid === "winter")) {
        ctx.fillRect(1 - kick, -2.5, 19, 5); ctx.strokeRect(1 - kick, -2.5, 19, 5);
        ctx.fillStyle = "#4b463d";
        ctx.beginPath(); ctx.arc(10 - kick, 4.5, 4.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        muzzleX = 21;
      } else {
        ctx.fillRect(2 - kick, -2.5, isCmd ? 18 : 14, 5); ctx.strokeRect(2 - kick, -2.5, isCmd ? 18 : 14, 5);
        muzzleX = isCmd ? 20 : 16;
      }
      // White cartoon glove gripping gun
      ctx.fillStyle = "#ffffff";
      ctx.beginPath(); ctx.arc(7 - kick, 1.5, 3.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      // Spiky 3-point comic muzzle flash!
      if ((u.recoil || 0) > 0.42) {
        ctx.fillStyle = "#ffae19";
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(muzzleX - kick, -4);
        ctx.lineTo(muzzleX + 13 - kick, -7);
        ctx.lineTo(muzzleX + 8 - kick, -1);
        ctx.lineTo(muzzleX + 17 - kick, 0);
        ctx.lineTo(muzzleX + 8 - kick, 2);
        ctx.lineTo(muzzleX + 12 - kick, 7);
        ctx.lineTo(muzzleX - kick, 4);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
      }
      ctx.restore();

      ctx.restore();

      if (u.rallyTimer > 0) {
        ctx.font = "bold 13px Impact, sans-serif";
        ctx.textAlign = "center";
        ctx.fillStyle = "#ffd24c";
        ctx.fillText("!", 0, -28 * scale);
      }

      if (isCmd) {
        this._drawSmallBar(ctx, 0, -30 * scale, heroId ? 54 : 42, u.hp / u.maxHp, heroId && ns.HEROES[heroId] ? ns.HEROES[heroId].color : teamCol);
        ctx.font = "bold 12px 'Courier New', monospace";
        ctx.textAlign = "center";
        const heroTag = heroId && ns.HEROES[heroId] ? `${ns.HEROES[heroId].icon} ` : "";
        const label = isMe ? `★ ${heroTag}${u.name}` : `${heroTag}${u.name}`;
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = INK;
        ctx.strokeText(label, 0, -35 * scale);
        ctx.fillStyle = heroId ? "#ffdf6b" : (isMe ? "#ffd24c" : "#fff7e0");
        ctx.fillText(label, 0, -35 * scale);
      } else if (u.hp < u.maxHp) {
        this._drawSmallBar(ctx, 0, -28 * scale, 24, u.hp / u.maxHp, teamCol);
      }

      ctx.restore();
    }

    _drawTank(ctx, u, engine) {
      const teamCol = engine.getTeamColor(u.team);
      const bounce = 1 + Math.sin(u.animTime * 2.5) * 0.04;
      ctx.save();
      ctx.translate(u.x, u.y);

      if (u.healAura > 0) {
        ctx.beginPath(); ctx.arc(0, 0, u.healAura, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(34, 197, 94, 0.08)"; ctx.fill();
        ctx.strokeStyle = "rgba(21, 128, 61, 0.35)"; ctx.lineWidth = 2; ctx.stroke();
      }

      ctx.fillStyle = "rgba(23,21,18,0.28)";
      ctx.beginPath(); ctx.ellipse(4, 6, u.radius + 5, u.radius * 0.72, 0, 0, Math.PI * 2); ctx.fill();

      ctx.save();
      ctx.rotate(u.angle);
      ctx.scale(bounce, 2 - bounce);
      const r = u.radius;
      ctx.strokeStyle = INK; ctx.lineWidth = 3;
      // Heavy inked treads with road-wheel lugs
      ctx.fillStyle = "#2b2824";
      ctx.fillRect(-r, -r * 0.88, r * 2, r * 0.40); ctx.strokeRect(-r, -r * 0.88, r * 2, r * 0.40);
      ctx.fillRect(-r, r * 0.48, r * 2, r * 0.40); ctx.strokeRect(-r, r * 0.48, r * 2, r * 0.40);
      ctx.fillStyle = "#7a7365";
      for (let tx = -r * 0.7; tx <= r * 0.7; tx += r * 0.45) {
        ctx.fillRect(tx - 2, -r * 0.82, 4, r * 0.28);
        ctx.fillRect(tx - 2, r * 0.54, 4, r * 0.28);
      }
      // Sloped riveted armor hull
      ctx.fillStyle = u.hitFlash > 0.2 ? "#fff8d6" : "#aba38e";
      ctx.fillRect(-r * 0.90, -r * 0.58, r * 1.80, r * 1.16); ctx.strokeRect(-r * 0.90, -r * 0.58, r * 1.80, r * 1.16);
      // Iconic Concept-Art Cheeky Cartoon Toothy Grin on Front Hull!
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(r * 0.55, 0, 7.5, -Math.PI * 0.44, Math.PI * 0.44);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = 1.7;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(r * 0.62, -3.5); ctx.lineTo(r * 0.84, -3.5);
      ctx.moveTo(r * 0.62, 0);    ctx.lineTo(r * 0.86, 0);
      ctx.moveTo(r * 0.62, 3.5);  ctx.lineTo(r * 0.84, 3.5);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.rotate(u.turretAngle);
      const kick = (u.recoil || 0) * 6;
      ctx.strokeStyle = INK; ctx.lineWidth = 2.8;
      if (u.tankType === "katyusha") {
        ctx.fillStyle = "#4b453b"; ctx.fillRect(-10 - kick, -12, 24, 24); ctx.strokeRect(-10 - kick, -12, 24, 24);
        ctx.fillStyle = teamCol;
        ctx.fillRect(-4 - kick, -9, 16, 4); ctx.fillRect(-4 - kick, -2, 16, 4); ctx.fillRect(-4 - kick, 5, 16, 4);
      } else {
        ctx.fillStyle = "#4b453b"; ctx.fillRect(4 - kick, -4.5, u.radius + 11, 9); ctx.strokeRect(4 - kick, -4.5, u.radius + 11, 9);
        ctx.fillStyle = "#2b2824"; ctx.fillRect(u.radius + 11 - kick, -6, 5, 12); ctx.strokeRect(u.radius + 11 - kick, -6, 5, 12);
        ctx.fillStyle = teamCol; ctx.beginPath(); ctx.arc(0, 0, u.radius * 0.54, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        // Commander cupola hatch
        ctx.fillStyle = "#dfd4b8"; ctx.beginPath(); ctx.arc(-4, -3, 4.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      ctx.restore();

      this._drawSmallBar(ctx, 0, -u.radius - 14, 46, u.hp / u.maxHp, teamCol);
      ctx.restore();
    }

    _drawSupplyDrops(ctx, engine, view) {
      for (const d of engine.supplyDrops) {
        if (!this._inView(d.x, d.y, 80, view)) continue;
        ctx.save();
        ctx.translate(d.x, d.y);
        ctx.beginPath(); ctx.arc(0, 0, 26 + Math.sin(d.pulse) * 4, 0, Math.PI * 2);
        ctx.strokeStyle = "#ffd24c"; ctx.lineWidth = 3; ctx.stroke();
        ctx.translate(0, -d.altitude);
        if (!d.landed) {
          ctx.strokeStyle = INK; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(-22, -32); ctx.lineTo(0, -6); ctx.lineTo(22, -32); ctx.stroke();
          ctx.fillStyle = "#ffd24c";
          ctx.beginPath(); ctx.arc(0, -32, 24, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.fillStyle = "#ffd24c"; ctx.strokeStyle = INK; ctx.lineWidth = 3;
        ctx.fillRect(-16, -16, 32, 32); ctx.strokeRect(-16, -16, 32, 32);
        ctx.fillStyle = INK; ctx.font = "bold 16px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText("⚙", 0, 1);
        ctx.restore();
      }
    }

    _drawProjectiles(ctx, engine, view) {
      for (const p of engine.projectiles) {
        if (!this._inView(p.x, p.y, 24, view)) continue;
        // Comic tapered tracer streak behind each shot!
        const spd = Math.hypot(p.vx || 0, p.vy || 0);
        if (spd > 60) {
          const tail = Math.min(20, spd * 0.025);
          ctx.strokeStyle = "rgba(255, 226, 128, 0.72)";
          ctx.lineWidth = Math.max(2, p.radius * 0.85);
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - (p.vx / spd) * tail, p.y - (p.vy / spd) * tail);
          ctx.stroke();
        }
        ctx.fillStyle = p.color;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    _drawSmokeZones(ctx, engine, view) {
      for (const z of engine.smokeZones) {
        if (!this._inView(z.x, z.y, z.radius, view)) continue;
        ctx.save();
        ctx.translate(z.x, z.y);
        ctx.globalAlpha = Math.min(0.34, z.timer * 0.16);
        ctx.fillStyle = "#d6e5d5"; ctx.strokeStyle = "#334136"; ctx.lineWidth = 2;
        for (let i = 0; i < 5; i++) {
          const a = (Math.PI * 2 * i) / 5 + engine.time * 0.35;
          ctx.beginPath(); ctx.arc(Math.cos(a) * (z.radius * 0.42), Math.sin(a) * (z.radius * 0.42), z.radius * 0.56, 0, Math.PI * 2);
          ctx.fill(); ctx.stroke();
        }
        ctx.restore();
      }
    }

    _drawParticles(ctx, engine, view) {
      for (const p of engine.particles) {
        if (p.r <= 0.5 || !this._inView(p.x, p.y, 65, view)) continue;
        const alpha = Math.max(0, Math.min(1, p.life / Math.max(0.05, p.maxLife)));
        ctx.globalAlpha = alpha;
        if (p.kind === "puff") {
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fillStyle = p.color; ctx.fill();
          ctx.strokeStyle = INK; ctx.lineWidth = 2.1; ctx.stroke();
        } else if (p.kind === "ring") {
          // Concept-Art Spiky Golden Comic Blast Star inside explosion rings!
          if (alpha > 0.45 && p.color === "#ff9f1c") {
            ctx.fillStyle = "#ffd24c";
            ctx.strokeStyle = INK;
            ctx.lineWidth = 2;
            ctx.beginPath();
            const spikes = 10;
            for (let i = 0; i < spikes * 2; i++) {
              const a = (Math.PI * i) / spikes;
              const rr = i % 2 === 0 ? p.r * 0.92 : p.r * 0.45;
              const sx = p.x + Math.cos(a) * rr;
              const sy = p.y + Math.sin(a) * rr;
              if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
            }
            ctx.closePath(); ctx.fill(); ctx.stroke();
          }
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.strokeStyle = p.color; ctx.lineWidth = 3.5; ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    }

    _drawPopTexts(ctx, engine, view) {
      ctx.font = "bold 17px Impact, 'Arial Black', sans-serif";
      ctx.textAlign = "center";
      ctx.lineWidth = 4;
      ctx.strokeStyle = INK;
      for (const t of engine.popTexts) {
        if (!this._inView(t.x, t.y, 80, view)) continue;
        ctx.globalAlpha = Math.min(1, t.life / (t.maxLife * 0.4));
        ctx.strokeText(t.text, t.x, t.y);
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, t.x, t.y);
      }
      ctx.globalAlpha = 1;
    }

    _drawCrosshairHint(ctx, engine, worldMouse) {
      const lc = engine.getLocalCommander();
      if (!worldMouse || !lc || !lc.alive) return;
      ctx.save();
      ctx.translate(worldMouse.x, worldMouse.y);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.moveTo(-15, 0); ctx.lineTo(-6, 0);
      ctx.moveTo(6, 0); ctx.lineTo(15, 0);
      ctx.moveTo(0, -15); ctx.lineTo(0, -6);
      ctx.moveTo(0, 6); ctx.lineTo(0, 15);
      ctx.stroke();
      ctx.restore();
    }

    _drawPings(ctx, engine, view) {
      if (!Array.isArray(engine.pings) || engine.pings.length === 0) return;
      for (const pg of engine.pings) {
        if (!this._inView(pg.x, pg.y, 120, view)) continue;
        const pulse = (engine.time * 2.2) % 1;
        const col = pg.kind === "medic" ? "#16a34a" : pg.kind === "defend" ? "#2563eb" : "#dc2626";
        const icon = pg.kind === "medic" ? "🏥" : pg.kind === "defend" ? "🛡" : "⚔️";
        ctx.save();
        ctx.translate(pg.x, pg.y);
        ctx.globalAlpha = Math.min(1, pg.life * 0.5);
        ctx.strokeStyle = col;
        ctx.lineWidth = 3.5;
        ctx.beginPath(); ctx.arc(0, 0, 18 + pulse * 52, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = "#f2e8cf";
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(0, -28, 15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.font = "15px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(icon, 0, -27);
        ctx.restore();
      }
    }

    _drawBombers(ctx, engine, view) {
      if (!Array.isArray(engine.bombers) || engine.bombers.length === 0) return;
      for (const b of engine.bombers) {
        if (!this._inView(b.x, b.y, 140, view)) continue;
        const teamCol = engine.getTeamColor(b.team);
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.angle);

        // High-altitude shadow on ground below
        ctx.fillStyle = "rgba(23,21,18,0.22)";
        ctx.beginPath();
        ctx.ellipse(18, 42, 48, 18, 0, 0, Math.PI * 2);
        ctx.fill();

        // Twin-engine vintage WWII Cartoon Bomber silhouette!
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
        // Wings
        ctx.fillStyle = "#cfc3a4";
        ctx.beginPath();
        ctx.moveTo(10, -56); ctx.lineTo(24, -12); ctx.lineTo(24, 12); ctx.lineTo(10, 56);
        ctx.lineTo(-10, 52); ctx.lineTo(-16, 12); ctx.lineTo(-16, -12); ctx.lineTo(-10, -52);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
        // Fuselage
        ctx.fillStyle = "#dfd5ba";
        ctx.beginPath();
        ctx.ellipse(0, 0, 42, 11, 0, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
        // Tail fin + faction wing roundels
        ctx.fillStyle = teamCol;
        ctx.fillRect(-44, -20, 12, 40); ctx.strokeRect(-44, -20, 12, 40);
        ctx.beginPath(); ctx.arc(4, -32, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.arc(4, 32, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        // Cockpit glass
        ctx.fillStyle = "#93c5fd";
        ctx.beginPath(); ctx.ellipse(22, 0, 9, 5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

        ctx.restore();
      }
    }

    _drawSmallBar(ctx, x, y, w, ratio, color) {
      // Sleek, uncluttered 4px health bar so battlefield stays readable!
      const clamped = Math.max(0, Math.min(1, ratio));
      ctx.fillStyle = "rgba(23, 21, 18, 0.72)";
      ctx.fillRect(x - w / 2, y, w, 4.5);
      ctx.fillStyle = color;
      ctx.fillRect(x - w / 2 + 0.8, y + 0.8, (w - 1.6) * clamped, 2.9);
    }

    _drawMinimap(engine) {
      if (!this.miniCanvas || !this.miniCtx) return;
      const ctx = this.miniCtx;
      const mw = this.miniCanvas.width;
      const mh = this.miniCanvas.height;
      const sx = mw / engine.worldW;
      const sy = mh / engine.worldH;

      ctx.fillStyle = engine.mapDef.paperTint;
      ctx.fillRect(0, 0, mw, mh);

      for (const sec of engine.sectors) {
        ctx.beginPath();
        ctx.arc(sec.x * sx, sec.y * sy, sec.isCenter ? 6.5 : 4.8, 0, Math.PI * 2);
        ctx.fillStyle = sec.owner === "neutral" ? "#9c927d" : engine.getTeamColor(sec.owner);
        ctx.fill();
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.3;
        ctx.stroke();
      }

      for (const team of ["ally", "enemy"]) {
        const hq = engine.hqs[team];
        ctx.fillStyle = engine.getTeamColor(team);
        ctx.fillRect(hq.x * sx - 5, hq.y * sy - 5, 10, 10);
        ctx.strokeStyle = INK;
        ctx.strokeRect(hq.x * sx - 5, hq.y * sy - 5, 10, 10);
      }

      const localTeam = engine.getLocalTeam ? engine.getLocalTeam() : "ally";
      const hasUav = engine.teamHasPerk && engine.teamHasPerk(localTeam, "radio");
      if (hasUav) {
        // Live 1943 UAV Green Radar Sweep on Minimap!
        ctx.save();
        const rAng = engine.time * 1.8;
        ctx.translate(mw / 2, mh / 2);
        ctx.fillStyle = "rgba(34, 197, 94, 0.16)";
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, Math.max(mw, mh), rAng - 0.35, rAng); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = "rgba(34, 197, 94, 0.72)"; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(rAng) * mw, Math.sin(rAng) * mh); ctx.stroke();
        ctx.restore();
      }

      for (const u of engine.units) {
        if (!u.alive) continue;
        const isMe = u.kind === "commander" && u.playerId === engine.localPlayerId;
        ctx.fillStyle = isMe ? "#ffd24c" : engine.getTeamColor(u.team);
        const r = isMe ? 4 : u.kind === "commander" ? 3 : u.kind === "tank" ? 2.4 : 1.5;
        ctx.beginPath();
        ctx.arc(u.x * sx, u.y * sy, r, 0, Math.PI * 2);
        ctx.fill();
        // UAV highlights enemy Heroes with a pulsing radar ring!
        if (hasUav && u.team !== localTeam && u.heroId) {
          ctx.strokeStyle = "#fde047";
          ctx.lineWidth = 1.8;
          ctx.beginPath(); ctx.arc(u.x * sx, u.y * sy, 5 + ((engine.time * 10) % 5), 0, Math.PI * 2); ctx.stroke();
        }
      }

      if (hasUav) {
        // UAV reveals enemy Artillery & Sniper Towers with crisp radar dots!
        for (const p of engine.pads) {
          const st = p.structure;
          if (st && st.built && st.team !== localTeam && (st.type === "artillery" || st.type === "sniper")) {
            ctx.strokeStyle = "#f97316";
            ctx.lineWidth = 1.5;
            ctx.strokeRect(p.x * sx - 3.5, p.y * sy - 3.5, 7, 7);
          }
        }
      }

      if (Array.isArray(engine.convoys)) {
        for (const cv of engine.convoys) {
          if (!cv.alive) continue;
          ctx.fillStyle = "#4ade80";
          ctx.fillRect(cv.x * sx - 4, cv.y * sy - 4, 8, 8);
          ctx.strokeStyle = INK; ctx.strokeRect(cv.x * sx - 4, cv.y * sy - 4, 8, 8);
        }
      }

      for (const d of engine.supplyDrops) {
        ctx.fillStyle = "#ffd24c";
        ctx.fillRect(d.x * sx - 3, d.y * sy - 3, 6, 6);
      }
      if (Array.isArray(engine.pings)) {
        for (const pg of engine.pings) {
          ctx.strokeStyle = "#ffd24c";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(pg.x * sx, pg.y * sy, 5 + ((engine.time * 12) % 6), 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      const viewW = (this.width / this.zoom) * sx;
      const viewH = (this.height / this.zoom) * sy;
      ctx.strokeStyle = "rgba(23,21,18,0.65)";
      ctx.lineWidth = 1.2;
      ctx.strokeRect(engine.camera.x * sx - viewW / 2, engine.camera.y * sy - viewH / 2, viewW, viewH);
    }
  }

  ns.InkRenderer = InkRenderer;
})(window.InkIron);
