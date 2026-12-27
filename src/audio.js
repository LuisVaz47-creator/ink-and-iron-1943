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

    setSituation(situation, combatHeat = 0) {
      this.situation = situation || "skirmish";
      this.combatHeat = Math.max(0, Math.min(1, combatHeat));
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
    //  MUSIC SEQUENCER: MENU BOOTCAMP MARCH + 4 UNIQUE MAP SOUNDTRACKS!
    // =========================================================================
    _scheduleNextBeat() {
      if (!this.playingMusic || (this.mode !== "menu" && this.mode !== "battle")) return;

      let bpm = 114;
      let swing = 0.08;
      if (this.mode === "battle") {
        const blitzBoost = this.situation === "blitz" ? 12 : (this.combatHeat > 0.45 ? 5 : 0);
        if (this.mapId === "clocktower") {
          bpm = 130 + blitzBoost; swing = 0.14; // Brisk Parisian café jazz-march!
        } else if (this.mapId === "snowforest") {
          bpm = 92 + blitzBoost;  swing = 0.04; // Creeping snowy forest stealth!
        } else if (this.mapId === "harbor44") {
          bpm = 108 + blitzBoost; swing = 0.16; // Smoky 1940s noir harbor swing!
        } else {
          bpm = 118 + blitzBoost; swing = 0.08; // Grand Front bridge heroic-goofy march!
        }
      }

      const eighthMs = (60 / bpm / 2) * 1000;
      const factor = this.step % 2 === 0 ? 1 + swing : 1 - swing;

      if (!this.muted && !this.musicMuted && this.ctx && this.ctx.state === "running") {
        if (this.mode === "menu") {
          this._playMenuBootcampStep(this.step);
        } else if (this.mapId === "clocktower") {
          this._playFrenchTownStep(this.step);
        } else if (this.mapId === "snowforest") {
          this._playSnowForestStep(this.step);
        } else if (this.mapId === "harbor44") {
          this._playNoirHarborStep(this.step);
        } else {
          this._playGrandFrontStep(this.step);
        }
      }

      this.step = (this.step + 1) % 64;
      this.musicTimer = setTimeout(() => this._scheduleNextBeat(), eighthMs * factor);
    }

    // French Musette Accordion reed synth (warm detuned reeds for Plaza del Reloj!)
    _playAccordion(freq, dur, vol) {
      const ctx = this.ctx;
      const out = this._out();
      const now = ctx.currentTime;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = Math.min(2600, freq * 2.4);
      bp.Q.value = 1.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(vol, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      bp.connect(g).connect(out);
      [0.996, 1.004].forEach((det) => {
        const osc = ctx.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(freq * det, now);
        osc.connect(bp);
        osc.start(now);
        osc.stop(now + dur + 0.03);
      });
    }

    // Sneaky cartoon Pizzicato / Woodwind Pluck (for Bosque de Tinta Blanca!)
    _playPluck(freq, dur, vol, wave = "triangle") {
      const ctx = this.ctx;
      const out = this._out();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, now);
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(freq * 4.5, now);
      lp.frequency.exponentialRampToValueAtTime(freq * 1.3, now + dur);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(vol, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      osc.connect(lp).connect(g).connect(out);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    }

    // Shimmering icy Celesta / Glockenspiel bell (snowy eerie atmosphere!)
    _playBell(freq, dur, vol) {
      const ctx = this.ctx;
      const out = this._out();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(vol, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0006, now + dur);
      osc.connect(g).connect(out);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    }

    // Brushed jazz ride / hi-hat (for French City & Noir Harbor!)
    _playBrush(vol = 0.045, open = false) {
      const ctx = this.ctx;
      const out = this._out();
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 5200;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + (open ? 0.14 : 0.05));
      src.connect(hp).connect(g).connect(out);
      src.start(now);
      src.stop(now + (open ? 0.15 : 0.06));
    }

    // 1) GRAN FRENTE 1944 (Río y Puentes): Heroic-Goofy Bridge Troop March (C Major / Mixolydian)
    _playGrandFrontStep(s) {
      const b = s % 16;
      const hot = this.combatHeat > 0.38 || this.situation === "blitz";
      if (b === 0 || b === 4 || b === 8 || b === 12) this._playKick(hot ? 0.14 : 0.10);
      if (b === 2 || b === 6 || b === 10 || b === 14) this._playSnare(hot ? 0.075 : 0.05, true);
      if (hot && (b === 7 || b === 15)) this._playSnare(0.055, true, 0.045);

      const tuba = {
        0: 130.81, 4: 98.00, 8: 130.81, 12: 110.00,
        16: 130.81, 20: 98.00, 24: 116.54, 28: 98.00,
        32: 174.61, 36: 130.81, 40: 146.83, 44: 98.00,
        48: 130.81, 52: 116.54, 56: 110.00, 60: 98.00
      };
      if (tuba[s]) this._playTuba(tuba[s], 0.24, 0.145);

      // Whistling-march inspired heroic brass with goofy cartoon slide bends!
      const lead = {
        0: [523.25, 0.20], 2: [659.25, 0.16], 4: [783.99, 0.24], 7: [659.25, 0.14],
        8: [587.33, 0.18], 10: [659.25, 0.16], 12: [523.25, 0.30, 493.88, 3.2],
        16: [523.25, 0.16], 18: [587.33, 0.16], 20: [659.25, 0.20], 22: [698.46, 0.16],
        24: [783.99, 0.22], 26: [698.46, 0.15], 28: [587.33, 0.34, 554.37, 3.5],
        32: [698.46, 0.20], 34: [783.99, 0.16], 36: [880.00, 0.22], 38: [783.99, 0.16],
        40: [659.25, 0.18], 42: [587.33, 0.16], 44: [523.25, 0.24],
        48: [587.33, 0.16], 50: [659.25, 0.16], 52: [698.46, 0.18], 54: [783.99, 0.16],
        56: [659.25, 0.20], 58: [587.33, 0.16], 60: [523.25, 0.36, 554.37, 3.0]
      };
      if (lead[s]) this._playBrass(lead[s][0], lead[s][1], 0.105, lead[s][2] || null, lead[s][3] || 2.4);
      // Cheeky marching piccolo fife chirp on phrase turns
      if (s === 14 || s === 46) this._playBell(1046.5, 0.14, 0.045);
      if (s === 15 || s === 47) this._playBell(1318.5, 0.16, 0.045);
    }

    // 2) PLAZA DEL RELOJ (Pueblo Francés): Lively French Accordion Café-Swing Under Fire!
    _playFrenchTownStep(s) {
      const b = s % 16;
      const hot = this.combatHeat > 0.38 || this.situation === "blitz";
      if (b === 0 || b === 4 || b === 8 || b === 12) this._playKick(0.10);
      if (b === 2 || b === 6 || b === 10 || b === 14) this._playBrush(hot ? 0.06 : 0.042, b === 6 || b === 14);
      if (hot && (b === 4 || b === 12)) this._playSnare(0.055, true);

      // Bouncing Parisian gypsy-jazz upright bass (D minor -> F major -> A7!)
      const bass = {
        0: 146.83, 4: 110.00, 8: 146.83, 12: 130.81,
        16: 116.54, 20: 146.83, 24: 110.00, 28: 98.00,
        32: 174.61, 36: 130.81, 40: 146.83, 44: 110.00,
        48: 116.54, 52: 110.00, 56: 98.00, 60: 110.00
      };
      if (bass[s]) this._playPluck(bass[s], 0.24, 0.16, "triangle");

      // Jaunty French Musette Accordion melody (fast, bustling city energy!)
      const acc = {
        0: [587.33, 0.15], 2: [659.25, 0.13], 3: [698.46, 0.13], 4: [880.00, 0.22],
        6: [698.46, 0.15], 8: [659.25, 0.16], 10: [587.33, 0.15], 12: [554.37, 0.24],
        16: [587.33, 0.15], 18: [698.46, 0.15], 20: [783.99, 0.20], 22: [698.46, 0.14],
        24: [659.25, 0.18], 26: [587.33, 0.14], 28: [440.00, 0.26],
        32: [698.46, 0.18], 34: [783.99, 0.14], 36: [880.00, 0.22], 38: [932.33, 0.14],
        40: [880.00, 0.16], 42: [783.99, 0.14], 44: [698.46, 0.22],
        48: [659.25, 0.15], 50: [698.46, 0.14], 52: [587.33, 0.18], 54: [554.37, 0.14],
        56: [440.00, 0.18], 58: [554.37, 0.14], 60: [587.33, 0.30]
      };
      if (acc[s]) this._playAccordion(acc[s][0], acc[s][1], 0.088);

      // Playful goofy muted-trumpet Parisian horn replies!
      if (s === 14) this._playBrass(440.00, 0.20, 0.095, 466.16, 3.8);
      if (s === 30) this._playBrass(554.37, 0.24, 0.095, 587.33, 3.6);
      if (s === 46) this._playBrass(659.25, 0.20, 0.095, 622.25, 3.6);
      if (s === 62) this._playBrass(587.33, 0.22, 0.095, 659.25, 3.2);
    }

    // 3) BOSQUE DE TINTA BLANCA (Lago Helado): Calm, Creepy-Goofy Snowy Stealth! (E Harmonic Minor)
    _playSnowForestStep(s) {
      const b = s % 16;
      const hot = this.combatHeat > 0.42 || this.situation === "blitz";
      // Subtle heartbeat timpani in calm snow; tense military drum in combat
      if (b === 0 || (hot && b === 8)) this._playKick(hot ? 0.12 : 0.075);
      if (hot && (b === 4 || b === 12)) this._playSnare(0.045, false);

      // Sneaky tiptoe bassoon/tuba stealth walk
      const stealthBass = {
        0: 82.41, 4: 98.00, 8: 110.00, 12: 123.47,
        16: 82.41, 20: 98.00, 24: 116.54, 28: 110.00,
        32: 98.00, 36: 123.47, 40: 130.81, 44: 123.47,
        48: 110.00, 52: 98.00, 56: 92.50, 60: 82.41
      };
      if (stealthBass[s]) this._playTuba(stealthBass[s], 0.22, 0.12);

      // Classic 1930s cartoon tiptoe pizzicato strings (spooky trees + playful creep!)
      const pizz = {
        0: 329.63, 2: 349.23, 4: 392.00, 6: 329.63,
        8: 493.88, 12: 466.16, 14: 392.00,
        16: 329.63, 18: 392.00, 20: 493.88, 22: 523.25,
        24: 493.88, 28: 440.00,
        32: 392.00, 34: 440.00, 36: 493.88, 38: 523.25,
        40: 587.33, 42: 523.25, 44: 493.88,
        48: 440.00, 50: 392.00, 52: 369.99, 54: 329.63,
        56: 311.13, 60: 329.63
      };
      if (pizz[s]) this._playPluck(pizz[s], 0.16, 0.095, "triangle");

      // Eerie icy winter celesta bells echoing through the snowy pines
      if (s === 8 || s === 40) this._playBell(987.77, 0.75, 0.055);
      if (s === 24 || s === 56) this._playBell(1244.51, 0.75, 0.050);
      if (s === 60) this._playBell(1318.51, 0.90, 0.055);

      // Goofy "uh-oh, something in the snow!" muted trombone slide!
      if (s === 12) this._playBrass(246.94, 0.34, 0.085, 220.00, 4.0);
      if (s === 28) this._playBrass(233.08, 0.36, 0.085, 207.65, 4.0);
      if (s === 58) this._playBrass(246.94, 0.32, 0.085, 261.63, 3.6);
    }

    // 4) MUELLE 44 NOCTURNO (Barcos y Rieles): Smoky 1940s Noir Detective Swing (A Minor Blues!)
    _playNoirHarborStep(s) {
      const b = s % 16;
      const hot = this.combatHeat > 0.38 || this.situation === "blitz";
      if (b === 0 || b === 8) this._playKick(0.11);
      if (b === 0 || b === 4 || b === 6 || b === 8 || b === 12 || b === 14) {
        this._playBrush(b === 6 || b === 14 ? 0.052 : 0.036, b === 6 || b === 14);
      }
      if (hot && (b === 4 || b === 12)) this._playSnare(0.055, false);

      // Slinky walking noir double-bass (A minor blues)
      const walk = {
        0: 110.00, 4: 130.81, 8: 146.83, 12: 155.56,
        16: 164.81, 20: 146.83, 24: 130.81, 28: 123.47,
        32: 146.83, 36: 164.81, 40: 174.61, 44: 164.81,
        48: 110.00, 52: 130.81, 56: 164.81, 60: 103.83
      };
      if (walk[s]) this._playPluck(walk[s], 0.28, 0.165, "sawtooth");

      // Sly muted noir trumpet / saxophone melody with cheeky cartoon wah-bends!
      const noir = {
        0: [440.00, 0.24], 3: [523.25, 0.18], 6: [587.33, 0.24],
        10: [622.25, 0.22, 587.33, 4.2], 12: [523.25, 0.28],
        18: [440.00, 0.20], 20: [392.00, 0.18], 24: [440.00, 0.36, 415.30, 3.8],
        32: [587.33, 0.24], 35: [659.25, 0.18], 38: [698.46, 0.22],
        42: [659.25, 0.24, 622.25, 4.0], 44: [587.33, 0.26],
        48: [523.25, 0.20], 51: [440.00, 0.18], 54: [392.00, 0.18],
        56: [329.63, 0.24], 60: [440.00, 0.42, 466.16, 3.6]
      };
      if (noir[s]) this._playBrass(noir[s][0], noir[s][1], 0.095, noir[s][2] || null, noir[s][3] || 3.4);

      // Subtle smoky dock vibraphone accent on bar 1 & 3
      if (s === 0 || s === 32) this._playBell(659.25, 0.55, 0.032);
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
  }

  ns.Audio = new VintageAudio();
})(window.InkIron);
