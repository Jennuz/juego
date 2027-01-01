// Vida del estadio: cada espectador se mueve por su cuenta, banderas, lienzos y bancas técnicas.

const V3 = (x, y, z) => new BABYLON.Vector3(x, y, z);
const C3 = (hex) => BABYLON.Color3.FromHexString(hex);
const AWAY_Z = -30; // detrás de esta línea está la hinchada visitante

// Partes del cuerpo de un espectador. Van en la opacidad de cada vértice, que nadie más usa.
const PART = { shirt: 1, skin: 0.8, hair: 0.6, legs: 0.4 };
const FALLBACK = { shirt: [1, 1, 1], skin: [1, 0.8, 0.66], hair: [0.25, 0.2, 0.18], legs: [0.3, 0.32, 0.4] };

/**
 * Espectador sentado, mirando a +z. Solo lleva las caras que se ven desde la cancha.
 * pose: 0 manos en las rodillas, 1 de brazos cruzados, 2 con la bufanda en alto. simple: versión para teléfono.
 */
export function fanShape(pose, simple) {
  const data = Object.assign(new BABYLON.VertexData(), { positions: [], normals: [], indices: [], colors: [] });
  const quad = (a, b, c, d, part) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    if (n[2] / l < (simple ? 0.05 : -0.1) && n[1] / l < 0.75) return; // espalda y base
    const at = data.positions.length / 3;
    for (const p of [a, b, c, d]) {
      data.positions.push(...p);
      data.normals.push(n[0] / l, n[1] / l, n[2] / l);
      data.colors.push(...FALLBACK[part], PART[part]);
    }
    data.indices.push(at, at + 2, at + 1, at, at + 3, at + 2);
  };
  /** Tubo de anillos [x, y, z, ancho, fondo]: la forma de casi todo el cuerpo. */
  const tube = (rings, sides, part, turn = 0) => {
    const at = ([x, y, z, w, d], i) => {
      const a = turn + (i / sides) * Math.PI * 2;
      return [x + Math.cos(a) * w, y, z + Math.sin(a) * d];
    };
    for (let r = 0; r + 1 < rings.length; r++) {
      for (let i = 0; i < sides; i++) quad(at(rings[r], i + 1), at(rings[r], i), at(rings[r + 1], i), at(rings[r + 1], i + 1), part);
    }
  };
  /** Brazo o pierna: caja delgada entre dos puntos. */
  const limb = (a, b, r, part) => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const flat = Math.abs(d[2]) > Math.abs(d[1]);
    const o = flat ? [[r, 0, 0], [0, r, 0], [-r, 0, 0]] : [[r, 0, 0], [0, 0, r], [-r, 0, 0]];
    for (let i = 0; i < 2; i++) {
      const p = o[i];
      const q = o[i + 1];
      const add = (m, k) => [m[0] + k[0], m[1] + k[1], m[2] + k[2]];
      const f = [add(a, p), add(a, q), add(b, q), add(b, p)];
      // Siempre con la cara hacia afuera
      const u = [f[1][0] - f[0][0], f[1][1] - f[0][1], f[1][2] - f[0][2]];
      const v = [f[3][0] - f[0][0], f[3][1] - f[0][1], f[3][2] - f[0][2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const out = [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
      if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) f.reverse();
      quad(...f, part);
    }
  };
  const lean = pose === 1 ? 0.07 : 0;
  if (simple) {
    // Torso con hombros, cabeza, pelo, brazos y piernas: cerca de 20 triángulos
    const Q = Math.PI / 4; // de frente
    tube([[0, 0.14, 0, 0.23, 0.16], [0, 0.56, lean, 0.3, 0.17], [0, 0.72, lean, 0.11, 0.08]], 4, 'shirt', Q);
    tube([[0, 0.72, lean, 0.13, 0.13], [0, 0.91, lean, 0.155, 0.16]], 4, 'skin', Q);
    tube([[0, 0.89, lean, 0.18, 0.185], [0, 1.03, lean - 0.02, 0.1, 0.1]], 4, 'hair', Q);
    quad([-0.2, 0.15, 0.1], [0.2, 0.15, 0.1], [0.2, 0.1, 0.46], [-0.2, 0.1, 0.46], 'legs');
    if (pose === 1) quad([-0.26, 0.36, 0.2], [0.26, 0.36, 0.2], [0.24, 0.46, 0.2], [-0.24, 0.46, 0.2], 'skin');
    else for (const s of [-1, 1]) {
      const [y0, y1, x0, x1] = pose === 2 ? [0.5, 1.12, 0.2, 0.33] : [0.16, 0.56, 0.16, 0.26];
      quad([s * x0 - 0.045, y0, 0.14], [s * x0 + 0.045, y0, 0.14], [s * x1 + 0.045, y1, 0.1], [s * x1 - 0.045, y1, 0.1], 'skin');
    }
    return data;
  }
  const F = Math.PI / 10; // una cara queda de frente
  tube([[0, 0.1, 0, 0.16, 0.12], [0, 0.58, lean, 0.235, 0.13], [0, 0.69, lean, 0.13, 0.09]], 5, 'shirt', F);
  tube([[0, 0.72, lean + 0.01, 0.055, 0.06], [0, 0.79, lean + 0.02, 0.09, 0.1], [0, 0.9, lean + 0.01, 0.105, 0.115]], 5, 'skin', F);
  tube([[0, 0.89, lean - 0.01, 0.118, 0.125], [0, 0.98, lean - 0.01, 0.1, 0.11], [0, 1.03, lean - 0.02, 0.02, 0.02]], 5, 'hair', F);
  for (const s of [-1, 1]) {
    limb([s * 0.1, 0.15, 0.06], [s * 0.13, 0.17, 0.46], 0.085, 'legs');
    if (pose === 0) {
      limb([s * 0.24, 0.62, 0], [s * 0.27, 0.36, 0.12], 0.055, 'shirt');
      limb([s * 0.27, 0.36, 0.12], [s * 0.14, 0.25, 0.4], 0.042, 'skin');
    } else if (pose === 1) {
      limb([s * 0.24, 0.62, lean], [s * 0.27, 0.42, 0.14], 0.055, 'shirt');
      limb([s * 0.27, 0.42, 0.16], [-s * 0.1, 0.46 + s * 0.02, 0.24], 0.045, 'shirt');
    } else {
      limb([s * 0.22, 0.62, 0], [s * 0.33, 0.84, 0.05], 0.055, 'shirt');
      limb([s * 0.33, 0.84, 0.05], [s * 0.36, 1.12, 0.05], 0.042, 'skin');
    }
  }
  if (pose === 2) quad([-0.42, 1.07, 0.08], [0.42, 1.07, 0.08], [0.42, 1.2, 0.08], [-0.42, 1.2, 0.08], 'shirt');
  return data;
}

/** Cada espectador con su propio tono de piel, de pelo y de pantalón: lo elige la tarjeta gráfica por su asiento. */
const PEOPLE = `
  #if defined(VERTEXCOLOR)
  if (color.a < 0.9) {
    vec2 spot = floor(finalWorld[3].xz * 4.0);
    float pick = fract(sin(dot(spot, vec2(39.346, 11.135))) * 24634.6345);
    vec3 tone = color.a > 0.7
      ? (pick < 0.45 ? vec3(0.93, 0.70, 0.56) : pick < 0.8 ? vec3(0.76, 0.52, 0.38) : vec3(0.42, 0.27, 0.19))
      : color.a > 0.5
      ? (pick < 0.4 ? vec3(0.07, 0.05, 0.045) : pick < 0.68 ? vec3(0.22, 0.13, 0.08) : pick < 0.8 ? vec3(0.55, 0.40, 0.2) : pick < 0.9 ? vec3(0.62) : vColor.rgb / max(vec3(0.05), color.rgb))
      : (pick < 0.5 ? vec3(0.10, 0.13, 0.22) : pick < 0.8 ? vec3(0.09) : vec3(0.42, 0.37, 0.28));
    vColor = vec4(tone, 1.0);
  } else vColor.a = 1.0;
  #endif
`;

/** Mueve a cada persona en la tarjeta gráfica, sin costo para el procesador. move false: solo los tonos de cada uno. */
export function crowdMotion(material, move = true) {
  if (!BABYLON.MaterialPluginBase) return null;
  const fx = { phase: 0, home: 0, away: 0, wave: 99 };
  class Plugin extends BABYLON.MaterialPluginBase {
    constructor() {
      super(material, 'CrowdMotion', 200, { CROWDMOTION: false });
      this._enable(true);
    }

    getClassName() { return 'CrowdMotion'; }

    isCompatible(language) { return language === BABYLON.ShaderLanguage.GLSL; }

    prepareDefines(defines) { defines.CROWDMOTION = true; }

    getUniforms() {
      return { ubo: [{ name: 'crowdFx', size: 4, type: 'vec4' }], vertex: 'uniform vec4 crowdFx;' };
    }

    bindForSubMesh(ubo) { ubo.updateFloat4('crowdFx', fx.phase, fx.home, fx.away, fx.wave); }

    getCustomCode(type) {
      if (type !== 'vertex') return null;
      if (!move) return { CUSTOM_VERTEX_MAIN_END: PEOPLE };
      return {
        CUSTOM_VERTEX_MAIN_END: PEOPLE,
        CUSTOM_VERTEX_UPDATE_WORLDPOS: `
          vec3 seat = finalWorld[3].xyz;
          float who = fract(sin(dot(floor(seat.xz * 4.0), vec2(12.9898, 78.233))) * 43758.5453);
          float joy = seat.z < ${AWAY_Z.toFixed(1)} ? crowdFx.z : crowdFx.y;
          float beat = abs(sin(crowdFx.x * (0.8 + 0.4 * who) + who * 6.283));
          worldPos.y += beat * (0.03 + joy * step(who, 0.35 + joy) * 0.38);
          worldPos.x += sin(crowdFx.x * 0.23 + who * 40.0) * 0.05 * position.y;
          // La ola da la vuelta al estadio
          float turn = atan(seat.z, seat.x) - crowdFx.w;
          turn = atan(sin(turn), cos(turn));
          worldPos.y += exp(-turn * turn * 26.0) * step(crowdFx.w, 50.0) * 0.62 * step(0.12, who);
        `
      };
    }
  }
  try { new Plugin(); } catch { return null; }
  return fx;
}

const COLS = 6;
const BANDS = 3;

/** Banderas que flamean entre el público: una sola malla para todas. */
export class Flags {
  constructor(scene) {
    this.flags = [];
    const add = (x, y, z, away) => this.flags.push({ x, y, z, away, t: Math.random() * 9, size: 0.85 + Math.random() * 0.4 });
    for (const [x, y] of [[-20, 9.4], [-11, 3.4], [-4, 10.1], [6, 3], [13, 9.6], [22, 3.8]]) add(x, y, y > 7 ? -70 : -60, true);
    for (const s of [-1, 1]) for (const [z, y] of [[-20, 3.2], [-7, 9.6], [5, 3.6], [17, 10], [30, 3]]) add(s * (y > 7 ? 53 : 43), y, z, false);
    const n = this.flags.length * COLS * BANDS * 4;
    this.pos = new Float32Array(n * 3);
    this.colors = new Float32Array(n * 4).fill(1);
    const idx = [];
    for (let i = 0; i < n; i += 4) idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    this.mesh = new BABYLON.Mesh('flags', scene);
    this._shape();
    const data = new BABYLON.VertexData();
    data.positions = this.pos;
    data.colors = this.colors;
    data.indices = idx;
    data.normals = new Float32Array(n * 3).map((_, i) => (i % 3 === 1 ? 1 : 0));
    data.applyToMesh(this.mesh, true);
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
  }

  _shape() {
    let at = 0;
    for (const f of this.flags) {
      const swing = Math.sin(f.t * 1.5) * 0.5;
      // Plano de la bandera paralelo a la tribuna
      const ax = f.away ? 1 : 0;
      const az = f.away ? 0 : 1;
      const point = (i, j) => {
        const u = (i / COLS) * 2.7 * f.size;
        const v = 1.5 + (1 - j / BANDS) * 1.55 * f.size;
        const c = Math.cos(swing);
        const s = Math.sin(swing);
        const along = u * c + v * s;
        const up = v * c - u * s * 0.6 + Math.sin(f.t * 5 - i * 0.95) * 0.13 * (i / COLS);
        const out = Math.sin(f.t * 6.2 - i * 1.15) * 0.3 * (i / COLS);
        this.pos[at] = f.x + ax * along + az * out;
        this.pos[at + 1] = f.y + up;
        this.pos[at + 2] = f.z + az * along + ax * out;
        at += 3;
      };
      for (let i = 0; i < COLS; i++) {
        for (let j = 0; j < BANDS; j++) { point(i, j); point(i + 1, j); point(i + 1, j + 1); point(i, j + 1); }
      }
    }
  }

  paint(away, hexes) {
    const c = hexes.map(C3);
    let at = 0;
    this.flags.forEach((f, k) => {
      for (let i = 0; i < COLS; i++) {
        for (let j = 0; j < BANDS; j++) {
          const col = c[(k % 2 ? j : Math.floor(i / 2)) % 2];
          for (let v = 0; v < 4; v++) {
            if (f.away === away) { this.colors[at] = col.r; this.colors[at + 1] = col.g; this.colors[at + 2] = col.b; }
            at += 4;
          }
        }
      }
    });
    this.mesh.updateVerticesData('color', this.colors);
  }

  update(dt, home, away) {
    for (const f of this.flags) f.t += dt * (0.7 + (f.away ? away : home) * 0.9);
    this._shape();
    this.mesh.updateVerticesData('position', this.pos);
  }
}

/** Lienzos colgados del balcón. */
export function banners(scene, texture) {
  const make = (name) => {
    const tex = texture(name, 1024, 128, () => {});
    const m = new BABYLON.StandardMaterial(name, scene);
    m.diffuseTexture = tex;
    m.specularColor = BABYLON.Color3.Black();
    m.diffuseColor = new BABYLON.Color3(0.55, 0.55, 0.55);
    m.emissiveColor = new BABYLON.Color3(0.12, 0.12, 0.12);
    return m;
  };
  const mats = { home: make('bannerHome'), away: make('bannerAway') };
  const hang = (mat, x, z, rotY) => {
    const p = BABYLON.MeshBuilder.CreatePlane('banner', { width: 13, height: 1.6 }, scene);
    p.position.set(x, 7.35, z);
    p.rotation.y = rotY;
    p.material = mat;
    p.isPickable = false;
    p.freezeWorldMatrix();
  };
  hang(mats.away, 15, -67.9, Math.PI);
  hang(mats.away, -15, -67.9, Math.PI);
  for (const s of [-1, 1]) for (const z of [-16, 14]) hang(mats.home, s * 50.4, z, (s * Math.PI) / 2);
  return (who, text, bg, fg) => {
    const tex = mats[who].diffuseTexture;
    const ctx = tex.getContext();
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1024, 128);
    ctx.fillStyle = fg;
    ctx.fillRect(0, 8, 1024, 6);
    ctx.fillRect(0, 114, 1024, 6);
    ctx.font = '900 italic 76px "Arial Narrow", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 512, 67, 960);
    tex.update();
  };
}

const SKINS = ['#e8b48f', '#8a5a3c', '#c98f68', '#5a3826'];
const BENCH_X = 38.4;

/** Bancas técnicas con suplentes y un entrenador que se pasea. */
export class Benches {
  constructor(scene, mat) {
    this.scene = scene;
    this.mat = mat;
    this.time = 0;
    this.sides = {};
    const glass = new BABYLON.StandardMaterial('dugoutGlass', scene);
    glass.diffuseColor = new BABYLON.Color3(0.3, 0.4, 0.46);
    glass.specularColor = new BABYLON.Color3(0.2, 0.2, 0.2);
    glass.alpha = 0.42;
    glass.backFaceCulling = false;
    const roofs = [];
    for (const z of [-9, 9]) {
      const arc = Array.from({ length: 7 }, (_, i) => {
        const a = (i / 6) * Math.PI * 0.5;
        return V3(BENCH_X + 1.1 - 2 * Math.sin(a), 0.9 + Math.sin(a) * 0.35 + (1 - Math.cos(a)) * 0 + Math.cos(Math.PI / 2 - a) * 0.95, z);
      });
      arc.unshift(V3(BENCH_X + 1.1, 0, z));
      roofs.push(BABYLON.MeshBuilder.CreateRibbon('roof', { pathArray: [-4.6, 4.6].map((o) => arc.map((p) => V3(p.x, p.y, p.z + o))) }, scene));
    }
    const roof = BABYLON.Mesh.MergeMeshes(roofs, true, true);
    roof.material = glass;
    roof.isPickable = false;
    roof.freezeWorldMatrix();
  }

  _paint(mesh, hex) {
    const c = C3(hex);
    const n = mesh.getTotalVertices();
    const data = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) data.set([c.r, c.g, c.b, 1], i * 4);
    mesh.setVerticesData('color', data);
    return mesh;
  }

  /** Persona sencilla mirando a la cancha (-x). */
  _person(x, z, sitting, shirt, pants, skin, socks) {
    const parts = [];
    const limb = (a, b, r, color) => {
      const d = b.subtract(a);
      const m = BABYLON.MeshBuilder.CreateCapsule('c', { height: d.length() + r * 2, radius: r, tessellation: 7, capSubdivisions: 2 }, this.scene);
      m.position = a.add(b).scale(0.5);
      const axis = BABYLON.Vector3.Cross(BABYLON.Axis.Y, d.normalizeToNew());
      if (axis.length() > 1e-3) m.rotationQuaternion = BABYLON.Quaternion.RotationAxis(axis.normalizeToNew(), Math.acos(d.normalizeToNew().y));
      parts.push(this._paint(m, color));
    };
    const hip = sitting ? 0.55 : 0.98;
    for (const s of [-0.13, 0.13]) {
      const knee = sitting ? V3(x - 0.46, 0.53, z + s * 1.3) : V3(x, 0.5, z + s);
      limb(V3(x, hip, z + s), knee, 0.085, pants);
      limb(knee, V3(knee.x - (sitting ? 0.04 : 0), 0.1, knee.z), 0.06, socks);
      const elbow = V3(x - (sitting ? 0.14 : 0.03), hip + 0.28, z + s * 2.5);
      limb(V3(x, hip + 0.54, z + s * 1.7), elbow, 0.055, shirt);
      limb(elbow, V3(elbow.x - (sitting ? 0.24 : 0.16), elbow.y - (sitting ? 0.06 : 0.2), z + s * 1.7), 0.045, sitting ? skin : shirt);
    }
    limb(V3(x, hip + 0.06, z), V3(x, hip + 0.46, z), 0.19, shirt);
    const head = BABYLON.MeshBuilder.CreateSphere('h', { diameter: 0.25, segments: 6 }, this.scene);
    head.position.set(x - 0.02, hip + 0.84, z);
    parts.push(this._paint(head, skin));
    const hair = BABYLON.MeshBuilder.CreateSphere('h', { diameter: 0.27, segments: 6, slice: 0.5 }, this.scene);
    hair.position.set(x + 0.02, hip + 0.87, z);
    parts.push(this._paint(hair, '#1c1512'));
    return parts;
  }

  dress(who, kit) {
    const old = this.sides[who];
    if (old) { old.squad.dispose(); old.coach.dispose(); }
    const z = who === 'home' ? 9 : -9;
    const seat = BABYLON.MeshBuilder.CreateBox('s', { width: 0.5, height: 0.12, depth: 8.4 }, this.scene);
    seat.position.set(BENCH_X, 0.42, z);
    const parts = [this._paint(seat, '#232a31')];
    for (let i = 0; i < 6; i++) {
      const dz = -3.5 + i * 1.35 + (i % 2) * 0.12;
      parts.push(...this._person(BENCH_X, z + dz, true, i < 4 ? kit.shirt : '#2a323a', kit.shorts, SKINS[(i * 3 + (who === 'home' ? 1 : 0)) % 4], i < 4 ? kit.socks : '#2a323a'));
    }
    const finish = (list) => {
      const m = BABYLON.Mesh.MergeMeshes(list, true, true);
      m.material = this.mat;
      m.isPickable = false;
      return m;
    };
    const coach = finish(this._person(0, 0, false, '#20242b', '#20242b', SKINS[who === 'home' ? 2 : 0], '#20242b'));
    coach.position.set(37.3, 0, z);
    this.sides[who] = { squad: finish(parts), coach, z };
  }

  update(dt, home, away) {
    this.time += dt;
    for (const [who, s] of Object.entries(this.sides)) {
      const t = this.time * 0.33 + (who === 'home' ? 0 : 2);
      const c = s.coach;
      c.position.z = s.z + Math.sin(t) * 3.4;
      const joy = who === 'home' ? home : away;
      c.position.y = joy > 0.6 ? Math.abs(Math.sin(this.time * 8)) * 0.3 : 0;
      s.squad.position.y = joy > 0.6 ? Math.abs(Math.sin(this.time * 7 + 1)) * 0.16 : 0;
      // Camina de lado y se detiene a mirar en los extremos
      c.rotation.y = Math.cos(t) * 0.75;
    }
  }
}
