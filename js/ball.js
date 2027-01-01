// Física del balón: aire, efecto, botes y rodadura. La usan el juego y la IA, así ambos ven lo mismo.
// Unidades: metros, segundos y radianes. p posición, v velocidad, w giro (como vector).

export const RADIUS = 0.17; // el real mide 0,11: se agranda un poco para seguirlo en el teléfono
export const GRAVITY = 9.81;
const DRAG = 0.0125; // roce del aire, crece con el cuadrado de la velocidad
const MAGNUS = 0.0062; // cuánto curva el giro
const SPIN_DECAY = 0.35;
const BOUNCE = 0.6;
const GRIP = 0.45; // roce del pasto en cada bote
const MAX_SPIN = 75; // doce vueltas por segundo, como un tiro libre con rosca

/** Avanza el balón dt segundos, modificando p, v y w. */
export function step(p, v, w, dt) {
  const grounded = p.y <= RADIUS + 0.012 && Math.abs(v.y) < 0.9;
  const speed = Math.hypot(v.x, v.y, v.z);
  const ax = -DRAG * speed * v.x + MAGNUS * (w.y * v.z - w.z * v.y);
  const ay = -DRAG * speed * v.y + MAGNUS * (w.z * v.x - w.x * v.z);
  const az = -DRAG * speed * v.z + MAGNUS * (w.x * v.y - w.y * v.x);
  if (grounded) {
    p.y = RADIUS;
    v.y = 0;
    const flat = Math.hypot(v.x, v.z);
    // Rodando casi no hay efecto lateral: manda el pasto
    v.x += (ax * 0.35 - DRAG * 0.65 * speed * v.x) * dt;
    v.z += (az * 0.35 - DRAG * 0.65 * speed * v.z) * dt;
    const slow = flat > 1e-4 ? Math.max(0, 1 - ((1.1 + 0.13 * flat) * dt) / flat) : 0;
    v.x *= slow;
    v.z *= slow;
    const roll = Math.min(1, dt * 9);
    w.x += (v.z / RADIUS - w.x) * roll;
    w.z += (-v.x / RADIUS - w.z) * roll;
    w.y *= Math.exp(-dt * 1.6);
    p.x += v.x * dt;
    p.z += v.z * dt;
    return;
  }
  v.x += ax * dt;
  v.z += az * dt;
  p.x += v.x * dt;
  p.z += v.z * dt;
  p.y += v.y * dt + 0.5 * (ay - GRAVITY) * dt * dt;
  v.y += (ay - GRAVITY) * dt;
  const fade = Math.exp(-dt * SPIN_DECAY);
  w.x *= fade;
  w.y *= fade;
  w.z *= fade;
  if (p.y < RADIUS && v.y < 0) {
    // Bote: el pasto frena el punto de contacto, así el giro se cambia por velocidad y al revés
    p.y = RADIUS;
    const hit = -v.y;
    v.y = hit > 0.9 ? hit * BOUNCE : 0;
    const sx = v.x + w.z * RADIUS;
    const sz = v.z - w.x * RADIUS;
    const slip = Math.hypot(sx, sz);
    if (slip > 1e-3) {
      const push = Math.min(0.4 * slip, GRIP * (1 + BOUNCE) * hit) / slip;
      v.x -= sx * push;
      v.z -= sz * push;
      w.z -= (1.5 * sx * push) / RADIUS;
      w.x += (1.5 * sz * push) / RADIUS;
    }
  }
}

const clone = (o) => ({ x: o.x, y: o.y, z: o.z });
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const DT = 1 / 60;

/** Rapidez horizontal para recorrer d metros por el aire en t segundos. */
export const airSpeed = (d, t) => (Math.exp(DRAG * d) - 1) / (DRAG * t);

const limit = (x) => clamp(x, -MAX_SPIN, MAX_SPIN);

/** Giro que empuja el balón hacia +x con esa aceleración, si avanza a vz por el eje z. */
export const curlSpin = (ax, vz) => limit(ax / (MAGNUS * (Math.sign(vz) || 1) * Math.max(8, Math.abs(vz))));

/** Suma giro lateral sin pasarse de lo que logra un pie. */
export const addCurl = (w, ax, vz) => { w.y = limit(w.y + curlSpin(ax, vz)); };

/** Gira un cuaternión {x, y, z, w} con la velocidad angular dada. */
export function turn(q, w, dt) {
  const h = dt / 2;
  const { x, y, z, w: s } = q;
  const nx = x + h * (w.x * s + w.y * z - w.z * y);
  const ny = y + h * (w.y * s + w.z * x - w.x * z);
  const nz = z + h * (w.z * s + w.x * y - w.y * x);
  const ns = s - h * (w.x * x + w.y * y + w.z * z);
  const n = 1 / Math.hypot(nx, ny, nz, ns);
  q.set(nx * n, ny * n, nz * n, ns * n);
}

/**
 * Velocidad inicial para pasar por el blanco {x, y, z} saliendo con esa rapidez horizontal y ese giro.
 * Prueba el tiro en una simulación y corrige, por eso cuenta bien la curva y el aire.
 */
export function aim(from, target, power, spin = { x: 0, y: 0, z: 0 }) {
  const dx = target.x - from.x;
  const dz = target.z - from.z;
  const d = Math.hypot(dx, dz) || 1;
  const ux = dx / d;
  const uz = dz / d;
  let side = 0;
  const t0 = d / (power * 0.9);
  let vy = (target.y - from.y + 0.5 * GRAVITY * t0 * t0) / t0;
  const out = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < 6; i++) {
    vy = clamp(vy, -2, 11);
    const n = Math.hypot(1, side);
    out.x = ((ux + uz * side) / n) * power;
    out.z = ((uz - ux * side) / n) * power;
    out.y = vy;
    const p = clone(from);
    const v = clone(out);
    const w = clone(spin);
    let t = 0;
    let along = 0;
    while (t < 3) {
      step(p, v, w, DT);
      t += DT;
      along = (p.x - from.x) * ux + (p.z - from.z) * uz;
      if (along >= d) break;
    }
    const off = (p.x - from.x) * uz - (p.z - from.z) * ux;
    side -= off / d;
    vy += clamp((target.y - p.y) / t, -3, 3);
    if (Math.abs(off) < 0.03 && Math.abs(target.y - p.y) < 0.05) break;
  }
  return out;
}

/** Globo: sale con velocidad vertical vy y baja justo sobre (x, z) a la altura indicada. */
export function lob(from, x, z, vy, height = RADIUS, spin = { x: 0, y: 0, z: 0 }) {
  const dx = x - from.x;
  const dz = z - from.z;
  const d = Math.hypot(dx, dz) || 1;
  const time = (vy + Math.sqrt(Math.max(0, vy * vy - 2 * GRAVITY * (height - from.y)))) / GRAVITY;
  let aimX = dx;
  let aimZ = dz;
  const out = { x: 0, y: vy, z: 0 };
  for (let i = 0; i < 4; i++) {
    const r = Math.hypot(aimX, aimZ) || 1;
    const power = airSpeed(r, time);
    out.x = (aimX / r) * power;
    out.z = (aimZ / r) * power;
    const p = clone(from);
    const v = clone(out);
    const w = clone(spin);
    for (let t = 0; t < 4 && !(v.y < 0 && p.y <= height + 0.02); t += DT) step(p, v, w, DT);
    const ex = x - p.x;
    const ez = z - p.z;
    if (Math.hypot(ex, ez) < 0.08 + d * 0.003) break;
    aimX += ex;
    aimZ += ez;
  }
  return { ...out, time };
}

// Tabla de pases rasos: para cada fuerza, a qué distancia va el balón en cada instante
const FIRST = 6;
const LAST = 34;
const TICK = 0.05;
const table = [];
for (let power = FIRST; power <= LAST; power++) {
  const p = { x: 0, y: RADIUS, z: 0 };
  const v = { x: 0, y: 1, z: power };
  const w = { x: power / RADIUS, y: 0, z: 0 };
  const far = [0];
  const fast = [power];
  for (let i = 0; i < 100; i++) {
    for (let k = 0; k < 3; k++) step(p, v, w, TICK / 3);
    far.push(p.z);
    fast.push(v.z);
  }
  table.push({ far, fast });
}

function when(row, d) {
  const { far } = row;
  let a = 0;
  let b = far.length - 1;
  if (d >= far[b]) return b;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (far[m] < d) a = m; else b = m;
  }
  return a + (d - far[a]) / (far[b] - far[a] || 1);
}

/** Segundos que tarda un pase raso en recorrer d metros. */
export function rollTime(power, d) {
  const k = clamp(power, FIRST, LAST) - FIRST;
  const i = Math.min(table.length - 2, Math.floor(k));
  const a = when(table[i], d);
  return (a + (when(table[i + 1], d) - a) * (k - i)) * TICK;
}

/** Fuerza con la que un pase raso llega a d metros con la rapidez pedida. */
export function rollPower(d, arrive) {
  for (let i = 0; i < table.length; i++) {
    const row = table[i];
    const t = when(row, d);
    if (t < row.far.length - 1 && row.fast[Math.floor(t)] >= arrive) return FIRST + i;
  }
  return LAST;
}
