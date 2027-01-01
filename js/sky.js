// Cielo pintado por código: degradado, nubes, sol, luna y estrellas. Se pinta una vez por partido y después no cuesta nada.
const W = 1024;
const H = 512;
const N = 256;

let grid = null;
/** Ruido suave que se repite cada 256 casillas. */
function noise(x, y) {
  if (!grid) grid = Float32Array.from({ length: N * N }, () => Math.random());
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let fx = x - xi;
  let fy = y - yi;
  fx *= fx * (3 - 2 * fx);
  fy *= fy * (3 - 2 * fy);
  const x0 = xi & 255;
  const x1 = (xi + 1) & 255;
  const y0 = (yi & 255) * N;
  const y1 = ((yi + 1) & 255) * N;
  const a = grid[y0 + x0] + (grid[y0 + x1] - grid[y0 + x0]) * fx;
  const b = grid[y1 + x0] + (grid[y1 + x1] - grid[y1 + x0]) * fx;
  return a + (b - a) * fy;
}
const clouds = (x, y) => noise(x, y) * 0.5 + noise(x * 2.1 + 7, y * 2.1) * 0.26 + noise(x * 4.3, y * 4.3 + 3) * 0.14 + noise(x * 8.7, y * 8.7) * 0.1;
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const soft = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** look: { sky: [cenit, medio, horizonte, suelo], cloud, shade, cover, stars, glow }; dir: hacia dónde va la luz. */
export function paintSky(ctx, look, dir) {
  const img = ctx.createImageData(W, H);
  const px = img.data;
  const [top, mid, low, ground] = look.sky.map(hex);
  const cloud = hex(look.cloud);
  const shade = hex(look.shade);
  const glow = look.glow ? hex(look.glow) : null;
  // El sol se ve algo más bajo de donde alumbra, para que asome sobre las gradas
  const size = Math.hypot(dir[0], dir[2]);
  const up = look.low;
  const sun = [(-dir[0] / size) * Math.sqrt(1 - up * up), up, (-dir[2] / size) * Math.sqrt(1 - up * up)];
  for (let j = 0; j < H; j++) {
    const tilt = ((j + 0.5) / H) * Math.PI;
    // Fila 0 del lienzo: el punto más bajo de la esfera
    const y = -Math.cos(tilt);
    const ring = Math.sin(tilt);
    const t = Math.pow(Math.max(0, y), 0.55);
    for (let i = 0; i < W; i++) {
      const at = (j * W + i) * 4;
      px[at + 3] = 255;
      if (y < -0.02) { px[at] = ground[0]; px[at + 1] = ground[1]; px[at + 2] = ground[2]; continue; }
      const a = ((i + 0.5) / W) * Math.PI * 2;
      const x = ring * Math.cos(a);
      const z = -ring * Math.sin(a);
      const k = t < 0.55 ? t / 0.55 : (t - 0.55) / 0.45;
      const [p, q] = t < 0.55 ? [low, mid] : [mid, top];
      let r = p[0] + (q[0] - p[0]) * k;
      let g = p[1] + (q[1] - p[1]) * k;
      let b = p[2] + (q[2] - p[2]) * k;
      const near = x * sun[0] + y * sun[1] + z * sun[2];
      if (look.stars && y > 0.08 && Math.random() < 0.0016) { const s = 60 + Math.random() * 170; r += s; g += s; b += s; }
      if (glow) {
        const s = soft(0.72, 1, near) * 0.55 * look.halo + soft(look.disc - 0.0006, look.disc, near);
        r += (glow[0] - r) * Math.min(1, s); g += (glow[1] - g) * Math.min(1, s); b += (glow[2] - b) * Math.min(1, s);
      }
      // Nubes en un plano sobre la cancha: se achican hacia el horizonte
      const f = 2.2 / (Math.max(0, y) + 0.12);
      const n = clouds(x * f + 40, z * f + 40);
      const c = soft(1 - look.cover, 1 - look.cover + (look.haze || 0.2), n) * soft(0, 0.12, y) * look.solid;
      if (c > 0) {
        const lit = soft(0.0, 0.16, n - clouds(x * f + 40 + sun[0] * 0.35, z * f + 40 + sun[2] * 0.35) + 0.08); // el lado del sol, más claro
        r += (shade[0] + (cloud[0] - shade[0]) * lit - r) * c;
        g += (shade[1] + (cloud[1] - shade[1]) * lit - g) * c;
        b += (shade[2] + (cloud[2] - shade[2]) * lit - b) * c;
      }
      px[at] = r; px[at + 1] = g; px[at + 2] = b;
    }
  }
  ctx.putImageData(img, 0, 0);
}
export const SKY_SIZE = [W, H];
