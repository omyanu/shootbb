// Authentic Acoustic Web Audio Foley Synthesizer for Beyblade X
// Models die-cast zinc-alloy metallic clacks, discrete plastic ripcord gear clicks,
// realistic polycarbonate stadium airflow gyro whir, toothed Xtreme Rail zip, and multi-bounce Burst clatter.

class BeyAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.noiseBuf = null;
    // Live stadium spin whir nodes (filtered airflow noise + subtle mechanical bearing whir)
    this.humNoise = null;
    this.humOsc = null;
    this.humBand = null;
    this.humGain = null;
    this.humToneGain = null;
    this._lastClashAt = 0;
  }

  ensure() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.noiseBuf) {
      const len = this.ctx.sampleRate * 2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      // Warm pink-tinted noise for realistic stadium polycarbonate acoustics
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + w * 0.029;
        b1 = 0.985 * b1 + w * 0.032;
        b2 = 0.950 * b2 + w * 0.048;
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + w * 0.18) * 1.4));
      }
      this.noiseBuf = buf;
    }
    return this.ctx;
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    if (!this.enabled) this.stopSpinHum();
  }

  // Crisp mechanical plastic detent click (UI / lock)
  playClick() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(2400, now);
    filt.Q.value = 5.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.022);
    src.connect(filt).connect(g).connect(ctx.destination);
    src.start(now, Math.random(), 0.03);
  }

  // Motorsport stadium start tone + authentic ripcord pull on GO SHOOT!
  playCountdown(step) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    const freq = step === 0 ? 1046.5 : 523.25;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(step === 0 ? 0.12 : 0.075, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (step === 0 ? 0.20 : 0.10));
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + (step === 0 ? 0.22 : 0.12));

    if (step === 0) this.playRipcord();
  }

  // Authentic accelerating plastic ripcord winder clicks ("zrrrrrr-TAK!")
  playRipcord(pitchScale = 1.0) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = 0.26 / Math.max(0.85, Math.min(1.25, pitchScale));
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);

    // Accelerating toothed gear clicks + final launcher release snap
    let phase = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const rate = (135 + t * t * 520) * pitchScale;
      phase += rate / ctx.sampleRate;
      const frac = phase % 1;
      const toothPulse = frac < 0.14 ? Math.sin((frac / 0.14) * Math.PI) : 0;
      const plasticGrain = (Math.random() * 2 - 1) * 0.25;
      const env = Math.pow(Math.sin(t * Math.PI), 0.55);
      data[i] = (toothPulse * 0.85 + plasticGrain * toothPulse) * env;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1750 * pitchScale, now);
    bp.frequency.exponentialRampToValueAtTime(3900 * pitchScale, now + dur);
    bp.Q.value = 2.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(bp).connect(g).connect(ctx.destination);
    src.start(now);

    this._plasticClack(now + dur * 0.88, 1650 * pitchScale, 0.18);
  }

  // Distinct tactile sound for GOOD / GREAT / PERFECT SHOOT launch tiers!
  playLaunchTier(tier = 'good') {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (tier === 'perfect') {
      this.playRipcord(1.30);
      // Explosive low punch + bright 3-note stadium hype fanfare chord!
      const sub = ctx.createOscillator();
      const sg = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(160, now + 0.04);
      sub.frequency.exponentialRampToValueAtTime(48, now + 0.28);
      sg.gain.setValueAtTime(0.26, now + 0.04);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.30);
      sub.connect(sg).connect(ctx.destination);
      sub.start(now + 0.04);
      sub.stop(now + 0.32);

      [587.33, 880, 1174.66].forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f, now + 0.06 + idx * 0.045);
        g.gain.setValueAtTime(0.11, now + 0.06 + idx * 0.045);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.34 + idx * 0.045);
        osc.connect(g).connect(ctx.destination);
        osc.start(now + 0.06 + idx * 0.045);
        osc.stop(now + 0.36 + idx * 0.045);
      });
    } else if (tier === 'great') {
      this.playRipcord(1.14);
      [523.25, 783.99].forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f, now + 0.06 + idx * 0.055);
        g.gain.setValueAtTime(0.085, now + 0.06 + idx * 0.055);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.24 + idx * 0.055);
        osc.connect(g).connect(ctx.destination);
        osc.start(now + 0.06 + idx * 0.055);
        osc.stop(now + 0.26 + idx * 0.055);
      });
    } else {
      this.playRipcord(0.98);
    }
  }

  // Hollow polycarbonate stadium landing thud + plastic tip tap
  playLanding() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const body = ctx.createOscillator();
    const bg = ctx.createGain();
    body.type = 'sine';
    body.frequency.setValueAtTime(195, now);
    body.frequency.exponentialRampToValueAtTime(72, now + 0.065);
    bg.gain.setValueAtTime(0.18, now);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    body.connect(bg).connect(ctx.destination);
    body.start(now);
    body.stop(now + 0.08);
    this._plasticClack(now, 1450, 0.15);
    // Tiny second micro-bounce tap
    this._plasticClack(now + 0.075, 1750, 0.07);
  }

  // Authentic die-cast zinc-alloy metal-on-metal Beyblade clash (modal ring + transient impulse + plastic body clack)
  playClash(intensity = 1.0) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Prevent audio clipping on low-end mobile speakers during rapid multi-hit scrapes
    if (now - this._lastClashAt < 0.035) return;
    this._lastClashAt = now;
    const power = Math.min(2.4, Math.max(0.45, intensity));
    const heavy = power >= 1.35;

    // 1. Razor-sharp 8ms metallic transient impact impulse
    const impLen = Math.floor(ctx.sampleRate * 0.014);
    const impBuf = ctx.createBuffer(1, impLen, ctx.sampleRate);
    const d = impBuf.getChannelData(0);
    for (let i = 0; i < impLen; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (impLen * 0.18));
    }
    const imp = ctx.createBufferSource();
    imp.buffer = impBuf;
    const impFilt = ctx.createBiquadFilter();
    impFilt.type = 'bandpass';
    impFilt.frequency.setValueAtTime(heavy ? 3600 : 4400, now);
    impFilt.Q.value = 1.4;
    const impG = ctx.createGain();
    impG.gain.setValueAtTime(Math.min(0.42, 0.18 * power), now);
    imp.connect(impFilt).connect(impG).connect(ctx.destination);
    imp.start(now);

    // 2. Real die-cast zinc alloy inharmonic modal frequencies (short, crisp metallic clink — NO long synth beep!)
    const base = 1780 + Math.random() * 240;
    const ratios = [1.0, 1.73, 2.61, 3.84];
    ratios.forEach((ratio, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base * ratio, now);
      const decay = (heavy ? 0.095 : 0.062) / (1 + idx * 0.45);
      g.gain.setValueAtTime((0.11 * Math.min(1.6, power)) / (idx + 1.1), now);
      g.gain.exponentialRampToValueAtTime(0.0006, now + decay);
      osc.connect(g).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + decay + 0.01);
    });

    // 3. Polycarbonate inner core clack + stadium bowl thump on heavy hits
    this._plasticClack(now, 880 + Math.random() * 180, Math.min(0.22, 0.10 * power));
    if (heavy) {
      const thump = ctx.createOscillator();
      const tg = ctx.createGain();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(155, now);
      thump.frequency.exponentialRampToValueAtTime(52, now + 0.085);
      tg.gain.setValueAtTime(0.22, now);
      tg.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      thump.connect(tg).connect(ctx.destination);
      thump.start(now);
      thump.stop(now + 0.10);
    }
  }

  // Authentic Beyblade X toothed pinion catching the Xtreme Rail ("BZZZZ-ZIP!")
  playXDash() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = 0.21;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);

    let phase = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const rate = 260 + t * 520; // high-speed gear pinion teeth biting the stadium rail
      phase += rate / ctx.sampleRate;
      const frac = phase % 1;
      const bite = frac < 0.22 ? Math.sin((frac / 0.22) * Math.PI) : 0;
      const air = (Math.random() * 2 - 1) * 0.3;
      data[i] = (bite * 0.8 + air * 0.35) * Math.sin(t * Math.PI);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(2100, now);
    filt.frequency.exponentialRampToValueAtTime(4800, now + dur);
    filt.Q.value = 2.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.26, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filt).connect(g).connect(ctx.destination);
    src.start(now);
  }

  // Subtle rubber/opposite-spin friction absorption hum
  playSpinSteal() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(900, now);
    filt.frequency.exponentialRampToValueAtTime(2400, now + 0.16);
    filt.Q.value = 6.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    src.connect(filt).connect(g).connect(ctx.destination);
    src.start(now, Math.random(), 0.20);
  }

  // Realistic low-RPM Blade rim scraping against stadium floor
  playScrape() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(2600 + Math.random() * 500, now);
    filt.Q.value = 3.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.07, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    src.connect(filt).connect(g).connect(ctx.destination);
    src.start(now, Math.random(), 0.08);
  }

  // Authentic Burst Finish: sharp ratchet unlock SNAP + metal impact + staggered 3-piece stadium floor clatter!
  playBurst() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Heavy initial clash + loud plastic latch pop
    this.playClash(2.3);
    this._plasticClack(now + 0.01, 2100, 0.30);

    // Staggered realistic floor clatter as Blade (heavy metal), Ratchet (plastic), and Bit bounce & settle!
    setTimeout(() => { if (this.enabled) this.playClash(0.75); }, 115);
    setTimeout(() => { if (this.enabled) this._plasticClack(this.ctx.currentTime, 1550, 0.16); }, 195);
    setTimeout(() => { if (this.enabled) this._plasticClack(this.ctx.currentTime, 2300, 0.11); }, 290);
    setTimeout(() => { if (this.enabled) this._plasticClack(this.ctx.currentTime, 1850, 0.06); }, 390);
  }

  // Over / Xtreme pocket wall knock + short stadium horn chord
  playKO(isXtreme = false) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Hollow plastic pocket wall clunk
    this._plasticClack(now, 640, 0.24);
    this._plasticClack(now + 0.08, 920, 0.13);

    const notes = isXtreme ? [587.33, 880, 1174.66] : [523.25, 659.25];
    notes.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + 0.05 + i * 0.06);
      g.gain.setValueAtTime(0.095, now + 0.05 + i * 0.06);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28 + i * 0.06);
      osc.connect(g).connect(ctx.destination);
      osc.start(now + 0.05 + i * 0.06);
      osc.stop(now + 0.30 + i * 0.06);
    });
  }

  _plasticClack(when, freq = 1400, amp = 0.15) {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(freq, when);
    bp.Q.value = 3.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp, when);
    g.gain.exponentialRampToValueAtTime(0.0008, when + 0.028);
    src.connect(bp).connect(g).connect(ctx.destination);
    src.start(when, Math.random(), 0.04);
  }

  // Authentic continuous stadium gyro whir (smooth filtered airflow noise + gentle resonant bearing hum — NO buzzy sawtooth!)
  updateSpinHum(rpm) {
    if (!this.enabled || rpm < 220) {
      this.stopSpinHum();
      return;
    }
    const ctx = this.ensure();
    if (!ctx) return;
    if (!this.humNoise) {
      this.humNoise = ctx.createBufferSource();
      this.humNoise.buffer = this.noiseBuf;
      this.humNoise.loop = true;

      this.humBand = ctx.createBiquadFilter();
      this.humBand.type = 'bandpass';
      this.humBand.Q.value = 1.9;

      this.humGain = ctx.createGain();
      this.humGain.gain.value = 0.0;

      this.humNoise.connect(this.humBand).connect(this.humGain).connect(ctx.destination);
      this.humNoise.start();

      // Very subtle aerodynamic blade whir harmonic (sine, never harsh!)
      this.humOsc = ctx.createOscillator();
      this.humOsc.type = 'sine';
      this.humToneGain = ctx.createGain();
      this.humToneGain.gain.value = 0.0;
      this.humOsc.connect(this.humToneGain).connect(ctx.destination);
      this.humOsc.start();
    }
    const norm = Math.min(1.25, rpm / 9000);
    const now = ctx.currentTime;
    this.humBand.frequency.setTargetAtTime(520 + norm * 1650, now, 0.06);
    this.humGain.gain.setTargetAtTime(0.055 * Math.min(1, norm), now, 0.08);
    this.humOsc.frequency.setTargetAtTime(160 + norm * 240, now, 0.06);
    this.humToneGain.gain.setTargetAtTime(0.011 * Math.min(1, norm), now, 0.08);
  }

  stopSpinHum() {
    if (this.humNoise) {
      try { this.humNoise.stop(); this.humNoise.disconnect(); } catch {}
      this.humNoise = null;
      this.humBand = null;
      this.humGain = null;
    }
    if (this.humOsc) {
      try { this.humOsc.stop(); this.humOsc.disconnect(); } catch {}
      this.humOsc = null;
      this.humToneGain = null;
    }
  }
}

export const sfx = new BeyAudio();
