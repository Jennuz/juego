// Estadio: césped, líneas, arcos, vallas, gradas, público, techo y cielo.
// Todo es geometría generada por código y se dibuja en pocas llamadas.

const ROWS_LOW = 10;
const ROWS_UP = 9;
const ROW_DEPTH = 0.9;
const LOW_BASE = 1.3;
const LOW_RISE = 0.46;
const UP_OFFSET = 10.6;
const UP_BASE = 8.2;
const UP_RISE = 0.66;

const V3 = (x, y, z) => new BABYLON.Vector3(x, y, z);
const C3 = (hex) => BABYLON.Color3.FromHexString(hex);

/** Puntos de un rectángulo redondeado alrededor del campo, a "o" metros del borde interior. */
function bowlPath(o, y) {
  const hx = 40 + o;
  const hz = 57.5 + o;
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
    this.cheer = 0;
    this.time = 0;

    this._sky();
    this._pitch();
    this._markings();
    this._goal(-50, -1);
    this._goal(50, 1);
    this._boards();
    this._stands();
    this._crowd();
    this._roof();
  }

  /** El público salta durante unos segundos. */
  celebrate() {
    this.cheer = 4;
  }

  /** Viste a la hinchada visitante con los colores del rival. */
  setAwayFans(hexes) {
    const colors = hexes.map(C3);
    for (const mesh of this.crowd) {
      if (!mesh.fanAway.length) continue;
      for (const at of mesh.fanAway) {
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
    this.crowd.forEach((m, i) => { if (i % 2) m.setEnabled(false); });
  }

  update(dt) {
    this.time += dt;
    this.cheer = Math.max(0, this.cheer - dt);
    const amp = 0.03 + Math.min(1, this.cheer) * 0.32;
    const speed = this.cheer > 0 ? 9 : 2.2;
    this.phase = (this.phase || 0) + dt * speed;
    this.crowd.forEach((m, i) => { m.position.y = Math.abs(Math.sin(this.phase + i * 1.7)) * amp; });
    this.boardTex.uOffset = (this.time * 0.012) % 1;
  }

  _mat(name, color, emissive = 0) {
    const m = new BABYLON.StandardMaterial(name, this.scene);
    // Las luces están calibradas para los robots (PBR): aquí se compensan para no quemar el color
    m.diffuseColor = C3(color).scale(0.4);
    m.specularColor = BABYLON.Color3.Black();
    if (emissive) m.emissiveColor = C3(color).scale(emissive);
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
    const tex = this._texture('skyTex', 16, 256, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#2f6fae');
      g.addColorStop(0.4, '#7fb2d8');
      g.addColorStop(0.52, '#d3e4ec');
      g.addColorStop(1, '#a9c3cf');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    });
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
      ctx.fillStyle = '#2f8a3e';
      ctx.fillRect(0, 0, w, h / 2);
      ctx.fillStyle = '#26773a';
      ctx.fillRect(0, h / 2, w, h / 2);
      for (let i = 0; i < 26000; i++) {
        const light = Math.random() > 0.5;
        ctx.fillStyle = light ? 'rgba(190,230,120,0.10)' : 'rgba(0,30,10,0.13)';
        ctx.fillRect(Math.random() * w, Math.random() * h, 1.5, 3 + Math.random() * 6);
      }
    });
    const W = 88;
    const L = 121;
    tex.uScale = W / 11;
    tex.vScale = L / 11;
    const mat = this._mat('grassMat', '#ffffff');
    mat.diffuseTexture = tex;
    const ground = BABYLON.MeshBuilder.CreateGround('field', { width: W, height: L }, this.scene);
    ground.material = mat;
    ground.receiveShadows = true;
    this._static(ground);
  }

  _markings() {
    const Y = 0.025;
    const T = 0.075; // media línea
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
      const d = BABYLON.MeshBuilder.CreateDisc('d', { radius: 0.2, tessellation: 16 }, this.scene);
      d.rotation.x = Math.PI / 2;
      d.position.set(x, Y, z);
      parts.push(d);
    };

    hLine(-34, 34, 0);
    vLine(-34, -50, 50);
    vLine(34, -50, 50);
    arc(0, 0, 9.15, 0, Math.PI * 2);
    dot(0, 0);
    for (const s of [-1, 1]) {
      hLine(-34, 34, s * 50);
      const box = (half, depth) => {
        const z = s * (50 - depth);
        hLine(-half, half, z);
        for (const x of [-half, half]) vLine(x, Math.min(z, s * 50), Math.max(z, s * 50));
      };
      box(20, 16);
      box(9.16, 5.5);
      dot(0, s * 39);
      // Media luna: solo lo que sobresale del área
      const half = Math.acos(5 / 9.15);
      const mid = s > 0 ? -Math.PI / 2 : Math.PI / 2;
      arc(0, s * 39, 9.15, mid - half, mid + half);
      for (const x of [-34, 34]) {
        const a = Math.atan2(-s, -Math.sign(x));
        arc(x, s * 50, 1, a - Math.PI / 4, a + Math.PI / 4);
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
    const W = 3.66;
    const H = 2.44;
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
    quad([at(-W, H, top), at(W, H, top), at(W, 0, low), at(-W, 0, low)], [[0, 0], [7.4, 0], [7.4, 2.8], [0, 2.8]]);
    for (const x of [-W, W]) {
      quad([at(x, 0, 0), at(x, H, 0), at(x, H, top), at(x, 0, low)], [[0, 0], [0, H], [top, H], [low, 0]]);
    }
    const net = new BABYLON.Mesh('net', this.scene);
    const data = new BABYLON.VertexData();
    data.positions = pos;
    data.uvs = uv;
    data.indices = idx;
    data.normals = pos.map((_, i) => (i % 3 === 1 ? 1 : 0));
    data.applyToMesh(net);
    net.material = this.netMat;
    this._static(net);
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
    add(36.6, 0, 102, Math.PI / 2);
    add(-36.6, 0, 102, -Math.PI / 2);
    add(0, 54.2, 66, 0);
    add(0, -54.2, 66, Math.PI);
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

  _crowd() {
    // Persona sentada: torso y cabeza (24 triángulos)
    const person = () => {
      const torso = BABYLON.MeshBuilder.CreateBox('p', { width: 0.46, height: 0.62, depth: 0.3 }, this.scene);
      torso.position.y = 0.42;
      const head = BABYLON.MeshBuilder.CreateBox('h', { width: 0.24, height: 0.27, depth: 0.24 }, this.scene);
      head.position.y = 0.9;
      const paint = (m, c) => {
        const n = m.getTotalVertices();
        const data = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) data.set(c, i * 4);
        m.setVerticesData('color', data);
      };
      paint(torso, [1, 1, 1, 1]);
      paint(head, [1, 0.8, 0.66, 1]);
      return BABYLON.Mesh.MergeMeshes([torso, head], true, true);
    };
    const home = ['#f2f2f2', '#d8222f', '#f2f2f2', '#1b2f57', '#e9dfd0'];
    const away = ['#2757c9', '#f0cf3a', '#2757c9', '#17264a', '#f2f2f2'];
    const mixed = ['#5c6770', '#c9b28a', '#7d2b33', '#34506e', '#e6e6e6', '#3d4a3c'];
    const palettes = [home, away, mixed].map((p) => p.map((h) => { const c = C3(h); return [c.r, c.g, c.b, 1]; }));

    // Cuatro sectores x dos grupos: permite descartar los que no se ven y que salten alternados
    const groups = Array.from({ length: 8 }, () => ({ m: [], c: [], away: [] }));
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
          const side = Math.abs(x) / 40 > Math.abs(z) / 57.5;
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
          if (fan && main === 1) g.away.push(g.c.length);
          g.c.push(...pal[Math.floor(Math.random() * pal.length)]);
        }
      }
    };
    for (let i = 0; i < ROWS_LOW; i++) addRow((i + 0.55) * ROW_DEPTH, LOW_BASE + i * LOW_RISE, 0.8);
    for (let i = 0; i < ROWS_UP; i++) addRow(UP_OFFSET + (i + 0.55) * ROW_DEPTH, UP_BASE + i * UP_RISE, 0.68);

    const mat = this._mat('crowdMat', '#ffffff', 0.12);
    groups.forEach((g, i) => {
      const mesh = person();
      mesh.name = `crowd_${i}`;
      mesh.material = mat;
      mesh.isPickable = false;
      mesh.thinInstanceSetBuffer('matrix', new Float32Array(g.m), 16, true);
      mesh.fanColors = new Float32Array(g.c);
      mesh.fanAway = g.away;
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
    lamp.thinInstanceAdd(lamps);
    beam.thinInstanceAdd(beams);
    for (const m of [lamp, beam]) { m.thinInstanceRefreshBoundingInfo(true); this._static(m); }
  }
}
