window.InkIron = window.InkIron || {};

(function (ns) {
  class VintageAudio {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.compressor = null;
      this.muted = false;
      this.musicMuted = false; // Mutes menu music or battle ambience layer independently
      this.mode = "silent"; // "silent" | "menu" | "battle"
      this.mapId = "clocktower";
      this.situation = "skirmish";
      this.combatHeat = 0;
      this.heroActive = false;

      this.musicTimer = null;
      this.step = 0;
      this.playingMusic = false;

      this.noiseBuffer = null;
      this.pinkBuffer = null;

      // Continuous battlefield ambience graph
      this.ambienceNodes = [];
      this.ambienceEventTimer = null;
      this.warEventTimer = null;
      this.ambienceGain = null;
      this.rumbleGain = null;
      this.duckUntil = 0;
      this.voiceBuffers = {};
      this._voicesLoading = false;
      this._tubeCurve = null;

      // SFX rate limiters
      this._lastShotMs = 0;
      this._lastBoomMs = 0;
      this._lastCoinMs = 0;
    }

    ensureContext() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        this.ctx = new AC();
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -14;
        this.compressor.knee.value = 18;
        this.compressor.ratio.value = 4;
        this.compressor.attack.value = 0.005;
        this.compressor.release.value = 0.15;

        this.master = this.ctx.createGain();
        this.master.gain.value = 1.0;
        this.master.connect(this.compressor).connect(this.ctx.destination);

        this.noiseBuffer = this._createWhiteNoiseBuffer();
        this.pinkBuffer = this._createPinkNoiseBuffer();
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      // Preload 1943 Radio Announcer MP3 clips cleanly into Web Audio buffers (0ms playback lag!)
      if (!this._voicesLoading) {
        this._voicesLoading = true;
        this._preloadVoiceClips();
      }
      if (this.mode === "battle" && this.ambienceNodes.length === 0) {
        this._startAmbience(this.mapId);
      }
      return this.ctx;
    }

    _out() {
      return this.master || (this.ctx && this.ctx.destination);
    }

    _createWhiteNoiseBuffer() {
      const len = this.ctx.sampleRate * 1.5;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      return buf;
    }

    _createPinkNoiseBuffer() {
      const len = this.ctx.sampleRate * 3.0;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.09;
        b6 = w * 0.115926;
      }
      return buf;
    }

    toggleMute() {
      this.muted = !this.muted;
      if (this.muted && "speechSynthesis" in window) {
        try { window.speechSynthesis.cancel(); } catch (_) {}
      }
      this._syncAmbienceVolume();
      return this.muted;
    }

    toggleMusicMute() {
      this.musicMuted = !this.musicMuted;
      this._syncAmbienceVolume();
      return this.musicMuted;
    }

    setMode(mode, mapId) {
      if (mapId) this.mapId = mapId;
      const changed = this.mode !== mode || (mode === "battle" && this.ambienceNodes.length === 0);
      this.mode = mode;

      if (mode === "silent") {
        this.stopMusic();
        this._stopAmbience();
        return;
      }

      if (mode === "menu") {
        // Menu plays ONLY the loud, cheeky Bootcamp Trumpet March!
        this._stopAmbience();
        this.situation = "skirmish";
        this.combatHeat = 0;
        if (changed) this.step = 0;
        this.startMusic();
      } else if (mode === "battle") {
        // Battle plays each map's signature cartoon-WWII soundtrack + subtle authentic war ambience!
        this._stopAmbience();
        if (changed) this.step = 0;
        if (this.ctx) this._startAmbience(this.mapId);
        this.startMusic();
      }
    }

    setSituation(situation, combatHeat = 0, heroActive = false) {
      this.situation = situation || "skirmish";
      this.combatHeat = Math.max(0, Math.min(1, combatHeat));
      this.heroActive = !!heroActive;
      this._syncAmbienceVolume();
    }

    setIntensity(level) {
      if (level > 0) this.setSituation("blitz", 1);
      else this.setSituation("skirmish", 0.2);
    }

    startMusic() {
      if (this.playingMusic) return;
      this.playingMusic = true;
      this._scheduleNextBeat();
    }

    stopMusic() {
      this.playingMusic = false;
      if (this.musicTimer) {
        clearTimeout(this.musicTimer);
        this.musicTimer = null;
      }
    }

    // =========================================================================
    //  AUTHENTIC WWII BATTLEFIELD SOUNDSCAPE (NO BATTLE MUSIC — PURE WAR AUDIO!)
    // =========================================================================
    _stopAmbience() {
      if (this.ambienceEventTimer) {
        clearTimeout(this.ambienceEventTimer);
        this.ambienceEventTimer = null;
      }
      if (this.warEventTimer) {
        clearTimeout(this.warEventTimer);
        this.warEventTimer = null;
      }
      for (const n of this.ambienceNodes) {
        try {
          if (n.stop) n.stop();
          if (n.disconnect) n.disconnect();
        } catch (_) {}
      }
      this.ambienceNodes = [];
      this.ambienceGain = null;
      this.rumbleGain = null;
      this.duckUntil = 0;
      this.voiceBuffers = {};
      this._voicesLoading = false;
      this._tubeCurve = null;
    }

    _syncAmbienceVolume() {
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const silent = this.muted || this.musicMuted;
      if (this.ambienceGain) {
        // Slightly tucked bed so each map's music + authentic war FX blend cleanly!
        this.ambienceGain.gain.setTargetAtTime(silent ? 0.0001 : 0.36, now, 0.2);
      }
      if (this.rumbleGain) {
        const heatTarget = silent ? 0.0001 : (0.10 + this.combatHeat * 0.18 + (this.situation === "blitz" ? 0.10 : 0));
        this.rumbleGain.gain.setTargetAtTime(heatTarget, now, 0.3);
      }
    }

    _startAmbience(mapId) {
      if (!this.ctx || !this.pinkBuffer) return;
      this._stopAmbience();

      const ctx = this.ctx;
      const out = this._out();
      const silent = this.muted || this.musicMuted;

      const master = ctx.createGain();
      master.gain.value = silent ? 0.0001 : 0.36;
      master.connect(out);
      this.ambienceGain = master;
      this.ambienceNodes.push(master);

      // Continuous low horizon war rumble bed (swells during firefights & Blitz)
      const rumbleSrc = ctx.createBufferSource();
      rumbleSrc.buffer = this.pinkBuffer;
      rumbleSrc.loop = true;
      const rumbleLp = ctx.createBiquadFilter();
      rumbleLp.type = "lowpass";
      rumbleLp.frequency.value = 145;
      const rumbleGain = ctx.createGain();
      rumbleGain.gain.value = silent ? 0.0001 : 0.16;
      rumbleSrc.connect(rumbleLp).connect(rumbleGain).connect(out);
      rumbleSrc.start();
      this.rumbleGain = rumbleGain;
      this.ambienceNodes.push(rumbleSrc, rumbleLp, rumbleGain);

      // Map-specific environmental bed
      const src = ctx.createBufferSource();
      src.buffer = this.pinkBuffer;
      src.loop = true;

      if (mapId === "snowforest") {
        // Howling icy winter front wind
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.value = 560;
        bp.Q.value = 3.0;
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 0.16;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = 280;
        lfo.connect(lfoGain).connect(bp.frequency);
        const g = ctx.createGain();
        g.gain.value = 0.44;
        src.connect(bp).connect(g).connect(master);
        src.start();
        lfo.start();
        this.ambienceNodes.push(src, bp, lfo, lfoGain, g);
      } else if (mapId === "harbor44") {
        // Night harbor waves lapping against docks
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 430;
        const waveGain = ctx.createGain();
        waveGain.gain.value = 0.34;
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 0.16;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = 0.18;
        lfo.connect(lfoGain).connect(waveGain.gain);
        src.connect(lp).connect(waveGain).connect(master);
        src.start();
        lfo.start();
        this.ambienceNodes.push(src, lp, waveGain, lfo, lfoGain);
      } else {
        // Ruined European city square wind + distant smoke air
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.value = 310;
        bp.Q.value = 0.75;
        const g = ctx.createGain();
        g.gain.value = 0.30;
        src.connect(bp).connect(g).connect(master);
        src.start();
        this.ambienceNodes.push(src, bp, g);
      }

      this._scheduleMapAmbienceEvent();
      this._scheduleWarFrontEvent();
    }

    // Map flavor ambience (clocktower bell, howling snow gust, harbor foghorn)
    _scheduleMapAmbienceEvent() {
      if (this.mode !== "battle") return;
      const delay = 6500 + Math.random() * 8000;
      this.ambienceEventTimer = setTimeout(() => {
        if (this.mode !== "battle") return;
        if (!this.muted && !this.musicMuted && this.ctx && this.ctx.state === "running") {
          this._triggerMapFlavorEvent();
        }
        this._scheduleMapAmbienceEvent();
      }, delay);
    }

    // Authentic distant WWII battle events (artillery barrages, distant MG bursts, prop planes, air-raid hum)
    _scheduleWarFrontEvent() {
      if (this.mode !== "battle") return;
      const heatFactor = 1 - Math.min(0.55, this.combatHeat * 0.45 + (this.situation === "blitz" ? 0.25 : 0));
      const delay = (1800 + Math.random() * 3400) * heatFactor;
      this.warEventTimer = setTimeout(() => {
        if (this.mode !== "battle") return;
        if (!this.muted && !this.musicMuted && this.ctx && this.ctx.state === "running") {
          this._triggerWarFrontEvent();
        }
        this._scheduleWarFrontEvent();
      }, delay);
    }

    _triggerWarFrontEvent() {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const r = Math.random();

      if (r < 0.42) {
        // Distant heavy artillery boom (1 to 3 staggered muffled blasts)
        const shells = (this.combatHeat > 0.45 || this.situation === "blitz") ? (1 + Math.floor(Math.random() * 3)) : 1;
        for (let i = 0; i < shells; i++) {
          this._playDistantArtillery(now + i * (0.28 + Math.random() * 0.35));
        }
      } else if (r < 0.78) {
        // Distant muffled WWII machine-gun burst (tat-tat-tat-tat)
        this._playDistantMGBurst(now);
      } else if (r < 0.94) {
        // Distant WWII prop-plane / bomber drone flying overhead with Doppler sweep
        this._playDistantPropPlane(now);
      } else {
        // Subtle battlefield radio static crackle
        this._playDistantRadioCrackle(now);
      }
    }

    _playDistantArtillery(when) {
      const ctx = this.ctx;
      const out = this._out();
      // Deep horizon sub-thump
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = "sine";
      const startFreq = 68 + Math.random() * 28;
      osc.frequency.setValueAtTime(startFreq, when);
      osc.frequency.exponentialRampToValueAtTime(26, when + 0.85);
      og.gain.setValueAtTime(0.001, when);
      og.gain.linearRampToValueAtTime(0.14 + Math.random() * 0.08, when + 0.03);
      og.gain.exponentialRampToValueAtTime(0.0008, when + 0.95);
      osc.connect(og).connect(out);
      osc.start(when);
      osc.stop(when + 0.98);

      // Muffled rolling thunder tail
      const src = ctx.createBufferSource();
      src.buffer = this.pinkBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(260 + Math.random() * 140, when);
      lp.frequency.exponentialRampToValueAtTime(75, when + 1.15);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.001, when);
      ng.gain.linearRampToValueAtTime(0.13 + Math.random() * 0.06, when + 0.04);
      ng.gain.exponentialRampToValueAtTime(0.0008, when + 1.2);
      src.connect(lp).connect(ng).connect(out);
      src.start(when);
      src.stop(when + 1.25);
    }

    _playDistantMGBurst(when) {
      const ctx = this.ctx;
      const out = this._out();
      const shots = 4 + Math.floor(Math.random() * 5);
      const spacing = 0.065 + Math.random() * 0.03;
      const freq = 650 + Math.random() * 550;
      const vol = 0.045 + Math.random() * 0.04;

      for (let i = 0; i < shots; i++) {
        const t = when + i * spacing;
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.value = freq;
        bp.Q.value = 1.6;
        const g = ctx.createGain();
        g.gain.setValueAtTime(vol, t);
        g.gain.exponentialRampToValueAtTime(0.0008, t + 0.045);
        src.connect(bp).connect(g).connect(out);
        src.start(t);
        src.stop(t + 0.055);
      }
    }

    _playDistantPropPlane(when) {
      const ctx = this.ctx;
      const out = this._out();
      const dur = 3.6;
      const osc = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();

      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(106, when);
      osc.frequency.linearRampToValueAtTime(84, when + dur); // Subtle Doppler pitch drop!

      lfo.frequency.value = 22; // Propeller blade chop
      lfoGain.gain.value = 9;
      lfo.connect(lfoGain).connect(osc.frequency);

      lp.type = "lowpass";
      lp.frequency.value = 260;

      g.gain.setValueAtTime(0.001, when);
      g.gain.linearRampToValueAtTime(0.055, when + dur * 0.45);
      g.gain.exponentialRampToValueAtTime(0.0008, when + dur);

      osc.connect(lp).connect(g).connect(out);
      osc.start(when);
      lfo.start(when);
      osc.stop(when + dur + 0.05);
      lfo.stop(when + dur + 0.05);
    }

    _playDistantRadioCrackle(when) {
      const ctx = this.ctx;
      const out = this._out();
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 1850;
      bp.Q.value = 3.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, when);
      g.gain.linearRampToValueAtTime(0.032, when + 0.06);
      g.gain.exponentialRampToValueAtTime(0.0008, when + 0.38);
      src.connect(bp).connect(g).connect(out);
      src.start(when);
      src.stop(when + 0.42);
    }

    _triggerMapFlavorEvent() {
      const ctx = this.ctx;
      const out = this._out();
      const now = ctx.currentTime;

      if (this.mapId === "snowforest") {
        // Cold howling snowstorm gust
        const src = ctx.createBufferSource();
        src.buffer = this.pinkBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.Q.value = 5.0;
        bp.frequency.setValueAtTime(380, now);
        bp.frequency.exponentialRampToValueAtTime(1020, now + 1.1);
        bp.frequency.exponentialRampToValueAtTime(340, now + 2.7);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.14, now + 1.0);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 2.8);
        src.connect(bp).connect(g).connect(out);
        src.start(now);
        src.stop(now + 2.9);
      } else if (this.mapId === "harbor44") {
        if (Math.random() < 0.65) {
          // Moody deep harbor foghorn
          [77.78, 116.54].forEach((freq, i) => {
            const osc = ctx.createOscillator();
            const lp = ctx.createBiquadFilter();
            lp.type = "lowpass";
            lp.frequency.value = 280;
            const g = ctx.createGain();
            osc.type = "sawtooth";
            osc.frequency.setValueAtTime(freq, now);
            osc.frequency.linearRampToValueAtTime(freq * 0.97, now + 2.4);
            g.gain.setValueAtTime(0.001, now);
            g.gain.linearRampToValueAtTime(i === 0 ? 0.095 : 0.045, now + 0.45);
            g.gain.exponentialRampToValueAtTime(0.0008, now + 2.6);
            osc.connect(lp).connect(g).connect(out);
            osc.start(now);
            osc.stop(now + 2.7);
          });
        } else {
          // Metallic buoy bell clink
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(880, now);
          g.gain.setValueAtTime(0.04, now);
          g.gain.exponentialRampToValueAtTime(0.0008, now + 1.3);
          osc.connect(g).connect(out);
          osc.start(now);
          osc.stop(now + 1.35);
        }
      } else {
        // Distant vintage clocktower / church bell echoing over ruined plaza
        [220, 440.5, 659].forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(freq, now);
          g.gain.setValueAtTime(0.055 / (i + 1), now);
          g.gain.exponentialRampToValueAtTime(0.0006, now + 2.5);
          osc.connect(g).connect(out);
          osc.start(now);
          osc.stop(now + 2.6);
        });
      }
    }

    // =========================================================================
    //  MUSIC SEQUENCER: MENU BOOTCAMP + 4 ADAPTIVE ALL-OUT WARFARE SOUNDTRACKS!
    // =========================================================================
    _scheduleNextBeat() {
      if (!this.playingMusic || (this.mode !== "menu" && this.mode !== "battle")) return;

      let bpm = 114;
      let swing = 0.08;
      if (this.mode === "battle") {
        swing = 0;
        const warMode = this.combatHeat > 0.34 || this.situation === "combat" || this.situation === "blitz" || this.situation === "danger" || this.heroActive;
        const panicBoost = this.situation === "blitz" ? 14 : (this.situation === "danger" ? 8 : (this.heroActive ? 6 : 0));
        if (this.mapId === "clocktower") bpm = 144;
        else if (this.mapId === "snowforest") bpm = 116;
        else if (this.mapId === "harbor44") bpm = 128;
        else bpm = 136;
        bpm += panicBoost - (warMode ? 0 : 8);
      }

      const eighthMs = (60 / bpm / 2) * 1000;
      const factor = this.step % 2 === 0 ? 1 + swing : 1 - swing;

      if (!this.muted && !this.musicMuted && this.ctx && this.ctx.state === "running") {
        if (this.mode === "menu") {
          this._playMenuBootcampStep(this.step);
        } else if (performance.now() >= this.duckUntil) {
          const warMode = this.combatHeat > 0.34 || this.situation === "combat" || this.situation === "blitz" || this.situation === "danger" || this.heroActive;
          const panic = this.situation === "blitz" || this.situation === "danger";
          if (this.mapId === "clocktower") this._playUrbanBattleStep(this.step, warMode);
          else if (this.mapId === "snowforest") this._playArdennesStep(this.step, warMode);
          else if (this.mapId === "harbor44") this._playHarborRaidStep(this.step, warMode);
          else this._playGrandFrontWarStep(this.step, warMode);

          // HERO ACTIVE OVERLAY: Fierce boss brass power-chords on bar turns!
          if (this.heroActive && (this.step % 16 === 0 || this.step % 16 === 12)) {
            this._playWarHorn(this.step % 16 === 0 ? 220.0 : 261.63, 0.32, 0.09, false);
            this._playTimpani(55.0, 0.30, 0.18);
          }
          // "SE TE QUEMAN LAS PAPAS" OVERLAY (Blitz / HQ Danger): Double-time assault snare + urgent alarm horn!
          if (panic) {
            if (this.step % 4 === 2) this._playWarSnare(0.08, false);
            if (this.step % 16 === 14) this._playWarSnare(0.11, true);
            if (this.step % 16 === 0 || this.step % 16 === 8) {
              this._playBrass(this.step % 16 === 0 ? 587.33 : 622.25, 0.16, 0.085, null, 2.8);
            }
          }
        }
      }

      this.step = (this.step + 1) % 64;
      this.musicTimer = setTimeout(() => this._scheduleNextBeat(), eighthMs * factor);
    }

    // --- WAR ORCHESTRA & MILITARY PERCUSSION SYNTHS ---
    _playTimpani(freq, dur, vol) {
      const ctx = this.ctx, out = this._out(), now = ctx.currentTime;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine";
      o.frequency.setValueAtTime(freq * 1.38, now);
      o.frequency.exponentialRampToValueAtTime(freq, now + 0.09);
      g.gain.setValueAtTime(vol, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      o.connect(g).connect(out); o.start(now); o.stop(now + dur + 0.03);
    }

    _playWarSnare(vol = 0.095, roll = false, delay = 0) {
      const ctx = this.ctx, out = this._out(), now = ctx.currentTime + delay;
      const hits = roll ? [0, 0.042, 0.084] : [0];
      hits.forEach((h, i) => {
        const t = now + h;
        const s = ctx.createBufferSource(); s.buffer = this.noiseBuffer;
        const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 2300; bp.Q.value = 1.2;
        const g = ctx.createGain();
        g.gain.setValueAtTime(vol * (roll ? (0.65 + i * 0.2) : 1), t);
        g.gain.exponentialRampToValueAtTime(0.0008, t + 0.075);
        s.connect(bp).connect(g).connect(out); s.start(t); s.stop(t + 0.085);
      });
    }

    _playTom(freq, vol) {
      const ctx = this.ctx, out = this._out(), now = ctx.currentTime;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "triangle";
      o.frequency.setValueAtTime(freq * 1.4, now);
      o.frequency.exponentialRampToValueAtTime(freq * 0.72, now + 0.14);
      g.gain.setValueAtTime(vol, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.16);
      o.connect(g).connect(out); o.start(now); o.stop(now + 0.18);
    }

    _playAnvil(freq, dur, vol) {
      const ctx = this.ctx, out = this._out(), now = ctx.currentTime;
      [1, 1.47, 2.31].forEach((m, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = "square"; o.frequency.setValueAtTime(freq * m, now);
        const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = freq * m; bp.Q.value = 8;
        g.gain.setValueAtTime(vol / (i + 1), now);
        g.gain.exponentialRampToValueAtTime(0.0006, now + dur / (i + 1));
        o.connect(bp).connect(g).connect(out); o.start(now); o.stop(now + dur + 0.02);
      });
    }

    _playStringChug(freq, dur, vol) {
      const ctx = this.ctx, out = this._out(), now = ctx.currentTime;
      const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
      const lp = ctx.createBiquadFilter(), g = ctx.createGain();
      o1.type = "sawtooth"; o2.type = "sawtooth";
      o1.frequency.setValueAtTime(freq, now);
      o2.frequency.setValueAtTime(freq * 1.005, now);
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(freq * 5.2, now);
      lp.frequency.exponentialRampToValueAtTime(freq * 1.9, now + dur);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(vol, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      o1.connect(lp); o2.connect(lp); lp.connect(g).connect(out);
      o1.start(now); o2.start(now); o1.stop(now + dur + 0.02); o2.stop(now + dur + 0.02);
    }

    _playWarHorn(freq, dur, vol, swell = false) {
      const ctx = this.ctx, out = this._out(), now = ctx.currentTime;
      const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
      const lp = ctx.createBiquadFilter(), g = ctx.createGain();
      o1.type = "sawtooth"; o2.type = "triangle";
      o1.frequency.setValueAtTime(freq, now);
      o2.frequency.setValueAtTime(freq * 0.5, now);
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(swell ? freq * 1.8 : freq * 4.2, now);
      if (swell) lp.frequency.linearRampToValueAtTime(freq * 4.5, now + dur * 0.55);
      lp.frequency.exponentialRampToValueAtTime(freq * 1.7, now + dur);
      lp.Q.value = 1.5;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(vol, now + (swell ? dur * 0.25 : 0.02));
      g.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      o1.connect(lp); o2.connect(lp); lp.connect(g).connect(out);
      o1.start(now); o2.start(now); o1.stop(now + dur + 0.03); o2.stop(now + dur + 0.03);
    }

    _playClockTick(high, vol) {
      const ctx = this.ctx, out = this._out(), now = ctx.currentTime;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "triangle"; o.frequency.setValueAtTime(high ? 1680 : 1120, now);
      g.gain.setValueAtTime(vol, now); g.gain.exponentialRampToValueAtTime(0.0006, now + 0.032);
      o.connect(g).connect(out); o.start(now); o.stop(now + 0.04);
    }

    // 1) GRAN FRENTE 1944 — OFENSIVA BLINDADA (D Minor Heroic War March)
    _playGrandFrontWarStep(s, warMode) {
      const b = s % 16;
      const bar = Math.floor(s / 16);
      if (b === 0 || b === 8) this._playTimpani(73.42, 0.28, warMode ? 0.19 : 0.12);
      if (warMode && (b === 4 || b === 12)) this._playTimpani(110.00, 0.22, 0.15);
      if (b === 4 || b === 12) this._playWarSnare(warMode ? 0.088 : 0.048, false);
      if (warMode && (b === 2 || b === 6 || b === 10 || b === 14)) this._playWarSnare(0.048, false);
      if (b === 15) this._playWarSnare(warMode ? 0.085 : 0.045, true);

      const r = [146.83, 146.83, 116.54, 130.81][bar];
      if (warMode || b % 2 === 0) {
        const accent = (b === 0 || b === 6 || b === 12) ? 1.25 : 0.78;
        this._playStringChug(r, 0.16, (warMode ? 0.088 : 0.058) * accent);
      }
      const horn = {
        0: [293.66, 0.34], 4: [349.23, 0.22], 6: [392.00, 0.24], 8: [440.00, 0.45],
        12: [392.00, 0.22], 14: [349.23, 0.22],
        16: [293.66, 0.34], 20: [440.00, 0.24], 22: [523.25, 0.24], 24: [587.33, 0.48],
        28: [523.25, 0.24], 30: [440.00, 0.22],
        32: [466.16, 0.36], 36: [440.00, 0.22], 38: [392.00, 0.24], 40: [349.23, 0.42],
        48: [392.00, 0.28], 52: [440.00, 0.28], 56: [466.16, 0.32], 60: [440.00, 0.42]
      };
      if (horn[s]) {
        if (warMode) {
          this._playWarHorn(horn[s][0], horn[s][1], 0.098, false);
          if (s === 8 || s === 24 || s === 56) this._playWarHorn(horn[s][0] * 1.25, horn[s][1], 0.055, false);
        } else if (s === 0 || s === 16 || s === 32 || s === 48) {
          this._playWarHorn(horn[s][0] * 0.5, 0.55, 0.068, true);
        }
      }
    }

    // 2) PLAZA DEL RELOJ (CIUDAD) — COMBATE URBANO (C Minor Urgent Action)
    _playUrbanBattleStep(s, warMode) {
      const b = s % 16;
      const bar = Math.floor(s / 16);
      if (b % 2 === 0) this._playClockTick(b % 4 === 0, warMode ? 0.048 : 0.062);
      if (b === 0 || b === 6 || b === 10) this._playTimpani(65.41, 0.22, warMode ? 0.18 : 0.10);
      if (warMode && (b === 4 || b === 12)) this._playWarSnare(0.085, false);
      if (warMode && b === 14) this._playWarSnare(0.07, true);

      const pat = [
        [130.81, 155.56, 196.00, 155.56],
        [130.81, 155.56, 207.65, 196.00],
        [103.83, 130.81, 155.56, 196.00],
        [98.00,  123.47, 146.83, 196.00]
      ][bar];
      if (warMode || b % 2 === 0) {
        this._playStringChug(pat[Math.floor((b % 8) / 2)], 0.13, warMode ? 0.085 : 0.055);
      }
      const lead = {
        0: [523.25, 0.20], 2: [493.88, 0.16], 4: [523.25, 0.24], 7: [392.00, 0.22],
        10: [415.30, 0.22], 12: [392.00, 0.30],
        16: [523.25, 0.20], 18: [587.33, 0.18], 20: [622.25, 0.28], 24: [587.33, 0.22], 28: [523.25, 0.28],
        32: [622.25, 0.24], 36: [587.33, 0.22], 40: [523.25, 0.24], 44: [466.16, 0.28],
        48: [493.88, 0.24], 52: [523.25, 0.20], 54: [587.33, 0.20], 56: [622.25, 0.28], 60: [587.33, 0.34]
      };
      if (lead[s] && (warMode || s % 8 === 0)) {
        this._playWarHorn(lead[s][0], lead[s][1], warMode ? 0.09 : 0.052, !warMode);
      }
    }

    // 3) BOSQUE DE TINTA BLANCA — EMBOSCADA EN LAS ARDENAS (E Minor Tense Winter Front)
    _playArdennesStep(s, warMode) {
      const b = s % 16;
      const bar = Math.floor(s / 16);
      if (b === 0 || b === 3 || (warMode && (b === 8 || b === 11))) {
        this._playTimpani(b === 3 || b === 11 ? 82.41 : 61.74, 0.34, warMode ? 0.19 : 0.13);
      }
      if (warMode && (b === 4 || b === 12)) this._playWarSnare(0.082, false);
      if (warMode && b === 15) this._playWarSnare(0.072, true);

      const f = [82.41, 130.81, 110.00, 123.47][bar];
      if (b % 2 === 0) this._playStringChug(f * (b % 4 === 2 ? 1.5 : 1), 0.22, warMode ? 0.09 : 0.062);

      const horns = {
        0: [329.63, 0.65], 8: [392.00, 0.45], 12: [369.99, 0.40],
        16: [329.63, 0.55], 24: [493.88, 0.55], 28: [440.00, 0.42],
        32: [392.00, 0.50], 40: [329.63, 0.45], 44: [369.99, 0.40],
        48: [392.00, 0.45], 52: [493.88, 0.45], 56: [466.16, 0.55]
      };
      if (horns[s]) this._playWarHorn(horns[s][0], horns[s][1], warMode ? 0.10 : 0.065, true);
      if (b === 0) this._playClockTick(true, 0.028);
    }

    // 4) MUELLE 44 NOCTURNO — ASALTO COMANDO DE MEDIANOCHE (A Minor Raid)
    _playHarborRaidStep(s, warMode) {
      const b = s % 16;
      const bar = Math.floor(s / 16);
      if (b === 0 || b === 8) this._playTimpani(55.0, 0.26, warMode ? 0.19 : 0.12);
      if (b === 2 || b === 6 || b === 10 || b === 14) this._playTom(b === 6 || b === 14 ? 115 : 145, warMode ? 0.105 : 0.062);
      if (b === 4 || b === 12) this._playAnvil(520, 0.24, warMode ? 0.058 : 0.035);
      if (warMode && (b === 4 || b === 12)) this._playWarSnare(0.082, false);
      if (warMode && b === 15) this._playWarSnare(0.075, true);

      const riffs = [
        [110.00, 110.00, 130.81, 146.83],
        [110.00, 110.00, 155.56, 146.83],
        [87.31,  87.31,  110.00, 130.81],
        [82.41,  98.00,  110.00, 123.47]
      ][bar];
      if (b % 2 === 0) this._playStringChug(riffs[Math.floor((b % 8) / 2)], 0.16, warMode ? 0.095 : 0.064);

      const raid = {
        0: [440.00, 0.24], 6: [523.25, 0.24], 12: [493.88, 0.30],
        16: [440.00, 0.24], 22: [587.33, 0.24], 26: [622.25, 0.20], 28: [587.33, 0.30],
        32: [523.25, 0.28], 38: [440.00, 0.24], 44: [392.00, 0.28],
        48: [415.30, 0.26], 54: [493.88, 0.26], 58: [523.25, 0.22], 60: [440.00, 0.38]
      };
      if (raid[s] && (warMode || s % 16 === 0)) {
        this._playWarHorn(raid[s][0], raid[s][1], warMode ? 0.098 : 0.058, false);
      }
    }

    // =========================================================================
    //  1940s RADIO NEWSREEL "EXTRA! EXTRA!" — AUTHENTIC BBC MORSE "V" + FANFARES
    // =========================================================================
    _playAuthenticMorseV(startTime, freq = 760) {
      const ctx = this.ctx, out = this._out();
      const pattern = [[0.00, 0.065], [0.11, 0.065], [0.22, 0.065], [0.34, 0.240]]; // Real WWII BBC "V" (... —)
      const staticSrc = ctx.createBufferSource();
      staticSrc.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass"; bp.frequency.value = 1450; bp.Q.value = 2.4;
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.001, startTime);
      sg.gain.linearRampToValueAtTime(0.035, startTime + 0.04);
      sg.gain.setValueAtTime(0.030, startTime + 0.62);
      sg.gain.exponentialRampToValueAtTime(0.0006, startTime + 0.80);
      staticSrc.connect(bp).connect(sg).connect(out);
      staticSrc.start(startTime); staticSrc.stop(startTime + 0.82);

      pattern.forEach(([off, dur]) => {
        const t = startTime + off;
        const osc = ctx.createOscillator(), g = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.0005, t);
        g.gain.linearRampToValueAtTime(0.24, t + 0.007);
        g.gain.setValueAtTime(0.24, t + dur - 0.009);
        g.gain.linearRampToValueAtTime(0.0005, t + dur);
        osc.connect(g).connect(out);
        osc.start(t); osc.stop(t + dur + 0.01);
      });
    }

    _playPaperSnap(startTime) {
      const ctx = this.ctx, out = this._out();
      const s = ctx.createBufferSource(); s.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter(); bp.type = "bandpass";
      bp.frequency.setValueAtTime(600, startTime);
      bp.frequency.exponentialRampToValueAtTime(2400, startTime + 0.14);
      bp.Q.value = 1.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, startTime);
      g.gain.linearRampToValueAtTime(0.16, startTime + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0008, startTime + 0.18);
      s.connect(bp).connect(g).connect(out);
      s.start(startTime); s.stop(startTime + 0.20);
    }

    _playCinemaBrass(freq, dur, vol, delay = 0) {
      const ctx = this.ctx, out = this._out(), t = ctx.currentTime + delay;
      const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
      const lp = ctx.createBiquadFilter(), g = ctx.createGain();
      o1.type = "sawtooth"; o2.type = "triangle";
      o1.frequency.setValueAtTime(freq, t);
      o2.frequency.setValueAtTime(freq * 0.5, t);
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(freq * 3.8, t);
      lp.frequency.exponentialRampToValueAtTime(freq * 1.9, t + dur);
      lp.Q.value = 1.2;
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.022);
      g.gain.setValueAtTime(vol * 0.88, t + dur * 0.72);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      o1.connect(lp); o2.connect(lp); lp.connect(g).connect(out);
      o1.start(t); o2.start(t); o1.stop(t + dur + 0.03); o2.stop(t + dur + 0.03);
    }

    _preloadVoiceClips() {
      if (!this.ctx) return;
      this._voiceUrls = {
        pyro: "/audio/extra_pyro.mp3",
        ghost: "/audio/extra_ghost.mp3",
        colossus: "/audio/extra_colossus.mp3",
        hero_down: "/audio/extra_hero_down.mp3",
        hq_alert: "/audio/extra_hq_alert.mp3",
        blitz: "/audio/extra_blitz.mp3",
        dom_ally: "/audio/extra_dom_ally.mp3",
        dom_enemy: "/audio/extra_dom_enemy.mp3"
      };
      Object.entries(this._voiceUrls).forEach(([key, url]) => {
        if (this.voiceBuffers[key]) return;
        fetch(url)
          .then(r => (r.ok ? r.arrayBuffer() : null))
          .then(ab => (ab && this.ctx ? this.ctx.decodeAudioData(ab) : null))
          .then(buf => { if (buf) this.voiceBuffers[key] = buf; })
          .catch(() => {});
      });
    }

    _getTubeCurve() {
      if (this._tubeCurve) return this._tubeCurve;
      const n = 256, curve = new Float32Array(n), k = 22;
      for (let i = 0; i < n; i++) {
        const x = (i * 2) / n - 1;
        curve[i] = ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
      }
      this._tubeCurve = curve;
      return curve;
    }

    // Authentic 1943 AM Tube Radio Broadcast Chain for ElevenLabs Announcer Clips!
    _playRadioVoiceClip(key, delaySec = 0.95) {
      if (!this.ctx || this.muted) return 0;
      const buf = this.voiceBuffers[key];
      if (!buf) {
        const url = this._voiceUrls && this._voiceUrls[key];
        if (url) {
          fetch(url)
            .then(r => (r.ok ? r.arrayBuffer() : null))
            .then(ab => (ab && this.ctx ? this.ctx.decodeAudioData(ab) : null))
            .then(decoded => {
              if (decoded) {
                this.voiceBuffers[key] = decoded;
                this._playRadioVoiceClip(key, 0.15);
              }
            })
            .catch(() => {});
        }
        return 3.4;
      }
      const ctx = this.ctx, out = this._out();
      const startAt = ctx.currentTime + delaySec;
      const speed = 1.06;
      const dur = buf.duration / speed;

      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = speed;

      const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 470;
      const mid = ctx.createBiquadFilter(); mid.type = "peaking"; mid.frequency.value = 1550; mid.Q.value = 1.4; mid.gain.value = 7.2;
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 2650;
      const shaper = ctx.createWaveShaper(); shaper.curve = this._getTubeCurve(); shaper.oversample = "2x";
      const g = ctx.createGain(); g.gain.value = 1.48;

      src.connect(hp).connect(mid).connect(lp).connect(shaper).connect(g).connect(out);
      src.start(startAt);

      // Subtle warm AM static bed while Clyde broadcasts
      const stat = ctx.createBufferSource(); stat.buffer = this.noiseBuffer; stat.loop = true;
      const sbp = ctx.createBiquadFilter(); sbp.type = "bandpass"; sbp.frequency.value = 1650; sbp.Q.value = 2.0;
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.001, startAt);
      sg.gain.linearRampToValueAtTime(0.024, startAt + 0.06);
      sg.gain.setValueAtTime(0.022, startAt + Math.max(0.1, dur - 0.12));
      sg.gain.exponentialRampToValueAtTime(0.0005, startAt + dur + 0.06);
      stat.connect(sbp).connect(sg).connect(out);
      stat.start(startAt); stat.stop(startAt + dur + 0.08);
      return dur;
    }

    playExtraNewsreel(headline, localTeam = "ally") {
      if (this.muted) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const out = this._out();
      const now = ctx.currentTime;

      const txt = String(headline || "").toUpperCase();
      let voiceKey = null;
      if (/CAYÓ|CAYO|CAÍDO|CAIDO/.test(txt) && /PYRO|FANTASMA|COLOSO|HÉROE|HEROE/.test(txt)) {
        voiceKey = "hero_down";
      } else if (/PYRO|LANZALLAMAS/.test(txt)) {
        voiceKey = "pyro";
      } else if (/FANTASMA|FRANCOTIRADOR|SNIPER/.test(txt)) {
        voiceKey = "ghost";
      } else if (/COLOSO|BLINDADO/.test(txt) && !/ESCALADA/.test(txt)) {
        voiceKey = "colossus";
      } else if (/DOMINACIÓN|DOMINACION/.test(txt)) {
        const isBlue = /AZUL/.test(txt);
        const isRed = /ROJO/.test(txt);
        const isMyTeam = (localTeam === "ally" && isBlue) || (localTeam === "enemy" && isRed);
        voiceKey = isMyTeam ? "dom_ally" : "dom_enemy";
      } else if (/MUERTE SÚBITA|MUERTE SUBITA|ÚLTIMA EDICIÓN|ULTIMA EDICION/.test(txt)) {
        voiceKey = "blitz";
      } else if ((/HQ|CUARTEL|ESCUDO/.test(txt) && !/FASE/.test(txt)) || /EMERGENCIA|CRÍTICO|CRITICO|ALERTA/.test(txt)) {
        voiceKey = "hq_alert";
      }

      const isHero = voiceKey === "pyro" || voiceKey === "ghost" || voiceKey === "colossus" || voiceKey === "hero_down" || voiceKey === "dom_ally";
      const isAlert = voiceKey === "blitz" || voiceKey === "hq_alert" || voiceKey === "dom_enemy";

      const voiceDur = voiceKey ? this._playRadioVoiceClip(voiceKey, 1.02) : 0;
      const totalDuckSec = Math.max(2.1, voiceDur > 0 ? (1.15 + voiceDur) : 2.1);

      // Duck battle music & ambience cleanly while Morse + Fanfare + Clyde 1943 Radio play!
      this.duckUntil = performance.now() + totalDuckSec * 1000;
      if (this.ambienceGain) {
        this.ambienceGain.gain.setTargetAtTime(0.05, now, 0.04);
        this.ambienceGain.gain.setTargetAtTime(this.musicMuted ? 0.0001 : 0.36, now + totalDuckSec - 0.15, 0.25);
      }
      if (this.rumbleGain) {
        this.rumbleGain.gain.setTargetAtTime(0.025, now, 0.04);
        this.rumbleGain.gain.setTargetAtTime(this.musicMuted ? 0.0001 : 0.14, now + totalDuckSec - 0.15, 0.25);
      }

      this._playPaperSnap(now);

      if (isHero) {
        this._playAuthenticMorseV(now + 0.04, 780);
        [0, 0.045, 0.09, 0.135, 0.18].forEach((off, i) => this._playWarSnare(0.06 + i * 0.015, false, 0.44 + off));
        this._playCinemaBrass(392.00, 0.13, 0.20, 0.62);
        this._playCinemaBrass(523.25, 0.13, 0.22, 0.75);
        this._playCinemaBrass(659.25, 0.14, 0.24, 0.88);
        this._playCinemaBrass(783.99, 0.48, 0.24, 1.00);
        this._playTimpani(130.81, 0.50, 0.26);
      } else if (isAlert) {
        this._playAuthenticMorseV(now + 0.04, 860);
        const osc = ctx.createOscillator(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
        osc.type = "sawtooth"; lp.type = "lowpass"; lp.frequency.value = 980;
        osc.frequency.setValueAtTime(310, now + 0.56);
        osc.frequency.linearRampToValueAtTime(520, now + 0.82);
        osc.frequency.linearRampToValueAtTime(290, now + 1.06);
        g.gain.setValueAtTime(0.001, now + 0.56);
        g.gain.linearRampToValueAtTime(0.14, now + 0.68);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 1.08);
        osc.connect(lp).connect(g).connect(out);
        osc.start(now + 0.56); osc.stop(now + 1.10);
        this._playCinemaBrass(293.66, 0.20, 0.21, 0.60);
        this._playCinemaBrass(277.18, 0.38, 0.22, 0.82);
        this._playTimpani(73.42, 0.45, 0.28);
      } else {
        this._playAuthenticMorseV(now + 0.04, 740);
        [0, 0.045, 0.09, 0.135, 0.18].forEach((off, i) => this._playWarSnare(0.06 + i * 0.015, false, 0.44 + off));
        this._playCinemaBrass(349.23, 0.12, 0.20, 0.62);
        this._playCinemaBrass(466.16, 0.12, 0.22, 0.74);
        this._playCinemaBrass(587.33, 0.12, 0.24, 0.86);
        this._playCinemaBrass(698.46, 0.46, 0.25, 0.98);
        this._playTimpani(116.54, 0.48, 0.26);
      }
    }

    _playBrass(freq, dur, vol, bendTo = null, muteQ = 2.4, delay = 0) {
      const ctx = this.ctx;
      const out = this._out();
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const bp = ctx.createBiquadFilter();
      const g = ctx.createGain();

      osc.type = "sawtooth";
      osc2.type = "triangle";
      osc.frequency.setValueAtTime(freq, now);
      osc2.frequency.setValueAtTime(freq * 1.003, now); // Warm slight brass chorus!
      if (bendTo) {
        osc.frequency.setValueAtTime(freq, now + dur * 0.35);
        osc.frequency.exponentialRampToValueAtTime(bendTo, now + dur * 0.92);
        osc2.frequency.setValueAtTime(freq * 1.003, now + dur * 0.35);
        osc2.frequency.exponentialRampToValueAtTime(bendTo * 1.003, now + dur * 0.92);
      }

      bp.type = "bandpass";
      bp.frequency.setValueAtTime(Math.min(2500, freq * 3.0), now);
      bp.frequency.exponentialRampToValueAtTime(Math.min(1800, freq * 2.0), now + dur);
      bp.Q.value = muteQ;

      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(vol, now + 0.016);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);

      osc.connect(bp);
      osc2.connect(bp);
      bp.connect(g).connect(out);
      osc.start(now);
      osc2.start(now);
      osc.stop(now + dur + 0.03);
      osc2.stop(now + dur + 0.03);
    }

    _playTuba(freq, dur, vol) {
      const ctx = this.ctx;
      const out = this._out();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(freq, now);
      lp.type = "lowpass";
      lp.frequency.value = 420;
      g.gain.setValueAtTime(vol, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(lp).connect(g).connect(out);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    }

    _playSnare(vol = 0.11, tight = true, delay = 0) {
      const ctx = this.ctx;
      const out = this._out();
      const now = ctx.currentTime + delay;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = tight ? 2400 : 1700;
      bp.Q.value = 1.1;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + (tight ? 0.075 : 0.13));
      src.connect(bp).connect(g).connect(out);
      src.start(now);
      src.stop(now + (tight ? 0.085 : 0.14));
    }

    _playKick(vol = 0.22) {
      const ctx = this.ctx;
      const out = this._out();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(132, now);
      osc.frequency.exponentialRampToValueAtTime(44, now + 0.12);
      g.gain.setValueAtTime(vol, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(g).connect(out);
      osc.start(now);
      osc.stop(now + 0.15);
    }

    _playMenuBootcampStep(s) {
      const barStep = s % 16;

      // Punchy marching drums (boosted ~3x with master compressor!)
      if (barStep === 0 || barStep === 4 || barStep === 8 || barStep === 12) {
        this._playKick(0.22);
      }
      if (barStep === 2 || barStep === 6 || barStep === 10 || barStep === 14) {
        this._playSnare(0.115, true);
      }
      if (barStep === 13 || barStep === 15) {
        this._playSnare(0.08, true);
        if (barStep === 15) this._playSnare(0.10, true, 0.055);
      }

      // Warm bouncy oom-pah Tuba bassline
      const tuba = {
        0: 116.54, 4: 87.31, 8: 116.54, 12: 98.00,
        16: 116.54, 20: 87.31, 24: 130.81, 28: 87.31,
        32: 155.56, 36: 116.54, 40: 130.81, 44: 98.00,
        48: 116.54, 52: 103.83, 56: 98.00, 60: 87.31
      };
      if (tuba[s]) {
        this._playTuba(tuba[s], 0.25, 0.22);
      }

      // Loud, charismatic Military Bugle Trumpet -> cheeky ironic bend!
      const trumpet = {
        0: [349.23, 0.15],
        1: [466.16, 0.15],
        2: [587.33, 0.23],
        4: [466.16, 0.15],
        6: [587.33, 0.25],
        8: [698.46, 0.32],
        11: [622.25, 0.17],
        12: [587.33, 0.28, 554.37, 3.4],

        16: [466.16, 0.17],
        18: [523.25, 0.17],
        20: [587.33, 0.19],
        22: [622.25, 0.17],
        24: [587.33, 0.16],
        26: [523.25, 0.17],
        28: [466.16, 0.36, 440.0, 3.8],

        32: [622.25, 0.19],
        34: [622.25, 0.15],
        36: [587.33, 0.19],
        38: [554.37, 0.15],
        40: [523.25, 0.21],
        42: [587.33, 0.17],
        44: [698.46, 0.25],

        48: [587.33, 0.17],
        50: [523.25, 0.17],
        52: [466.16, 0.19],
        54: [392.00, 0.17],
        56: [466.16, 0.23],
        58: [523.25, 0.17],
        60: [466.16, 0.40, 493.88, 3.2]
      };

      const note = trumpet[s];
      if (note) {
        this._playBrass(note[0], note[1], 0.165, note[2] || null, note[3] || 2.3);
      }

      if (s >= 32 && (barStep === 4 || barStep === 12)) {
        this._playBrass(293.66, 0.12, 0.085, null, 2.0);
      }
    }

    // =========================================================================
    //  COMBAT & UI SOUND EFFECTS
    // =========================================================================
    playShot(heavy = false) {
      if (this.muted) return;
      const t = performance.now();
      if (t - this._lastShotMs < 55) return;
      this._lastShotMs = t;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const out = this._out();
      const now = ctx.currentTime;

      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = heavy ? 520 : 1250;
      const g = ctx.createGain();
      g.gain.setValueAtTime(heavy ? 0.18 : 0.09, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.15 : 0.06));
      src.connect(bp).connect(g).connect(out);
      src.start(now);
      src.stop(now + (heavy ? 0.16 : 0.07));

      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(heavy ? 180 : 320, now);
      osc.frequency.exponentialRampToValueAtTime(55, now + (heavy ? 0.14 : 0.05));
      og.gain.setValueAtTime(heavy ? 0.15 : 0.065, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.15 : 0.055));
      osc.connect(og).connect(out);
      osc.start(now);
      osc.stop(now + (heavy ? 0.16 : 0.06));
    }

    playExplosion(big = false) {
      if (this.muted) return;
      const t = performance.now();
      if (t - this._lastBoomMs < 85) return;
      this._lastBoomMs = t;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const out = this._out();
      const now = ctx.currentTime;
      const dur = big ? 0.48 : 0.26;

      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(big ? 620 : 880, now);
      lp.frequency.exponentialRampToValueAtTime(90, now + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(big ? 0.28 : 0.16, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(lp).connect(g).connect(out);
      src.start(now);
      src.stop(now + dur + 0.02);

      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(big ? 130 : 170, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + dur);
      og.gain.setValueAtTime(big ? 0.25 : 0.14, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(og).connect(out);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    }

    playCoin(pitchBoost = 0) {
      if (this.muted) return;
      const t = performance.now();
      if (t - this._lastCoinMs < 50) return;
      this._lastCoinMs = t;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const out = this._out();
      const now = ctx.currentTime;
      const base = 780 + Math.min(pitchBoost, 8) * 55;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(base, now);
      osc.frequency.setValueAtTime(base * 1.32, now + 0.045);
      g.gain.setValueAtTime(0.095, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(g).connect(out);
      osc.start(now);
      osc.stop(now + 0.16);
    }

    playBuild() {
      if (this.muted) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const out = this._out();
      const now = ctx.currentTime;
      [260, 390, 520].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "square";
        osc.frequency.setValueAtTime(freq, now + i * 0.055);
        g.gain.setValueAtTime(0.065, now + i * 0.055);
        g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.055 + 0.09);
        osc.connect(g).connect(out);
        osc.start(now + i * 0.055);
        osc.stop(now + i * 0.055 + 0.1);
      });
    }

    playWhistle() {
      if (this.muted) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const out = this._out();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const g = ctx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(2200, now);
      osc.frequency.linearRampToValueAtTime(2650, now + 0.12);
      osc.frequency.linearRampToValueAtTime(2350, now + 0.34);

      lfo.frequency.value = 34;
      lfoGain.gain.value = 110;
      lfo.connect(lfoGain).connect(osc.frequency);

      g.gain.setValueAtTime(0.11, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

      osc.connect(g).connect(out);
      osc.start(now);
      lfo.start(now);
      osc.stop(now + 0.39);
      lfo.stop(now + 0.39);
    }

    playCapture() {
      if (this.muted) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const out = this._out();
      const now = ctx.currentTime;
      [392, 493.88, 587.33, 783.99].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, now + i * 0.07);
        g.gain.setValueAtTime(0.11, now + i * 0.07);
        g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.07 + 0.22);
        osc.connect(g).connect(out);
        osc.start(now + i * 0.07);
        osc.stop(now + i * 0.07 + 0.23);
      });
    }

    playDash() {
      if (this.muted) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const out = this._out();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.14);
      g.gain.setValueAtTime(0.10, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(g).connect(out);
      osc.start(now);
      osc.stop(now + 0.16);
    }

    playSiren() {
      if (this.muted) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const out = this._out();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sawtooth";
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 1200;
      osc.frequency.setValueAtTime(360, now);
      osc.frequency.linearRampToValueAtTime(740, now + 0.55);
      osc.frequency.linearRampToValueAtTime(340, now + 1.15);
      g.gain.setValueAtTime(0.13, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
      osc.connect(lp).connect(g).connect(out);
      osc.start(now);
      osc.stop(now + 1.22);
    }

    // Vintage 1943 Press Camera Flashbulb ("CLICK-POOF!") + Paper Slap for Victory Front Page!
    playCameraFlash() {
      if (this.muted) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const out = this._out();
      const now = ctx.currentTime;

      // 1. Crisp mechanical shutter click
      const clk = ctx.createOscillator();
      const cg = ctx.createGain();
      clk.type = "square";
      clk.frequency.setValueAtTime(1450, now);
      clk.frequency.exponentialRampToValueAtTime(320, now + 0.032);
      cg.gain.setValueAtTime(0.14, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
      clk.connect(cg).connect(out);
      clk.start(now); clk.stop(now + 0.04);

      // 2. Classic magnesium flashbulb "POOF-SIZZLE!"
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(1900, now + 0.025);
      bp.frequency.exponentialRampToValueAtTime(520, now + 0.34);
      bp.Q.value = 0.85;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.001, now + 0.02);
      ng.gain.linearRampToValueAtTime(0.26, now + 0.045);
      ng.gain.exponentialRampToValueAtTime(0.0008, now + 0.38);
      src.connect(bp).connect(ng).connect(out);
      src.start(now + 0.02); src.stop(now + 0.40);

      // 3. Newspaper front-page spin snap
      this._playPaperSnap(now + 0.10);
    }

    // High-velocity vintage sniper rifle crack with snappy echo!
    playSniperCrack() {
      if (this.muted) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const out = this._out();
      const now = ctx.currentTime;

      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 1100;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      src.connect(hp).connect(g).connect(out);
      src.start(now); src.stop(now + 0.24);

      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(920, now);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.11);
      og.gain.setValueAtTime(0.16, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(og).connect(out);
      osc.start(now); osc.stop(now + 0.13);
    }

    // Hilarious 1943 Megaphone Orator Propaganda Speech — escalates in intensity at Lv1 -> Lv2 -> Lv3!
    playPropagandaSpeech(level = 1) {
      if (this.muted) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const out = this._out();
      const now = ctx.currentTime;
      const lv = Math.max(1, Math.min(3, level || 1));

      // Megaphone radio feedback chirp at start
      const fb = ctx.createOscillator();
      const fbg = ctx.createGain();
      fb.type = "sine";
      fb.frequency.setValueAtTime(1650 + lv * 180, now);
      fb.frequency.linearRampToValueAtTime(1320 + lv * 120, now + 0.09);
      fbg.gain.setValueAtTime(0.001, now);
      fbg.gain.linearRampToValueAtTime(0.075, now + 0.02);
      fbg.gain.exponentialRampToValueAtTime(0.0008, now + 0.11);
      fb.connect(fbg).connect(out);
      fb.start(now); fb.stop(now + 0.12);

      // Fiery Chaplin-style cartoon orator syllables through distorted megaphone bandpass!
      const patterns = {
        1: [
          [0.10, 0.11, 148, 720], [0.23, 0.09, 165, 980], [0.34, 0.15, 196, 1180],
          [0.54, 0.10, 155, 820], [0.66, 0.18, 220, 1320]
        ],
        2: [
          [0.09, 0.09, 165, 840], [0.19, 0.08, 196, 1080], [0.29, 0.12, 233, 1340],
          [0.45, 0.09, 185, 920], [0.55, 0.09, 220, 1220], [0.66, 0.12, 261, 1480],
          [0.82, 0.22, 293, 1640]
        ],
        3: [
          [0.08, 0.08, 185, 920], [0.17, 0.07, 220, 1200], [0.25, 0.08, 261, 1460],
          [0.35, 0.13, 311, 1720], [0.51, 0.08, 233, 1140], [0.60, 0.08, 277, 1520],
          [0.69, 0.09, 329, 1780], [0.80, 0.12, 349, 1880], [0.95, 0.28, 392, 2050]
        ]
      };

      const shaper = ctx.createWaveShaper();
      shaper.curve = this._getTubeCurve();
      const megaBp = ctx.createBiquadFilter();
      megaBp.type = "bandpass";
      megaBp.frequency.value = 1350 + lv * 140;
      megaBp.Q.value = 1.65;
      const megaGain = ctx.createGain();
      megaGain.gain.value = 0.22 + lv * 0.05;
      shaper.connect(megaBp).connect(megaGain).connect(out);

      for (const [off, dur, pitch, formant] of patterns[lv]) {
        const t = now + off;
        const osc = ctx.createOscillator();
        const fFilt = ctx.createBiquadFilter();
        const sg = ctx.createGain();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(pitch * 0.94, t);
        osc.frequency.linearRampToValueAtTime(pitch * (lv === 3 ? 1.16 : 1.08), t + dur * 0.65);
        osc.frequency.linearRampToValueAtTime(pitch * 0.98, t + dur);
        fFilt.type = "peaking";
        fFilt.frequency.value = formant;
        fFilt.Q.value = 3.2;
        fFilt.gain.value = 9;
        sg.gain.setValueAtTime(0.001, t);
        sg.gain.linearRampToValueAtTime(0.85, t + 0.015);
        sg.gain.exponentialRampToValueAtTime(0.001, t + dur);
        osc.connect(fFilt).connect(sg).connect(shaper);
        osc.start(t); osc.stop(t + dur + 0.02);
      }

      // Fist-pounding snare + dramatic rally brass chord + crowd cheer roar on Lv2/Lv3!
      const endOff = lv === 1 ? 0.86 : lv === 2 ? 1.06 : 1.24;
      this._playWarSnare(0.12 + lv * 0.03, true, endOff - 0.14);
      this._playCinemaBrass(lv === 3 ? 523.25 : (lv === 2 ? 440.0 : 392.0), 0.36, 0.14 + lv * 0.03, endOff - 0.05);
      if (lv >= 2) {
        // Vintage cartoon cheering crowd swell ("¡HURRA!")
        const crowd = ctx.createBufferSource();
        crowd.buffer = this.pinkBuffer;
        const cbp = ctx.createBiquadFilter();
        cbp.type = "bandpass";
        cbp.frequency.setValueAtTime(850, now + endOff);
        cbp.frequency.linearRampToValueAtTime(1450, now + endOff + 0.35);
        cbp.Q.value = 1.4;
        const cg = ctx.createGain();
        cg.gain.setValueAtTime(0.001, now + endOff);
        cg.gain.linearRampToValueAtTime(lv === 3 ? 0.22 : 0.14, now + endOff + 0.14);
        cg.gain.exponentialRampToValueAtTime(0.0008, now + endOff + (lv === 3 ? 0.95 : 0.62));
        crowd.connect(cbp).connect(cg).connect(out);
        crowd.start(now + endOff);
        crowd.stop(now + endOff + 1.0);
      }
    }
  }

  ns.Audio = new VintageAudio();
})(window.InkIron);
