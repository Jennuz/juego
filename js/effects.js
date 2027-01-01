// Partículas: pasto que salta, salpicaduras con lluvia, papel picado y humo en los goles.
// Dos mallas que se dibujan de una vez y se apagan cuando no hay nada en el aire.
import { HALF_L } from './pitch.js';

const LIGHT = { dia: 1, tarde: 0.9, lluvia: 0.72, noche: 0.8 }; // brillo según la hora
const GRASS = [[0.2, 0.42, 0.13], [0.27, 0.5, 0.17], [0.15, 0.33, 0.1], [0.3, 0.23, 0.13]];
const WATER = [[0.82, 0.9, 0.96]];
const rnd = (a, b) => a + Math.random() * (b - a);
const rgb = (hex) => { const c = BABYLON.Color3.FromHexString(hex); return [c.r, c.g, c.b]; };

/** Conjunto de cuadraditos con posición, giro, tamaño y color propios. */
class Cloud {
  constructor(scene, name, max, soft) {
    this.max = max;
    this.list = [];
    const mat = new BABYLON.StandardMaterial(`${name}Mat`, scene);
    mat.disableLighting = true;
    mat.emissiveColor = BABYLON.Color3.White();
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    if (soft) mat.opacityTexture = soft;
    this.mesh = BABYLON.MeshBuilder.CreatePlane(name, { size: 1 }, scene);
    this.mesh.material = mat;
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.hasVertexAlpha = true;
    this.matrix = new Float32Array(max * 16);
    this.color = new Float32Array(max * 4);
    this.mesh.thinInstanceSetBuffer('matrix', this.matrix, 16, false);
    this.mesh.thinInstanceSetBuffer('color', this.color, 4, false);
    this.mesh.setEnabled(false);
  }

  add(p) {
    if (this.list.length >= this.max) this.list.shift();
    p.age = 0;
    this.list.push(p);
  }

  clear() {
    this.list.length = 0;
    this.mesh.setEnabled(false);
  }

  step(dt, camera) {
    if (!this.list.length) { if (this.mesh.isEnabled()) this.mesh.setEnabled(false); return; }
    for (const p of this.list) {
      p.age += dt;
      const drag = Math.exp(-p.drag * dt);
      p.vx *= drag;
      p.vy = (p.vy - p.fall * dt) * drag;
      p.vz *= drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.03) { p.y = 0.03; p.vx = p.vy = p.vz = p.spin = 0; if (p.wet) p.age = p.life; }
      p.turn += p.spin * dt;
      p.size += p.grow * dt;
    }
    this.list = this.list.filter((p) => p.age < p.life);
    // Ejes de la cámara, para que miren siempre de frente
    const m = camera.getWorldMatrix().m;
    this.list.forEach((p, i) => {
      const c = Math.cos(p.turn) * p.size;
      const s = Math.sin(p.turn) * p.size;
      const flat = p.flip ? Math.abs(Math.cos(p.turn * 1.7)) * 0.85 + 0.15 : 1; // el papel gira en el aire
      const at = i * 16;
      for (let k = 0; k < 3; k++) {
        this.matrix[at + k] = (m[k] * c + m[4 + k] * s) * (p.thin || 1);
        this.matrix[at + 4 + k] = (m[4 + k] * c - m[k] * s) * flat;
        this.matrix[at + 8 + k] = m[8 + k];
      }
      this.matrix[at + 12] = p.x;
      this.matrix[at + 13] = p.y;
      this.matrix[at + 14] = p.z;
      this.matrix[at + 15] = 1;
      this.color.set(p.color, i * 4);
      const left = (p.life - p.age) / p.life;
      this.color[i * 4 + 3] = p.alpha * Math.min(1, left * 3) * Math.min(1, (p.age / p.life) * p.ease);
    });
    this.mesh.thinInstanceCount = this.list.length;
    this.mesh.thinInstanceBufferUpdated('matrix');
    this.mesh.thinInstanceBufferUpdated('color');
    this.mesh.setEnabled(this.list.length > 0);
  }
}

export class Effects {
  constructor(game) {
    this.game = game;
    this.later = [];
    const tex = new BABYLON.DynamicTexture('smokeTex', 64, game.scene, true);
    const ctx = tex.getContext();
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,.85)');
    g.addColorStop(0.5, 'rgba(255,255,255,.38)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    tex.hasAlpha = true;
    tex.update();
    this.smoke = new Cloud(game.scene, 'smoke', 60, tex);
    this.bits = new Cloud(game.scene, 'bits', 420);
  }

  get light() { return this.game.light; }

  get shade() { return LIGHT[this.game.stadium.timeName] || 1; }

  _bit(x, y, z, colors, more) {
    const c = colors[Math.floor(Math.random() * colors.length)].map((v) => v * this.shade);
    this.bits.add({
      x, y, z, vx: 0, vy: 0, vz: 0, fall: 9.8, drag: 0.6, size: 0.06, grow: 0, turn: rnd(0, 6), spin: rnd(-9, 9),
      life: rnd(0.45, 0.9), alpha: 1, ease: 99, color: c, ...more
    });
  }

  /** Pasto (o agua, si llueve) que salta del suelo hacia (dx, dz). */
  turf(x, z, dx, dz, count, power = 1) {
    const wet = this.game.stadium.raining;
    const n = Math.max(1, Math.round(this.light ? count * 0.45 : count));
    for (let i = 0; i < n; i++) {
      const water = wet && i % 3;
      this._bit(x + rnd(-0.25, 0.25), 0.05, z + rnd(-0.25, 0.25), water ? WATER : GRASS, {
        vx: dx * rnd(0.3, 1) + rnd(-1, 1), vy: rnd(1.1, 3) * power, vz: dz * rnd(0.3, 1) + rnd(-1, 1),
        size: water ? rnd(0.025, 0.05) : rnd(0.05, 0.1), thin: water ? 1 : 0.3, alpha: water ? 0.65 : 1, wet: !!water
      });
    }
  }

  /** Lo mismo, dentro de un momento (cuando el cuerpo toca el suelo). */
  turfLater(wait, agent, count) {
    this.later.push({ t: wait, go: () => this.turf(agent.pos.x, agent.pos.z, agent.vel.x * 0.3, agent.vel.z * 0.3, count) });
  }

  /** Papel picado sobre el goleador si el gol es tuyo, y humo del color del que lo hizo a los lados del arco. */
  goal(byHome, end, colors, scorer) {
    const list = colors.map(rgb);
    for (let i = 0; i < (this.light ? 9 : 24); i++) {
      const c = list[i % 2].map((v) => v * this.shade * 0.9 + 0.05);
      const x = (i % 2 ? 1 : -1) * rnd(7, 19);
      this.later.push({
        t: rnd(0, 1.3),
        go: () => this.smoke.add({
          x, y: 0.4, z: end * (HALF_L + 2.6), vx: rnd(-0.6, 0.6), vy: rnd(1.6, 2.8), vz: -end * rnd(0.2, 1), fall: -0.1, drag: 0.35,
          size: rnd(1, 1.8), grow: 1.7, turn: rnd(0, 6), spin: rnd(-0.3, 0.3), life: rnd(3, 4.4), alpha: 0.7, ease: 6, color: c
        })
      });
    }
    if (!byHome) return;
    const paper = [...list, [1, 1, 1], [0.78, 1, 0.27]];
    for (let i = 0; i < (this.light ? 80 : 260); i++) {
      this.later.push({
        t: rnd(0, 1.3),
        go: () => {
          const at = scorer ? scorer.pos : this.game.ball.position;
          this._bit(at.x + rnd(-8, 8), rnd(2.2, 7), at.z + rnd(-8, 5), paper, {
            vx: rnd(-1, 1), vz: rnd(-1, 1), fall: 2.6, drag: 1.5, size: rnd(0.1, 0.17), spin: rnd(-6, 6), life: rnd(3.5, 5), flip: true
          });
        }
      });
    }
  }

  clear() {
    this.later.length = 0;
    this.smoke.clear();
    this.bits.clear();
  }

  update(dt) {
    const { ai, ball, ballVel, stadium, scene, match } = this.game;
    for (const l of this.later) l.t -= dt;
    const due = this.later.filter((l) => l.t <= 0);
    if (due.length) { this.later = this.later.filter((l) => l.t > 0); due.forEach((l) => l.go()); }

    if (match.state !== 'replay' && match.state !== 'intro') {
      for (const a of ai.agents) {
        const speed = Math.hypot(a.vel.x, a.vel.z);
        if (a.sliding > 0 && speed > 2 && Math.random() < dt * (this.light ? 30 : 70)) {
          this.turf(a.pos.x + (a.vel.x / speed) * 0.7, a.pos.z + (a.vel.z / speed) * 0.7, a.vel.x * 0.45, a.vel.z * 0.45, 2, 0.9);
        } else if (stadium.raining && speed > 5 && (!this.light || a.user) && Math.random() < dt * 7) {
          this.turf(a.pos.x, a.pos.z, a.vel.x * 0.15, a.vel.z * 0.15, 3, 0.6);
        }
      }
      // Con la cancha mojada, el balón levanta agua al rodar
      const roll = Math.hypot(ballVel.x, ballVel.z);
      if (stadium.raining && roll > 7 && ball.position.y < 0.3 && Math.random() < dt * 26) this.turf(ball.position.x, ball.position.z, ballVel.x * 0.2, ballVel.z * 0.2, 3, 0.7);
    }
    const cam = scene.activeCamera;
    this.smoke.step(dt, cam);
    this.bits.step(dt, cam);
  }
}

/** Acabado de cine para las repeticiones, solo en la versión PC: fondo desenfocado y focos que brillan. */
export class Cinema {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.on = false;
  }

  /** focus: metros hasta lo que debe verse nítido. */
  use(on, focus = 10, blur = 0) {
    if (on && !this.pipe) this._build();
    if (!this.pipe) return;
    if (on !== this.on) {
      this.on = on;
      const all = this.scene.postProcessRenderPipelineManager;
      if (on) all.attachCamerasToRenderPipeline('cine', this.camera);
      else all.detachCamerasFromRenderPipeline('cine', this.camera);
      // Sin esto los colores quedarían sin terminar (muy oscuros) al volver al partido
      this.scene.imageProcessingConfiguration.applyByPostProcess = on;
    }
    if (!on) return;
    if (this.pipe.depthOfFieldEnabled !== blur > 0) this.pipe.depthOfFieldEnabled = blur > 0;
    this.pipe.depthOfField.focusDistance = focus * 1000;
    this.pipe.depthOfField.fStop = blur ? 1 / blur : 1;
  }

  _build() {
    const p = new BABYLON.DefaultRenderingPipeline('cine', true, this.scene, [this.camera]);
    p.samples = 4;
    p.bloomEnabled = true;
    p.bloomThreshold = 0.92;
    p.bloomWeight = 0.38;
    p.bloomKernel = 48;
    p.bloomScale = 0.5;
    p.depthOfFieldBlurLevel = BABYLON.DepthOfFieldEffectBlurLevel.Low;
    p.depthOfField.focalLength = 85;
    this.pipe = p;
    this.on = true;
  }
}
