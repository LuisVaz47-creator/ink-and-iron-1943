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

      // Tileable paper newsprint pattern
      const tile = document.createElement("canvas");
      tile.width = 160;
      tile.height = 160;
      const tg = tile.getContext("2d");
      tg.fillStyle = engine.mapDef.paperTint;
      tg.fillRect(0, 0, 160, 160);
      tg.strokeStyle = "rgba(23, 21, 18, 0.065)";
      tg.lineWidth = 1;
      for (let i = 0; i < 32; i++) {
        const x = (i * 47) % 160;
        const y = (i * 83) % 160;
        tg.beginPath();
        tg.moveTo(x, y);
        tg.lineTo(x + 9, y + 4);
        tg.stroke();
      }
      tg.fillStyle = "rgba(23, 21, 18, 0.065)";
      for (let i = 0; i < 56; i++) {
        tg.fillRect((i * 29) % 160, (i * 53) % 160, 2, 2);
      }
      tg.strokeStyle = "rgba(23, 21, 18, 0.05)";
      tg.strokeRect(4, 4, 72, 34);
      tg.strokeRect(82, 4, 72, 34);
      tg.strokeRect(40, 44, 76, 34);
      tg.strokeRect(10, 86, 68, 34);
      tg.strokeRect(86, 86, 68, 34);

      const pat = g.createPattern(tile, "repeat");
      g.fillStyle = pat;
      g.fillRect(0, 0, W, H);

      // DISTINCT BIOME LANDMARKS (Pre-baked once -> 0 FPS overhead!)
      this._bakeBiomeTerrain(g, engine, W, H);

      // Bake roads once
      g.save();
      g.strokeStyle = engine.mapDef.roadTint;
      g.lineCap = "round";
      g.lineJoin = "round";
      g.lineWidth = W > 3000 ? 124 : 104;
      this._traceRoadPaths(g, W, H);
      g.stroke();

      g.strokeStyle = "rgba(23, 21, 18, 0.24)";
      g.lineWidth = W > 3000 ? 130 : 110;
      g.setLineDash([18, 12]);
      this._traceRoadPaths(g, W, H);
      g.stroke();
      g.setLineDash([]);

      g.strokeStyle = "rgba(23, 21, 18, 0.14)";
      g.lineWidth = 3;
      g.setLineDash([14, 16]);
      this._traceRoadPaths(g, W, H);
      g.stroke();
      g.restore();

      // Biome overlay features drawn OVER roads (bridges, rail ties, craters, plazas)
      this._bakeBiomeOverlays(g, engine, W, H);

      // Comic panel border
      g.strokeStyle = INK;
      g.lineWidth = 10;
      g.strokeRect(8, 8, W - 16, H - 16);

      // Bake static scenery buildings / pines / harbor cranes
      this._drawDecor(g, engine);

      this.mapCache = off;
    }

    _bakeBiomeTerrain(g, engine, W, H) {
      const kind = engine.mapDef.decorType;
      g.save();
      if (kind === "grandriver") {
        // Meandering ink-blue WWII river cutting North->South with central Island!
        g.fillStyle = "#9fb7c4";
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
        // Water ripple ink lines
        g.strokeStyle = "rgba(23,21,18,0.22)";
        g.lineWidth = 2;
        for (let y = 70; y < H; y += 95) {
          g.beginPath();
          g.moveTo(W * 0.5 - 75, y);
          g.quadraticCurveTo(W * 0.5, y + 12, W * 0.5 + 75, y);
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
        // Deep noir harbor ocean strips along North & South piers
        g.fillStyle = "#485966";
        g.fillRect(0, 0, W, 168);
        g.fillRect(0, H - 168, W, 168);
        // Wooden dock pier edge planks
        g.fillStyle = "#96856c";
        g.strokeStyle = INK;
        g.lineWidth = 3.5;
        g.fillRect(0, 152, W, 24); g.strokeRect(0, 152, W, 24);
        g.fillRect(0, H - 176, W, 24); g.strokeRect(0, H - 176, W, 24);
        // Docked vintage ink cargo ships along top & bottom harbor water!
        const ships = [[460, 78], [1560, 78], [760, H - 78], [1860, H - 78]];
        for (const [sx, sy] of ships) {
          g.fillStyle = "#6c757d";
          g.beginPath();
          g.moveTo(sx - 135, sy - 34);
          g.lineTo(sx + 105, sy - 34);
          g.lineTo(sx + 150, sy);
          g.lineTo(sx + 105, sy + 34);
          g.lineTo(sx - 135, sy + 34);
          g.closePath();
          g.fill(); g.stroke();
          g.fillStyle = "#b0a695";
          g.fillRect(sx - 85, sy - 20, 62, 40); g.strokeRect(sx - 85, sy - 20, 62, 40);
          g.fillStyle = "#2b2824";
          g.beginPath(); g.arc(sx - 55, sy, 11, 0, Math.PI * 2); g.fill();
        }
      }
      g.restore();
    }

    _bakeBiomeOverlays(g, engine, W, H) {
      const kind = engine.mapDef.decorType;
      g.save();
      // Shell craters across battlefields for authentic WWII grime
      const craters = [[W * 0.34, H * 0.42], [W * 0.66, H * 0.58], [W * 0.43, H * 0.72], [W * 0.57, H * 0.28]];
      for (const [cx, cy] of craters) {
        g.fillStyle = "rgba(23,21,18,0.16)";
        g.beginPath(); g.ellipse(cx, cy, 34, 24, 0.2, 0, Math.PI * 2); g.fill();
        g.strokeStyle = "rgba(23,21,18,0.35)"; g.lineWidth = 2; g.stroke();
      }

      if (kind === "grandriver") {
        // 3 Arched Stone Bridges with heavy side parapets over the river
        const bridgeYs = [360, 1020, 1680];
        for (const by of bridgeYs) {
          g.fillStyle = "#b8ab8c";
          g.strokeStyle = INK;
          g.lineWidth = 3.5;
          g.fillRect(W * 0.5 - 165, by - 72, 330, 14); g.strokeRect(W * 0.5 - 165, by - 72, 330, 14);
          g.fillRect(W * 0.5 - 165, by + 58, 330, 14); g.strokeRect(W * 0.5 - 165, by + 58, 330, 14);
        }
      } else if (kind === "town") {
        // Vintage Clocktower compass mosaic in the central town square!
        g.strokeStyle = "rgba(23,21,18,0.28)";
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
          g.strokeStyle = "rgba(23,21,18,0.45)";
          g.lineWidth = 3;
          g.beginPath(); g.moveTo(160, ry - 9); g.lineTo(W - 160, ry - 9); g.stroke();
          g.beginPath(); g.moveTo(160, ry + 9); g.lineTo(W - 160, ry + 9); g.stroke();
          g.lineWidth = 4;
          for (let rx = 180; rx < W - 180; rx += 26) {
            g.beginPath(); g.moveTo(rx, ry - 14); g.lineTo(rx, ry + 14); g.stroke();
          }
        }
        // Subtle noir searchlight beams baked on wet dock floor
        g.fillStyle = "rgba(255, 240, 185, 0.10)";
        g.beginPath(); g.moveTo(870, 660); g.lineTo(1060, 420); g.lineTo(1140, 520); g.closePath(); g.fill();
        g.beginPath(); g.moveTo(1530, 660); g.lineTo(1340, 900); g.lineTo(1260, 800); g.closePath(); g.fill();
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
        this._drawHQsAndShields(ctx, engine, view);
        this._drawCoins(ctx, engine, view);
        this._drawMortarTelegraphs(ctx, engine, view);
        this._drawUnits(ctx, engine, view);
        this._drawSupplyDrops(ctx, engine, view);
        this._drawProjectiles(ctx, engine, view);
        this._drawSmokeZones(ctx, engine, view);
        this._drawBombers(ctx, engine, view);
        this._drawParticles(ctx, engine, view);
        this._drawPopTexts(ctx, engine, view);
        if (showCrosshair) this._drawCrosshairHint(ctx, engine, worldMouse);
      } finally {
        ctx.restore();
        ctx.globalAlpha = 1;
      }

      if (this.frameCount % 5 === 0) {
        this._drawMinimap(engine);
      }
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
          ctx.fillStyle = "rgba(23,21,18,0.16)";
          ctx.fillRect(-34, -18, 76, 52);
          ctx.fillStyle = "#c9ba98";
          ctx.fillRect(-40, -26, 76, 52);
          ctx.strokeRect(-40, -26, 76, 52);
          ctx.fillStyle = "#9c8d6f";
          ctx.fillRect(-34, -20, 64, 18);
          ctx.strokeRect(-34, -20, 64, 18);
          ctx.fillStyle = INK;
          ctx.fillRect(-26, 5, 11, 13);
          ctx.fillRect(-4, 5, 11, 13);
          ctx.fillRect(18, 5, 10, 13);
        } else if (d.kind === "snow") {
          // Cluster of 2 snowy ink evergreens!
          for (const [ox, oy, sc] of [[0, 0, 1], [-22, 12, 0.78]]) {
            ctx.save();
            ctx.translate(ox, oy);
            ctx.scale(sc, sc);
            ctx.fillStyle = "rgba(23,21,18,0.15)";
            ctx.beginPath(); ctx.ellipse(5, 10, 30, 14, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "#3f4f44";
            ctx.beginPath(); ctx.moveTo(0, -34); ctx.lineTo(26, 10); ctx.lineTo(-26, 10); ctx.closePath();
            ctx.fill(); ctx.stroke();
            ctx.fillStyle = "#f7fafc";
            ctx.beginPath(); ctx.moveTo(0, -34); ctx.lineTo(13, -12); ctx.lineTo(0, -16); ctx.lineTo(-13, -12); ctx.closePath();
            ctx.fill(); ctx.stroke();
            ctx.restore();
          }
        } else {
          // Harbor gantry crane & shipping container
          ctx.fillStyle = "rgba(23,21,18,0.18)";
          ctx.fillRect(-32, -16, 70, 40);
          ctx.fillStyle = "#8a949c";
          ctx.fillRect(-38, -22, 70, 40);
          ctx.strokeRect(-38, -22, 70, 40);
          for (let rx = -26; rx <= 22; rx += 12) {
            ctx.beginPath(); ctx.moveTo(rx, -22); ctx.lineTo(rx, 18); ctx.stroke();
          }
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

        ctx.font = "bold 12px 'Courier New', monospace";
        ctx.textAlign = "center";
        ctx.fillStyle = INK;
        ctx.fillText(sec.name.toUpperCase(), sec.x, sec.y + 34);
        if (sec.isCenter) {
          ctx.fillStyle = "#b45309";
          ctx.fillText("★ BONO EXTRA ★", sec.x, sec.y + 49);
        }
        ctx.restore();
      }
    }

    _drawPadsAndStructures(ctx, engine, nearestPad, view) {
      for (const pad of engine.pads) {
        if (!this._inView(pad.x, pad.y, 70, view)) continue;
        const isHighlight = nearestPad && nearestPad.id === pad.id;
        const ownerColor = pad.sector.owner === "neutral" ? "#777" : engine.getTeamColor(pad.sector.owner);

        ctx.save();
        ctx.translate(pad.x, pad.y);

        const pulse = isHighlight ? 1 + Math.sin(engine.time * 10) * 0.08 : 1;
        if (isHighlight) ctx.scale(pulse, pulse);

        ctx.beginPath();
        ctx.arc(0, 0, pad.radius, 0, Math.PI * 2);
        ctx.fillStyle = pad.isGen ? "#e7d29c" : "#d9ccb0";
        ctx.fill();
        ctx.lineWidth = isHighlight ? 4.5 : 3;
        ctx.strokeStyle = isHighlight ? "#ffd24c" : INK;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, 0, pad.radius - 7, 0, Math.PI * 2);
        ctx.strokeStyle = ownerColor;
        ctx.lineWidth = 2.5;
        ctx.stroke();

        if (!pad.structure) {
          ctx.font = "bold 18px sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = pad.isGen ? "#b45309" : INK;
          ctx.fillText(pad.isGen ? "⚡" : "+", 0, 1);
        } else {
          this._drawStructure(ctx, pad.structure, engine);
        }

        ctx.restore();
      }
    }

    _drawStructure(ctx, st, engine) {
      const teamCol = engine.getTeamColor(st.team);
      const bounce = st.built && st.powered ? 1 + Math.sin(st.animPhase) * 0.035 : 1;

      ctx.save();
      ctx.scale(bounce, 2 - bounce);
      if (!st.built) ctx.globalAlpha = 0.65;

      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      const fillMain = st.hitFlash > 0.2 ? "#fff8d6" : "#d6c8a8";

      if (st.type === "generator") {
        ctx.fillStyle = fillMain;
        ctx.fillRect(-20, -16, 40, 32);
        ctx.strokeRect(-20, -16, 40, 32);
        const glow = st.powered && st.built;
        ctx.fillStyle = glow ? "#ffd24c" : "#8b816e";
        ctx.beginPath();
        ctx.arc(-9, -6, 6, 0, Math.PI * 2);
        ctx.arc(9, -6, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (glow) {
          ctx.strokeStyle = "#fff5b8";
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(-9, -6);
          ctx.lineTo(0, -12 + Math.sin(engine.time * 28) * 5);
          ctx.lineTo(9, -6);
          ctx.stroke();
        }
        ctx.fillStyle = teamCol;
        ctx.fillRect(-18, 6, 36, 7);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.strokeRect(-18, 6, 36, 7);
      } else if (st.type === "barracks") {
        ctx.fillStyle = "#e6d8b5";
        ctx.beginPath();
        ctx.moveTo(-24, 14); ctx.lineTo(-18, -16); ctx.lineTo(0, -24); ctx.lineTo(18, -16); ctx.lineTo(24, 14);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.moveTo(-7, 14); ctx.lineTo(0, -4); ctx.lineTo(7, 14);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = teamCol;
        ctx.fillRect(-16, -15, 32, 6);
        ctx.strokeRect(-16, -15, 32, 6);
      } else if (st.type === "turret") {
        ctx.fillStyle = fillMain;
        ctx.beginPath();
        ctx.arc(0, 0, 19, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
        ctx.save();
        ctx.rotate(st.turretAngle);
        const kick = st.recoil * 5;
        ctx.fillStyle = "#524c41";
        if (st.level >= 2) {
          ctx.fillRect(6 - kick, -7, 22, 5); ctx.strokeRect(6 - kick, -7, 22, 5);
          ctx.fillRect(6 - kick, 2, 22, 5); ctx.strokeRect(6 - kick, 2, 22, 5);
        } else {
          ctx.fillRect(6 - kick, -3.5, 20, 7); ctx.strokeRect(6 - kick, -3.5, 20, 7);
        }
        ctx.fillStyle = teamCol;
        ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.restore();
      } else if (st.type === "factory") {
        ctx.fillStyle = "#bfb293";
        ctx.fillRect(-24, -20, 48, 40); ctx.strokeRect(-24, -20, 48, 40);
        ctx.fillStyle = "#3a352c";
        ctx.fillRect(-16, -10, 32, 20); ctx.strokeRect(-16, -10, 32, 20);
        ctx.fillStyle = teamCol;
        ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      } else if (st.type === "bunker") {
        if (st.level >= 2 && st.powered && st.built) {
          ctx.save();
          ctx.rotate(st.turretAngle);
          ctx.fillStyle = teamCol + "28";
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 210, -0.22, 0.22); ctx.closePath(); ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = fillMain;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (Math.PI / 4) * i + Math.PI / 8;
          if (i === 0) ctx.moveTo(Math.cos(a) * 23, Math.sin(a) * 23);
          else ctx.lineTo(Math.cos(a) * 23, Math.sin(a) * 23);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();

      // White armband + crisp Red Cross on Medics!
      if (isMedicUnit) {
        ctx.fillStyle = "#ffffff";
        ctx.beginPath(); ctx.arc(0, -16, 4.8, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#dc2626";
        ctx.fillRect(-1.2, -19, 2.4, 6);
        ctx.fillRect(-3, -17.2, 6, 2.4);
      }
        ctx.fillStyle = teamCol;
        ctx.fillRect(-12, -5, 24, 10); ctx.strokeRect(-12, -5, 24, 10);
      } else if (st.type === "artillery") {
        ctx.fillStyle = "#8a7f6b";
        ctx.beginPath(); ctx.arc(0, 0, 21, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.save();
        ctx.rotate(st.turretAngle);
        const kick = st.recoil * 7;
        ctx.fillStyle = "#3c372f";
        ctx.fillRect(-4 - kick, -6, 34, 12); ctx.strokeRect(-4 - kick, -6, 34, 12);
        ctx.fillStyle = teamCol;
        ctx.fillRect(-10, -12, 16, 24); ctx.strokeRect(-10, -12, 16, 24);
        ctx.restore();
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
        if (!this._inView(c.x, c.y, 16, view)) continue;
        ctx.save();
        ctx.translate(c.x, c.y);
        const w = 0.45 + Math.abs(Math.cos(c.spin)) * 0.55;
        ctx.scale(w, 1);
        ctx.beginPath();
        ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
        ctx.fillStyle = "#ffd24c";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = INK;
        ctx.stroke();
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
      const teamCol = engine.getTeamColor(u.team);
      const scale = isCmd ? 1.38 : u.role === "elite" ? 1.08 : 0.94;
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
      const isMedicUnit = u.role === "medic" || (isCmd && u.faction && u.faction.stats.healAura > 0);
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
        ctx.beginPath(); ctx.arc(0, 4, 24, 0, Math.PI * 2);
        ctx.strokeStyle = isMe ? "#ffd24c" : teamCol;
        ctx.lineWidth = isMe ? 4 : 2.8;
        ctx.stroke();
      }

      ctx.save();
      ctx.scale(scale, scale);
      ctx.translate(0, -bob);

      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.ellipse(-5 + step * 0.5, 9, 4.5, 2.8, 0, 0, Math.PI * 2);
      ctx.ellipse(5 - step * 0.5, 9, 4.5, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = u.hitFlash > 0.2 ? "#fff" : (isCmd ? "#d8caa8" : teamCol);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.ellipse(0, 1, 9, 9.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      ctx.fillStyle = "#f7efda";
      ctx.beginPath(); ctx.arc(0, -10, 8.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      const lookX = Math.cos(u.angle) * 2.4;
      const lookY = Math.sin(u.angle) * 1.4;
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.ellipse(-2.6 + lookX, -10.5 + lookY, 1.7, 2.8, 0, 0, Math.PI * 2);
      ctx.ellipse(2.6 + lookX, -10.5 + lookY, 1.7, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(lookX, -7.2 + lookY, 3, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.fillStyle = teamCol;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      const hStyle = (u.faction && u.faction.helmetStyle) || "m1";
      if (hStyle === "brodie") {
        ctx.arc(0, -14, 9, Math.PI, 0); ctx.lineTo(13, -13); ctx.lineTo(-13, -13);
      } else if (hStyle === "stahlhelm") {
        ctx.arc(0, -13, 9.5, Math.PI, 0); ctx.lineTo(11, -10); ctx.lineTo(-11, -10);
      } else {
        ctx.arc(0, -13, 9.5, Math.PI, 0);
      }
      ctx.closePath(); ctx.fill(); ctx.stroke();

      // White armband + crisp Red Cross on Medics!
      if (isMedicUnit) {
        ctx.fillStyle = "#ffffff";
        ctx.beginPath(); ctx.arc(0, -16, 4.8, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#dc2626";
        ctx.fillRect(-1.2, -19, 2.4, 6);
        ctx.fillRect(-3, -17.2, 6, 2.4);
      }

      ctx.save();
      ctx.rotate(u.angle);
      const kick = (u.recoil || 0) * 4;
      ctx.fillStyle = "#2b2824";
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      if (u.role === "bazooka") {
        ctx.fillRect(-6 - kick, -3.5, 25, 6.5); ctx.strokeRect(-6 - kick, -3.5, 25, 6.5);
      } else {
        ctx.fillRect(2 - kick, -2.5, isCmd ? 17 : 14, 5); ctx.strokeRect(2 - kick, -2.5, isCmd ? 17 : 14, 5);
      }
      ctx.fillStyle = "#ffffff";
      ctx.beginPath(); ctx.arc(7 - kick, 1.5, 3.3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();

      ctx.restore();

      if (u.rallyTimer > 0) {
        ctx.font = "bold 13px Impact, sans-serif";
        ctx.textAlign = "center";
        ctx.fillStyle = "#ffd24c";
        ctx.fillText("!", 0, -28 * scale);
      }

      if (isCmd) {
        this._drawSmallBar(ctx, 0, -30 * scale, 42, u.hp / u.maxHp, teamCol);
        ctx.font = "bold 12px 'Courier New', monospace";
        ctx.textAlign = "center";
        const label = isMe ? `★ ${u.name}` : u.name;
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = INK;
        ctx.strokeText(label, 0, -35 * scale);
        ctx.fillStyle = isMe ? "#ffd24c" : "#fff7e0";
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
      ctx.fillStyle = "#2b2824";
      ctx.fillRect(-r, -r * 0.85, r * 2, r * 0.38); ctx.strokeRect(-r, -r * 0.85, r * 2, r * 0.38);
      ctx.fillRect(-r, r * 0.47, r * 2, r * 0.38); ctx.strokeRect(-r, r * 0.47, r * 2, r * 0.38);
      ctx.fillStyle = u.hitFlash > 0.2 ? "#fff8d6" : "#b8ad94";
      ctx.fillRect(-r * 0.88, -r * 0.58, r * 1.76, r * 1.16); ctx.strokeRect(-r * 0.88, -r * 0.58, r * 1.76, r * 1.16);
      ctx.fillStyle = "#fff";
      ctx.beginPath(); ctx.arc(r * 0.62, 0, 5.5, -Math.PI * 0.42, Math.PI * 0.42); ctx.closePath(); ctx.fill(); ctx.lineWidth = 1.6; ctx.stroke();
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
        ctx.fillStyle = "#4b453b"; ctx.fillRect(4 - kick, -4.5, u.radius + 10, 9); ctx.strokeRect(4 - kick, -4.5, u.radius + 10, 9);
        ctx.fillStyle = teamCol; ctx.beginPath(); ctx.arc(0, 0, u.radius * 0.52, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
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
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.8;
      for (const p of engine.projectiles) {
        if (!this._inView(p.x, p.y, 16, view)) continue;
        ctx.fillStyle = p.color;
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
        ctx.globalAlpha = Math.min(0.62, z.timer * 0.25);
        ctx.fillStyle = "#d9d4c5"; ctx.strokeStyle = INK; ctx.lineWidth = 3;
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
        if (p.r <= 0.5 || !this._inView(p.x, p.y, 60, view)) continue;
        const alpha = Math.max(0, Math.min(1, p.life / Math.max(0.05, p.maxLife)));
        ctx.globalAlpha = alpha;
        if (p.kind === "puff") {
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fillStyle = p.color; ctx.fill();
          ctx.strokeStyle = INK; ctx.lineWidth = 1.8; ctx.stroke();
        } else if (p.kind === "ring") {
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

      for (const u of engine.units) {
        if (!u.alive) continue;
        const isMe = u.kind === "commander" && u.playerId === engine.localPlayerId;
        ctx.fillStyle = isMe ? "#ffd24c" : engine.getTeamColor(u.team);
        const r = isMe ? 4 : u.kind === "commander" ? 3 : u.kind === "tank" ? 2.4 : 1.5;
        ctx.beginPath();
        ctx.arc(u.x * sx, u.y * sy, r, 0, Math.PI * 2);
        ctx.fill();
      }

      for (const d of engine.supplyDrops) {
        ctx.fillStyle = "#ffd24c";
        ctx.fillRect(d.x * sx - 3, d.y * sy - 3, 6, 6);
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
