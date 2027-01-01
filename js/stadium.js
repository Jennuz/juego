// Estadio: césped, líneas, arcos, vallas, gradas, público, techo y cielo.
// Todo es geometría generada por código y se dibuja en pocas llamadas.

import { SKY_SIZE, paintSky } from './sky.js';
import { BOX_DEPTH, BOX_HALF, CIRCLE, GOAL_H, GOAL_HALF, HALF_L, HALF_W, SMALL_DEPTH, SMALL_HALF, SPOT } from './pitch.js';
import { Benches, Flags, banners, crowdMotion } from './fans.js';

const BACK = -1; // el público mira hacia +z en su propio eje: la espalda queda en -z
const ROWS_LOW = 10;
const ROWS_UP = 9;
const ROW_DEPTH = 0.9;
const LOW_BASE = 1.3;
const LOW_RISE = 0.46;
const UP_OFFSET = 10.6;
const UP_BASE = 8.2;
const UP_RISE = 0.66;

// Ambiente según la hora: cielo, niebla, luz general, luz principal y brillo de las gradas
const TIMES = {
  dia: {
    sky: ['#1f62ad', '#5d9fd6', '#cfe3ee', '#a9c3cf'], cloud: '#ffffff', shade: '#a9bccb', cover: 0.5, solid: 0.92, glow: '#fffbe8', halo: 0.5, disc: 0.9992, low: 0.5, fog: [0.7, 0.82, 0.88], stands: 1, lamps: 0,
    hemi: [0.95, 0.94, 0.98, 1], ground: [0.14, 0.28, 0.18], sun: [2, 1, 0.95, 0.85], dir: [0.45, -1, -0.35], contrast: 1.12
  },
  tarde: {
    sky: ['#3a5288', '#a98a9a', '#ffbe80', '#7a5a5c'], cloud: '#ffd2a0', shade: '#8d6a78', cover: 0.56, solid: 0.9, glow: '#fff0c4', halo: 1, disc: 0.9988, low: 0.3, fog: [0.72, 0.5, 0.46], stands: 0.8, lamps: 0.55,
    hemi: [0.95, 1, 0.92, 0.9], ground: [0.26, 0.22, 0.2], sun: [2.7, 1, 0.8, 0.58], dir: [0.8, -1, -0.3], contrast: 1.18
  },
  lluvia: {
    sky: ['#39434d', '#5c6870', '#7f8b90', '#55605f'], cloud: '#7f8a91', shade: '#56616a', cover: 0.8, haze: 0.55, solid: 0.95, low: 0.5, disc: 1, fog: [0.42, 0.48, 0.51], stands: 0.62, lamps: 0.8,
    hemi: [1.0, 0.9, 0.96, 1], ground: [0.14, 0.2, 0.18], sun: [1.45, 0.92, 0.97, 1], dir: [0.3, -1, -0.28], contrast: 1.16, rain: true
  },
  noche: {
    sky: ['#03060f', '#070d1d', '#131c33', '#0a0f1a'], cloud: '#2c3a58', shade: '#101829', cover: 0.44, solid: 0.7, stars: true, glow: '#e8eefc', halo: 0.16, disc: 0.9994, low: 0.42, fog: [0.05, 0.07, 0.12], stands: 0.55, lamps: 1,
    hemi: [0.62, 0.8, 0.88, 1], ground: [0.08, 0.16, 0.12], sun: [2.35, 0.94, 0.98, 1], dir: [0.3, -1, -0.28], contrast: 1.22
  }
};

const V3 = (x, y, z) => new BABYLON.Vector3(x, y, z);
const LIT = ['grassMat', 'lineMat', 'postMat', 'netMat']; // no se oscurecen de noche
const C3 = (hex) => BABYLON.Color3.FromHexString(hex);

/** Puntos de un rectángulo redondeado alrededor del campo, a "o" metros del borde interior. */
function bowlPath(o, y) {
  const hx = 40 + o;
  const hz = 60 + o;
  const r = 11 + o;
  const pts = [];
  const corner = (cx, cz, from) => {
    for (let i = 0; i <= 8; i++) {
      const a = from + (i / 8) * (Math.PI / 2);
      pts.push(V3(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r));
    }
  };
  corner(hx - r, hz - r, 0);
  corner(-hx + r, hz - r, Math.PI / 2);
  corner(-hx + r, -hz + r, Math.PI);
  corner(hx - r, -hz + r, Math.PI * 1.5);
  pts.push(pts[0].clone());
  return pts;
}

export class Stadium {
  constructor(scene) {
    this.scene = scene;
    this.crowd = [];
    this.dimmed = [];
    this.nets = [];
    this.cheer = 0; // alegría de cada hinchada, en segundos
    this.cheerAway = 0;
    this.nextWave = 40;
    this.time = 0;

    this._sky();
    this._pitch();
    this._markings();
    this._goal(-HALF_L, -1);
    this._goal(HALF_L, 1);
    this._boards();
    this._stands();
    this._crowd();
    this._roof();
    const cloth = this._mat('clothMat', '#ffffff', 0.18);
    cloth.backFaceCulling = false;
    this.flags = new Flags(scene);
    this.flags.mesh.material = cloth;
    this.write = banners(scene, (...a) => this._texture(...a));
    this.benches = new Benches(scene, this._mat('benchMat', '#ffffff', 0.1));
  }

  /** Cambia la hora del partido: 'dia', 'tarde' o 'noche'. */
  setTime(name, hemi, sun) {
    const t = TIMES[name] || TIMES.dia;
    if (this.timeName === name) return;
    this.timeName = name;
    const scene = this.scene;
    paintSky(this.skyTex.getContext(), t, t.dir);
    this.skyTex.update();
    scene.fogColor.set(...t.fog);
    scene.clearColor.set(...t.fog, 1);
    hemi.intensity = t.hemi[0];
    hemi.diffuse.set(...t.hemi.slice(1));
    hemi.groundColor.set(...t.ground);
    sun.intensity = t.sun[0];
    sun.diffuse.set(...t.sun.slice(1));
    sun.specular.set(...t.sun.slice(1));
    sun.direction.set(...t.dir);
    sun.position.set(-t.dir[0] * 60, 54, -t.dir[2] * 60);
    scene.imageProcessingConfiguration.contrast = t.contrast;
    // De noche la cancha brilla y las gradas quedan en penumbra
    for (const m of this.dimmed) {
      m.diffuseColor = m.baseDiffuse.scale(t.stands);
      m.emissiveColor = m.baseEmissive.scale(0.35 + 0.65 * t.stands);
    }
    this.glare.setEnabled(t.lamps > 0);
    this.glareMat.alpha = t.lamps;
    this.grassMat.specularColor.setAll(t.rain ? 0.16 : name === 'dia' ? 0.015 : 0.05);
    this.raining = !!t.rain;
    if (t.rain && !this.rain) this._makeRain();
    if (this.rain) this.rain.setEnabled(this.raining && !this.lowDetail);
  }

  /** Gotas: un solo objeto de líneas que baja en bucle delante de la cámara. */
  _makeRain() {
    const lines = [];
    const H = 16;
    for (let i = 0; i < 420; i++) {
      const x = (Math.random() - 0.5) * 44;
      const y = Math.random() * H;
      const z = (Math.random() - 0.5) * 40;
      const len = 0.5 + Math.random() * 0.6;
      for (const up of [0, H]) lines.push([V3(x, y + up, z), V3(x + 0.07, y + up + len, z)]);
    }
    this.rain = BABYLON.MeshBuilder.CreateLineSystem('rain', { lines }, this.scene);
    this.rain.color = new BABYLON.Color3(0.78, 0.86, 0.94);
    this.rain.alpha = 0.3;
    this.rain.isPickable = false;
    this.rain.alwaysSelectAsActiveMesh = true;
    this.rainDrop = H;
  }

  _updateRain(dt) {
    const cam = this.scene.activeCamera;
    if (!this.raining || !cam) return;
    this.rainFall = ((this.rainFall || 0) + dt * 21) % this.rainDrop;
    const f = cam.getForwardRay().direction;
    this.rain.position.set(cam.position.x + f.x * 17, cam.position.y - 9 - this.rainFall, cam.position.z + f.z * 17);
  }

  /** El público se levanta un momento: ocasión, atajada, palo… */
  excite(seconds) {
    this.cheer = Math.max(this.cheer, seconds);
    this.cheerAway = Math.max(this.cheerAway, seconds * 0.7);
  }

  /** Salta la hinchada que corresponde; la otra se queda sentada. */
  celebrate(home = true) {
    this.cheer = home ? 5 : 0;
    this.cheerAway = home ? 0 : 5;
    this.wave = null;
  }

  /** Viste a la hinchada local, sus lienzos y su banca. */
  setHome(kit, name) {
    this._recolor('fanHome', [kit.shirt, kit.trim, kit.shirt, kit.shorts, '#e9dfd0']);
    this.flags.paint(false, [kit.shirt, kit.trim]);
    this.write('home', `SIEMPRE ${name}`, kit.trim, kit.shirt);
    this.benches.dress('home', kit);
  }

  /** Viste a la hinchada visitante con los colores del rival. */
  setAway(team) {
    this._recolor('fanAway', team.fans);
    this.flags.paint(true, [team.fans[0], team.fans[1]]);
    this.write('away', `VAMOS ${team.name}`, team.fans[1], team.fans[0]);
    this.benches.dress('away', team.kit);
  }

  _recolor(list, hexes) {
    const colors = hexes.map(C3);
    for (const mesh of this.crowd) {
      if (!mesh[list].length) continue;
      for (const at of mesh[list]) {
        const c = colors[Math.floor(Math.random() * colors.length)];
        mesh.fanColors[at] = c.r;
        mesh.fanColors[at + 1] = c.g;
        mesh.fanColors[at + 2] = c.b;
      }
      mesh.thinInstanceBufferUpdated('color');
    }
  }

  /** Para teléfonos lentos: deja la mitad del público. */
  reduceDetail() {
    this.lowDetail = true;
    if (this.rain) this.rain.setEnabled(false);
    this.crowd.forEach((m, i) => { if (i % 2) m.setEnabled(false); });
  }

  update(dt) {
    this.time += dt;
    this.cheer = Math.max(0, this.cheer - dt);
    this.cheerAway = Math.max(0, this.cheerAway - dt);
    const home = Math.min(1, this.cheer);
    const away = Math.min(1, this.cheerAway);
    this.phase = (this.phase || 0) + dt * (home + away > 0 ? 9 : 2.2);
    if (this.light) {
      const jump = home + away > 0;
      if (jump || this.jumped) this.crowd.forEach((m, i) => { m.position.y = Math.abs(Math.sin(this.phase + i * 1.7)) * (i > 5 ? away : home) * 0.32; });
      this.jumped = jump;
    } else if (this.motion) {
      // Con el partido tranquilo, de vez en cuando sale la ola
      if (this.wave == null) {
        this.nextWave -= dt;
        if (this.nextWave <= 0 && home + away === 0) { this.wave = 0; this.nextWave = 55 + Math.random() * 45; }
      } else {
        this.wave += dt * 0.85;
        if (this.wave > Math.PI * 4) this.wave = null;
      }
      this.motion.phase = this.phase;
      this.motion.home = home;
      this.motion.away = away;
      this.motion.wave = this.wave == null ? 99 : this.wave;
    } else this.crowd.forEach((m, i) => { m.position.y = Math.abs(Math.sin(this.phase + i * 1.7)) * (0.03 + home * 0.32); });
    // Las banderas se recalculan cuadro por medio: no se nota y cuesta la mitad
    this.flagTime = (this.flagTime || 0) + dt;
    this.flagSkip = !this.flagSkip;
    if (!this.light && !this.lowDetail && this.flagSkip) { this.flags.update(this.flagTime, home, away); this.flagTime = 0; }
    if (!this.light) this.benches.update(dt, home, away);
    this._updateNet(dt);
    this._updateRain(dt);
    this.boardTex.uOffset = (this.time * 0.012) % 1;
  }

  _mat(name, color, emissive = 0) {
    const m = new BABYLON.StandardMaterial(name, this.scene);
    // Las luces están calibradas para los robots (PBR): aquí se compensan para no quemar el color
    m.diffuseColor = C3(color).scale(0.4);
    m.specularColor = BABYLON.Color3.Black();
    if (emissive) m.emissiveColor = C3(color).scale(emissive);
    if (!LIT.includes(name)) {
      m.baseDiffuse = m.diffuseColor.clone();
      m.baseEmissive = m.emissiveColor.clone();
      this.dimmed.push(m);
    }
    return m;
  }

  _texture(name, w, h, paint) {
    const tex = new BABYLON.DynamicTexture(name, { width: w, height: h }, this.scene, true);
    paint(tex.getContext(), w, h);
    tex.update();
    tex.wrapU = tex.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = 8;
    return tex;
  }

  _static(mesh) {
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
    return mesh;
  }

  _sky() {
    const tex = this._texture('skyTex', ...SKY_SIZE, () => {}); // se pinta en setTime
    this.skyTex = tex;
    const mat = new BABYLON.StandardMaterial('skyMat', this.scene);
    mat.emissiveTexture = tex;
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.fogEnabled = false;
    const sky = BABYLON.MeshBuilder.CreateSphere('sky', { diameter: 420, segments: 12 }, this.scene);
    sky.material = mat;
    this._static(sky);
  }

  _pitch() {
    // Una baldosa = 11 m: dos franjas de corte a lo ancho del campo
    const tex = this._texture('grassTex', 1024, 1024, (ctx, w, h) => {
      ctx.fillStyle = '#47823c';
      ctx.fillRect(0, 0, w, h / 2);
      ctx.fillStyle = '#3a7235';
      ctx.fillRect(0, h / 2, w, h / 2);
      // Briznas finas y en varias direcciones, con algo de variación de tono
      ctx.lineWidth = 1.3;
      const tones = ['rgba(200,235,120,0.13)', 'rgba(0,28,8,0.16)', 'rgba(120,190,70,0.13)', 'rgba(20,70,20,0.16)'];
      for (const tone of tones) {
        ctx.strokeStyle = tone;
        ctx.beginPath();
        for (let i = 0; i < 9000; i++) {
          const x = Math.random() * w;
          const y = Math.random() * h;
          ctx.moveTo(x, y);
          ctx.lineTo(x + (Math.random() - 0.5) * 5, y - 3 - Math.random() * 7);
        }
        ctx.stroke();
      }
    });
    const W = 88;
    const L = 126;
    tex.uScale = W / 11;
    tex.vScale = L / 11;
    const mat = this._mat('grassMat', '#ffffff');
    mat.diffuseTexture = tex;
    mat.specularPower = 12;
    this.grassMat = mat;
    // Mapa de toda la cancha: manchas naturales, desgaste en las áreas y bordes más oscuros
    const px = 6;
    mat.ambientTexture = this._texture('wearTex', W * px, L * px, (ctx, w, h) => {
      ctx.fillStyle = '#f2f2f2';
      ctx.fillRect(0, 0, w, h);
      const spot = (x, z, rx, rz, color) => {
        ctx.save();
        ctx.translate((x + W / 2) * px, (z + L / 2) * px);
        ctx.scale(rx * px, rz * px);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        g.addColorStop(0, color);
        g.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
        ctx.fillStyle = g;
        ctx.fillRect(-1, -1, 2, 2);
        ctx.restore();
      };
      for (let i = 0; i < 90; i++) {
        const r = 3 + Math.random() * 9;
        spot((Math.random() - 0.5) * W, (Math.random() - 0.5) * L, r, r, i % 2 ? 'rgba(255,255,235,0.22)' : 'rgba(120,135,90,0.16)');
      }
      for (const s of [-1, 1]) {
        spot(0, s * 50, 5.5, 3.2, 'rgba(196,160,104,0.55)');
        spot(0, s * (HALF_L - SPOT), 2.2, 2.2, 'rgba(196,165,110,0.35)');
      }
      spot(0, 0, 3.4, 3.4, 'rgba(200,175,120,0.3)');
      for (let i = 0; i < 260; i++) {
        // Huellas y champas sueltas
        ctx.fillStyle = 'rgba(95,80,45,0.28)';
        ctx.fillRect((W / 2 + (Math.random() - 0.5) * 62) * px, (L / 2 + (Math.random() - 0.5) * 94) * px, 1 + Math.random() * 2, 1 + Math.random() * 2);
      }
      const edge = ctx.createRadialGradient(w / 2, h / 2, h * 0.3, w / 2, h / 2, h * 0.68);
      edge.addColorStop(0, 'rgba(0,0,0,0)');
      edge.addColorStop(1, 'rgba(0,10,5,0.42)');
      ctx.fillStyle = edge;
      ctx.fillRect(0, 0, w, h);
    });
    const ground = BABYLON.MeshBuilder.CreateGround('field', { width: W, height: L }, this.scene);
    ground.material = mat;
    ground.receiveShadows = true;
    this._static(ground);
  }

  _markings() {
    const Y = 0.025;
    const T = 0.06; // media línea: 12 cm, el máximo permitido
    const parts = [];
    const rect = (x0, z0, x1, z1) => {
      const g = BABYLON.MeshBuilder.CreateGround('l', { width: x1 - x0, height: z1 - z0 }, this.scene);
      g.position.set((x0 + x1) / 2, Y, (z0 + z1) / 2);
      parts.push(g);
    };
    const hLine = (x0, x1, z) => rect(x0 - T, z - T, x1 + T, z + T);
    const vLine = (x, z0, z1) => rect(x - T, z0 - T, x + T, z1 + T);
    const arc = (cx, cz, r, a0, a1) => {
      const n = Math.max(10, Math.round(Math.abs(a1 - a0) * 12));
      const inner = [];
      const outer = [];
      for (let i = 0; i <= n; i++) {
        const a = a0 + ((a1 - a0) * i) / n;
        inner.push(V3(cx + Math.cos(a) * (r - T), Y, cz + Math.sin(a) * (r - T)));
        outer.push(V3(cx + Math.cos(a) * (r + T), Y, cz + Math.sin(a) * (r + T)));
      }
      parts.push(BABYLON.MeshBuilder.CreateRibbon('a', { pathArray: [inner, outer] }, this.scene));
    };
    const dot = (x, z) => {
      const d = BABYLON.MeshBuilder.CreateDisc('d', { radius: 0.13, tessellation: 16 }, this.scene);
      d.rotation.x = Math.PI / 2;
      d.position.set(x, Y, z);
      parts.push(d);
    };

    hLine(-HALF_W, HALF_W, 0);
    vLine(-HALF_W, -HALF_L, HALF_L);
    vLine(HALF_W, -HALF_L, HALF_L);
    arc(0, 0, CIRCLE, 0, Math.PI * 2);
    dot(0, 0);
    for (const s of [-1, 1]) {
      hLine(-HALF_W, HALF_W, s * HALF_L);
      const box = (half, depth) => {
        const z = s * (HALF_L - depth);
        hLine(-half, half, z);
        for (const x of [-half, half]) vLine(x, Math.min(z, s * HALF_L), Math.max(z, s * HALF_L));
      };
      box(BOX_HALF, BOX_DEPTH);
      box(SMALL_HALF, SMALL_DEPTH);
      dot(0, s * (HALF_L - SPOT));
      // Media luna: solo lo que sobresale del área
      const half = Math.acos((BOX_DEPTH - SPOT) / CIRCLE);
      const mid = s > 0 ? -Math.PI / 2 : Math.PI / 2;
      arc(0, s * (HALF_L - SPOT), CIRCLE, mid - half, mid + half);
      for (const x of [-HALF_W, HALF_W]) {
        const a = Math.atan2(-s, -Math.sign(x));
        arc(x, s * HALF_L, 1, a - Math.PI / 4, a + Math.PI / 4);
      }
    }
    const lines = BABYLON.Mesh.MergeMeshes(parts, true, true);
    lines.name = 'lines';
    const mat = this._mat('lineMat', '#f4f8f0', 0.35);
    mat.backFaceCulling = false;
    mat.zOffset = -2;
    lines.material = mat;
    // Normales hacia arriba en todas las piezas, para que brillen igual
    const n = lines.getVerticesData('normal');
    for (let i = 0; i < n.length; i += 3) { n[i] = 0; n[i + 1] = 1; n[i + 2] = 0; }
    lines.setVerticesData('normal', n);
    mat.twoSidedLighting = false;
    this._static(lines);
  }

  _goal(z, dir) {
    const W = GOAL_HALF;
    const H = GOAL_H;
    const top = 0.9; // fondo de la red arriba
    const low = 2.1; // fondo de la red abajo
    const tube = (path, radius) => BABYLON.MeshBuilder.CreateTube('t', { path, radius, tessellation: 10, cap: 3 }, this.scene);
    const at = (x, y, d) => V3(x, y, z + dir * d);

    const frame = BABYLON.Mesh.MergeMeshes([
      tube([at(-W, 0, 0), at(-W, H, 0)], 0.075),
      tube([at(W, 0, 0), at(W, H, 0)], 0.075),
      tube([at(-W - 0.07, H, 0), at(W + 0.07, H, 0)], 0.075),
      ...[-W, W].map((x) => tube([at(x, H, 0), at(x, H, top), at(x, 0.03, low), at(x, 0.03, 0)], 0.03)),
      tube([at(-W, 0.03, low), at(W, 0.03, low)], 0.03)
    ], true, true);
    frame.name = 'goalFrame';
    frame.material = this.postMat || (this.postMat = this._mat('postMat', '#ffffff', 0.3));
    this._static(frame);

    if (!this.netMat) {
      const tex = this._texture('netTex', 64, 64, (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 7;
        ctx.strokeRect(0, 0, w, h);
      });
      tex.hasAlpha = true;
      this.netMat = this._mat('netMat', '#ffffff', 0.5);
      this.netMat.diffuseTexture = tex;
      this.netMat.useAlphaFromDiffuseTexture = true;
      this.netMat.backFaceCulling = false;
      this.netMat.alpha = 0.75;
    }
    // Paños: techo, fondo y dos laterales. UV en metros para malla uniforme
    const pos = [];
    const uv = [];
    const idx = [];
    const quad = (pts, uvs) => {
      const b = pos.length / 3;
      pts.forEach((p) => pos.push(p.x, p.y, p.z));
      uvs.forEach(([u, v]) => uv.push(u * 5, v * 5));
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    };
    quad([at(-W, H, 0), at(W, H, 0), at(W, H, top), at(-W, H, top)], [[0, 0], [7.4, 0], [7.4, top], [0, top]]);
    // El fondo es una rejilla, para que se hunda con el balón
    const NX = 14;
    const NY = 7;
    const first = pos.length / 3;
    for (let j = 0; j <= NY; j++) {
      for (let i = 0; i <= NX; i++) {
        const fx = i / NX;
        const fy = j / NY;
        const q = at(-W + 2 * W * fx, H * (1 - fy), top + (low - top) * fy);
        pos.push(q.x, q.y, q.z);
        uv.push(7.4 * fx * 5, 2.8 * fy * 5);
        if (i < NX && j < NY) {
          const b = first + j * (NX + 1) + i;
          idx.push(b, b + 1, b + NX + 2, b, b + NX + 2, b + NX + 1);
        }
      }
    }
    const last = pos.length / 3;
    for (const x of [-W, W]) {
      quad([at(x, 0, 0), at(x, H, 0), at(x, H, top), at(x, 0, low)], [[0, 0], [0, H], [top, H], [low, 0]]);
    }
    const net = new BABYLON.Mesh('net', this.scene);
    const data = new BABYLON.VertexData();
    data.positions = pos;
    data.uvs = uv;
    data.indices = idx;
    data.normals = pos.map((_, i) => (i % 3 === 1 ? 1 : 0));
    data.applyToMesh(net, true);
    net.material = this.netMat;
    this._static(net);
    this.nets.push({ mesh: net, rest: Float32Array.from(pos), now: Float32Array.from(pos), first, last, dir, hit: null });
  }

  /** El balón golpea la red: se hunde y vuelve. */
  shakeNet(x, y, z, power) {
    const net = this.nets.find((n) => n.dir === Math.sign(z));
    if (net) net.hit = { x, y, t: 0, power: Math.min(1.1, power / 22) };
  }

  _updateNet(dt) {
    for (const n of this.nets) {
      if (!n.hit) continue;
      const h = n.hit;
      h.t += dt;
      const wave = h.power * Math.exp(-h.t * 2.6) * Math.cos(h.t * 9) * Math.min(1, h.t * 14);
      for (let i = n.first; i < n.last; i++) {
        const dx = n.rest[i * 3] - h.x;
        const dy = n.rest[i * 3 + 1] - h.y;
        n.now[i * 3 + 2] = n.rest[i * 3 + 2] + n.dir * wave * Math.exp(-(dx * dx + dy * dy) / 2.2);
      }
      n.mesh.updateVerticesData('position', n.now);
      if (h.t > 2.4) n.hit = null;
    }
  }

  _boards() {
    this.boardTex = this._texture('boardTex', 2048, 64, (ctx, w, h) => {
      const ads = [
        ['#0b1f3a', '#c8ff45', 'FOOTBALL MATCH'],
        ['#c8ff45', '#07130f', 'JUEGA LIMPIO'],
        ['#101418', '#38bdf8', 'COPA ROBOT'],
        ['#b3202c', '#ffffff', '¡VAMOS EQUIPO!']
      ];
      ads.forEach(([bg, fg, text], i) => {
        const x = (i * w) / 4;
        ctx.fillStyle = bg;
        ctx.fillRect(x, 0, w / 4, h);
        ctx.fillStyle = fg;
        ctx.font = 'bold 42px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, x + w / 8, h / 2 + 2);
      });
    });
    const mat = new BABYLON.StandardMaterial('boardMat', this.scene);
    mat.emissiveTexture = this.boardTex;
    mat.disableLighting = true;
    const back = this._mat('boardBack', '#1a2126');

    const add = (x, z, len, rotY) => {
      const p = BABYLON.MeshBuilder.CreatePlane('board', { width: len, height: 0.95 }, this.scene);
      p.position.set(x, 0.55, z);
      p.rotation.y = rotY;
      const uvs = p.getVerticesData('uv');
      for (let i = 0; i < uvs.length; i += 2) uvs[i] *= len / 34;
      p.setVerticesData('uv', uvs);
      p.material = mat;
      this._static(p);
      const b = BABYLON.MeshBuilder.CreateBox('boardBody', { width: len, height: 1.05, depth: 0.14 }, this.scene);
      b.position.set(x + Math.sin(rotY) * 0.09, 0.53, z + Math.cos(rotY) * 0.09);
      b.rotation.y = rotY;
      b.material = back;
      this._static(b);
    };
    // La cara visible de un plano mira a -z local: cada valla se gira hacia el campo
    add(36.6, 0, 107, Math.PI / 2);
    add(-36.6, 0, 107, -Math.PI / 2);
    add(0, 56.7, 66, 0);
    add(0, -56.7, 66, Math.PI);
  }

  _ring(name, profile, mat) {
    const mesh = BABYLON.MeshBuilder.CreateRibbon(name, {
      pathArray: profile.map(([o, y]) => bowlPath(o, y)),
      sideOrientation: BABYLON.Mesh.DOUBLESIDE
    }, this.scene);
    mesh.convertToFlatShadedMesh();
    mesh.material = mat;
    return this._static(mesh);
  }

  _stands() {
    const steps = (o, y, rows, rise) => {
      const p = [];
      for (let i = 0; i < rows; i++) {
        p.push([o + i * ROW_DEPTH, y + i * rise], [o + (i + 1) * ROW_DEPTH, y + i * rise]);
      }
      return p;
    };
    const concrete = this._mat('concrete', '#8b979e');
    const lowEnd = ROWS_LOW * ROW_DEPTH;
    this._ring('wallLow', [[0, 0], [0, LOW_BASE]], this._mat('wall', '#17324a'));
    this._ring('standLow', steps(0, LOW_BASE, ROWS_LOW, LOW_RISE), this._mat('seatLow', '#2c5f8f'));
    // Pasillo y balcón entre los dos niveles
    this._ring('concourse', [[lowEnd, LOW_BASE + (ROWS_LOW - 1) * LOW_RISE], [UP_OFFSET + 0.6, 5.6]], concrete);
    this._ring('gallery', [[UP_OFFSET + 0.6, 5.6], [UP_OFFSET + 0.6, 7.2]], this._mat('gallery', '#1c2a35'));
    this._ring('balcony', [[UP_OFFSET, 7.2], [UP_OFFSET, UP_BASE]], this._mat('balcony', '#c8ff45', 0.25));
    this._ring('standUp', steps(UP_OFFSET, UP_BASE, ROWS_UP, UP_RISE), this._mat('seatUp', '#274f78'));
    const back = UP_OFFSET + ROWS_UP * ROW_DEPTH;
    this._ring('backWall', [[back, UP_BASE + (ROWS_UP - 1) * UP_RISE], [back, 19]], concrete);
    // Suelo entre el césped y la grada
    this._ring('apron', [[-2.5, 0.01], [0, 0.01]], this._mat('apron', '#4d5b60'));
  }

  /** Persona sentada: torso y cabeza, sin la espalda ni la base, que nunca se ven (16 triángulos). */
  _person() {
    const torso = BABYLON.MeshBuilder.CreateBox('p', { width: 0.46, height: 0.62, depth: 0.3 }, this.scene);
    torso.position.y = 0.42;
    const head = BABYLON.MeshBuilder.CreateBox('h', { width: 0.24, height: 0.27, depth: 0.24 }, this.scene);
    head.position.y = 0.9;
    for (const m of [torso, head]) {
      const nor = m.getVerticesData('normal');
      m.setIndices(m.getIndices().filter((v, i, all) => {
        const first = all[i - (i % 3)] * 3;
        return nor[first + 1] > -0.5 && nor[first + 2] * BACK < 0.5;
      }));
      const c = m === torso ? [1, 1, 1, 1] : [1, 0.8, 0.66, 1];
      const data = new Float32Array(m.getTotalVertices() * 4);
      for (let i = 0; i < data.length; i += 4) data.set(c, i);
      m.setVerticesData('color', data);
    }
    return BABYLON.Mesh.MergeMeshes([torso, head], true, true);
  }

  /** La misma persona en cuña hacia la cancha: 10 triángulos, y desde lejos no se distingue. */
  _simplePerson() {
    const data = new BABYLON.VertexData();
    Object.assign(data, { positions: [], normals: [], indices: [], colors: [] });
    const face = (pts, n, c) => {
      const at = data.positions.length / 3;
      for (const p of pts) { data.positions.push(...p); data.normals.push(...n); data.colors.push(...c); }
      for (let i = 2; i < pts.length; i++) data.indices.push(at, at + i - 1, at + i);
    };
    for (const [w, d, y0, y1, c] of [[0.25, 0.17, 0.11, 0.73, [1, 1, 1, 1]], [0.14, 0.13, 0.765, 1.035, [1, 0.8, 0.66, 1]]]) {
      for (const s of [-1, 1]) {
        const pts = [[s * w, y0, -d], [0, y0, d], [0, y1, d], [s * w, y1, -d]];
        face(s > 0 ? pts : pts.reverse(), [s * 0.45, 0, 0.89], c);
      }
      face([[-w, y1, -d], [0, y1, d], [w, y1, -d]], [0, 1, 0], c);
    }
    return data;
  }

  /** Versión liviana: público sencillo y quieto (solo salta en los goles), banderas y bancas fijas. */
  setLight(light) {
    if (light === !!this.light) return;
    this.light = light;
    this.wave = null;
    if (!light) this._grassDetail();
    this.grassMat.detailMap.isEnabled = !light;
    this.fullPerson = this.fullPerson || BABYLON.VertexData.ExtractFromMesh(this.crowd[0]);
    const shape = light ? this._simplePerson() : this.fullPerson;
    for (const m of this.crowd) {
      shape.applyToMesh(m);
      m.material = light ? this.stillMat : this.crowdMat;
      m.position.y = 0;
      m.thinInstanceRefreshBoundingInfo(true);
    }
  }

  /** Relieve de las briznas, visible de cerca. Solo en la versión PC. */
  _grassDetail() {
    if (this.grassMat.detailMap.texture) return;
    const N = 512;
    const high = new Float32Array(N * N);
    for (let i = 0; i < 15000; i++) {
      // Cada brizna: un trazo corto que sube hacia la punta
      let x = Math.random() * N;
      let y = Math.random() * N;
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.7;
      const long = 7 + Math.random() * 13;
      const tall = 0.45 + Math.random() * 0.55;
      for (let k = 0; k < long; k++) {
        const at = ((y | 0) & (N - 1)) * N + ((x | 0) & (N - 1));
        high[at] = Math.max(high[at], tall * (0.35 + (0.65 * k) / long));
        x = (x + Math.cos(a) + N) % N;
        y = (y + Math.sin(a) + N) % N;
      }
    }
    const tex = this._texture('grassDetail', N, N, (ctx) => {
      const image = ctx.createImageData(N, N);
      const h = (x, y) => high[(y & (N - 1)) * N + (x & (N - 1))];
      for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
          const i = (y * N + x) * 4;
          // Rojo: tono; verde y alfa: inclinación de la superficie
          image.data[i] = 88 + h(x, y) * 92;
          image.data[i + 1] = 127.5 + (h(x, y + 1) - h(x, y - 1)) * 70;
          image.data[i + 2] = 127;
          image.data[i + 3] = Math.max(1, 127.5 + (h(x - 1, y) - h(x + 1, y)) * 70);
        }
      }
      ctx.putImageData(image, 0, 0);
    });
    tex.hasAlpha = true;
    tex.uScale = 88 / 2.6;
    tex.vScale = 126 / 2.6;
    const d = this.grassMat.detailMap;
    d.texture = tex;
    d.diffuseBlendLevel = 0.55;
    d.bumpLevel = 0.9;
  }

  _crowd() {
    const person = () => this._person();
    const home = ['#f2f2f2', '#d8222f', '#f2f2f2', '#1b2f57', '#e9dfd0'];
    const away = ['#2757c9', '#f0cf3a', '#2757c9', '#17264a', '#f2f2f2'];
    const mixed = ['#5c6770', '#c9b28a', '#7d2b33', '#34506e', '#e6e6e6', '#3d4a3c'];
    const palettes = [home, away, mixed].map((p) => p.map((h) => { const c = C3(h); return [c.r, c.g, c.b, 1]; }));

    // Cuatro sectores x dos grupos: permite descartar los que no se ven y que salten alternados
    const groups = Array.from({ length: 8 }, () => ({ m: [], c: [], away: [], home: [] }));
    const addRow = (o, y, density) => {
      const path = bowlPath(o, y);
      let carry = Math.random();
      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i];
        const b = path[i + 1];
        const len = BABYLON.Vector3.Distance(a, b);
        const face = Math.atan2(-(b.z - a.z), b.x - a.x);
        for (let d = carry; d < len; d += 0.78) {
          carry = d + 0.78 - len;
          const along = d / len;
          const x = a.x + (b.x - a.x) * along;
          const z = a.z + (b.z - a.z) * along;
          // Escaleras libres cada 14 m
          const side = Math.abs(x) / 40 > Math.abs(z) / 60;
          const s = side ? z : x;
          if (Math.abs((((s % 14) + 14) % 14) - 7) < 0.65 || Math.random() > density) continue;
          const sector = side ? (x > 0 ? 0 : 1) : (z > 0 ? 2 : 3);
          const g = groups[sector * 2 + (Math.random() > 0.5 ? 1 : 0)];
          const k = 0.92 + Math.random() * 0.16;
          const mat = BABYLON.Matrix.Compose(
            V3(k, k, k),
            BABYLON.Quaternion.RotationYawPitchRoll(face + (Math.random() - 0.5) * 0.4, 0, 0),
            V3(x, y, z)
          );
          g.m.push(...mat.asArray());
          const main = z < -30 ? 1 : 0; // fondo lejano: hinchada visitante
          const fan = Math.random() < 0.72;
          const pal = palettes[fan ? main : 2];
          if (fan) (main ? g.away : g.home).push(g.c.length);
          g.c.push(...pal[Math.floor(Math.random() * pal.length)]);
        }
      }
    };
    for (let i = 0; i < ROWS_LOW; i++) addRow((i + 0.55) * ROW_DEPTH, LOW_BASE + i * LOW_RISE, 0.8);
    for (let i = 0; i < ROWS_UP; i++) addRow(UP_OFFSET + (i + 0.55) * ROW_DEPTH, UP_BASE + i * UP_RISE, 0.68);

    const mat = this._mat('crowdMat', '#ffffff', 0.12);
    this.crowdMat = mat;
    this.motion = crowdMotion(mat);
    this.stillMat = this._mat('crowdStill', '#ffffff', 0.12);
    groups.forEach((g, i) => {
      const mesh = person();
      mesh.name = `crowd_${i}`;
      mesh.material = mat;
      mesh.isPickable = false;
      mesh.thinInstanceSetBuffer('matrix', new Float32Array(g.m), 16, true);
      mesh.fanColors = new Float32Array(g.c);
      mesh.fanAway = g.away;
      mesh.fanHome = g.home;
      mesh.thinInstanceSetBuffer('color', mesh.fanColors, 4, false);
      mesh.thinInstanceRefreshBoundingInfo(true);
      this.crowd.push(mesh);
    });
    this.crowdSize = groups.reduce((n, g) => n + g.c.length / 4, 0);
  }

  _roof() {
    const back = UP_OFFSET + ROWS_UP * ROW_DEPTH;
    const front = UP_OFFSET - 1.5;
    this._ring('roof', [[back + 0.8, 18.6], [front, 21.2]], this._mat('roof', '#dfe6ea', 0.1));
    this._ring('roofEdge', [[front, 20.4], [front, 21.5]], this._mat('roofEdge', '#17324a'));

    // Hilera de focos en el borde del techo
    const lamp = BABYLON.MeshBuilder.CreateBox('lamp', { width: 1.5, height: 0.55, depth: 0.2 }, this.scene);
    const lm = new BABYLON.StandardMaterial('lampMat', this.scene);
    lm.emissiveColor = new BABYLON.Color3(1, 1, 0.93);
    lm.disableLighting = true;
    lamp.material = lm;
    const beam = BABYLON.MeshBuilder.CreateBox('beam', { width: 0.3, height: 0.5, depth: 1 }, this.scene);
    beam.material = this._mat('beamMat', '#5d6b73');
    const lamps = [];
    const beams = [];
    const along = (o, fn, gap) => {
      const p = bowlPath(o, 0);
      for (let i = 0; i < p.length - 1; i++) {
        const len = BABYLON.Vector3.Distance(p[i], p[i + 1]);
        const face = Math.atan2(-(p[i + 1].z - p[i].z), p[i + 1].x - p[i].x);
        const n = Math.max(1, Math.round(len / gap));
        for (let k = 0; k < n; k++) fn(BABYLON.Vector3.Lerp(p[i], p[i + 1], (k + 0.5) / n), face);
      }
    };
    along(front - 0.2, (p, face) => {
      const q = BABYLON.Quaternion.RotationYawPitchRoll(face, 0, 0);
      lamps.push(BABYLON.Matrix.Compose(V3(1, 1, 1), q, V3(p.x, 20.9, p.z)));
    }, 2.6);
    along((front + back) / 2, (p, face) => {
      const q = BABYLON.Quaternion.RotationYawPitchRoll(face, 0, 0);
      beams.push(BABYLON.Matrix.Compose(V3(1, 1, back - front), q, V3(p.x, 19.4, p.z)));
    }, 7);
    // Resplandor de los focos
    const glow = this._texture('glowTex', 128, 128, (ctx) => {
      const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.14, 'rgba(225,238,255,.55)');
      g.addColorStop(0.45, 'rgba(150,185,255,.13)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, 128, 128);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
    });
    const gm = new BABYLON.StandardMaterial('glareMat', this.scene);
    gm.emissiveTexture = glow;
    gm.disableLighting = true;
    gm.backFaceCulling = false;
    gm.fogEnabled = false;
    gm.alphaMode = BABYLON.Constants.ALPHA_ADD;
    gm.alpha = 0.99;
    gm.disableDepthWrite = true;
    this.glareMat = gm;
    this.glare = BABYLON.MeshBuilder.CreatePlane('glare', { size: 7 }, this.scene);
    this.glare.material = gm;
    this.glare.thinInstanceAdd(lamps.filter((_, i) => i % 3 === 0));
    this.glare.thinInstanceRefreshBoundingInfo(true);
    this.glare.alwaysSelectAsActiveMesh = true;
    this._static(this.glare);
    lamp.thinInstanceAdd(lamps);
    beam.thinInstanceAdd(beams);
    for (const m of [lamp, beam]) { m.thinInstanceRefreshBoundingInfo(true); this._static(m); }
  }
}
