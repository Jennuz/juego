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

  _ensure(given) {
    if (this.ctx) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx && !given) return;
    const ctx = given || new Ctx();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.6;
    // Evita que se sature cuando coinciden gol, cantos y tambores
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -14;
    limit.ratio.value = 8;
    this.master.connect(limit).connect(ctx.destination);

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
    // Segunda capa, más aguda: voces sueltas
    const far = ctx.createBufferSource();
    far.buffer = this.noise;
    far.loop = true;
    far.playbackRate.value = 0.8;
    const high = ctx.createBiquadFilter();
    high.type = 'bandpass';
    high.frequency.value = 1250;
    high.Q.value = 1.4;
    const soft = ctx.createGain();
    soft.gain.value = 0.3;
    far.connect(high).connect(soft).connect(this.crowd);
    far.start();
    if (this.rainOn) this.setRain(true);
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

  _burst(freq, q, peak, attack, decay, type = 'bandpass', delay = 0) {
    if (!this.live) return;
    const t = this.ctx.currentTime + delay;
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

  /** Lluvia de fondo, suave. */
  setRain(on) {
    this.rainOn = on;
    if (!this.ctx) return;
    if (!this.rain) {
      if (!on) return;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = this.ctx.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = 2600;
      this.rain = this.ctx.createGain();
      this.rain.gain.value = 0;
      src.connect(f).connect(this.rain).connect(this.master);
      src.start();
    }
    this.rain.gain.setTargetAtTime(on ? 0.035 : 0, this.ctx.currentTime, 0.4);
  }

  /** La hinchada aplaude en ritmo cada cierto tiempo. */
  update(dt) {
    if (!this.live) return;
    this.nextChant = (this.nextChant ?? 9) - dt;
    if (this.nextChant > 0) return;
    this.nextChant = 17 + Math.random() * 15;
    this.chant = (this.chant || 0) + 1;
    if (this.chant % 2) { this.sing(); return; }
    const beat = [0, 0.5, 1, 1.25, 1.5, 2, 2.25, 2.5, 2.75, 3, 3.5];
    for (let bar = 0; bar < 2; bar++) {
      for (const b of beat) {
        const at = (bar * 4 + b) * 0.42 + Math.random() * 0.015;
        this._burst(1500, 0.9, 0.11, 0.004, 0.07, 'bandpass', at);
        if (b % 1 === 0) this._tone(95, 58, 0.16, 0.16, 'sine', at);
      }
    }
  }

  /** Muchas gargantas con una misma nota: la vocal la dan dos filtros. */
  _voices(freq, to, peak, attack, hold, delay = 0, vowel = [480, 860]) {
    if (!this.live) return;
    const t = this.ctx.currentTime + delay;
    const end = t + attack + hold + 0.16;
    const out = this.ctx.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.linearRampToValueAtTime(peak, t + attack);
    out.gain.setValueAtTime(peak, t + attack + hold);
    out.gain.linearRampToValueAtTime(0.0001, end);
    out.connect(this.master);
    const forms = vowel.map((f) => {
      const b = this.ctx.createBiquadFilter();
      b.type = 'bandpass';
      b.frequency.value = f;
      b.Q.value = 3.2;
      b.connect(out);
      return b;
    });
    for (const [k, late] of [[0.988, 0.03], [1, 0], [1.011, 0.05], [0.5, 0.02]]) {
      const o = this.ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(freq * k, t + late);
      o.frequency.linearRampToValueAtTime(to * k, end);
      forms.forEach((b) => o.connect(b));
      o.start(t + late);
      o.stop(end + 0.05);
    }
  }

  /** Canto de la hinchada con bombo, melodía propia. */
  sing() {
    const beat = 0.46;
    const tune = [[0, 196, 1], [1, 220, 1], [2, 247, 1.5], [3.5, 220, 0.5], [4, 196, 1], [5, 165, 1], [6, 196, 2],
      [8, 220, 1], [9, 247, 1], [10, 294, 1.5], [11.5, 247, 0.5], [12, 220, 1], [13, 247, 1], [14, 196, 2]];
    for (const [at, f, len] of tune) this._voices(f, f * 0.99, 0.17, 0.07, len * beat - 0.2, at * beat);
    for (let i = 0; i < 16; i++) {
      this._tone(92, 55, i % 4 ? 0.1 : 0.19, 0.18, 'sine', i * beat);
      if (i % 2) this._burst(1500, 0.9, 0.07, 0.004, 0.07, 'bandpass', i * beat);
    }
  }

  /** ¡Uuuh! de ocasión perdida. */
  ooh() {
    this._voices(262, 175, 0.34, 0.12, 0.75, 0, [330, 760]);
    this._burst(520, 0.8, 0.2, 0.15, 1.1);
  }

  ole() { this._voices(247, 262, 0.2, 0.05, 0.1, 0, [480, 900]); this._voices(330, 294, 0.24, 0.04, 0.28, 0.2, [560, 1700]); }

  /** Aplausos sueltos. */
  clap(strength = 1) {
    for (let i = 0; i < 34; i++) this._burst(1300 + Math.random() * 900, 1.1, 0.05 * strength * (0.5 + Math.random()), 0.003, 0.05, 'bandpass', Math.random() * 1.7);
  }

  /** El balón en la red. */
  net() { this._burst(3200, 0.6, 0.2, 0.01, 0.3); }

  /** Silbidos y abucheo tras una falta del rival. */
  boo() {
    this._burst(260, 1.4, 0.6, 0.35, 1.7);
    this._tone(1900, 2500, 0.03, 0.6, 'sine', 0.2);
    this._tone(2100, 2700, 0.025, 0.5, 'sine', 0.55);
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
