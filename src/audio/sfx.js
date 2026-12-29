// Procedural Web Audio API synthesizer for authentic metallic Beyblade clashes,
// ripcord launch, Xtreme Rail zip, Burst shatter, and live RPM gyro hum.

class BeyAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.humOsc = null;
    this.humGain = null;
    this.humFilter = null;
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
    return this.ctx;
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    if (!this.enabled) this.stopSpinHum();
  }

  playClick() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.04);
    g.gain.setValueAtTime(0.06, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  playCountdown(step) {
    // step: 3, 2, 1, 0 (GO SHOOT!)
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = step === 0 ? 'sawtooth' : 'square';
    const freq = step === 0 ? 880 : 440;
    osc.frequency.setValueAtTime(freq, now);
    if (step === 0) osc.frequency.exponentialRampToValueAtTime(1320, now + 0.16);
    g.gain.setValueAtTime(step === 0 ? 0.14 : 0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (step === 0 ? 0.28 : 0.14));
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + (step === 0 ? 0.3 : 0.16));

    if (step === 0) this.playRipcord();
  }

  playRipcord() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * 0.24);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const tooth = Math.sin(t * 280 * (1 + t * 1.4)) > 0 ? 1 : -1;
      data[i] = (Math.random() * 0.4 + tooth * 0.6) * Math.sin(t * Math.PI);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(900, now);
    filt.frequency.exponentialRampToValueAtTime(3400, now + 0.22);
    filt.Q.value = 3.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    src.connect(filt).connect(g).connect(ctx.destination);
    src.start(now);
  }

  playScrape() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * 0.08);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      d[i] = (Math.random() * 2 - 1) * Math.sin(t * Math.PI) * 0.7;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(2200, now);
    filt.Q.value = 2.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.065, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    src.connect(filt).connect(g).connect(ctx.destination);
    src.start(now);
  }

  playLanding() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.09);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  playClash(intensity = 1.0) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const amp = Math.min(0.32, 0.08 + intensity * 0.11);
    const heavy = intensity >= 1.35;

    // Metallic inharmonic die-cast alloy ring + heavy sub-thud on violent impacts
    const freqs = heavy
      ? [1180 + Math.random() * 260, 2320 + Math.random() * 420, 3860 + Math.random() * 640, 5200]
      : [1480 + Math.random() * 360, 2740 + Math.random() * 520, 4120 + Math.random() * 640];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.84, now + (heavy ? 0.22 : 0.14));
      g.gain.setValueAtTime(amp / (idx + 1.15), now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + (heavy ? 0.19 : 0.11) + idx * 0.03);
      osc.connect(g).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + (heavy ? 0.28 : 0.18));
    });

    if (heavy) {
      const thud = ctx.createOscillator();
      const tg = ctx.createGain();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(140, now);
      thud.frequency.exponentialRampToValueAtTime(42, now + 0.14);
      tg.gain.setValueAtTime(0.24, now);
      tg.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      thud.connect(tg).connect(ctx.destination);
      thud.start(now);
      thud.stop(now + 0.18);
    }

    // Crisp transient spark crack
    const len = Math.floor(ctx.sampleRate * 0.045);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.25));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filt = ctx.createBiquadFilter();
    filt.type = 'highpass';
    filt.frequency.value = 1800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp * 0.9, now);
    src.connect(filt).connect(g).connect(ctx.destination);
    src.start(now);
  }

  playXDash() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Signature Beyblade X toothed gear-rail zip + turbine acceleration whine!
    const len = Math.floor(ctx.sampleRate * 0.22);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const tooth = Math.sin(t * 390 * (1 + t * 1.9)) > 0 ? 1 : -1;
      data[i] = (tooth * 0.72 + (Math.random() * 2 - 1) * 0.28) * Math.sin(t * Math.PI);
    }
    const zip = ctx.createBufferSource();
    zip.buffer = buf;
    const zipFilt = ctx.createBiquadFilter();
    zipFilt.type = 'bandpass';
    zipFilt.frequency.setValueAtTime(1400, now);
    zipFilt.frequency.exponentialRampToValueAtTime(4800, now + 0.21);
    zipFilt.Q.value = 3.2;
    const zg = ctx.createGain();
    zg.gain.setValueAtTime(0.20, now);
    zg.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    zip.connect(zipFilt).connect(zg).connect(ctx.destination);
    zip.start(now);

    const osc = ctx.createOscillator();
    const filt = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(1780, now + 0.24);
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(1200, now);
    filt.frequency.exponentialRampToValueAtTime(4400, now + 0.24);
    filt.Q.value = 4;
    g.gain.setValueAtTime(0.13, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(filt).connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  playSpinSteal() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(480, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.22);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  playBurst() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Heavy sub snap + metallic shatter
    const sub = ctx.createOscillator();
    const sg = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(190, now);
    sub.frequency.exponentialRampToValueAtTime(36, now + 0.34);
    sg.gain.setValueAtTime(0.32, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    sub.connect(sg).connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 0.38);

    this.playClash(2.2);
    setTimeout(() => this.playClash(1.4), 55);
  }

  playKO(isXtreme = false) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = isXtreme ? [523.25, 659.25, 783.99, 1046.5] : [440, 554.37, 659.25];
    notes.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + i * 0.065);
      g.gain.setValueAtTime(0.13, now + i * 0.065);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.065 + 0.28);
      osc.connect(g).connect(ctx.destination);
      osc.start(now + i * 0.065);
      osc.stop(now + i * 0.065 + 0.3);
    });
  }

  updateSpinHum(rpm) {
    if (!this.enabled || rpm < 200) {
      this.stopSpinHum();
      return;
    }
    const ctx = this.ensure();
    if (!ctx) return;
    if (!this.humOsc) {
      this.humOsc = ctx.createOscillator();
      this.humFilter = ctx.createBiquadFilter();
      this.humGain = ctx.createGain();
      this.humOsc.type = 'sawtooth';
      this.humFilter.type = 'bandpass';
      this.humFilter.Q.value = 3.2;
      this.humGain.gain.value = 0.0;
      this.humOsc.connect(this.humFilter).connect(this.humGain).connect(ctx.destination);
      this.humOsc.start();
    }
    const norm = Math.min(1.2, rpm / 9000);
    const now = ctx.currentTime;
    this.humOsc.frequency.setTargetAtTime(95 + norm * 175, now, 0.06);
    this.humFilter.frequency.setTargetAtTime(340 + norm * 920, now, 0.06);
    this.humGain.gain.setTargetAtTime(0.028 * Math.min(1, norm), now, 0.08);
  }

  stopSpinHum() {
    if (this.humOsc) {
      try {
        this.humOsc.stop();
        this.humOsc.disconnect();
      } catch {}
      this.humOsc = null;
      this.humFilter = null;
      this.humGain = null;
    }
  }
}

export const sfx = new BeyAudio();
