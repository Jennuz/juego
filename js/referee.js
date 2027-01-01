// Árbitro: sigue la jugada, pita, marca las faltas y muestra las tarjetas.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const CARD_COLORS = { yellow: [1, 0.82, 0.1], second: [1, 0.82, 0.1], red: [0.92, 0.12, 0.1] };

export class Referee {
  constructor(game) {
    this.game = game;
    this.root = new BABYLON.TransformNode('referee', game.scene);
    this.pos = this.root.position;
    this.vel = { x: 0, z: 0 };
    this.ent = { root: this.root };
    this.signal = null;
    this.ready = false;
    this.pos.set(8, 0, 0);
  }

  wear(model) {
    this.model = model;
    this.ent.animator = model.animator;
    this.ent.glbPivot = model.pivot;
    const card = BABYLON.MeshBuilder.CreateBox('refCard', { width: 0.085, height: 0.12, depth: 0.008 }, this.game.scene);
    this.cardMat = new BABYLON.StandardMaterial('refCardMat', this.game.scene);
    this.cardMat.disableLighting = true;
    card.material = this.cardMat;
    card.parent = model.animator.bones.handR;
    card.position.set(0, -0.15, 0);
    card.isVisible = false;
    this.card = card;
  }

  /** Solo acompaña a los futbolistas; con los robots no aparece. */
  show(on) {
    this.ready = on && !!this.model;
    this.root.setEnabled(this.ready);
  }

  /** kind: 'whistle', 'point', 'card' o 'up'. at: hacia dónde mira. */
  sign(kind, time, at, color) {
    this.signal = { kind, time, at, side: 1 };
    if (this.card) {
      this.card.isVisible = false;
      if (color) this.cardMat.emissiveColor = new BABYLON.Color3(...CARD_COLORS[color]);
    }
  }

  stand(x, z, lookX, lookZ) {
    this.pos.x = x;
    this.pos.z = z;
    this.vel.x = this.vel.z = 0;
    this.root.rotation.y = Math.atan2(lookX - x, lookZ - z);
  }

  /** Se acerca al infractor para mostrarle la tarjeta. */
  book(agent, victim, color) {
    const dx = victim.pos.x - agent.pos.x || 0.1;
    const dz = victim.pos.z - agent.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    // De costado a los dos, para que nadie lo tape
    this.stand(clamp(agent.pos.x - (dz / d) * 2, -33, 33), clamp(agent.pos.z + (dx / d) * 2, -51.5, 51.5), agent.pos.x, agent.pos.z);
    this.sign('card', 2.2, { x: agent.pos.x, z: agent.pos.z }, color);
  }

  update(dt) {
    if (!this.ready) return;
    const { ai, ball } = this.game;
    const b = ball.position;
    const r = ai.restart || ai.out;
    let tx;
    let tz;
    if (ai.duel || (r && r.type === 'penalty')) {
      const s = Math.sign(ai.duel ? ai.duel.team.dir : r.team ? r.team.dir : r.taker.team.dir);
      tx = 8.5; tz = s * 42;
    } else {
      // En diagonal detrás de la jugada, sin meterse en medio
      const dir = ai.lastTeam ? ai.lastTeam.dir : 1;
      if (Math.abs(b.x) > 3) this.side = b.x > 0 ? -1 : 1;
      tx = clamp(b.x * 0.55 + (this.side || 1) * 7, -28, 28);
      tz = clamp(b.z - dir * 7.5, -41, 41);
    }
    const sig = this.signal;
    if (sig) {
      sig.time -= dt;
      if (sig.time <= 0) this.signal = null;
    }
    const dx = tx - this.pos.x;
    const dz = tz - this.pos.z;
    const d = Math.hypot(dx, dz);
    const want = sig || this.game.match.celebrating ? 0 : d > 2.2 ? Math.min(8, (d - 1.6) * 1.2) : 0;
    const k = Math.min(1, dt * 3);
    this.vel.x += ((d ? dx / d : 0) * want - this.vel.x) * (sig ? k * 3 : k);
    this.vel.z += ((d ? dz / d : 0) * want - this.vel.z) * (sig ? k * 3 : k);
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    const speed = Math.hypot(this.vel.x, this.vel.z);
    const at = sig && sig.at ? sig.at : b;
    const yaw = speed > 1.2 && !sig ? Math.atan2(this.vel.x, this.vel.z) : Math.atan2(at.x - this.pos.x, at.z - this.pos.z);
    const rot = this.root.rotation;
    rot.y += Math.atan2(Math.sin(yaw - rot.y), Math.cos(yaw - rot.y)) * Math.min(1, dt * 7);
    if (this.card) this.card.isVisible = !!this.signal && this.signal.kind === 'card' && this.signal.time < 1.85;
  }
}
