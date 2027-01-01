// Graba los últimos segundos de juego y los repite por tomas, como en la tele: goleador de cerca y luego el arco.
import { HALF_L } from './pitch.js';

const SECONDS = 3.6;
// Giros de huesos que usa el animador de los robots
const TRACKS = [
  ['legL', 'x'], ['legR', 'x'], ['shinL', 'x'], ['shinR', 'x'], ['armL', 'x'], ['armL', 'z'],
  ['armR', 'x'], ['armR', 'z'], ['foreL', 'x'], ['foreR', 'x'], ['head', 'x'], ['head', 'y'], ['hips', 'y']
];

export class Replay {
  constructor(game) {
    this.game = game;
    this.clear();
  }

  /** Recuerda cuándo y quién remató. */
  mark(shooter) { this.shot = { t: this.time, root: shooter.ent.root }; }

  clear() {
    this.shot = null;
    this.frames = [];
    this.time = 0;
  }

  record(dt) {
    this.time += dt;
    const last = this.frames[this.frames.length - 1];
    if (last && this.time - last.t < 1 / 40) return;
    const { ball, cast } = this.game;
    const v = [ball.position.x, ball.position.y, ball.position.z];
    const q = ball.rotationQuaternion;
    v.push(q.x, q.y, q.z, q.w);
    for (const a of cast) {
      const r = a.ent.root;
      const p = a.ent.glbPivot;
      v.push(r.position.x, r.position.z, r.rotation.y);
      if (!p) continue;
      v.push(p.position.y, p.rotation.x, p.rotation.y, p.rotation.z);
      const b = a.ent.animator.bones;
      for (const [bone, axis] of a.ent.animator.tracks || TRACKS) v.push((b[bone].rotationQuaternion || b[bone].rotation)[axis]);
    }
    this.frames.push({ t: this.time, v });
    while (this.frames[0].t < this.time - SECONDS) this.frames.shift();
  }

  /** Prepara la repetición. Devuelve false si no hay material suficiente. */
  begin() {
    const size = this.frames.length && this.frames[this.frames.length - 1].v.length;
    this.frames = this.frames.filter((f) => f.v.length === size);
    if (this.frames.length < 40) return false;
    const end = this.frames[this.frames.length - 1].v;
    this.side = end[0] >= 0 ? 1 : -1;
    this.end = end[2] >= 0 ? 1 : -1;
    const first = this.frames[0].t;
    const last = this.frames[this.frames.length - 1].t;
    const kick = this.shot && this.shot.t > first + 0.5 && this.shot.t < last - 0.3 ? this.shot.t : null;
    const finish = ['arco', 'palo', 'alta'][Math.floor(Math.random() * 3)];
    // kind: dónde va la cámara; from y to: tramo que muestra; speed: cámara lenta
    this.takes = kick === null
      ? [{ kind: 'lado', from: first, to: last, speed: 0.55 }]
      : [
        { kind: 'goleador', from: Math.max(first, kick - 1.5), to: Math.min(last, kick + 0.35), speed: 0.62 },
        { kind: finish, from: Math.max(first, kick - 0.25), to: last, speed: 0.4 }
      ];
    this.seen = 0;
    this._take(0);
    return true;
  }

  _take(n) {
    this.take = n;
    this.at = this.takes[n].from;
    this.index = 0;
    this.cut = true;
  }

  /** Avanza la repetición; devuelve false al terminar. */
  step(dt) {
    const f = this.frames;
    const take = this.takes[this.take];
    this.seen += dt;
    const before = this.at;
    this.at += dt * take.speed;
    if (this.shot && before < this.shot.t && this.at >= this.shot.t) this.kicked = true;
    if (this.at >= take.to) {
      if (this.take === this.takes.length - 1) return false;
      this._take(this.take + 1);
    }
    while (this.index < f.length - 2 && f[this.index + 1].t < this.at) this.index += 1;
    const a = f[this.index];
    const b = f[this.index + 1];
    const k = Math.max(0, Math.min(1, (this.at - a.t) / (b.t - a.t || 1)));
    let i = 0;
    const next = () => { const x = a.v[i] + (b.v[i] - a.v[i]) * k; i += 1; return x; };
    const turn = () => {
      const d = b.v[i] - a.v[i];
      const x = a.v[i] + Math.atan2(Math.sin(d), Math.cos(d)) * k;
      i += 1;
      return x;
    };
    const { ball, cast } = this.game;
    ball.position.set(next(), next(), next());
    const q = ball.rotationQuaternion;
    // q y -q son el mismo giro: se toma el más cercano
    const same = a.v[i] * b.v[i] + a.v[i + 1] * b.v[i + 1] + a.v[i + 2] * b.v[i + 2] + a.v[i + 3] * b.v[i + 3] < 0 ? -1 : 1;
    const mixed = [0, 1, 2, 3].map((n) => a.v[i + n] * (1 - k) + b.v[i + n] * same * k);
    i += 4;
    q.set(...mixed).normalize();
    for (const g of cast) {
      const r = g.ent.root;
      const p = g.ent.glbPivot;
      r.position.x = next();
      r.position.z = next();
      r.rotation.y = turn();
      if (!p || i >= a.v.length) continue;
      p.position.y = next();
      p.rotation.x = next();
      p.rotation.y = turn();
      p.rotation.z = next();
      const bones = g.ent.animator.bones;
      for (const [bone, axis] of g.ent.animator.tracks || TRACKS) (bones[bone].rotationQuaternion || bones[bone].rotation)[axis] = next();
    }
    return true;
  }

  /** Velocidad de la toma: 1 es tiempo real. */
  get speed() { return this.takes[this.take].speed; }

  /** ¿Es la toma de cerca? */
  get near() { return this.takes[this.take].kind === 'goleador'; }

  /** Cámara de la toma actual: { pos, look, fov, cut }. */
  camera() {
    const b = this.game.ball.position;
    const { kind } = this.takes[this.take];
    const V = (x, y, z) => new BABYLON.Vector3(x, y, z);
    const line = this.end * HALF_L;
    const cut = this.cut;
    // Acerca el lente para que la jugada llene la pantalla
    const zoom = (pos, size) => Math.max(0.3, Math.min(0.8, (size * 2) / Math.hypot(pos.x - b.x, pos.z - b.z)));
    this.cut = false;
    if (kind === 'goleador') {
      // A ras de piso y cerca, adelante y al costado del que remata
      const r = this.shot.root;
      const p = r.position;
      const ahead = this.end * 4.2;
      return { pos: V(p.x + this.side * 3.6, 1.15, p.z + ahead), look: V(p.x, 0.95, p.z), fov: 0.62, cut };
    }
    if (kind === 'arco') {
      // Dentro del arco, arriba en un rincón, mirando cómo se viene
      const pos = V(-this.side * 2.9, 1.95, line + this.end * 0.9);
      return { pos, look: V(b.x * 0.9, Math.max(0.7, b.y * 0.8), b.z), fov: zoom(pos, 5.5), cut };
    }
    if (kind === 'palo') {
      const pos = V(this.side * 6.4, 0.8, line + this.end * 0.6);
      return { pos, look: V(b.x, Math.max(0.6, b.y), b.z), fov: zoom(pos, 4.5), cut };
    }
    if (kind === 'alta') {
      return { pos: V(this.side * 17, 8.5, this.end * (HALF_L - 15)), look: V(b.x * 0.9, 1, b.z + (line - b.z) * 0.25), fov: 0.6, cut };
    }
    return { pos: V(this.side * 15, 4.2, this.end * (HALF_L - 7)), look: V(b.x * 0.85, 1, b.z + (line * 0.94 - b.z) * 0.35), fov: 0.75, cut };
  }
}
