// Animación por código de los robots: carrera, patada, barrida, estirada y festejo.
// En los huesos, rotation.x negativo lleva el miembro hacia adelante.

const BONES = ['hips', 'head', 'armL', 'foreL', 'armR', 'foreR', 'legL', 'shinL', 'legR', 'shinR'];
const KICK_TIME = 0.38;
const JUMP_TIME = 0.5;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class RobotAnimator {
  /** root: nodo del modelo clonado. pivot: nodo intermedio para inclinar todo el cuerpo. */
  constructor(root, pivot, longLegs) {
    this.pivot = pivot;
    this.longLegs = longLegs;
    this.phase = Math.random() * 6;
    this.run = 0;
    this.kick = 0;
    this.jump = 0;
    this.slide = 0;
    this.dive = 0;
    this.happy = 0;
    this.bones = {};
    for (const node of root.getDescendants(false)) {
      const name = BONES.find((b) => node.name.endsWith(`bone_${b}`));
      if (!name) continue;
      node.rotationQuaternion = null;
      node.rotation.set(0, 0, 0);
      this.bones[name] = node;
    }
    this.ready = BONES.every((b) => this.bones[b]);
  }

  startKick() {
    this.kick = KICK_TIME;
  }

  /** Salto para cabecear. */
  startHeader() {
    this.jump = JUMP_TIME;
  }

  /** state: { speed, sliding, diveSide, holding, celebrating, sad } */
  update(dt, state) {
    if (!this.ready) return;
    const ease = (v, target, rate) => v + (target - v) * Math.min(1, dt * rate);
    this.run = ease(this.run, clamp(state.speed / 7.5, 0, 1.5), 9);
    this.slide = ease(this.slide, state.sliding ? 1 : 0, state.sliding ? 18 : 7);
    this.dive = ease(this.dive, state.diveSide || 0, state.diveSide ? 12 : 5);
    this.happy = ease(this.happy, state.celebrating ? 1 : 0, 8);
    this.kick = Math.max(0, this.kick - dt);
    this.jump = Math.max(0, this.jump - dt);
    // Zancada corta a baja velocidad, larga al correr
    this.phase += dt * (this.run > 0.04 ? 5 + this.run * (this.longLegs ? 9 : 13) : 2);

    const b = this.bones;
    const s = Math.sin(this.phase);
    const c = Math.cos(this.phase);
    const r = this.run;
    const reach = (this.longLegs ? 0.78 : 0.95) * Math.min(1, r * 1.15);

    let legL = -s * reach;
    let legR = s * reach;
    let shinL = Math.max(0, c) * reach * 1.25;
    let shinR = Math.max(0, -c) * reach * 1.25;
    let armL = s * reach * 0.85;
    let armR = -s * reach * 0.85;
    let fore = -0.15 - r * 0.85;
    let armOut = 0.04 + r * 0.06;
    let lean = r * 0.16;
    let lift = Math.abs(c) * 0.06 * r + Math.sin(this.phase) * 0.006 * (1 - Math.min(1, r));
    let roll = s * 0.035 * r;
    let twist = s * 0.12 * r;
    let nod = -lean * 0.6;

    if (this.kick > 0) {
      const t = 1 - this.kick / KICK_TIME;
      // Golpe inmediato y acompañamiento: el balón ya salió cuando empieza
      const swing = t < 0.35 ? 0.5 - (t / 0.35) * 1.9 : -1.4 * (1 - (t - 0.35) / 0.65);
      legR = swing;
      shinR = t < 0.25 ? 0.9 * (1 - t / 0.25) : 0;
      legL *= 0.3;
      armL = -0.9 * (1 - t);
      armR = 0.7 * (1 - t);
      lean -= 0.14 * (1 - t);
    }
    if (this.jump > 0) {
      const t = 1 - this.jump / JUMP_TIME;
      lift += Math.sin((0.35 + t * 0.65) * Math.PI) * 0.5;
      lean = -0.15 + Math.sin(t * Math.PI) * 0.4;
      nod = 0.5 * Math.sin(t * Math.PI);
      armL = armR = 0.5;
      shinL = shinR = 0.7 * (1 - t);
    }
    if (state.overhead) {
      armL = armR = this.longLegs ? -2.8 : -2.2;
      fore = -0.3;
    } else if (state.holding) {
      armL = armR = -1.15;
      fore = -0.5;
    }
    const mix = (v, to, k) => v + (to - v) * k;
    if (this.slide > 0.01) {
      const k = this.slide;
      legR = mix(legR, -1.35, k); shinR = mix(shinR, 0.05, k);
      legL = mix(legL, -0.5, k); shinL = mix(shinL, 1.3, k);
      armL = mix(armL, 0.9, k); armR = mix(armR, 0.6, k);
      lean = mix(lean, -0.85, k);
      lift = mix(lift, this.longLegs ? -0.38 : -0.05, k);
    }
    const d = Math.abs(this.dive);
    if (d > 0.01) {
      armL = mix(armL, -2.7, d); armR = mix(armR, -2.7, d);
      fore = mix(fore, 0, d);
      roll = mix(roll, -Math.sign(this.dive) * 1.15, d);
      lift = mix(lift, 0.28, d);
      legL = mix(legL, -0.3, d); legR = mix(legR, 0.35, d);
    }
    if (this.happy > 0.01) {
      const k = this.happy;
      const wave = Math.sin(this.phase * 1.3 + 1) * 0.25;
      const up = this.longLegs ? -2.75 : -1.9; // el amarillo tiene la cabeza muy ancha
      armL = mix(armL, up + wave, k); armR = mix(armR, up - wave, k);
      fore = mix(fore, -0.2, k);
      armOut = mix(armOut, this.longLegs ? 0.3 : 0.75, k);
      lift += Math.abs(Math.sin(this.phase * 1.1)) * 0.32 * k;
    }
    if (state.sad) nod += 0.35;

    b.legL.rotation.x = legL;
    b.legR.rotation.x = legR;
    b.shinL.rotation.x = shinL;
    b.shinR.rotation.x = shinR;
    b.armL.rotation.set(armL, 0, armOut);
    b.armR.rotation.set(armR, 0, -armOut);
    b.foreL.rotation.x = fore;
    b.foreR.rotation.x = fore;
    b.head.rotation.x = nod;
    b.head.rotation.y = -twist * 0.8;
    b.hips.rotation.y = twist;
    this.pivot.position.y = lift;
    this.pivot.rotation.x = lean;
    this.pivot.rotation.z = roll;
  }
}
