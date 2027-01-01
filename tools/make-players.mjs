// Crea los futbolistas de assets/players a partir de los datos libres (CC0) de MakeHuman
// que publica el paquete de npm "ara3d-data" (solo se leen sus archivos de datos).
// Uso: npm i @gltf-transform/core meshoptimizer sharp && node make-players.mjs <ara3d-data/assets> <salida>
import fs from 'fs';
import zlib from 'zlib';
import sharp from 'sharp';
import { Document, NodeIO } from '@gltf-transform/core';
import { KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptSimplifier } from 'meshoptimizer';

const [, , DATA, OUT] = process.argv;
fs.mkdirSync(OUT, { recursive: true });
await MeshoptSimplifier.ready;

// ---------- lectura
const TYPES = { Uint32Array, Float32Array, Uint16Array, Uint8Array };
function load(name) {
  const b = zlib.gunzipSync(fs.readFileSync(`${DATA}/${name}.pack`));
  const size = b.readUInt32LE(4);
  const head = JSON.parse(b.subarray(8, 8 + size));
  const out = { meta: head.meta };
  for (const a of head.arrays) {
    const C = TYPES[a.type];
    const at = b.byteOffset + 8 + size + a.offset;
    out[a.name] = new C(b.buffer.slice(at, at + a.length * C.BYTES_PER_ELEMENT));
  }
  return out;
}

const base = load('base');

function shape(targets) {
  const pos = Float32Array.from(base.positions);
  for (const [file, weight] of targets) {
    const t = load(`web/targets/${file}`);
    for (const [start, count, scale] of Object.values(t.meta.targets)) {
      const sum = [0, 0, 0];
      let v = 0;
      for (let i = start; i < start + count; i++) {
        v += t.idx[i];
        ['x', 'y', 'z'].forEach((k, a) => {
          sum[a] = (sum[a] + (t[`${k}lo`][i] | (t[`${k}hi`][i] << 8))) & 0xffff;
          pos[v * 3 + a] += ((sum[a] << 16) >> 16) * scale * weight;
        });
      }
    }
  }
  return pos;
}

// ---------- esqueleto: [nombre, padre, articulación, hacia dónde apunta]
const RIG = [
  ['hips', null, 'spine05____head'],
  ['spine', 'hips', 'spine04____head'],
  ['chest', 'spine', 'spine02____head'],
  ['neck', 'chest', 'neck01____head'],
  ['head', 'neck', 'head____head'],
  ...['L', 'R'].flatMap((s) => [
    [`arm${s}`, 'chest', `upperarm01.${s}____head`, `lowerarm01.${s}____head`],
    [`fore${s}`, `arm${s}`, `lowerarm01.${s}____head`, `wrist.${s}____head`],
    [`hand${s}`, `fore${s}`, `wrist.${s}____head`, `finger3-1.${s}____head`],
    [`leg${s}`, 'hips', `upperleg01.${s}____head`, `lowerleg01.${s}____head`],
    [`shin${s}`, `leg${s}`, `lowerleg01.${s}____head`, `foot.${s}____head`],
    [`foot${s}`, `shin${s}`, `foot.${s}____head`]
  ])
];
const BONE = Object.fromEntries(RIG.map((r, i) => [r[0], i]));
const DIRECT = {
  root: 'hips', spine05: 'hips', spine04: 'spine', spine03: 'spine', spine02: 'chest', neck01: 'neck', head: 'head'
};
for (const s of ['L', 'R']) {
  Object.assign(DIRECT, {
    [`upperarm01.${s}`]: `arm${s}`, [`lowerarm01.${s}`]: `fore${s}`, [`wrist.${s}`]: `hand${s}`,
    [`upperleg01.${s}`]: `leg${s}`, [`lowerleg01.${s}`]: `shin${s}`, [`foot.${s}`]: `foot${s}`
  });
}
const parents = Object.fromEntries(base.meta.bones.map((b) => [b.name, b.parent]));
const toRig = base.meta.bones.map((b) => {
  let n = b.name;
  while (!DIRECT[n]) n = parents[n];
  return BONE[DIRECT[n]];
});
const baseWeights = (v) => {
  const w = new Map();
  for (let i = base.wOff[v]; i < base.wOff[v + 1]; i++) {
    const b = toRig[base.wBone[i]];
    w.set(b, (w.get(b) || 0) + base.wVal[i]);
  }
  return w;
};

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(...a);
const unit = (a) => { const l = len(a) || 1; return a.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]; // por filas
/** Giro mínimo que lleva "abajo" a la dirección dada. */
function fromDown(d) {
  const a = [0, -1, 0];
  const v = cross(a, d);
  const c = a[0] * d[0] + a[1] * d[1] + a[2] * d[2];
  const k = 1 / (1 + c);
  const [x, y, z] = v;
  return [x * x * k + c, x * y * k - z, x * z * k + y, y * x * k + z, y * y * k + c, y * z * k - x, z * x * k - y, z * y * k + x, z * z * k + c];
}
const tMul = (m, v) => [0, 1, 2].map((i) => m[i] * v[0] + m[3 + i] * v[1] + m[6 + i] * v[2]); // transpuesta × v

// ---------- mallas
/** Convierte caras por esquina en vértices únicos (posición, uv). */
class Builder {
  constructor() { this.pos = []; this.uv = []; this.src = []; this.w = []; this.idx = []; this.map = new Map(); }

  vertex(key, src, p, uv, w) {
    let i = this.map.get(key);
    if (i === undefined) {
      i = this.src.length;
      this.map.set(key, i);
      this.src.push(src);
      this.pos.push(...p);
      this.uv.push(...uv);
      this.w.push(w);
    }
    return i;
  }

  face(ids) { for (let i = 2; i < ids.length; i++) this.idx.push(ids[0], ids[i - 1], ids[i]); }

  simplify(target, error = 0.02) {
    const [idx] = MeshoptSimplifier.simplify(new Uint32Array(this.idx), new Float32Array(this.pos), 3, Math.min(this.idx.length, target * 3), error, []);
    this.idx = [...idx];
  }

  normals() {
    const acc = new Map();
    const p = (i) => this.pos.slice(i * 3, i * 3 + 3);
    for (let i = 0; i < this.idx.length; i += 3) {
      const t = this.idx.slice(i, i + 3);
      const [a, b, c] = t.map(p);
      const n = cross(sub(b, a), sub(c, a));
      for (const v of t) {
        const s = this.src[v];
        const q = acc.get(s) || [0, 0, 0];
        acc.set(s, [q[0] + n[0], q[1] + n[1], q[2] + n[2]]);
      }
    }
    return this.src.map((s, i) => {
      const n = unit(acc.get(s) || [0, 1, 0]);
      if (!this.round) return n;
      const r = unit(sub(p(i), this.center));
      const side = n[0] * r[0] + n[1] * r[1] + n[2] * r[2] < 0 ? -1 : 1;
      return unit(n.map((x, a) => x * side * (1 - this.round) + r[a] * this.round));
    });
  }
}

function fit(proxy, pos) {
  const [sx, sy, sz] = proxy.meta.scale.map(([a, b, d], k) => Math.abs(pos[a * 3 + k] - pos[b * 3 + k]) / d);
  const n = proxy.meta.vertexCount;
  const out = { pos: [], w: [] };
  for (let i = 0; i < n; i++) {
    const p = [proxy.offsets[i * 3] * sx, proxy.offsets[i * 3 + 1] * sy, proxy.offsets[i * 3 + 2] * sz];
    const w = new Map();
    for (let k = 0; k < 3; k++) {
      const r = proxy.refs[i * 3 + k];
      const f = proxy.weights[i * 3 + k];
      for (let a = 0; a < 3; a++) p[a] += f * pos[r * 3 + a];
      for (const [b, x] of baseWeights(r)) w.set(b, (w.get(b) || 0) + x * f);
    }
    out.pos.push(p);
    out.w.push(w);
  }
  return out;
}

function* faces(mesh, sizes) {
  let at = 0;
  const n = sizes ? sizes.length : mesh.faceVerts.length / 4;
  for (let f = 0; f < n; f++) {
    const c = sizes ? sizes[f] : 4;
    const ring = [];
    for (let i = 0; i < c; i++) {
      const v = mesh.faceVerts[at + i];
      if (i === 3 && v === mesh.faceVerts[at]) continue;
      const t = mesh.faceUVs[at + i];
      ring.push({ v, t, uv: [mesh.uvs[t * 2], 1 - mesh.uvs[t * 2 + 1]] });
    }
    yield ring;
    at += c;
  }
}

// Zonas del atlas del uniforme (0..1, hacia abajo): deben coincidir con js/players.js
const SOCK = [0.01, 0.79, 0.44, 0.2];
const BOOT = [0.47, 0.79, 0.3, 0.2];
const EYE = [0.82, 0.82, 0.13, 0.13];
const place = ([x, y, w, h], u, v) => [x + Math.max(0, Math.min(1, u)) * w, y + Math.max(0, Math.min(1, v)) * h];

const outfit = load('proxies/outfit_male_casualsuit04');
const shoes = load('proxies/shoes_shoes05');
const eyes = load('proxies/eyes_low-poly');

const visible = new Set(); // triángulos de piel que se ven, para no publicar el resto de la textura

/** Dobla un poco los dedos, como una mano relajada. */
function relaxHands(pos) {
  const at = (j) => base.meta.joints[j].reduce((s, v, _, l) => s.map((x, a) => x + pos[v * 3 + a] / l.length), [0, 0, 0]);
  const names = base.meta.bones.map((b) => b.name);
  const turn = (p, o, k, ang) => {
    const r = sub(p, o);
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const x = cross(k, r);
    const d = (k[0] * r[0] + k[1] * r[1] + k[2] * r[2]) * (1 - c);
    return [0, 1, 2].map((a) => o[a] + r[a] * c + x[a] * s + k[a] * d);
  };
  for (const s of ['L', 'R']) {
    const across = unit(sub(at(`finger5-1.${s}____head`), at(`finger2-1.${s}____head`)));
    const inward = s === 'L' ? -1 : 1;
    for (const [f, bend] of [[1, [6, 14, 16]], [2, [14, 26, 18]], [3, [20, 32, 22]], [4, [26, 36, 24]], [5, [30, 38, 26]]]) {
      const o = [1, 2, 3].map((n) => at(`finger${f}-${n}.${s}____head`));
      const along = unit(sub(o[1], o[0]));
      // El eje gira las puntas hacia la palma (abajo y hacia el cuerpo)
      const move = cross(across, along);
      const sign = move[1] * -0.6 + move[0] * inward * 0.8 > 0 ? 1 : -1;
      const axis = across.map((x) => x * sign);
      const ids = [1, 2, 3].map((n) => names.indexOf(`finger${f}-${n}.${s}`));
      for (let v = 0; v < pos.length / 3; v++) {
        const w = [0, 0, 0];
        for (let i = base.wOff[v]; i < base.wOff[v + 1]; i++) { const k = ids.indexOf(base.wBone[i]); if (k >= 0) w[k] += base.wVal[i]; }
        const total = w[0] + w[1] + w[2];
        if (!total) continue;
        const p0 = [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]];
        const out = p0.map((x) => x * (1 - Math.min(1, total)));
        for (let n = 0; n < 3; n++) {
          if (!w[n]) continue;
          let p = p0;
          for (let j = n; j >= 0; j--) p = turn(p, o[j], axis, (bend[j] * Math.PI) / 180);
          p.forEach((x, a) => { out[a] += x * w[n] / Math.max(1, total); });
        }
        for (let a = 0; a < 3; a++) pos[v * 3 + a] = out[a];
      }
    }
  }
  return pos;
}

let sample = null; // primer cuerpo, para ubicar barba y cuero cabelludo

function build(name, targets, hairs) {
  const pos = relaxHands(shape(targets));
  sample = sample || pos;
  const P = (v) => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]];
  const joint = (j) => {
    const list = base.meta.joints[j];
    return list.reduce((s, v) => P(v).map((x, a) => s[a] + x / list.length), [0, 0, 0]);
  };
  const rig = RIG.map(([n, parent, at, to]) => {
    const p = joint(at);
    return { name: n, parent, p, r: to ? fromDown(unit(sub(joint(to), p))) : I3 };
  });
  const J = (n) => rig[BONE[n]].p;
  const knee = J('shinL')[1];
  const hipY = J('legL')[1];
  const hem = knee + 0.95;
  const sockTop = knee - 0.55;
  const ankle = J('footL')[1];

  // Cuerpo visible: cabeza, brazos y rodillas. Las medias salen de la misma malla.
  const hidden = new Set(shoes.deleteVerts);
  const isLeg = (w) => ['legL', 'legR', 'shinL', 'shinR', 'footL', 'footR'].reduce((s, b) => s + (w.get(BONE[b]) || 0), 0) > 0.5;
  for (const v of outfit.deleteVerts) if (!(isLeg(baseWeights(v)) && P(v)[1] < hem + 0.5)) hidden.add(v);
  const normal = new Map();
  for (const ring of faces(base)) {
    const n = cross(sub(P(ring[1].v), P(ring[0].v)), sub(P(ring[2].v), P(ring[0].v)));
    for (const { v } of ring) { const q = normal.get(v) || [0, 0, 0]; normal.set(v, q.map((x, a) => x + n[a])); }
  }
  const head = new Builder();
  const limbs = new Builder();
  const sock = new Builder();
  for (const ring of faces(base)) {
    if (ring.some((c) => hidden.has(c.v))) continue;
    const ys = ring.map((c) => P(c.v)[1]);
    const low = isLeg(baseWeights(ring[0].v));
    if (low && Math.min(...ys) < sockTop) {
      sock.face(ring.map((c) => {
        const w = baseWeights(c.v);
        const p = P(c.v);
        p[1] = Math.min(p[1], sockTop); // borde parejo
        const side = p[0] > 0 ? 'L' : 'R';
        const k = J(`shin${side}`);
        const f = J(`foot${side}`);
        const t = Math.max(0, Math.min(1, (k[1] - p[1]) / (k[1] - f[1])));
        const ang = Math.atan2(p[0] - (k[0] + (f[0] - k[0]) * t), p[2] - (k[2] + (f[2] - k[2]) * t));
        const n = unit(normal.get(c.v));
        const out = 0.07;
        return sock.vertex(`${c.v}`, c.v, [p[0] + n[0] * out, p[1], p[2] + n[2] * out], place(SOCK, Math.abs(ang) / Math.PI, (sockTop - p[1]) / (sockTop - ankle + 0.6)), w);
      }));
      if (Math.max(...ys) < sockTop) continue;
    }
    const b = (baseWeights(ring[0].v).get(BONE.head) || 0) > 0.5 ? head : limbs;
    b.face(ring.map((c) => b.vertex(`${c.v}/${c.t}`, c.v, P(c.v), c.uv, baseWeights(c.v))));
    visible.add(ring.map((c) => c.uv.map((x) => (x * 1024).toFixed(1)).join()).join(' '));
  }
  head.simplify(2000, 0.01);
  limbs.simplify(1300, 0.03);
  sock.simplify(520, 0.01);

  // Camiseta y pantalón (el vaquero original, cortado sobre la rodilla y con vuelo)
  const cloth = fit(outfit, pos);
  const pants = new Set();
  const shirt = new Set();
  for (const ring of faces(outfit, outfit.faceSizes)) for (const c of ring) (c.uv[1] > 0.41 ? pants : shirt).add(c.v);
  const kit = new Builder();
  const clothP = cloth.pos.map((p, i) => {
    if (!pants.has(i)) {
      // Camiseta suelta: más aire en la cintura y las mangas
      const c = J('chest');
      const arm = (cloth.w[i].get(BONE.armL) || 0) + (cloth.w[i].get(BONE.armR) || 0);
      const k = 1 + 0.07 * smooth(c[1] + 1, hipY + 0.6, p[1]) * (1 - arm);
      let q = [p[0] * k, p[1], (p[2] - c[2]) * k + c[2]];
      if (arm > 0.5) {
        const s = p[0] > 0 ? 'L' : 'R';
        const a = J(`arm${s}`);
        const d = unit(sub(J(`fore${s}`), a));
        const r = sub(p, a);
        const t = r[0] * d[0] + r[1] * d[1] + r[2] * d[2];
        const axis = a.map((x, m) => x + d[m] * t);
        const g = 1 + 0.16 * smooth(0.4, 1.5, t);
        q = axis.map((x, m) => x + (p[m] - x) * g);
      }
      return q;
    }
    const side = p[0] > 0 ? 'L' : 'R';
    const h = J(`leg${side}`);
    const k = J(`shin${side}`);
    const y = Math.max(hem, p[1]);
    const t = Math.max(0, Math.min(1, (h[1] - y) / (h[1] - k[1])));
    const ax = [h[0] + (k[0] - h[0]) * t, h[2] + (k[2] - h[2]) * t];
    const flare = 1.02 + 0.24 * smooth(0.1, 0.85, t);
    return [ax[0] + (p[0] - ax[0]) * flare, y, ax[1] + (p[2] - ax[1]) * flare];
  });
  for (const ring of faces(outfit, outfit.faceSizes)) {
    if (pants.has(ring[0].v) && ring.every((c) => cloth.pos[c.v][1] <= hem)) continue;
    kit.face(ring.map((c) => kit.vertex(`${c.v}/${c.t}`, c.v, clothP[c.v], c.uv, cloth.w[c.v])));
  }

  const boots = new Builder();
  const sf = fit(shoes, pos);
  for (const ring of faces(shoes, shoes.faceSizes)) {
    // La caña del zapato original se pinta como media
    const cuff = ring.reduce((s, c) => s + sf.pos[c.v][1] / ring.length, 0) > ankle + 0.12;
    boots.face(ring.map((c) => boots.vertex(`${c.v}/${c.t}/${cuff}`, c.v, sf.pos[c.v], cuff ? place(SOCK, 0.5, 0.85) : place(BOOT, c.uv[0], c.uv[1]), sf.w[c.v])));
  }
  boots.simplify(800, 0.03);

  const eye = new Builder();
  const ef = fit(eyes, pos);
  for (const ring of faces(eyes, eyes.faceSizes)) {
    eye.face(ring.map((c) => eye.vertex(`${c.v}/${c.t}`, c.v, ef.pos[c.v], place(EYE, c.uv[0], c.uv[1]), ef.w[c.v])));
  }

  const meshes = [['skin', [head, limbs]], ['kit', [kit, sock, boots, eye]]];
  for (const h of hairs) {
    const pack = load(`proxies/hair_${h}`);
    const hb = new Builder();
    const hf = fit(pack, pos);
    for (const ring of faces(pack, pack.faceSizes)) {
      hb.face(ring.map((c) => hb.vertex(`${c.v}/${c.t}`, c.v, hf.pos[c.v], c.uv, hf.w[c.v])));
    }
    // Luz pareja sobre todo el peinado: las normales salen del centro de la cabeza
    const c = [0, 1, 2].map((a) => (Math.min(...hf.pos.map((p) => p[a])) + Math.max(...hf.pos.map((p) => p[a]))) / 2);
    hb.center = [c[0], c[1] - 0.2, c[2]];
    hb.round = h === 'afro01' ? 0.92 : 0.6;
    hb.simplify(h === 'afro01' ? 1800 : 2200, 0.02);
    meshes.push([`hair_${h}`, [hb]]);
  }

  // ---------- GLB
  const doc = new Document();
  doc.createExtension(KHRMeshQuantization).setRequired(true);
  const buffer = doc.createBuffer();
  const scene = doc.createScene();
  const U = 0.1; // decímetros a metros
  const ground = Math.min(...sf.pos.map((p) => p[1]));
  const lift = (p) => [p[0] * U, (p[1] - ground) * U, p[2] * U];
  const top = doc.createNode('player');
  scene.addChild(top);
  const nodes = rig.map((b) => {
    const node = doc.createNode(`bone_${b.name}`);
    if (!b.parent) node.setTranslation(lift(b.p));
    else {
      const q = rig[BONE[b.parent]];
      node.setTranslation(tMul(q.r, sub(b.p, q.p).map((x) => x * U)));
    }
    return node;
  });
  rig.forEach((b, i) => (b.parent ? nodes[BONE[b.parent]] : top).addChild(nodes[i]));
  const inverse = new Float32Array(rig.flatMap((b) => {
    const r = b.r;
    const t = tMul(r, lift(b.p)).map((x) => -x);
    // por columnas; la rotación inversa es la transpuesta
    return [r[0], r[1], r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0, ...t, 1];
  }));
  const skin = doc.createSkin('rig').setSkeleton(nodes[0])
    .setInverseBindMatrices(doc.createAccessor().setType('MAT4').setArray(inverse).setBuffer(buffer));
  nodes.forEach((n) => skin.addJoint(n));

  let report = name;
  for (const [id, parts] of meshes) {
    const P0 = []; const N = []; const T = []; const JN = []; const W = []; const I = [];
    for (const b of parts) {
      const ns = b.normals();
      const used = new Map();
      for (const i of b.idx) {
        if (!used.has(i)) {
          used.set(i, P0.length / 3);
          P0.push(...lift(b.pos.slice(i * 3, i * 3 + 3)));
          N.push(...ns[i].map((x) => Math.round(x * 127)), 0);
          T.push(b.uv[i * 2], b.uv[i * 2 + 1]);
          const w = [...b.w[i]].filter((x) => x[1] > 0.005).sort((x, y) => y[1] - x[1]).slice(0, 4);
          const sum = w.reduce((s, x) => s + x[1], 0) || 1;
          const q = w.map((x) => Math.round((x[1] / sum) * 255));
          q[0] += 255 - q.reduce((s, x) => s + x, 0);
          for (let k = 0; k < 4; k++) { JN.push(w[k] ? w[k][0] : 0); W.push(q[k] || 0); }
        }
        I.push(used.get(i));
      }
    }
    const acc = (type, arr, norm = false) => doc.createAccessor().setType(type).setArray(arr).setNormalized(norm).setBuffer(buffer);
    // La normal ocupa 4 bytes con relleno: se guarda como VEC3 de 8 bits
    const n3 = new Int8Array((N.length / 4) * 3);
    for (let i = 0; i < N.length / 4; i++) n3.set(N.slice(i * 4, i * 4 + 3), i * 3);
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', acc('VEC3', new Float32Array(P0)))
      .setAttribute('NORMAL', acc('VEC3', n3, true))
      .setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(T)))
      .setAttribute('JOINTS_0', acc('VEC4', new Uint8Array(JN)))
      .setAttribute('WEIGHTS_0', acc('VEC4', new Uint8Array(W), true))
      .setIndices(acc('SCALAR', new Uint16Array(I)))
      .setMaterial(doc.createMaterial(id).setDoubleSided(id !== 'skin'));
    top.addChild(doc.createNode(`part_${id}`).setMesh(doc.createMesh(id).addPrimitive(prim)).setSkin(skin));
    report += ` ${id}:${I.length / 3}`;
  }
  return new NodeIO().registerExtensions([KHRMeshQuantization]).write(`${OUT}/${name}.glb`, doc).then(() => console.log(report));
}

const M = 'macrodetails';
const athletic = (muscle, tall) => [
  [`${M}_universal-male-young-averagemuscle-averageweight`, 1 - muscle],
  [`${M}_universal-male-young-maxmuscle-averageweight`, muscle],
  [`${M}_height_male-young-averagemuscle-averageweight-maxheight`, tall],
  [`${M}_proportions_male-young-averagemuscle-averageweight-idealproportions`, 0.6]
];
const mix = (a, b, c) => [[`${M}_caucasian-male-young`, a], [`${M}_african-male-young`, b], [`${M}_asian-male-young`, c]].filter((x) => x[1]);
const both = (n, w) => [[n.replace('#', 'l'), w], [n.replace('#', 'r'), w]];
const STYLES = ['short01', 'short02', 'short04', 'afro01'];
await build('player-a', [...mix(0.85, 0, 0.15), ...athletic(0.5, 0.15),
  ['chin_chin-width-incr', 0.35], ['nose_nose-scale-vert-incr', 0.25], ['head_head-rectangular', 0.3]], ['short04', 'short02']);
await build('player-b', [...mix(0.1, 0.9, 0), ...athletic(0.65, 0.2),
  ['head_head-oval', 0.4], ...both('cheek_#-cheek-bones-incr', 0.4)], ['afro01', 'short02']);
await build('player-c', [...mix(0.45, 0.2, 0.35), ...athletic(0.4, 0.05),
  ['nose_nose-width2-incr', 0.3], ['head_head-round', 0.35], ['mouth_mouth-scale-horiz-incr', 0.25]], ['short01', 'short02']);
await build('player-d', [...mix(0.15, 0.05, 0.8), ...athletic(0.35, 0),
  ['chin_chin-width-decr', 0.3], ['head_head-diamond', 0.3]], ['short04', 'short02']);
await build('player-e', [...mix(0.55, 0.45, 0), ...athletic(0.8, 0.25),
  ['head_head-square', 0.55], ['nose_nose-hump-incr', 0.5], ['chin_chin-prominent-incr', 0.45], ['head_head-age-incr', 0.3],
  ['eyebrows_eyebrows-trans-down', 0.35]], ['afro01', 'short01']);

// ---------- texturas
const tex = (f) => `${DATA}/textures/${f}`;
/** Pinta las cejas directamente sobre la piel, siguiendo las UV del cuerpo. */
async function skinTexture(src, brow, out) {
  const size = 1024;
  const polys = [...visible].map((v) => `<polygon points="${v}"/>`).join('');
  const mask = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><g fill="#fff" stroke="#fff" stroke-width="10">${polys}</g></svg>`)).ensureAlpha().extractChannel(3).raw().toBuffer();
  const img = await sharp(tex(src)).resize(size, size).removeAlpha().raw().toBuffer();
  const flat = [...img.subarray(0, 3)]; // color liso del fondo de la textura
  for (let i = 0; i < size * size; i++) for (let k = 0; k < 3; k++) img[i * 3 + k] += (flat[k] - img[i * 3 + k]) * (1 - mask[i] / 255);
  const pack = load(`proxies/eyebrows_${brow}`);
  const { data, info } = await sharp(tex(`eyebrows_${brow}.png`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const uvOf = new Map();
  for (const ring of faces(base)) for (const c of ring) if (!uvOf.has(c.v)) uvOf.set(c.v, c.uv);
  const at = (i) => {
    const r = [0, 0];
    for (let k = 0; k < 3; k++) {
      const uv = uvOf.get(pack.refs[i * 3 + k]);
      r[0] += uv[0] * pack.weights[i * 3 + k];
      r[1] += uv[1] * pack.weights[i * 3 + k];
    }
    return r.map((x) => x * size);
  };
  for (const ring of faces(pack, pack.faceSizes)) {
    for (let t = 2; t < ring.length; t++) {
      const tri = [ring[0], ring[t - 1], ring[t]];
      const [a, b, c] = tri.map((x) => at(x.v));
      const det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      if (Math.abs(det) < 1e-6) continue;
      for (let y = Math.floor(Math.min(a[1], b[1], c[1])); y <= Math.max(a[1], b[1], c[1]); y++) {
        for (let x = Math.floor(Math.min(a[0], b[0], c[0])); x <= Math.max(a[0], b[0], c[0]); x++) {
          const v = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / det;
          const w = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / det;
          if (v < 0 || w < 0 || v + w > 1) continue;
          const u = 1 - v - w;
          const sx = Math.min(info.width - 1, Math.floor((tri[0].uv[0] * u + tri[1].uv[0] * v + tri[2].uv[0] * w) * info.width));
          const sy = Math.min(info.height - 1, Math.floor((tri[0].uv[1] * u + tri[1].uv[1] * v + tri[2].uv[1] * w) * info.height));
          const alpha = (data[(sy * info.width + sx) * 4 + 3] / 255) * 0.9;
          const o = (y * size + x) * 3;
          for (let k = 0; k < 3; k++) img[o + k] = img[o + k] * (1 - alpha) + [34, 24, 18][k] * alpha;
        }
      }
    }
  }
  await sharp(img, { raw: { width: size, height: size, channels: 3 } }).webp({ quality: 82 }).toFile(`${OUT}/${out}.webp`);
}
await skinTexture('skin_young_caucasian_male.jpg', 'eyebrow001', 'skin-a');
await skinTexture('skin_young_african_male.jpg', 'eyebrow009', 'skin-b');
await skinTexture('skin_young_caucasian_male2.jpg', 'eyebrow002', 'skin-c');
await skinTexture('skin_young_asian_male.jpg', 'eyebrow009', 'skin-d');
await skinTexture('skin_middleage_caucasian_male.jpg', 'eyebrow001', 'skin-e');
// Peinados en gris, para poder teñirlos de cualquier color
for (const h of STYLES) {
  const { data, info } = await sharp(tex(`hair_${h}.png`)).resize(512, 512).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let sum = 0;
  let n = 0;
  // El color de los bordes transparentes se rellena para que no salga un halo oscuro
  const lum = (i) => data[i] * 0.35 + data[i + 1] * 0.5 + data[i + 2] * 0.15;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 128) { sum += lum(i); n += 1; }
  const mean = sum / n;
  const contrast = h === 'afro01' ? 0.25 : 0.75;
  for (let i = 0; i < data.length; i += 4) {
    const solid = Math.min(1, Math.max(0, (data[i + 3] - 60) / 120));
    const g = 150 * Math.pow(Math.max(0.25, Math.min(1.7, lum(i) / mean)), contrast) * solid + 125 * (1 - solid);
    data[i] = data[i + 1] = data[i + 2] = Math.round(g * (0.86 + 0.28 * Math.abs((Math.sin(i * 12.9898) * 43758.5453) % 1)));
    if (data[i + 3] < 3) data[i + 3] = 3; // así webp conserva el color
  }
  await sharp(data, { raw: info }).webp({ quality: 78, alphaQuality: 88 }).toFile(`${OUT}/hair-${h}.webp`);
}

/** Máscaras en las UV del cuerpo: dónde nace el pelo y dónde la barba. */
async function faceMasks() {
  const size = 1024;
  const P = (v) => [sample[v * 3], sample[v * 3 + 1], sample[v * 3 + 2]];
  const at = (j) => base.meta.joints[j].reduce((s, v, _, l) => s.map((x, a) => x + P(v)[a] / l.length), [0, 0, 0]);
  const eye = at('eye.L____head');
  const upper = at('oris05____head');
  const lower = at('oris01____head');
  const mouth = upper.map((x, i) => (x + lower[i]) / 2);
  const ear = at('head____head');
  const isHead = (v) => { let s = 0; for (const [b, w] of baseWeights(v)) if (b === BONE.head || b === BONE.neck) s += w; return s > 0.5; };
  const cache = new Map();
  const mask = (v) => {
    if (cache.has(v)) return cache.get(v);
    let out = [0, 0];
    if (isHead(v)) {
      const p = P(v);
      const side = Math.abs(p[0]);
      // Línea del pelo: alta en la frente, patilla junto a la oreja y baja en la nuca
      const back = eye[2] - p[2];
      const line0 = eye[1] + 0.62 - 0.12 * smooth(0.2, 0.5, side) - 0.62 * smooth(0.45, 0.85, back) - 0.75 * smooth(0.95, 1.35, back);
      const hair = smooth(line0 - 0.05, line0 + 0.12, p[1]);
      const front = smooth(ear[2] + 0.05, ear[2] + 0.35, p[2]);
      // La línea de la barba sube hacia la patilla
      const line = mouth[1] + 0.16 + smooth(0.3, 0.75, side) * 0.42;
      const below = 1 - smooth(line - 0.06, line + 0.1, p[1]);
      const low = smooth(mouth[1] - 1.0, mouth[1] - 0.6, p[1]);
      const lips = smooth(0.8, 1.25, Math.hypot(side / 0.27, (p[1] - mouth[1]) / 0.1));
      out = [hair, front * below * low * lips];
    }
    cache.set(v, out);
    return out;
  };
  const layers = [Buffer.alloc(size * size * 4), Buffer.alloc(size * size * 4)];
  for (const ring of faces(base)) {
    const m = ring.map((c) => mask(c.v));
    if (!m.some((x) => x[0] > 0 || x[1] > 0)) continue;
    for (let t = 2; t < ring.length; t++) {
      const ids = [0, t - 1, t];
      const [a, b, c] = ids.map((i) => ring[i].uv.map((x) => x * size));
      const det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      if (Math.abs(det) < 1e-6) continue;
      for (let y = Math.floor(Math.min(a[1], b[1], c[1])) - 1; y <= Math.max(a[1], b[1], c[1]) + 1; y++) {
        for (let x = Math.floor(Math.min(a[0], b[0], c[0])) - 1; x <= Math.max(a[0], b[0], c[0]) + 1; x++) {
          if (x < 0 || y < 0 || x >= size || y >= size) continue;
          const v = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / det;
          const w = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / det;
          if (v < -0.08 || w < -0.08 || v + w > 1.08) continue;
          for (const l of [0, 1]) {
            const k = Math.max(0, Math.min(1, m[ids[0]][l] * (1 - v - w) + m[ids[1]][l] * v + m[ids[2]][l] * w));
            const grain = 0.72 + 0.28 * Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453 % 1);
            const o = (y * size + x) * 4 + 3;
            layers[l][o] = Math.max(layers[l][o], Math.round(k * grain * 255));
          }
        }
      }
    }
  }
  for (const [l, n] of [[0, 'scalp'], [1, 'beard']]) {
    await sharp(layers[l], { raw: { width: size, height: size, channels: 4 } }).resize(768, 768).webp({ quality: 40, alphaQuality: 70 }).toFile(`${OUT}/${n}.webp`);
  }
}
await faceMasks();

// Detalle del uniforme en grises (pliegues, botines) que se multiplica por los colores del equipo
const K = 1024;
const nrm = await sharp(tex('outfit_male_casualsuit04_normal.jpg')).resize(K, K).removeAlpha().raw().toBuffer();
const detail = Buffer.alloc(K * K * 3);
for (let i = 0; i < K * K; i++) {
  const nx = nrm[i * 3] / 127.5 - 1;
  const ny = nrm[i * 3 + 1] / 127.5 - 1;
  let fold = 0;
  const y = Math.floor(i / K) / K;
  const x = (i % K) / K;
  if (y < 0.4) {
    // Pliegues suaves de la camiseta
    const w = x * 9 + Math.sin(y * 11 + x * 5) * 0.9;
    fold = (Math.sin(w * 6.3 + y * 9) * 0.5 + Math.sin(w * 11.7 - y * 17) * 0.3) * 0.075 * Math.min(1, y * 5);
  }
  const s = Math.max(0.45, Math.min(1, 0.9 + ny * 0.55 + nx * 0.2 + fold));
  detail.fill(Math.round(s * 255), i * 3, i * 3 + 3);
}
const box = ([x, y, w, h]) => ({ left: Math.round(x * K), top: Math.round(y * K), w: Math.round(w * K), h: Math.round(h * K) });
const b = box(BOOT);
const e = box(EYE);
const blank = await sharp({ create: { width: K, height: Math.round(K * 0.24), channels: 3, background: '#f4f4f4' } }).png().toBuffer();
await sharp(detail, { raw: { width: K, height: K, channels: 3 } }).composite([
  { input: blank, left: 0, top: K - Math.round(K * 0.24) },
  { input: await sharp(tex('outfit_shoes05.jpg')).resize(b.w, b.h, { fit: 'fill' }).grayscale().linear(1.5, 30).png().toBuffer(), left: b.left, top: b.top },
  { input: await sharp(tex('eyes_brown.png')).flatten({ background: '#fff' }).resize(e.w, e.h, { fit: 'fill' }).png().toBuffer(), left: e.left, top: e.top }
]).webp({ quality: 85 }).toFile(`${OUT}/kit-detail.webp`);
