// Graba los últimos segundos de juego y los repite en cámara lenta tras un gol.

const SECONDS = 3.6;
const SPEED = 0.55;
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

  clear() {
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
    this.at = this.frames[0].t;
    this.index = 0;
    const end = this.frames[this.frames.length - 1].v;
    this.side = end[0] >= 0 ? 1 : -1;
    this.end = end[2] >= 0 ? 1 : -1;
    return true;
  }

  /** Avanza la repetición; devuelve false al terminar. */
  step(dt) {
    this.at += dt * SPEED;
    const f = this.frames;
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
    return this.at < f[f.length - 1].t;
  }

  camera() {
    const b = this.game.ball.position;
    return {
      pos: new BABYLON.Vector3(this.side * 15, 4.2, this.end * 43),
      look: new BABYLON.Vector3(b.x * 0.85, 1, b.z + (this.end * 47 - b.z) * 0.35)
    };
  }
}
