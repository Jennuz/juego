// Movimientos: grabados a personas reales (Universidad Carnegie Mellon) y de Gameplay Football.
// Ver assets/motion/LICENSE.txt.
// Aquí se leen y se mezclan; PlayerAnimator les suma los gestos de cada jugada.

export const BONES = [
  'hips', 'spine', 'chest', 'neck', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR',
  'legL', 'shinL', 'footL', 'legR', 'shinR', 'footR'
];
export const SIZE = BONES.length * 4;
export const AT = Object.fromEntries(BONES.map((b, i) => [b, i * 4]));
const MIRROR = BONES.map((b) => AT[/[LR]$/.test(b) ? b.slice(0, -1) + (b.endsWith('L') ? 'R' : 'L') : b]);
const RAD = Math.PI / 180;

export const clips = {};
export let stand = 1.13; // altura de la cadera de pie, en largos de pierna

export async function loadMotion(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const data = await res.json();
  if (data.stand) stand = data.stand;
  for (const [name, c] of Object.entries(data.clips)) {
    const bytes = Uint8Array.from(atob(c.q), (ch) => ch.charCodeAt(0));
    const raw = new Int16Array(bytes.buffer);
    const q = new Float32Array(raw.length);
    // En el archivo van w, x, y, z
    for (let i = 0; i < raw.length; i += 4) {
      q[i] = raw[i + 1] / 32767;
      q[i + 1] = raw[i + 2] / 32767;
      q[i + 2] = raw[i + 3] / 32767;
      q[i + 3] = raw[i] / 32767;
    }
    clips[name] = { ...c, q };
  }
}

/** Mezcla hacia out (peso k de 0 a 1) el cuadro `at` de una grabación. */
export function blend(out, clip, at, k, loop = true, mirror = false) {
  if (k <= 0.001) return;
  const { n, q } = clip;
  let i;
  let f;
  if (loop) {
    const t = (((at % n) + n) % n);
    i = Math.floor(t) % n;
    f = t - Math.floor(t);
  } else {
    const t = Math.max(0, Math.min(n - 1.001, at));
    i = Math.floor(t);
    f = t - i;
  }
  const a = i * SIZE;
  const b = ((i + 1) % n) * SIZE;
  for (let o = 0; o < SIZE; o += 4) {
    const s = mirror ? MIRROR[o >> 2] : o;
    const same = q[a + s] * q[b + s] + q[a + s + 1] * q[b + s + 1] + q[a + s + 2] * q[b + s + 2] + q[a + s + 3] * q[b + s + 3] < 0 ? -1 : 1;
    const m = mirror ? -1 : 1;
    const x = q[a + s] * (1 - f) + q[b + s] * f * same;
    const y = (q[a + s + 1] * (1 - f) + q[b + s + 1] * f * same) * m;
    const z = (q[a + s + 2] * (1 - f) + q[b + s + 2] * f * same) * m;
    const w = q[a + s + 3] * (1 - f) + q[b + s + 3] * f * same;
    toward(out, o, x, y, z, w, k);
  }
}

/** Lleva un hueso hacia el giro dado por el camino corto. */
function toward(out, o, x, y, z, w, k) {
  const s = out[o] * x + out[o + 1] * y + out[o + 2] * z + out[o + 3] * w < 0 ? -k : k;
  const r = 1 - k;
  const nx = out[o] * r + x * s;
  const ny = out[o + 1] * r + y * s;
  const nz = out[o + 2] * r + z * s;
  const nw = out[o + 3] * r + w * s;
  const d = 1 / (Math.hypot(nx, ny, nz, nw) || 1);
  out[o] = nx * d;
  out[o + 1] = ny * d;
  out[o + 2] = nz * d;
  out[o + 3] = nw * d;
}

const e = [0, 0, 0, 1];
function euler(x, y, z) {
  const cx = Math.cos(x * RAD * 0.5);
  const sx = Math.sin(x * RAD * 0.5);
  const cy = Math.cos(y * RAD * 0.5);
  const sy = Math.sin(y * RAD * 0.5);
  const cz = Math.cos(z * RAD * 0.5);
  const sz = Math.sin(z * RAD * 0.5);
  e[0] = cy * sx * cz + sy * cx * sz;
  e[1] = sy * cx * cz - cy * sx * sz;
  e[2] = cy * cx * sz - sy * sx * cz;
  e[3] = cy * cx * cz + sy * sx * sz;
}

/** Pose absoluta de un hueso, en grados, con peso k. */
export function poseTo(out, bone, a, k) {
  if (k <= 0.001) return;
  euler(a[0], a[1], a[2]);
  toward(out, AT[bone], e[0], e[1], e[2], e[3], Math.min(1, k));
}

/** Suma un giro a lo que el hueso ya estaba haciendo. */
export function poseAdd(out, bone, x, y, z) {
  euler(x, y, z);
  const o = AT[bone];
  const ax = out[o];
  const ay = out[o + 1];
  const az = out[o + 2];
  const aw = out[o + 3];
  out[o] = aw * e[0] + ax * e[3] + ay * e[2] - az * e[1];
  out[o + 1] = aw * e[1] - ax * e[2] + ay * e[3] + az * e[0];
  out[o + 2] = aw * e[2] + ax * e[1] - ay * e[0] + az * e[3];
  out[o + 3] = aw * e[3] - ax * e[0] - ay * e[1] - az * e[2];
}

/** Altura del punto más bajo de un pie respecto de la cadera. */
export function footLevel(q, side, hip, thigh, shank) {
  // De abajo hacia arriba: punta y talón del pie, tobillo, rodilla, cadera
  const level = (px, py, pz) => {
    let x = px;
    let y = py;
    let z = pz;
    const spin = (o) => {
      const qx = q[o];
      const qy = q[o + 1];
      const qz = q[o + 2];
      const qw = q[o + 3];
      const tx = 2 * (qy * z - qz * y);
      const ty = 2 * (qz * x - qx * z);
      const tz = 2 * (qx * y - qy * x);
      x += qw * tx + qy * tz - qz * ty;
      y += qw * ty + qz * tx - qx * tz;
      z += qw * tz + qx * ty - qy * tx;
    };
    spin(AT[`foot${side}`]);
    y -= shank;
    spin(AT[`shin${side}`]);
    y -= thigh;
    spin(AT[`leg${side}`]);
    x += hip.x;
    y += hip.y;
    z += hip.z;
    spin(AT.hips);
    return y;
  };
  return Math.min(level(0, -0.085, 0.17), level(0, -0.085, -0.05));
}
