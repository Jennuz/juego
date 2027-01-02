import { BONES, SIZE as POSE, blend, clips, footLevel, loadMotion, poseAdd, poseTo, stand } from './motion.js';

// Futbolistas: carga de modelos, uniformes pintados por código y animación del cuerpo.

const URL_OF = (f) => new URL(`../assets/players/${f}`, import.meta.url).href;
const SIZE = 1024; // medida en que se dibuja el uniforme
const RES = (navigator.deviceMemory || 8) <= 4 ? 512 : 1024; // textura real, menor en teléfonos modestos
const BODIES = ['a', 'b', 'c', 'd', 'e'];
const HAIR_COLORS = { negro: [0.12, 0.105, 0.1], castano: [0.31, 0.2, 0.13], rubio: [0.66, 0.45, 0.27], claro: [0.45, 0.29, 0.18] };

// Cuerpo, peinado (null: rapado), color de pelo, altura, barba (0 a 1) y tono de piel.
// Primero los locales y luego la visita; el último de cada equipo es el portero
const LOOKS = [
  ['b', null, 'negro', 1.84, 0.55, [1.05, 1.02, 1]], ['a', 'short02', 'castano', 1.88, 0.25, [0.97, 0.92, 0.88]],
  ['d', 'short04', 'negro', 1.79, 0, [0.98, 0.95, 0.92]], ['e', 'short01', 'castano', 1.86, 0.95, [0.93, 0.86, 0.8]],
  ['b', 'afro01', 'negro', 1.83, 0, [1.25, 1.16, 1.08]], ['c', 'short02', 'negro', 1.93, 0.6, [0.9, 0.82, 0.74]],
  ['c', 'short01', 'claro', 1.87, 0.35, [1, 0.96, 0.93]], ['b', 'short02', 'negro', 1.9, 0.9, [0.95, 0.92, 0.9]],
  ['a', null, 'castano', 1.81, 0.8, [0.98, 0.93, 0.9]], ['e', 'afro01', 'negro', 1.83, 0.4, [0.74, 0.62, 0.52]],
  ['d', 'short02', 'negro', 1.85, 0.2, [0.9, 0.84, 0.78]], ['a', 'short04', 'rubio', 1.94, 0, [1, 0.97, 0.95]],
  ['e', null, 'castano', 1.84, 0.45, [0.96, 0.9, 0.86]], // árbitro
  // Suplentes: tres locales y tres visitantes
  ['d', 'short02', 'castano', 1.82, 0.5, [0.94, 0.88, 0.82]], ['a', 'short04', 'negro', 1.87, 0.7, [0.95, 0.89, 0.84]], ['b', 'short02', 'negro', 1.81, 0.3, [1.15, 1.08, 1.02]],
  ['e', 'short01', 'rubio', 1.86, 0.3, [1, 0.95, 0.92]], ['c', 'short02', 'castano', 1.79, 0, [0.95, 0.88, 0.82]], ['b', null, 'negro', 1.89, 0.7, [0.9, 0.88, 0.86]],
  // Fichajes del modo carrera: ocho de campo y dos porteros
  ['d', 'short01', 'rubio', 1.83, 0.3, [1, 0.96, 0.92]], ['e', 'short04', 'negro', 1.88, 0.6, [0.84, 0.74, 0.64]], ['a', 'afro01', 'castano', 1.8, 0, [0.92, 0.84, 0.76]],
  ['c', null, 'negro', 1.9, 0.9, [0.96, 0.9, 0.85]], ['b', 'short01', 'negro', 1.82, 0.8, [1.1, 1.04, 0.98]], ['d', 'afro01', 'negro', 1.85, 0.5, [0.72, 0.6, 0.5]],
  ['e', 'short02', 'claro', 1.78, 0, [0.98, 0.94, 0.9]], ['c', 'short04', 'negro', 1.86, 0.2, [0.92, 0.85, 0.78]],
  ['a', 'short01', 'negro', 1.95, 0.5, [0.94, 0.87, 0.8]], ['d', null, 'castano', 1.92, 0.3, [0.9, 0.82, 0.74]]
];
const KEEPERS = [5, 11, 27, 28];
export const REFEREE = 12;
const REFEREE_SHIRTS = ['#17191d', '#e63f8c', '#27b6dc', '#f0e13a'];
const NUMBERS = [10, 2, 4, 7, 9, 1];
const BENCH_NUMBERS = [8, 11, 5];
/** Aspecto de cada persona: who 0-5 titulares, 6-8 suplentes. */
export const lookOf = (home, who) => (who < 6 ? (home ? 0 : 6) + who : (home ? 13 : 16) + who - 6);

// Uniformes de tu equipo. need: puntos totales para desbloquearlos
export const HOME_KITS = [
  { name: 'CLÁSICO', need: 0, shirt: '#f4f4f2', trim: '#d3202e', shorts: '#15233f', socks: '#f4f4f2', number: '#15233f', pattern: 'sash', boots: '#c8ff45' },
  { name: 'COBRE', need: 40, shirt: '#b9582a', trim: '#f2dcc0', shorts: '#3a2016', socks: '#b9582a', number: '#fff3e2', pattern: 'band', boots: '#f2dcc0' },
  { name: 'MARINO', need: 100, shirt: '#1d3f8f', trim: '#f4f4f2', shorts: '#f4f4f2', socks: '#1d3f8f', number: '#ffffff', pattern: 'hoops', boots: '#ff5a3c' },
  { name: 'NEÓN', need: 200, shirt: '#16181d', trim: '#c8ff45', shorts: '#16181d', socks: '#c8ff45', number: '#c8ff45', pattern: 'stripes', boots: '#c8ff45' },
  { name: 'LEYENDA', need: 350, shirt: '#fbf6e6', trim: '#d8b45a', shorts: '#fbf6e6', socks: '#fbf6e6', number: '#7a5a12', pattern: 'halves', boots: '#d8b45a' }
];

/** Diferencia de color entre dos camisetas (0 iguales, 1 opuestas). */
function contrast(a, b) {
  const c = [a, b].map((h) => BABYLON.Color3.FromHexString(h));
  return Math.hypot(c[0].r - c[1].r, c[0].g - c[1].g, c[0].b - c[1].b) / 1.73;
}
/** Si tu uniforme se confunde con el del rival, usas el primero que no. */
export function homeKitFor(index, rival) {
  const mine = HOME_KITS[index];
  if (contrast(mine.shirt, rival.shirt) > 0.3) return mine;
  return contrast(HOME_KITS[0].shirt, rival.shirt) > 0.3 ? HOME_KITS[0] : HOME_KITS[2];
}
const HOME_GK = { shirt: '#ff8a1f', trim: '#1b1b1b', shorts: '#1b1b1b', socks: '#ff8a1f', number: '#1b1b1b', pattern: 'plain', boots: '#ffffff' };
const AWAY_GK = { shirt: '#3d4653', trim: '#c9d4dd', shorts: '#3d4653', socks: '#3d4653', number: '#ffffff', pattern: 'plain', boots: '#ffffff' };

/** Dibuja el uniforme completo sobre el atlas: camiseta, pantalón, medias y botines. */
function paintKit(ctx, kit, number, detail) {
  const fill = (c, x, y, w, h) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
  ctx.globalCompositeOperation = 'source-over';
  fill(kit.shirt, 0, 0, SIZE, 412);
  const backX = 186;
  const frontX = 577;
  for (const cx of [backX, frontX]) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx - 185, 0, 370, 405);
    ctx.clip();
    if (kit.pattern === 'stripes') for (let i = -3; i <= 3; i++) fill(kit.trim, cx + i * 66 - 15, 0, 30, 405);
    if (kit.pattern === 'hoops') for (let y = 90; y < 400; y += 92) fill(kit.trim, cx - 185, y, 370, 42);
    if (kit.pattern === 'halves') fill(kit.trim, cx, 0, 185, 405);
    if (kit.pattern === 'band') fill(kit.trim, cx - 185, 150, 370, 78);
    if (kit.pattern === 'sash' && cx === frontX) {
      ctx.translate(cx, 200);
      ctx.rotate(-0.72);
      fill(kit.trim, -320, -34, 640, 68);
    }
    ctx.restore();
    fill(kit.trim, cx - 160, 376, 320, 14);
  }
  // Mangas
  fill(kit.pattern === 'halves' ? kit.trim : kit.shirt, 735, 90, SIZE - 735, 320);
  for (const y of [112, 262]) {
    ctx.strokeStyle = kit.trim;
    ctx.lineWidth = 16;
    ctx.beginPath();
    ctx.ellipse(868, y + 132, 92, 84, 0, Math.PI, Math.PI * 2);
    ctx.stroke();
  }
  // Número y escudo
  const outlined = (text, size, x, y) => {
    ctx.font = `900 ${size}px "Arial Narrow", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = size * 0.14;
    ctx.strokeStyle = kit.shirt;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = kit.number;
    ctx.fillText(text, x, y);
  };
  if (number) {
    outlined(String(number), 190, backX, 200);
    outlined(String(number), 62, frontX - 48, 128);
  }
  ctx.fillStyle = kit.number;
  ctx.beginPath();
  ctx.moveTo(frontX + 34, 108); ctx.lineTo(frontX + 74, 108); ctx.lineTo(frontX + 74, 134);
  ctx.quadraticCurveTo(frontX + 70, 152, frontX + 54, 160);
  ctx.quadraticCurveTo(frontX + 38, 152, frontX + 34, 134);
  ctx.fill();
  // Pantalón
  fill(kit.shorts, 0, 412, 850, 380);
  for (const x of [207, 602]) fill(kit.trim, x, 412, 18, 380); // costura exterior de cada pierna
  // Medias con vuelta de color
  fill(kit.socks, 0, 796, 470, 228);
  fill(kit.trim, 0, 796, 470, 34);
  fill(kit.trim, 0, 846, 470, 10);
  fill(kit.boots, 474, 796, 320, 228);
  fill('#ffffff', 800, 800, 224, 224); // ojos
  ctx.globalCompositeOperation = 'multiply';
  ctx.drawImage(detail, 0, 0, SIZE, SIZE);
  ctx.globalCompositeOperation = 'source-over';
}

const loadImage = (src) => new Promise((ok, fail) => {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => ok(img);
  img.onerror = () => fail(new Error(`No cargó ${src}`));
  img.src = src;
});

/** Con mala señal una descarga puede fallar: se intenta varias veces antes de rendirse. */
async function retry(task) {
  for (let wait = 700; ; wait *= 2) {
    try { return await task(); } catch (err) {
      if (wait > 3000) throw err;
      await new Promise((ok) => { setTimeout(ok, wait); });
    }
  }
}

/** Fábrica de futbolistas: modelos y materiales compartidos entre los doce. */
export class PlayerFactory {
  constructor(scene) {
    this.scene = scene;
    this.hair = {};
    this.kits = [];
  }

  async load() {
    const root = URL_OF('');
    const pictures = ['kit-detail', 'scalp', 'beard', ...BODIES.map((b) => `skin-${b}`)];
    const [images, , , ...bodies] = await Promise.all([
      Promise.all(pictures.map((f) => retry(() => loadImage(URL_OF(`${f}.webp`))))),
      retry(() => clips.walk || loadMotion(new URL('../assets/motion/moves.json', import.meta.url).href)),
      retry(() => clips.shoot || loadMotion(new URL('../assets/motion/football.json', import.meta.url).href)),
      ...BODIES.map((b) => retry(() => BABYLON.SceneLoader.LoadAssetContainerAsync(root, `player-${b}.glb`, this.scene)))
    ]);
    this.images = Object.fromEntries(pictures.map((f, i) => [f, images[i]]));
    this.detail = this.images['kit-detail'];
    this.bodies = Object.fromEntries(BODIES.map((b, i) => [b, bodies[i]]));
  }

  /** Piel propia de cada jugador: tono, barba y nacimiento del pelo pintados encima. */
  _skinMaterial(name, body, color, beard, tone) {
    const size = RES === 1024 ? 768 : 512;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const tex = new BABYLON.DynamicTexture(`${name}_skin`, canvas, this.scene, true);
    const ctx = tex.getContext();
    ctx.drawImage(this.images[`skin-${body}`], 0, 0, size, size);
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `rgb(${tone.map((x) => Math.round(Math.min(1, x) * 255)).join()})`;
    ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = 'source-over';
    const layer = document.createElement('canvas');
    layer.width = layer.height = size;
    const lc = layer.getContext('2d');
    for (const [file, strength] of [['scalp', 0.9], ['beard', beard * 0.85]]) {
      if (!strength) continue;
      lc.globalCompositeOperation = 'copy';
      lc.drawImage(this.images[file], 0, 0, size, size);
      lc.globalCompositeOperation = 'source-in';
      const depth = file === 'scalp' ? 0.5 : 0.62;
      lc.fillStyle = `rgb(${HAIR_COLORS[color].map((x) => Math.round(x * depth * 255)).join()})`;
      lc.fillRect(0, 0, size, size);
      ctx.globalAlpha = strength;
      ctx.drawImage(layer, 0, 0);
    }
    ctx.globalAlpha = 1;
    tex.update(false);
    const m = this._material(`${name}_skin`, 0.1, 18);
    m.diffuseTexture = tex;
    const bright = Math.max(1, ...tone);
    m.diffuseColor = new BABYLON.Color3(bright, bright, bright);
    return m;
  }

  _material(name, shine, power) {
    const m = new BABYLON.StandardMaterial(name, this.scene);
    m.specularColor = new BABYLON.Color3(shine, shine, shine);
    m.specularPower = power;
    m.emissiveColor = new BABYLON.Color3(0.1, 0.1, 0.11); // luz rebotada, suaviza las sombras de la cara
    // Borde iluminado, como con los reflectores a contraluz
    const rim = new BABYLON.FresnelParameters();
    rim.bias = 0.25;
    rim.power = 2.6;
    rim.leftColor = new BABYLON.Color3(4.2, 4.4, 5);
    rim.rightColor = BABYLON.Color3.White();
    m.emissiveFresnelParameters = rim;
    return m;
  }

  _hairMaterial(style, color) {
    const key = `${style}_${color}`;
    if (!this.hair[key]) {
      const m = this._material(`hair_${key}`, 0.12, 30);
      m.diffuseTexture = new BABYLON.Texture(URL_OF(`hair-${style}.webp`), this.scene, false, false);
      m.diffuseTexture.hasAlpha = true;
      m.useAlphaFromDiffuseTexture = true;
      m.transparencyMode = BABYLON.Material.MATERIAL_ALPHATEST;
      m.alphaCutOff = 0.4;
      m.backFaceCulling = false;
      m.twoSidedLighting = false;
      m.diffuseColor = new BABYLON.Color3(...HAIR_COLORS[color]);
      // El pelo no brilla a contraluz: se vería canoso
      m.emissiveFresnelParameters = null;
      m.emissiveColor = m.diffuseColor.scale(0.12);
      m.specularColor = new BABYLON.Color3(0.05, 0.05, 0.05);
      this.hair[key] = m;
    }
    return this.hair[key];
  }

  /** index: 0-5 locales, 6-11 visitantes. */
  create(name, index, parent) {
    const [body, style, color, height, beard, tone] = LOOKS[index];
    const skin = this._skinMaterial(name, body, color, beard, tone);
    const clone = this.bodies[body].instantiateModelsToScene((n) => `${name}_${n}`, false);
    const model = clone.rootNodes[0];
    const pivot = new BABYLON.TransformNode(`${name}_pivot`, this.scene);
    pivot.parent = parent;
    model.parent = pivot;
    const size = model.getChildMeshes(false).find((m) => m.name.endsWith('part_skin')).getBoundingInfo().boundingBox.maximum.y;
    model.scaling.scaleInPlace(height / size);

    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = RES;
    const tex = new BABYLON.DynamicTexture(`${name}_kit`, canvas, this.scene, true);
    tex.anisotropicFilteringLevel = 4;
    const kit = this._material(`${name}_kit`, 0.06, 14);
    kit.diffuseTexture = tex;
    kit.backFaceCulling = false;
    kit.twoSidedLighting = true;
    this.kits[index] = tex;

    const meshes = [];
    for (const mesh of model.getChildMeshes(false)) {
      const part = mesh.name.slice(mesh.name.indexOf('part_') + 5);
      if (part.startsWith('hair_') && part !== `hair_${style}`) { mesh.dispose(); continue; }
      mesh.material = part === 'skin' ? skin : part === 'kit' ? kit : this._hairMaterial(style, color);
      // Las poses se salen de la caja original: no recortar por cámara
      mesh.alwaysSelectAsActiveMesh = true;
      meshes.push(mesh);
    }
    return { pivot, meshes, animator: new PlayerAnimator(model, pivot, KEEPERS.includes(index)) };
  }

  paint(index, kit) {
    const tex = this.kits[index];
    if (!tex) return;
    const ctx = tex.getContext();
    ctx.setTransform(RES / SIZE, 0, 0, RES / SIZE, 0, 0);
    const number = index === REFEREE ? null : index > 18 ? 0 : index > REFEREE ? BENCH_NUMBERS[(index - 13) % 3] : NUMBERS[index % 6];
    paintKit(ctx, kit, (this.numbers && this.numbers[index]) || number, this.detail);
    tex.update(false);
  }

  /** El árbitro viste el color que menos se confunda con los dos equipos. */
  paintReferee(home, away) {
    const worst = (c) => Math.min(contrast(c, home.shirt), contrast(c, away.shirt), contrast(c, '#2f8f3f'));
    const shirt = REFEREE_SHIRTS.reduce((m, c) => (worst(c) > worst(m) ? c : m));
    this.paint(REFEREE, { shirt, trim: shirt === '#17191d' ? '#e8e8e8' : '#17191d', shorts: '#17191d', socks: '#17191d', number: '#f4f4f2', pattern: 'plain', boots: '#26282c' });
  }

  paintHome(kit) {
    this.homeKit = kit;
    for (const i of Object.keys(this.kits).map(Number)) this._paintMate(i);
  }

  _paintMate(i) {
    if (i < 6 || (i > 12 && i < 16) || i > 18) this.paint(i, KEEPERS.includes(i) ? HOME_GK : this.homeKit);
  }

  /** Números del plantel de la carrera ({ aspecto: número }); null: los de siempre. */
  setNumbers(numbers) {
    const before = this.numbers || {};
    this.numbers = numbers;
    const now = numbers || {};
    if (this.homeKit) for (const i of new Set([...Object.keys(before), ...Object.keys(now)].map(Number))) if (before[i] !== now[i]) this._paintMate(i);
  }

  paintAway(kit) {
    this.awayKit = kit;
    for (const i of [6, 7, 8, 9, 10, 11, 16, 17, 18]) this.paint(i, i === 11 ? { ...AWAY_GK, ...kit.keeper } : kit);
  }

  /** Suplente recién llegado a la cancha, ya vestido. */
  createSub(index, parent) {
    const model = this.create(`sub_${index}`, index, parent);
    if (index > 15 && index < 19) { if (this.awayKit) this.paint(index, this.awayKit); } else if (this.homeKit) this._paintMate(index);
    return model;
  }
}

// ---------- animación

// Cada golpeo: [grabación, cuadros antes del contacto, cuánto dura]
const KICKS = { tiro: ['shoot', -1, 0.4], carrera: ['drive', -0.5, 0.4], pase: ['pass', 0, 0.34], toque: ['touch', 1, 0.22], largo: ['long', 1, 0.3], volea: ['volley', 2, 0.36] };
// Remates que terminan en el suelo: [grabación, cuadros antes del contacto, cómo se levanta, cuánto tarda en levantarse]
const STUNTS = { palomita: ['dive', 3, 'rise', 1.25], chilena: ['bicycle', 3, 'upback', 0.85] };
const THROW_TIME = 0.3;
const TRAPS = { suelo: ['trap', 0.24], rodilla: ['knee', 0.16] };
const JUMP_TIME = 0.68;
/** Caídas: cuánto dura cada una. */
const FALLS = { rueda: 1.75, espejo: 1.75, plancha: 2.1, manos: 1.35 };
const TRIP_TIME = 0.6;
const SAVES = { vuelo: 2, abajo: 1.15, pies: 0.9, pecho: 0.8, arriba: 0.9 };
const CHEST_TIME = 0.55;
const SKILL_TIME = 0.46;
const RAD = Math.PI / 180;
/** La toma de levantarse parte sobre este costado (1 = derecho, -1 = izquierdo). */
const SIDE_UP = -1;
/** Marchas grabadas y la velocidad (m/s) en que manda cada una. */
const GAITS = [[1.2, 'walk'], [3, 'jog'], [5, 'run'], [8.5, 'sprint']];
/** Mezcla un hueso de b dentro de a. */
const lean4 = (a, b, o, k) => {
  const s = a[o] * b[o] + a[o + 1] * b[o + 1] + a[o + 2] * b[o + 2] + a[o + 3] * b[o + 3] < 0 ? -k : k;
  for (let i = o; i < o + 4; i++) a[i] = a[i] * (1 - k) + b[i] * s;
  const n = 1 / (Math.hypot(a[o], a[o + 1], a[o + 2], a[o + 3]) || 1);
  for (let i = o; i < o + 4; i++) a[i] *= n;
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mix = (a, b, k) => a + (b - a) * k;

// Ángulos en grados durante un ciclo de zancada, desde que el pie toca el suelo

/** Curva periódica suave (Catmull-Rom) por ocho puntos. */
function curve(p, t) {
  const x = (t - Math.floor(t)) * 8;
  const i = Math.floor(x);
  const f = x - i;
  const [a, b, c, d] = [p[(i + 7) % 8], p[i % 8], p[(i + 1) % 8], p[(i + 2) % 8]];
  return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
}

/** Interpola una lista de [tiempo, valor]. */
function keys(list, t) {
  for (let i = 1; i < list.length; i++) {
    if (t <= list[i][0]) {
      const k = Math.max(0, (t - list[i - 1][0]) / (list[i][0] - list[i - 1][0]));
      return mix(list[i - 1][1], list[i][1], k * k * (3 - 2 * k));
    }
  }
  return list[list.length - 1][1];
}

export class PlayerAnimator {
  constructor(model, pivot, keeper) {
    this.pivot = pivot;
    this.keeper = keeper;
    this.phase = Math.random();
    this.time = Math.random() * 10;
    this.party = Math.floor(Math.random() * 5);
    this.chest = 0;
    this.lastSpeed = 0;
    this.kick = 0;
    this.jump = 0;
    this.skill = 0;
    this.fall = 0;
    this.trip = 0;
    this.toss = 0;
    this.trap = 0;
    this.slideAt = -1;
    this.stunt = null;
    this.save = null;
    this.w = { move: 0, run: 0, slide: 0, back: 0, side: 0, shove: 0, happy: 0, sad: 0, hold: 0, over: 0, lean: 0, push: 0, look: 0, sign: 0 };
    this.bones = {};
    for (const node of model.getDescendants(false)) {
      const at = node.name.indexOf('bone_');
      if (at < 0) continue;
      const name = node.name.slice(at + 5);
      if (!BONES.includes(name)) continue;
      node.rotationQuaternion = BABYLON.Quaternion.Identity();
      this.bones[name] = node;
    }
    this.ready = BONES.every((b) => this.bones[b]);
    this.tracks = BONES.flatMap((b) => ['x', 'y', 'z', 'w'].map((axis) => [b, axis]));
    const b = this.bones;
    this.thigh = b.shinL.position.length();
    this.shank = b.footL.position.length();
    this.scale = model.scaling.y;
    this.hip = b.hips.position.y;
    this.q = new Float32Array(POSE);
    this.last = new Float32Array(POSE);
    const flat = new Float32Array(POSE);
    for (let i = 3; i < POSE; i += 4) flat[i] = this.last[i] = 1;
    this.soles = Math.min(...['L', 'R'].map((s) => footLevel(flat, s, b[`leg${s}`].position, this.thigh, this.shank)));
  }

  /** how: { power, high, left, up } según cómo sale el balón y de qué lado estaba. */
  startKick(how = {}) {
    const running = this.lastSpeed > 4.5;
    const kind = how.high ? 'volea' : how.power > 19 ? (running ? 'carrera' : 'tiro')
      : how.up > 5 ? 'largo' : how.power > 17 ? 'tiro' : running ? 'toque' : 'pase';
    this.kickMove = KICKS[kind];
    this.kickLeft = !!how.left;
    this.kick = this.kickMove[2];
    this.trap = 0;
  }

  /** Remate espectacular: 'palomita' (de cabeza, en el aire) o 'chilena'. */
  startStunt(kind) { this.stunt = { kind, t: 0 }; }

  /** Saque de banda: los brazos acompañan el balón. */
  startThrow() { this.toss = THROW_TIME; }

  /** Recibe el balón: lo amortigua con el pie ('suelo') o con la rodilla. */
  startTrap(kind) { this.trapKind = kind; this.trap = TRAPS[kind][1]; }

  /** Baja el balón con el pecho. */
  startChest() { this.chest = CHEST_TIME; }

  /** Elige un festejo nuevo. */
  newParty(kind) { this.party = kind ?? Math.floor(Math.random() * 5); }

  startHeader() { this.jump = JUMP_TIME; }

  /** Lo derribaron: cae y se levanta. kind: 'rueda', 'espejo', 'plancha' o 'manos'. */
  startFall(kind) {
    const all = Object.keys(FALLS);
    this.fallKind = FALLS[kind] ? kind : all[Math.floor(Math.random() * 3)];
    this.fall = FALLS[this.fallKind];
  }

  /** Un golpe lo desequilibra sin llegar a botarlo. side: hacia dónde se va (1 = su derecha). */
  startTrip(side, deep) { this.trip = TRIP_TIME; this.tripSide = side; this.tripDeep = deep; }

  /** Atajada. kind: 'vuelo', 'abajo', 'pies', 'pecho' o 'arriba'; side: 1 = su derecha; y: altura del balón. */
  startSave(kind, side, y) { this.save = { kind, s: side || 1, y, t: 0, one: Math.random() < 0.4 }; }

  /** Punto entre las dos manos, en el mundo. */
  handsAt() {
    const a = this.bones.handL.getAbsolutePosition();
    const b = this.bones.handR.getAbsolutePosition();
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
  }

  /** kind: 'finta' (paso lateral) o 'ruleta' (giro completo). */
  startSkill(kind, side) {
    this.skill = SKILL_TIME;
    this.skillKind = kind;
    this.skillSide = side;
  }

  /** state: { speed, forward, side, turn, look, sliding, shove, holding, overhead, celebrating, sad, sign } */
  update(dt, state) {
    if (!this.ready) return;
    const w = this.w;
    const ease = (k, to, rate) => { w[k] += (to - w[k]) * (1 - Math.exp(-dt * rate)); };
    const v = state.speed;
    ease('move', clamp(v / 1.6, 0, 1), 10);
    ease('run', clamp((v - 1.8) / 5.5, 0, 1), 8);
    ease('back', (state.forward ?? 1) < -0.35 ? 1 : 0, 8);
    ease('side', Math.abs(state.side || 0) > 0.6 && v < 7 ? Math.sign(state.side) : 0, 8);
    ease('shove', state.shove || 0, 9);
    ease('happy', state.celebrating ? 1 : 0, 6);
    ease('sad', state.sad ? 1 : 0, 3);
    ease('hold', state.holding && !state.overhead ? 1 : 0, 14);
    ease('over', state.overhead ? 1 : 0, 14);
    ease('lean', clamp(state.turn || 0, -1, 1), 7);
    // Peso del cuerpo: se echa adelante al arrancar y atrás al frenar
    ease('push', clamp((v - this.lastSpeed) / Math.max(dt, 1e-3) / 16, -1, 1), 7);
    this.lastSpeed = v;
    ease('look', state.look || 0, 6);
    ease('sign', state.sign ? 1 : 0, 9);
    if (state.sign) this.signKind = state.sign;
    // La barrida cae, se desliza mientras dura y luego se levanta
    const slide = clips.slide;
    if (state.sliding && !this.wasSliding) this.slideAt = 1;
    this.wasSliding = !!state.sliding;
    if (this.slideAt >= 0) {
      this.slideAt += dt * slide.fps * (state.sliding ? 1 : 1.25);
      if (state.sliding) this.slideAt = Math.min(this.slideAt, 15);
      if (this.slideAt >= slide.n - 1) this.slideAt = -1;
    }
    w.slide = this.slideAt < 0 ? 0 : Math.min(1, (this.slideAt - 1) / 2.5, (slide.n - 1 - this.slideAt) / 5);
    this.toss = Math.max(0, this.toss - dt);
    this.trap = Math.max(0, this.trap - dt);
    if (this.stunt) {
      const [name, lead, , up] = STUNTS[this.stunt.kind];
      const c = clips[name];
      if ((this.stunt.t += dt) > (c.n - 1 - c.hit + lead) / c.fps + up) this.stunt = null;
    }
    this.chest = Math.max(0, this.chest - dt);
    this.kick = Math.max(0, this.kick - dt);
    this.jump = Math.max(0, this.jump - dt);
    this.skill = Math.max(0, this.skill - dt);
    this.fall = Math.max(0, this.fall - dt);
    this.trip = Math.max(0, this.trip - dt);
    if (this.save && (this.save.t += dt) > SAVES[this.save.kind]) this.save = null;
    this.time += dt;

    const p = this.q;
    const { move, run } = w;
    const gait = run;
    const legs = (this.thigh + this.shank) * this.scale;
    // Parado: respira y cambia el peso de una pierna a otra
    const idle = clips.idle;
    const beat = (this.time * idle.fps) % (2 * (idle.n - 1));
    p.fill(0);
    for (let i = 3; i < POSE; i += 4) p[i] = 1;
    blend(p, idle, beat < idle.n - 1 ? beat : 2 * (idle.n - 1) - beat, 1, false);
    // De la caminata al sprint se pasa por las cuatro marchas grabadas
    let g = 0;
    while (g < GAITS.length - 2 && v > GAITS[g + 1][0]) g += 1;
    const [v0, low] = GAITS[g];
    const [v1, high] = GAITS[g + 1];
    const f = clamp((v - v0) / (v1 - v0), 0, 1);
    const slow = clips[low];
    const fast = clips[high];
    const cycle = this.cycle || (this.cycle = new Float32Array(POSE));
    const at = this.phase * slow.n;
    cycle.set(p);
    blend(cycle, slow, at, 1);
    blend(cycle, fast, at, f);
    const rise = (clip) => clip.air[((Math.floor(at) % clip.n) + clip.n) % clip.n];
    let air = mix(rise(slow), rise(fast), f);
    let stride = mix(slow.stride, fast.stride, f);
    const aside = Math.abs(w.side);
    if (w.back > 0.01) {
      // Hacia atrás es una caminata al revés, con pasos cortos
      blend(cycle, clips.walk, -at, w.back);
      stride = mix(stride, clips.walk.stride, w.back);
      air *= 1 - w.back;
    }
    // La grabación lateral va hacia la derecha; hacia la izquierda se refleja
    if (aside > 0.01) { blend(cycle, clips.side, at, aside, true, w.side < 0); stride = mix(stride, clips.side.stride * 1.4, aside); air *= 1 - aside; }
    for (let o = 0; o < POSE; o += 4) lean4(p, cycle, o, move);
    if (this.save) (this.base = this.base || new Float32Array(POSE)).set(p);
    air *= legs * move;
    // La cadencia sale de la zancada real: el pie pisa donde corresponde
    this.phase += dt * Math.min(2.7, v / (stride * legs));

    // Sigue el balón con la mirada
    const see = w.look * (1 - 0.4 * gait) / RAD;
    poseAdd(p, 'chest', 0, -see * 0.16, 0);
    poseAdd(p, 'neck', 0, -see * 0.25, 0);
    poseAdd(p, 'head', 0, -see * 0.5, 0);
    let lean = w.push * (w.push > 0 ? 9 : 13) * RAD;
    const brake = Math.max(0, -w.push) * move;
    if (brake > 0.02) {
      for (const s of ['L', 'R']) {
        poseAdd(p, `leg${s}`, -18 * brake, 0, 0);
        poseAdd(p, `shin${s}`, 26 * brake, 0, 0);
        poseAdd(p, `arm${s}`, 0, 0, (s === 'L' ? 1 : -1) * 18 * brake);
      }
    }
    let roll = -w.lean * 13 * gait * RAD;

    if (this.keeper) {
      // Portero en guardia: rodillas flexionadas y manos listas
      const ready = (1 - gait) * (1 - aside) * (1 - Math.min(1, w.happy + w.sad + w.hold + w.over));
      for (const s of ['L', 'R']) {
        const side = s === 'L' ? 1 : -1;
        poseTo(p, `leg${s}`, [-36, side * 8, side * 11], ready);
        poseTo(p, `shin${s}`, [54, 0, 0], ready);
        poseTo(p, `foot${s}`, [-19, 0, -side * 9], ready);
        poseTo(p, `arm${s}`, [-30, 0, side * 30], ready);
        poseTo(p, `fore${s}`, [-46, 0, 0], ready);
      }
      poseTo(p, 'spine', [14, 0, 0], ready);
      poseTo(p, 'head', [-10, 0, 0], ready * 0.6);
    }

    const to = (n, a, k) => poseTo(p, n, a, k);
    if (this.trap > 0) {
      // Primer toque: el cuerpo cede y amortigua el balón
      const [name, time] = TRAPS[this.trapKind];
      const clip = clips[name];
      const t = 1 - this.trap / time;
      blend(p, clip, clip.hit - 1 + t * time * clip.fps, keys([[0, 0], [0.25, 0.85], [0.6, 0.7], [1, 0]], t), false, this.kickLeft);
    }
    if (this.kick > 0) {
      // El balón ya salió: la grabación entra en el golpe y acompaña
      const [name, lead, time] = this.kickMove;
      const clip = clips[name];
      const t = 1 - this.kick / time;
      const k = Math.min(1, 0.45 + t * time * 9, (1 - t) * time * 7);
      blend(p, clip, clip.hit - lead + t * time * clip.fps, k, false, (clip.foot === 'L') !== this.kickLeft);
      lean *= 1 - k;
      roll *= 1 - k;
      air = mix(air, 0, k);
    }
    if (this.chest > 0) {
      const t = 1 - this.chest / CHEST_TIME;
      const k = keys([[0, 0], [0.18, 1], [0.6, 0.9], [1, 0]], t);
      to('spine', [-16, 0, 0], k); to('chest', [-20, 0, 0], k); to('head', [34, 0, 0], k);
      to('armL', [14, 0, 58], k); to('armR', [14, 0, -58], k);
      to('foreL', [-46, 0, 0], k); to('foreR', [-46, 0, 0], k);
      for (const s of ['L', 'R']) { poseAdd(p, `shin${s}`, 20 * k, 0, 0); poseAdd(p, `leg${s}`, -12 * k, 0, 0); }
    }
    let spin = 0;
    if (this.skill > 0) {
      const t = 1 - this.skill / SKILL_TIME;
      const k = Math.sin(Math.min(1, t * 1.15) * Math.PI);
      if (this.skillKind === 'ruleta') {
        spin = this.skillSide * Math.PI * 2 * t * t * (3 - 2 * t);
        to('armL', [-10, 0, 62], k); to('armR', [-10, 0, -62], k);
        to('legR', [-34, 0, -4], k * 0.8); to('shinR', [40, 0, 0], k * 0.8);
      } else {
        // Cuerpo a un lado, salida al otro
        const s = this.skillSide;
        roll += s * 20 * RAD * Math.sin(t * Math.PI * 2);
        to('chest', [6, -s * 26, 0], k);
        to(s > 0 ? 'legL' : 'legR', [-22, 0, s * 30], k); to(s > 0 ? 'shinL' : 'shinR', [26, 0, 0], k);
        to('armL', [-16, 0, 46], k); to('armR', [-16, 0, -46], k);
      }
    }
    let lift = 0;
    if (this.jump > 0) {
      const t = 1 - this.jump / JUMP_TIME;
      const k = keys([[0, 0.2], [0.14, 1], [0.8, 1], [1, 0]], t);
      // Salto grabado, desde poco antes del punto más alto hasta la caída
      const clip = clips.jump;
      const at2 = mix(16, clip.n - 1, t);
      blend(p, clip, at2, k, false);
      const i = Math.min(clip.n - 2, Math.floor(at2));
      lift += Math.max(0, mix(clip.h[i], clip.h[i + 1], at2 - i) - 1.05) * legs * 0.85 * k;
      air *= 1 - k;
      const snap = keys([[0, -18], [0.25, 26], [0.6, 8], [1, 0]], t);
      poseAdd(p, 'spine', snap * k, 0, 0); poseAdd(p, 'chest', snap * 0.5 * k, 0, 0); poseAdd(p, 'head', snap * 0.7 * k, 0, 0);
      const wing = k * (1 - t) * 0.9;
      to('armL', [-30, 0, 62], wing); to('armR', [-30, 0, -62], wing);
      to('foreL', [-62, 0, 0], wing); to('foreR', [-62, 0, 0], wing);
    }
    if (w.hold > 0.01) {
      const k = w.hold;
      to('armL', [-42, 0, 6], k); to('armR', [-42, 0, -6], k);
      to('foreL', [-78, -24, 0], k); to('foreR', [-78, 24, 0], k);
    }
    if (w.over > 0.01) {
      const k = w.over;
      to('armL', [-172, 0, 10], k); to('armR', [-172, 0, -10], k);
      to('foreL', [-44, 0, 0], k); to('foreR', [-44, 0, 0], k);
      to('spine', [-9, 0, 0], k); to('legL', [-12, 0, 0], k); to('legR', [10, 0, 0], k);
    }
    if (this.toss > 0) {
      const clip = clips.throw;
      const t = 1 - this.toss / THROW_TIME;
      blend(p, clip, clip.hit - 1 + t * (clip.n - clip.hit), Math.min(1, 0.5 + t * 4, (1 - t) * 3), false);
    }
    if (Math.abs(w.shove) > 0.02) {
      // Hombro con hombro: se carga contra el rival y abre el brazo para cubrir
      const k = Math.abs(w.shove) * (1 - w.slide);
      const s = Math.sign(w.shove);
      const near = s > 0 ? 'R' : 'L';
      poseAdd(p, 'spine', 7 * k, 0, s * 11 * k);
      poseAdd(p, 'head', 0, 0, -s * 8 * k);
      to(`arm${near}`, [14, 0, -s * 44], k * 0.75);
      to(`fore${near}`, [-62, 0, 0], k * 0.75);
      roll -= s * 7 * RAD * k;
    }
    if (this.trip > 0) {
      const t = 1 - this.trip / TRIP_TIME;
      const k = Math.sin(Math.min(1, t * 1.6) * Math.PI * 0.5) * (1 - t) * 1.5;
      const s = this.tripSide;
      // Trastabilla y casi apoya las manos en el pasto
      if (this.tripDeep) blend(p, clips.stumble, 2 + t * (clips.stumble.n - 3), keys([[0, 0], [0.15, 0.9], [0.65, 0.8], [1, 0]], t), false, s < 0);
      else {
        poseAdd(p, 'spine', 22 * k, 0, s * 14 * k);
        poseAdd(p, 'head', -16 * k, 0, 0);
        to('armL', [-38, 0, 74], Math.min(1, k)); to('armR', [-38, 0, -74], Math.min(1, k));
        to('foreL', [-30, 0, 0], Math.min(1, k)); to('foreR', [-30, 0, 0], Math.min(1, k));
        roll -= s * 10 * RAD * k;
        lean += 7 * RAD * k;
      }
    }
    if (w.happy > 0.01) {
      const k = w.happy;
      const beat = Math.sin(this.time * 9);
      if (this.party === 0) { // brazos abiertos, como avión
        to('armL', [-14, 0, 86 + beat * 7], k); to('armR', [-14, 0, -86 + beat * 7], k);
        to('foreL', [-6, 0, 0], k); to('foreR', [-6, 0, 0], k);
        to('head', [-16, 0, 0], k);
      } else if (this.party === 1) { // puño arriba
        to('armR', [-162 + beat * 14, 0, -6], k); to('foreR', [-26 + beat * 20, 0, 0], k);
        to('armL', [-24, 0, 18], k); to('foreL', [-88, 0, 0], k);
        lift += Math.max(0, Math.sin(this.time * 7)) * 0.26 * k * (1 - move);
      } else if (this.party === 3) { // de rodillas, con los puños apretados
        to('hips', [0, 0, 0], k);
        to('legL', [4, 0, 12], k); to('legR', [4, 0, -12], k);
        to('shinL', [96, 0, 0], k); to('shinR', [96, 0, 0], k);
        to('footL', [44, 0, 0], k); to('footR', [44, 0, 0], k);
        to('spine', [-12, 0, 0], k); to('chest', [-10, 0, 0], k); to('head', [-20, 0, 0], k);
        to('armL', [-30, 0, 62 + beat * 5], k); to('armR', [-30, 0, -62 + beat * 5], k);
        to('foreL', [-74, 0, 0], k); to('foreR', [-74, 0, 0], k);
        air *= 1 - k;
      } else if (this.party === 4) { // brazos cruzados, desafiante
        to('armL', [-34, 0, 2], k); to('armR', [-44, 0, -2], k);
        to('foreL', [-84, -66, 0], k); to('foreR', [-84, 66, 0], k);
        to('head', [-9, Math.sin(this.time * 3) * 9, 0], k); to('chest', [-7, 0, 0], k);
      } else { // los dos brazos al cielo
        to('armL', [-158, 0, 26 + beat * 6], k); to('armR', [-158, 0, -26 + beat * 6], k);
        to('foreL', [-16, 0, 0], k); to('foreR', [-16, 0, 0], k);
        to('head', [-22, 0, 0], k);
        lift += Math.max(0, Math.sin(this.time * 7)) * 0.2 * k * (1 - move);
      }
    }
    if (w.sad > 0.01) {
      const k = w.sad;
      if (this.party % 2) {
        // Se toma la cara con las manos
        const { grief } = clips;
        blend(p, grief, 20 + Math.sin(this.time * 1.5) * 9, k * (1 - move * 0.6), false);
      } else {
        to('head', [34, 0, 0], k); to('spine', [10, 0, 0], k);
        to('armL', [6, 0, 34], k); to('armR', [6, 0, -34], k);
        to('foreL', [-62, -58, 0], k); to('foreR', [-62, 58, 0], k);
      }
    }

    if (w.sign > 0.01) {
      // Señales del árbitro
      const k = w.sign;
      if (this.signKind === 'whistle') {
        to('armR', [-52, 0, 10], k); to('foreR', [-112, 30, 0], k); to('armL', [4, 0, 12], k);
      } else if (this.signKind === 'ask') {
        // Un compañero pide el balón: brazo arriba, agitándolo
        const beat = Math.sin(this.time * 8) * 11;
        to('armR', [-158, 0, -16 + beat], k); to('foreR', [-12, 0, beat * 0.7], k); to('handR', [0, 0, 0], k);
      } else if (this.signKind === 'point') {
        to('armR', [-88, 0, -10], k); to('foreR', [-4, 0, 0], k); to('armL', [2, 0, 10], k);
      } else {
        to('armR', [-168, 0, -10], k); to('foreR', [-8, 0, 0], k); to('handR', [0, 0, 0], k); to('armL', [2, 0, 10], k);
        to('head', [0, 0, 0], k);
      }
    }

    let down = 0;
    let level = 0;
    const H0 = this.hip * this.scale;
    // Pone un cuadro de una grabación con la cadera a su altura real; devuelve esa altura
    const play = (clip, at2, k, flip = false) => {
      blend(p, clip, at2, k, false, flip);
      const i = Math.min(clip.n - 2, Math.max(0, Math.floor(at2)));
      const h = mix(clip.h[i], clip.h[i + 1], clamp(at2 - i, 0, 1));
      // Tendido, el cuerpo tiene grosor
      return (h - stand) * legs + Math.max(0, 0.55 - h) * 0.2;
    };
    if (w.slide > 0) {
      level = play(clips.slide, this.slideAt, w.slide);
      down = w.slide;
    }
    if (this.stunt) {
      // Vuela, remata, cae y se levanta
      const { t, kind } = this.stunt;
      const [name, lead, up, upTime] = STUNTS[kind];
      const clip = clips[name];
      const land = (clip.n - 1 - clip.hit + lead) / clip.fps;
      down = keys([[0, 0.5], [0.07, 1], [land + upTime - 0.18, 1], [land + upTime, 0]], t);
      level = play(clip, clip.hit - lead + t * clip.fps, down);
      const rising = clamp((t - land) / 0.16, 0, 1);
      if (rising > 0) level = mix(level, play(clips[up], clamp((t - land) / upTime, 0, 1) * (clips[up].n - 2), down * rising), rising);
    }
    if (this.fall > 0) {
      const t = 1 - this.fall / FALLS[this.fallKind];
      down = keys([[0, 0], [0.08, 1], [0.86, 1], [1, 0]], t);
      if (this.fallKind === 'rueda' || this.fallKind === 'espejo') {
        // Tropieza, rueda y se levanta: una sola toma real
        const clip = clips.tumble;
        level = play(clip, mix(5, clip.n - 2, t), down, this.fallKind === 'espejo');
      } else {
        // Cae de boca o sobre las manos, y se levanta con una toma real
        const clip = clips.rise;
        const hands = this.fallKind === 'manos';
        const from = hands ? 11 : 0;
        const drop = hands ? clips.knees : clips.crash;
        down = keys([[0, 0], [0.06, 1], [0.88, 1], [1, 0]], t);
        const rest = hands ? 0.34 : 0.4;
        level = play(drop, Math.min(mix(hands ? 1 : 2, hands ? 16 : drop.n - 1, t / rest), drop.n - 1), down);
        const rising = clamp((t - rest + 0.06) / 0.1, 0, 1);
        if (rising > 0) level = mix(level, play(clip, mix(from, clip.n - 2, clamp((t - rest) / (1 - rest), 0, 1)), down * rising), rising);
      }
    }
    if (this.save) {
      const { kind, s, y, t, one } = this.save;
      const free = 1 - w.hold; // con el balón ya atrapado, los brazos lo abrazan
      const near = s > 0 ? 'R' : 'L';
      const far = s > 0 ? 'L' : 'R';
      if (kind === 'vuelo') {
        // Impulso, vuelo de costado, caída y levantada
        const high = clamp((y - 0.5) / 1.4, 0, 1);
        const k = keys([[0, 0], [0.1, 0.8], [0.18, 1]], t);
        const fly = mix(0.34, 1.3, high);
        const tilt = keys([[0, 0], [0.12, 24], [0.34, mix(80, 62, high)], [0.62, 88], [2, 88]], t);
        to('hips', [0, 0, s * tilt], k);
        to('spine', [keys([[0, 20], [0.3, -12], [0.7, 8]], t), 0, -s * 8], k);
        to('chest', [-4, 0, 0], k);
        to('head', [-12, 0, -s * 10], k);
        to(`leg${near}`, [keys([[0, -50], [0.2, 4], [0.7, -24]], t), 0, -s * 4], k);
        to(`shin${near}`, [keys([[0, 70], [0.25, 8], [0.7, 34]], t), 0, 0], k);
        to(`leg${far}`, [keys([[0, -40], [0.3, -52], [0.7, -34]], t), 0, s * 16], k);
        to(`shin${far}`, [keys([[0, 60], [0.3, 74], [0.7, 58]], t), 0, 0], k);
        to('footL', [30, 0, 0], k); to('footR', [30, 0, 0], k);
        const reach = k * free;
        to(`arm${near}`, [keys([[0, -40], [0.22, -160]], t), 0, -s * 10], reach);
        to(`fore${near}`, [-8, 0, 0], reach);
        to(`arm${far}`, one ? [-70, 0, s * 34] : [keys([[0, -40], [0.24, -158]], t), 0, s * 4], reach);
        to(`fore${far}`, [one ? -40 : -14, 0, 0], reach);
        level = keys([[0, 0], [0.11, -0.2], [0.32, fly - H0], [0.6, 0.19 - H0], [0.66, 0.24 - H0], [0.76, 0.18 - H0]], t);
        down = k;
        const up = keys([[0.82, 0], [1.02, 1], [1.8, 1], [2, 0]], t);
        if (up > 0) {
          const clip = clips.sideup;
          const stood = play(clip, mix(0, clip.n - 2, clamp((t - 0.9) / 1, 0, 1)), t < 1.5 ? up : 1, s * SIDE_UP < 0);
          level = t < 1.2 ? mix(level, stood, up) : stood;
          if (t > 1.8) {
            // Ya de pie: vuelve a la guardia
            for (let o = 0; o < POSE; o += 4) lean4(p, this.base, o, 1 - up);
            down = up;
          }
        }
      } else {
        const end = SAVES[kind];
        const k = keys([[0, 0], [0.13, 1], [end * 0.62, 1], [end, 0]], t);
        down = k;
        if (kind === 'abajo') {
          // Una rodilla al pasto y las manos por delante del balón
          const clip = clips.pickup;
          level = play(clip, 1 + Math.max(0, t - 0.1) / (end - 0.1) * (clip.n - 2), k, s < 0);
        } else if (kind === 'pies') {
          // Achica abriendo la pierna, con los brazos anchos
          to('hips', [6, 0, 0], k);
          to(`leg${near}`, [-34, 0, -s * 58], k); to(`shin${near}`, [6, 0, 0], k); to(`foot${near}`, [-8, 0, 0], k);
          to(`leg${far}`, [-72, 0, s * 22], k); to(`shin${far}`, [112, 0, 0], k); to(`foot${far}`, [-26, 0, 0], k);
          to('spine', [24, 0, s * 8], k); to('head', [-10, 0, 0], k);
          to('armL', [-18, 0, 62], k * free); to('armR', [-18, 0, -62], k * free);
          to('foreL', [-16, 0, 0], k * free); to('foreR', [-16, 0, 0], k * free);
          level = 0.56 - H0;
        } else if (kind === 'arriba') {
          // Salta y la saca por encima del travesaño
          const hop = Math.max(0, Math.sin(clamp((t - 0.08) / 0.5, 0, 1) * Math.PI));
          to('spine', [-12, 0, 0], k); to('head', [-24, 0, 0], k);
          to('legL', [-14, 0, 5], k); to('shinL', [34, 0, 0], k); to('legR', [6, 0, -5], k); to('shinR', [44, 0, 0], k);
          to('footL', [30, 0, 0], k * hop); to('footR', [30, 0, 0], k * hop);
          to('armL', [-172, 0, 10], k * free); to('armR', [-172, 0, -10], k * free);
          to('foreL', [-8, 0, 0], k * free); to('foreR', [-8, 0, 0], k * free);
          level = hop * 0.5 - 0.05;
        } else {
          // Al pecho: la recibe con los brazos y la abraza
          to('spine', [14, 0, 0], k); to('head', [10, 0, 0], k);
          to('legL', [-26, 0, 9], k); to('shinL', [40, 0, 0], k); to('legR', [-26, 0, -9], k); to('shinR', [40, 0, 0], k);
          to('footL', [-14, 0, 0], k); to('footR', [-14, 0, 0], k);
          to('armL', [-62, 0, 3], k * free); to('armR', [-62, 0, -3], k * free);
          to('foreL', [-44, -14, 0], k * free); to('foreR', [-44, 14, 0], k * free);
          down = 0;
        }
      }
    }
    lean *= 1 - down;
    roll *= 1 - down;

    // La misma orientación se puede escribir con dos signos: se conserva el del cuadro anterior
    const { last } = this;
    BONES.forEach((n, i) => {
      const o = i * 4;
      const same = p[o] * last[o] + p[o + 1] * last[o + 1] + p[o + 2] * last[o + 2] + p[o + 3] * last[o + 3] < 0 ? -1 : 1;
      for (let j = o; j < o + 4; j++) last[j] = p[j] * same;
      this.bones[n].rotationQuaternion.set(last[o], last[o + 1], last[o + 2], last[o + 3]);
    });

    // La cadera baja lo justo para que el pie más bajo pise el césped
    const feet = Math.min(
      footLevel(p, 'L', this.bones.legL.position, this.thigh, this.shank),
      footLevel(p, 'R', this.bones.legR.position, this.thigh, this.shank)
    );
    const ground = (this.soles - feet) * this.scale;
    this.pivot.position.y = mix(ground + air + lift, level, down);
    this.pivot.rotation.x = lean;
    this.pivot.rotation.y = spin;
    this.pivot.rotation.z = roll;
  }
}
