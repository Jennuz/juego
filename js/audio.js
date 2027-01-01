// Sonido generado por código (sin archivos): público, golpes, silbato y goles.

export class GameAudio {
  constructor() {
    this.enabled = false; // apagado de fábrica: pensado para jugar sin molestar
    this.ctx = null;
    this.excitement = 0;
  }

  setEnabled(on) {
    this.enabled = on;
    if (on) this._ensure();
    if (this.ctx) {
      if (on) this.ctx.resume().catch(() => {});
      else this.ctx.suspend().catch(() => {});
    }
  }

  _ensure() {
    if (this.ctx) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.6;
    this.master.connect(ctx.destination);

    const len = ctx.sampleRate * 4;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // Murmullo del público: ruido filtrado con un vaivén lento
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 520;
    band.Q.value = 0.6;
    this.crowd = ctx.createGain();
    this.crowd.gain.value = 0.05;
    const wave = ctx.createGain();
    wave.gain.value = 1;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.23;
    const depth = ctx.createGain();
    depth.gain.value = 0.25;
    lfo.connect(depth).connect(wave.gain);
    src.connect(band).connect(wave).connect(this.crowd).connect(this.master);
    src.start();
    lfo.start();
  }

  get live() {
    return this.enabled && this.ctx && this.ctx.state === 'running';
  }

  /** 0 = tranquilo, 1 = ocasión de gol */
  setExcitement(v) {
    if (!this.live || Math.abs(v - this.excitement) < 0.04) return;
    this.excitement = v;
    this.crowd.gain.setTargetAtTime(0.05 + v * 0.13, this.ctx.currentTime, 0.5);
  }

  _burst(freq, q, peak, attack, decay, type = 'bandpass') {
    if (!this.live) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 2);
    src.stop(t + attack + decay + 0.05);
  }

  _tone(freq, to, peak, decay, type = 'sine', delay = 0) {
    if (!this.live) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(to, t + decay);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + decay + 0.05);
  }

  kick(power) {
    const k = Math.min(1, power / 30);
    this._tone(150 + k * 50, 48, 0.25 + k * 0.5, 0.12);
    this._burst(1800, 0.8, 0.05 + k * 0.12, 0.002, 0.04);
  }

  post() {
    this._tone(880, 820, 0.35, 0.5, 'triangle');
    this._tone(1370, 1300, 0.15, 0.4);
  }

  tackle() { this._burst(420, 0.7, 0.3, 0.004, 0.16); }

  gasp() { this._burst(700, 0.8, 0.28, 0.12, 1.1); }

  whistle(times = 1) {
    for (let i = 0; i < times; i++) {
      const long = i === times - 1 ? 0.55 : 0.22;
      this._tone(2350, 2300, 0.13, long, 'square', i * 0.34);
      this._tone(2420, 2380, 0.13, long, 'square', i * 0.34);
    }
  }

  goal(home) {
    this._burst(620, 0.5, home ? 0.95 : 0.35, 0.25, home ? 4 : 1.8);
    this._burst(1100, 0.6, home ? 0.45 : 0.12, 0.35, home ? 3.2 : 1.4);
  }
}
