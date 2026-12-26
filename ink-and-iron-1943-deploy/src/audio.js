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
        // Battle plays ZERO soundtrack music — pure authentic WWII battlefield soundscape!
        this.stopMusic();
        this._stopAmbience();
        if (this.ctx) this._startAmbience(this.mapId);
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
        this.ambienceGain.gain.setTargetAtTime(silent ? 0.0001 : 0.62, now, 0.2);
      }
      if (this.rumbleGain) {
        const heatTarget = silent ? 0.0001 : (0.14 + this.combatHeat * 0.24 + (this.situation === "blitz" ? 0.14 : 0));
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
      master.gain.value = silent ? 0.0001 : 0.62;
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
    //  MENU MUSIC SEQUENCER: LOUD & PUNCHY "BOOTCAMP IRONICO" (TRUMPETS + TUBA!)
    // =========================================================================
    _scheduleNextBeat() {
      if (!this.playingMusic || this.mode !== "menu") return;
      const bpm = 114;
      const swing = 0.08;
      const eighthMs = (60 / bpm / 2) * 1000;
      const factor = this.step % 2 === 0 ? 1 + swing : 1 - swing;

      if (!this.muted && !this.musicMuted && this.ctx && this.ctx.state === "running") {
        this._playMenuBootcampStep(this.step);
      }

      this.step = (this.step + 1) % 64;
      this.musicTimer = setTimeout(() => this._scheduleNextBeat(), eighthMs * factor);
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
