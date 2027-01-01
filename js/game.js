export const MODEL_URLS = {
  home: new URL('../assets/team-home.glb', import.meta.url).href,
  away: new URL('../assets/team-away.glb', import.meta.url).href
};

export class FootballGame {
  constructor(canvas, controls) {
    this.canvas = canvas;
    this.controls = controls;

    this.engine = new BABYLON.Engine(canvas, true, {
      preserveDrawingBuffer: false,
      stencil: false,
      powerPreference: 'high-performance'
    });

    const dpr = window.devicePixelRatio || 1;
    if (dpr > 2) {
      this.engine.setHardwareScalingLevel(2 / dpr);
    }

    this.scene = new BABYLON.Scene(this.engine);
    this.scene.clearColor = new BABYLON.Color4(0.24, 0.44, 0.58, 1.0);
    this.scene.fogMode = BABYLON.Scene.FOGMODE_LINEAR;
    this.scene.fogColor = new BABYLON.Color3(0.24, 0.44, 0.58);
    this.scene.fogStart = 75;
    this.scene.fogEnd = 175;

    this.scoreHome = 0;
    this.scoreAway = 0;
    this.seconds = 0;
    this.matchTime = 0;
    this.lastKickTime = 0;
    this.goalCooldown = 0;

    // Estado de posesión / pase para la IA de compañeros
    this.passTarget = null;
    this.passTimer = 0;
    this.aiKickCooldown = 0;

    this.playerVel = new BABYLON.Vector3(0, 0, 0);
    this.ballVel = new BABYLON.Vector3(0, 0, 0);
    this.ballRadius = 0.28;
    this.fieldHalfW = 34;
    this.fieldHalfL = 50;

    this.scoreEl = document.getElementById('score');
    this.clockEl = document.getElementById('clock');
    this.hintEl = document.getElementById('hint');

    this.teammates = [];
    this.opponents = [];
    this.keeper = null;

    this._setupLighting();
    this._buildStadium();
    this._buildCrowd();
    this._buildSquads();
    this._buildBall();
    this._buildAimIndicator();
    this._setupCamera();

    this.controls.onPass = () => this.kick(17.5, 1.8, true);
    this.controls.onShoot = () => this.kick(29.5, 6.2, false);
    this.controls.onResetBall = () => this.resetBallToCenter();

    window.addEventListener('resize', () => this.engine.resize());
  }

  resetBallToCenter() {
    this.ball.position.set(0, this.ballRadius, 0);
    this.ballVel.set(0, 0, 0);
    this.passTarget = null;
    this.passTimer = 0;
    this.goalCooldown = 1.2;
  }

  _setHint(text) {
    if (this.hintEl) this.hintEl.textContent = text;
  }

  _setupLighting() {
    const hemi = new BABYLON.HemisphericLight('hemi', new BABYLON.Vector3(0, 1, 0), this.scene);
    hemi.intensity = 0.95;
    hemi.diffuse = new BABYLON.Color3(0.94, 0.98, 1.0);
    hemi.groundColor = new BABYLON.Color3(0.14, 0.28, 0.18);

    const sun = new BABYLON.DirectionalLight('sun', new BABYLON.Vector3(0.45, -1, -0.35), this.scene);
    sun.position = new BABYLON.Vector3(-30, 52, 24);
    sun.intensity = 2.0;
    sun.diffuse = new BABYLON.Color3(1.0, 0.95, 0.85);

    this.shadowGenerator = new BABYLON.ShadowGenerator(1024, sun);
    this.shadowGenerator.useBlurExponentialShadowMap = true;
    this.shadowGenerator.blurKernel = 12;
  }

  _createGrassTexture() {
    const tex = new BABYLON.DynamicTexture('grassTex', { width: 512, height: 512 }, this.scene, true);
    const ctx = tex.getContext();

    const stripes = 10;
    const stripeW = 512 / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#1b6732' : '#257c3f';
      ctx.fillRect(i * stripeW, 0, stripeW, 512);
    }

    for (let i = 0; i < 4200; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)';
      ctx.fillRect(x, y, 2, 2);
    }

    tex.update();
    tex.uScale = 3;
    tex.vScale = 4;
    return tex;
  }

  _createBallTexture() {
    const tex = new BABYLON.DynamicTexture('ballTex', { width: 256, height: 256 }, this.scene, true);
    const ctx = tex.getContext();
    ctx.fillStyle = '#f8f9f4';
    ctx.fillRect(0, 0, 256, 256);

    ctx.fillStyle = '#14181c';
    const pentagon = (cx, cy, r) => {
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    };

    pentagon(128, 128, 34);
    pentagon(42, 62, 22);
    pentagon(214, 62, 22);
    pentagon(42, 194, 22);
    pentagon(214, 194, 22);
    tex.update();
    return tex;
  }

  _buildStadium() {
    const ground = BABYLON.MeshBuilder.CreateGround('field', { width: 82, height: 118 }, this.scene);
    const grassMat = new BABYLON.PBRMaterial('grassPbr', this.scene);
    grassMat.albedoTexture = this._createGrassTexture();
    grassMat.roughness = 0.86;
    grassMat.metallic = 0.0;
    ground.material = grassMat;
    ground.receiveShadows = true;

    const addLine = (points) => {
      const line = BABYLON.MeshBuilder.CreateLines('line', { points }, this.scene);
      line.color = new BABYLON.Color3(0.95, 0.98, 0.94);
    };

    const y = 0.04;
    addLine([
      new BABYLON.Vector3(-34, y, -50), new BABYLON.Vector3(34, y, -50),
      new BABYLON.Vector3(34, y, 50), new BABYLON.Vector3(-34, y, 50),
      new BABYLON.Vector3(-34, y, -50)
    ]);
    addLine([new BABYLON.Vector3(-34, y, 0), new BABYLON.Vector3(34, y, 0)]);

    const circlePts = [];
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      circlePts.push(new BABYLON.Vector3(9.15 * Math.cos(a), y, 9.15 * Math.sin(a)));
    }
    addLine(circlePts);

    for (const zSign of [-1, 1]) {
      addLine([
        new BABYLON.Vector3(-20, y, zSign * 34),
        new BABYLON.Vector3(20, y, zSign * 34),
        new BABYLON.Vector3(20, y, zSign * 50),
        new BABYLON.Vector3(-20, y, zSign * 50),
        new BABYLON.Vector3(-20, y, zSign * 34)
      ]);
    }

    const boardMat = new BABYLON.StandardMaterial('boardMat', this.scene);
    boardMat.diffuseColor = new BABYLON.Color3(0.06, 0.16, 0.30);
    boardMat.emissiveColor = new BABYLON.Color3(0.03, 0.10, 0.18);

    for (const side of [-1, 1]) {
      const board = BABYLON.MeshBuilder.CreateBox('boardSide', { width: 0.45, height: 1.2, depth: 102 }, this.scene);
      board.position.set(side * 35.6, 0.6, 0);
      board.material = boardMat;
    }

    const postMat = new BABYLON.StandardMaterial('postMat', this.scene);
    postMat.diffuseColor = new BABYLON.Color3(0.97, 0.98, 0.97);

    const buildGoal = (z, dir) => {
      const w = 7.32, h = 2.44;
      const pL = BABYLON.MeshBuilder.CreateCylinder('pL', { diameter: 0.16, height: h }, this.scene);
      pL.position.set(-w / 2, h / 2, z); pL.material = postMat;
      const pR = BABYLON.MeshBuilder.CreateCylinder('pR', { diameter: 0.16, height: h }, this.scene);
      pR.position.set(w / 2, h / 2, z); pR.material = postMat;
      const bar = BABYLON.MeshBuilder.CreateBox('bar', { width: w + 0.16, height: 0.16, depth: 0.16 }, this.scene);
      bar.position.set(0, h, z); bar.material = postMat;

      const net = BABYLON.MeshBuilder.CreateBox('net', { width: w, height: h, depth: 2.2 }, this.scene);
      net.position.set(0, h / 2, z + dir * 1.1);
      const netMat = new BABYLON.StandardMaterial('netMat', this.scene);
      netMat.wireframe = true;
      netMat.diffuseColor = new BABYLON.Color3(1, 1, 1);
      netMat.alpha = 0.25;
      net.material = netMat;
    };

    buildGoal(-50.2, -1);
    buildGoal(50.2, 1);

    const tierColors = [
      new BABYLON.Color3(0.11, 0.19, 0.23),
      new BABYLON.Color3(0.16, 0.25, 0.30),
      new BABYLON.Color3(0.09, 0.15, 0.19)
    ];

    for (let t = 0; t < 3; t++) {
      const tMat = new BABYLON.StandardMaterial(`tierMat_${t}`, this.scene);
      tMat.diffuseColor = tierColors[t];

      for (const side of [-1, 1]) {
        const stand = BABYLON.MeshBuilder.CreateBox(`stand_${side}_${t}`, { width: 5.5, height: 3.4, depth: 114 }, this.scene);
        stand.position.set(side * (40.5 + t * 4.6), 1.7 + t * 2.7, 0);
        stand.material = tMat;
      }
      for (const end of [-1, 1]) {
        const stand = BABYLON.MeshBuilder.CreateBox(`endStand_${end}_${t}`, { width: 94, height: 3.4, depth: 5.5 }, this.scene);
        stand.position.set(0, 1.7 + t * 2.7, end * (58 + t * 4.6));
        stand.material = tMat;
      }
    }

    const poleMat = new BABYLON.StandardMaterial('poleMat', this.scene);
    poleMat.diffuseColor = new BABYLON.Color3(0.32, 0.38, 0.42);
    const lampMat = new BABYLON.StandardMaterial('lampMat', this.scene);
    lampMat.emissiveColor = new BABYLON.Color3(0.95, 0.98, 1.0);

    for (const x of [-46, 46]) {
      for (const z of [-47, 47]) {
        const pole = BABYLON.MeshBuilder.CreateCylinder('pole', { diameter: 0.75, height: 28 }, this.scene);
        pole.position.set(x, 14, z);
        pole.material = poleMat;

        const panel = BABYLON.MeshBuilder.CreateBox('lampPanel', { width: 6.2, height: 2.4, depth: 1.0 }, this.scene);
        panel.position.set(x, 28, z);
        panel.lookAt(new BABYLON.Vector3(0, 0, 0));
        panel.material = lampMat;
      }
    }
  }

  _buildCrowd() {
    const seatGeo = BABYLON.MeshBuilder.CreateBox('seatCrowd', { width: 0.65, height: 0.85, depth: 0.65 }, this.scene);
    const seatMat = new BABYLON.StandardMaterial('crowdMat', this.scene);
    seatMat.diffuseColor = new BABYLON.Color3(1, 1, 1);
    seatGeo.material = seatMat;

    const palette = [
      new BABYLON.Color4(0.92, 0.92, 0.90, 1),
      new BABYLON.Color4(0.16, 0.32, 0.68, 1),
      new BABYLON.Color4(0.78, 0.18, 0.22, 1),
      new BABYLON.Color4(0.88, 0.68, 0.20, 1),
      new BABYLON.Color4(0.18, 0.24, 0.26, 1)
    ];

    const matrices = [];
    const colors = [];

    for (let t = 0; t < 3; t++) {
      const y = 3.8 + t * 2.7;
      for (const side of [-1, 1]) {
        const x = side * (40.5 + t * 4.6);
        for (let z = -52; z <= 52; z += 2.6) {
          const m = BABYLON.Matrix.Translation(x + (Math.random() - 0.5) * 1.4, y, z + (Math.random() - 0.5) * 0.6);
          matrices.push(m);
          colors.push(palette[matrices.length % palette.length]);
        }
      }
    }

    const bufferMatrices = new Float32Array(matrices.length * 16);
    const bufferColors = new Float32Array(colors.length * 4);
    matrices.forEach((m, i) => m.copyToArray(bufferMatrices, i * 16));
    colors.forEach((c, i) => c.toArray(bufferColors, i * 4));

    seatGeo.thinInstanceSetBuffer('matrix', bufferMatrices, 16);
    seatGeo.thinInstanceSetBuffer('color', bufferColors, 4);
  }

  _createCharacterMesh(name, options) {
    const { shirtColor, accentColor, shortsColor, skinColor, bootColor, isUser } = options;
    const root = new BABYLON.TransformNode(name, this.scene);

    const visualGroup = new BABYLON.TransformNode(`${name}_placeholder`, this.scene);
    visualGroup.parent = root;

    const kitMat = new BABYLON.StandardMaterial(`${name}_kit`, this.scene);
    kitMat.diffuseColor = shirtColor;
    const accMat = new BABYLON.StandardMaterial(`${name}_acc`, this.scene);
    accMat.diffuseColor = accentColor;
    const shortMat = new BABYLON.StandardMaterial(`${name}_short`, this.scene);
    shortMat.diffuseColor = shortsColor;
    const skinMat = new BABYLON.StandardMaterial(`${name}_skin`, this.scene);
    skinMat.diffuseColor = skinColor;
    const bootMat = new BABYLON.StandardMaterial(`${name}_boot`, this.scene);
    bootMat.diffuseColor = bootColor;

    const torso = BABYLON.MeshBuilder.CreateCapsule(`${name}_torso`, { radius: 0.31, height: 0.96 }, this.scene);
    torso.position.y = 1.15;
    torso.material = kitMat;
    torso.parent = visualGroup;

    const stripe = BABYLON.MeshBuilder.CreateBox(`${name}_stripe`, { width: 0.14, height: 0.92, depth: 0.64 }, this.scene);
    stripe.position.y = 1.15;
    stripe.material = accMat;
    stripe.parent = visualGroup;

    const head = BABYLON.MeshBuilder.CreateSphere(`${name}_head`, { diameter: 0.42 }, this.scene);
    head.position.y = 1.88;
    head.material = skinMat;
    head.parent = visualGroup;

    const shorts = BABYLON.MeshBuilder.CreateBox(`${name}_shorts`, { width: 0.58, height: 0.34, depth: 0.4 }, this.scene);
    shorts.position.y = 0.68;
    shorts.material = shortMat;
    shorts.parent = visualGroup;

    const legs = [];
    for (const x of [-0.18, 0.18]) {
      const leg = BABYLON.MeshBuilder.CreateCapsule(`${name}_leg_${x}`, { radius: 0.1, height: 0.64 }, this.scene);
      leg.position.set(x, 0.35, 0);
      leg.material = skinMat;
      leg.parent = visualGroup;

      const boot = BABYLON.MeshBuilder.CreateBox(`${name}_boot_${x}`, { width: 0.18, height: 0.12, depth: 0.34 }, this.scene);
      boot.position.set(0, -0.34, 0.08);
      boot.material = bootMat;
      boot.parent = leg;

      legs.push(leg);
    }

    const ring = BABYLON.MeshBuilder.CreateDisc(`${name}_ring`, { radius: isUser ? 0.78 : 0.55, tessellation: 24 }, this.scene);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.04;
    ring.parent = root;
    const ringMat = new BABYLON.StandardMaterial(`${name}_ringMat`, this.scene);
    ringMat.disableLighting = true;
    ringMat.emissiveColor = isUser
      ? new BABYLON.Color3(0.78, 1.0, 0.27)
      : new BABYLON.Color3(0.1, 0.14, 0.12);
    ringMat.alpha = isUser ? 0.85 : 0.25;
    ring.material = ringMat;

    this.shadowGenerator.addShadowCaster(torso);
    this.shadowGenerator.addShadowCaster(head);

    return {
      name,
      root,
      placeholder: visualGroup,
      legs,
      ring,
      ringMat,
      homePos: new BABYLON.Vector3(0, 0, 0),
      vel: new BABYLON.Vector3(0, 0, 0),
      usingGlb: false
    };
  }

  _buildSquads() {
    const homeStyle = {
      shirtColor: new BABYLON.Color3(0.96, 0.96, 0.96),
      accentColor: new BABYLON.Color3(0.86, 0.14, 0.18),
      shortsColor: new BABYLON.Color3(0.09, 0.17, 0.32),
      skinColor: new BABYLON.Color3(0.76, 0.52, 0.36),
      bootColor: new BABYLON.Color3(0.78, 1.0, 0.27)
    };

    const awayStyle = {
      shirtColor: new BABYLON.Color3(0.12, 0.32, 0.78),
      accentColor: new BABYLON.Color3(0.95, 0.82, 0.22),
      shortsColor: new BABYLON.Color3(0.08, 0.12, 0.22),
      skinColor: new BABYLON.Color3(0.62, 0.42, 0.30),
      bootColor: new BABYLON.Color3(0.95, 0.95, 0.95)
    };

    this.playerEntity = this._createCharacterMesh('user_player', { ...homeStyle, isUser: true });
    this.player = this.playerEntity.root;
    this.legs = this.playerEntity.legs;
    this.player.position.set(0, 0, 14);

    const mateCoords = [
      [-14, 22], [14, 22], [-10, 2], [12, 4]
    ];
    mateCoords.forEach(([x, z], idx) => {
      const ent = this._createCharacterMesh(`mate_${idx}`, { ...homeStyle, isUser: false });
      ent.root.position.set(x, 0, z);
      ent.homePos = new BABYLON.Vector3(x, 0, z);
      this.teammates.push(ent);
    });

    const oppCoords = [
      [-12, -8], [12, -8], [0, -18], [-16, -28], [16, -28]
    ];
    oppCoords.forEach(([x, z], idx) => {
      const ent = this._createCharacterMesh(`opp_${idx}`, { ...awayStyle, isUser: false });
      ent.root.position.set(x, 0, z);
      ent.homePos = new BABYLON.Vector3(x, 0, z);
      this.opponents.push(ent);
    });

    this.keeper = this._createCharacterMesh('keeper_away', {
      shirtColor: new BABYLON.Color3(0.92, 0.42, 0.12),
      accentColor: new BABYLON.Color3(0.15, 0.15, 0.15),
      shortsColor: new BABYLON.Color3(0.14, 0.14, 0.14),
      skinColor: new BABYLON.Color3(0.70, 0.48, 0.34),
      bootColor: new BABYLON.Color3(0.98, 0.98, 0.98),
      isUser: false
    });
    this.keeper.root.position.set(0, 0, -47.5);
    this.keeper.homePos = new BABYLON.Vector3(0, 0, -47.5);
  }

  _splitUrl(url) {
    const parsed = new URL(url);
    const idx = parsed.pathname.lastIndexOf('/');
    return {
      rootUrl: `${parsed.origin}${parsed.pathname.substring(0, idx + 1)}`,
      fileName: parsed.pathname.substring(idx + 1)
    };
  }

  _attachContainerToEntity(container, entity) {
    const clone = container.instantiateModelsToScene((n) => `${entity.name}_${n}`, true);
    const modelRoot = clone.rootNodes[0];

    // Oculta placeholder geométrico y conserva el anillo inferior
    entity.placeholder.setEnabled(false);
    entity.usingGlb = true;

    // Nodo intermedio para el balanceo, sin tocar la orientación propia del modelo
    const pivot = new BABYLON.TransformNode(`${entity.name}_pivot`, this.scene);
    pivot.parent = entity.root;
    entity.glbPivot = pivot;
    entity.lastPos = entity.root.position.clone();

    modelRoot.parent = pivot;
    modelRoot.position.set(0, 0, 0);

    // Normaliza la altura a ~1.85m
    modelRoot.computeWorldMatrix(true);
    let minY = Infinity;
    let maxY = -Infinity;
    modelRoot.getChildMeshes(false).forEach((m) => {
      const bb = m.getBoundingInfo().boundingBox;
      if (bb.minimumWorld.y < minY) minY = bb.minimumWorld.y;
      if (bb.maximumWorld.y > maxY) maxY = bb.maximumWorld.y;
    });
    const height = Math.max(0.01, maxY - minY);
    const scale = 1.85 / height;
    // Escala relativa: el nodo raíz glTF trae un eje invertido que hay que conservar
    modelRoot.scaling.scaleInPlace(scale);

    // Si el modelo trae animaciones, reproduce la primera en bucle
    if (clone.animationGroups && clone.animationGroups.length > 0) {
      clone.animationGroups[0].start(true);
    }

    modelRoot.getChildMeshes(false).forEach((m) => {
      this.shadowGenerator.addShadowCaster(m);
    });
  }

  // Los modelos no tienen esqueleto: simula la carrera con rebote, vaivén e inclinación
  _updateGlbSway(dt) {
    if (dt <= 0) return;
    for (const ent of [this.playerEntity, ...this.teammates, ...this.opponents, this.keeper]) {
      if (!ent.glbPivot) continue;
      const pos = ent.root.position;
      const speed = Math.hypot(pos.x - ent.lastPos.x, pos.z - ent.lastPos.z) / dt;
      ent.lastPos.copyFrom(pos);

      const target = Math.min(1, speed / 7);
      ent.swayAmount = BABYLON.Scalar.Lerp(ent.swayAmount || 0, target, Math.min(1, dt * 8));
      ent.swayPhase = (ent.swayPhase || 0) + dt * (6 + ent.swayAmount * 6);

      const swing = Math.sin(ent.swayPhase);
      ent.glbPivot.position.y = Math.abs(swing) * 0.07 * ent.swayAmount;
      ent.glbPivot.rotation.z = swing * 0.07 * ent.swayAmount;
      // El portero se mueve de lado, así que no se inclina hacia adelante
      ent.glbPivot.rotation.x = ent === this.keeper ? 0 : 0.12 * ent.swayAmount;
    }
  }

  async loadTeamModels() {
    this._setHint('DESCARGANDO MODELOS 3D DE LOS EQUIPOS…');

    const loadTeam = async (url, entities, label) => {
      try {
        const { rootUrl, fileName } = this._splitUrl(url);
        const container = await BABYLON.SceneLoader.LoadAssetContainerAsync(rootUrl, fileName, this.scene);
        entities.forEach((ent) => this._attachContainerToEntity(container, ent));
        return true;
      } catch (err) {
        console.warn(`No se pudo cargar modelo ${label} (archivo o red):`, err);
        return false;
      }
    };

    const [okHome, okAway] = await Promise.all([
      loadTeam(MODEL_URLS.home, [this.playerEntity, ...this.teammates], 'LOCAL'),
      loadTeam(MODEL_URLS.away, [...this.opponents, this.keeper], 'RIVAL')
    ]);

    if (okHome && okAway) {
      this._setHint('MODELOS 3D LISTOS · PASA A TUS COMPAÑEROS');
    } else if (okHome || okAway) {
      this._setHint('CARGADO UN EQUIPO 3D · EL OTRO USA PROVISIONAL');
    } else {
      this._setHint('IZQ: MOVER · DER: APUNTAR (MODELOS 3D NO DISPONIBLES)');
    }
  }

  _buildBall() {
    this.ball = BABYLON.MeshBuilder.CreateSphere('ball', { diameter: this.ballRadius * 2, segments: 24 }, this.scene);
    this.ball.position.set(0, this.ballRadius, 8);

    const ballMat = new BABYLON.StandardMaterial('ballMat', this.scene);
    ballMat.diffuseTexture = this._createBallTexture();
    ballMat.specularColor = new BABYLON.Color3(0.32, 0.32, 0.32);
    this.ball.material = ballMat;

    this.shadowGenerator.addShadowCaster(this.ball);
  }

  _buildAimIndicator() {
    this.aimArrow = BABYLON.MeshBuilder.CreateBox('aimArrow', { width: 0.26, height: 0.05, depth: 2.7 }, this.scene);
    const arrowMat = new BABYLON.StandardMaterial('arrowMat', this.scene);
    arrowMat.emissiveColor = new BABYLON.Color3(0.78, 1.0, 0.27);
    arrowMat.disableLighting = true;
    arrowMat.alpha = 0.92;
    this.aimArrow.material = arrowMat;
    this.aimArrow.isVisible = false;
  }

  _setupCamera() {
    this.camera = new BABYLON.TargetCamera('broadcast3d', new BABYLON.Vector3(0, 13, 28), this.scene);
    this.camera.fov = 0.75;
    this.camera.setTarget(new BABYLON.Vector3(0, 1, 10));
  }

  _cameraRelativeDir(jx, jy) {
    const camForward = this.camera.getForwardRay().direction;
    camForward.y = 0;
    if (camForward.lengthSquared() < 0.0001) camForward.set(0, 0, -1);
    else camForward.normalize();

    // En sistema left-handed de Babylon, Cross(Y, Forward) apunta a la derecha en pantalla
    const camRight = BABYLON.Vector3.Cross(BABYLON.Axis.Y, camForward).normalize();
    const dir = camRight.scale(jx).add(camForward.scale(jy));
    if (dir.lengthSquared() > 1) dir.normalize();
    return dir;
  }

  _selectBestPassTarget(passDir) {
    let bestMate = null;
    let bestScore = -Infinity;

    for (const mate of this.teammates) {
      const toMate = mate.root.position.subtract(this.ball.position);
      toMate.y = 0;
      const dist = toMate.length();
      if (dist < 2.0 || dist > 38) continue;

      const dot = BABYLON.Vector3.Dot(toMate.normalize(), passDir);
      if (dot > 0.35) {
        const score = dot * 20 - dist * 0.35;
        if (score > bestScore) {
          bestScore = score;
          bestMate = mate;
        }
      }
    }
    return bestMate;
  }

  kick(power, loft, isPass) {
    const now = performance.now();
    if (now - this.lastKickTime < 250) return;

    const toBall = this.ball.position.subtract(this.player.position);
    toBall.y = 0;
    if (toBall.length() > 2.6) return;

    this.lastKickTime = now;

    let dir;
    if (this.controls.aim.active) {
      dir = this._cameraRelativeDir(this.controls.aim.x, this.controls.aim.y).normalize();
    } else if (isPass && this.teammates.length > 0) {
      const targetMate = this.teammates.reduce((best, cur) =>
        cur.root.position.z < best.root.position.z ? cur : best
      );
      dir = targetMate.root.position.subtract(this.ball.position);
      dir.y = 0;
      dir.normalize();
    } else {
      dir = new BABYLON.Vector3(Math.sin(this.player.rotation.y), 0, Math.cos(this.player.rotation.y)).normalize();
    }

    this.ballVel.x = dir.x * power;
    this.ballVel.z = dir.z * power;
    this.ballVel.y = loft;

    if (isPass) {
      this.passTarget = this._selectBestPassTarget(dir);
      this.passTimer = this.passTarget ? 3.2 : 0;
    } else {
      this.passTarget = null;
      this.passTimer = 0;
    }
  }

  start() {
    this.engine.runRenderLoop(() => {
      const dt = Math.min(this.engine.getDeltaTime() / 1000, 0.033);
      this._update(dt);
      this.scene.render();
    });
  }

  _updateAI(dt) {
    if (this.aiKickCooldown > 0) this.aiKickCooldown = Math.max(0, this.aiKickCooldown - dt);
    if (this.passTimer > 0) {
      this.passTimer -= dt;
      if (this.passTimer <= 0) this.passTarget = null;
    }

    // Portero rival
    if (this.keeper) {
      const targetX = BABYLON.Scalar.Clamp(this.ball.position.x * 0.55, -3.3, 3.3);
      this.keeper.root.position.x = BABYLON.Scalar.Lerp(this.keeper.root.position.x, targetX, Math.min(1, dt * 5));
      this.keeper.root.position.z = -47.8;

      const distKeeper = BABYLON.Vector3.Distance(this.keeper.root.position, this.ball.position);
      if (distKeeper < 1.35 && this.ball.position.y < 2.2) {
        this.ballVel.set((Math.random() - 0.5) * 8, 5.5, 17.5);
        this.passTarget = null;
      }
    }

    // Compañeros con IA: buscar pase, conducir, rematar o devolver
    for (const mate of this.teammates) {
      const isReceiver = this.passTarget === mate;
      const toBall = this.ball.position.subtract(mate.root.position);
      toBall.y = 0;
      const distBall = toBall.length();

      // Ilumina el anillo si este compañero va a buscar tu pase
      mate.ringMat.emissiveColor = isReceiver
        ? new BABYLON.Color3(0.22, 0.74, 0.97)
        : new BABYLON.Color3(0.1, 0.14, 0.12);
      mate.ringMat.alpha = isReceiver ? 0.85 : 0.25;

      let targetPos;
      let moveSpeed = 4.6;

      if (isReceiver || (distBall < 10.5 && this.ball.position.z < mate.root.position.z + 6)) {
        // Corre a buscar el balón / pase
        targetPos = this.ball.position.clone();
        moveSpeed = isReceiver ? 7.8 : 6.2;
      } else {
        // Se desmarca acompañando la jugada hacia el arco rival
        targetPos = mate.homePos.clone();
        targetPos.z = BABYLON.Scalar.Clamp(this.player.position.z + (mate.homePos.z - 14) * 0.65, -42, 40);
      }

      const delta = targetPos.subtract(mate.root.position);
      delta.y = 0;
      if (delta.length() > 0.9) {
        const dir = delta.normalize();
        mate.root.position.addInPlace(dir.scale(moveSpeed * dt));
        mate.root.rotation.y = Math.atan2(dir.x, dir.z);

        if (!mate.usingGlb) {
          const p = performance.now() * 0.011;
          mate.legs[0].rotation.x = Math.sin(p) * 0.5;
          mate.legs[1].rotation.x = -Math.sin(p) * 0.5;
        }
      }

      // Cuando el compañero llega al balón: remata al arco o te la devuelve
      if (distBall < 1.35 && this.ball.position.y < 1.1 && this.aiKickCooldown <= 0 && (performance.now() - this.lastKickTime) > 350) {
        this.aiKickCooldown = 0.7;
        this.passTarget = null;

        if (mate.root.position.z < -18) {
          // Está cerca del arco rival -> Disparo directo
          const goalTarget = new BABYLON.Vector3((Math.random() - 0.5) * 4.5, 0, -50);
          const shotDir = goalTarget.subtract(this.ball.position).normalize();
          this.ballVel.set(shotDir.x * 24, 3.8, shotDir.z * 24);
          this._setHint('¡TU COMPAÑERO DISPARÓ AL ARCO!');
        } else {
          // Está lejos -> Devuelve pase hacia ti
          const backDir = this.player.position.subtract(this.ball.position);
          backDir.y = 0;
          backDir.normalize();
          this.ballVel.set(backDir.x * 15, 1.5, backDir.z * 15);
          this._setHint('¡PASE DE VUELTA DE TU COMPAÑERO!');
        }
      }
    }

    // Rivales presionan y despejan
    for (const opp of this.opponents) {
      const toBall = this.ball.position.subtract(opp.root.position);
      toBall.y = 0;
      const dist = toBall.length();
      const target = dist < 16 ? this.ball.position.clone() : opp.homePos.clone();

      const delta = target.subtract(opp.root.position);
      delta.y = 0;
      if (delta.length() > 1.0) {
        const dir = delta.normalize();
        opp.root.position.addInPlace(dir.scale((dist < 16 ? 4.9 : 3.2) * dt));
        opp.root.rotation.y = Math.atan2(dir.x, dir.z);

        if (!opp.usingGlb) {
          const p = performance.now() * 0.01;
          opp.legs[0].rotation.x = Math.sin(p) * 0.45;
          opp.legs[1].rotation.x = -Math.sin(p) * 0.45;
        }
      }

      if (dist < 1.1 && this.ball.position.y < 0.9 && this.aiKickCooldown <= 0 && (performance.now() - this.lastKickTime) > 450) {
        this.aiKickCooldown = 0.7;
        this.passTarget = null;
        const clearDir = new BABYLON.Vector3((Math.random() - 0.5) * 0.8, 0, 1).normalize();
        this.ballVel.set(clearDir.x * 12, 2.2, clearDir.z * 12);
      }
    }
  }

  _update(dt) {
    if (this.goalCooldown > 0) this.goalCooldown = Math.max(0, this.goalCooldown - dt);

    this.seconds += dt;
    if (this.seconds >= 1) {
      this.seconds -= 1;
      this.matchTime += 1;
      const m = String(Math.floor(this.matchTime / 60)).padStart(2, '0');
      const s = String(this.matchTime % 60).padStart(2, '0');
      this.clockEl.textContent = `${m}:${s}`;
    }

    // 1. Movimiento jugador principal
    const desiredDir = this._cameraRelativeDir(this.controls.move.x, this.controls.move.y);
    const maxSpeed = this.controls.sprinting ? 11.8 : 7.0;
    const desiredVel = desiredDir.scale(maxSpeed);

    this.playerVel = BABYLON.Vector3.Lerp(this.playerVel, desiredVel, Math.min(1, dt * 12));
    this.player.position.addInPlace(this.playerVel.scale(dt));

    this.player.position.x = BABYLON.Scalar.Clamp(this.player.position.x, -this.fieldHalfW + 1, this.fieldHalfW - 1);
    this.player.position.z = BABYLON.Scalar.Clamp(this.player.position.z, -this.fieldHalfL + 1, this.fieldHalfL - 1);

    const speed = Math.hypot(this.playerVel.x, this.playerVel.z);
    if (speed > 0.35) {
      this.player.rotation.y = Math.atan2(this.playerVel.x, this.playerVel.z);
      if (!this.playerEntity.usingGlb) {
        const freq = this.controls.sprinting ? 15 : 10;
        const phase = performance.now() * 0.001 * freq;
        this.legs[0].rotation.x = Math.sin(phase) * 0.55;
        this.legs[1].rotation.x = -Math.sin(phase) * 0.55;
      }
    } else if (!this.playerEntity.usingGlb) {
      this.legs[0].rotation.x *= 0.85;
      this.legs[1].rotation.x *= 0.85;
    }

    // 2. Conducción manual
    const toBall = this.ball.position.subtract(this.player.position);
    toBall.y = 0;
    const distToBall = toBall.length();
    const canDribble = (performance.now() - this.lastKickTime) > 220;

    if (canDribble && distToBall < 1.3 && this.ball.position.y < 0.95 && speed > 0.45) {
      const forward = new BABYLON.Vector3(Math.sin(this.player.rotation.y), 0, Math.cos(this.player.rotation.y));
      const dribbleTarget = this.player.position.add(forward.scale(0.95));
      const pull = dribbleTarget.subtract(this.ball.position);
      this.ballVel.x = BABYLON.Scalar.Lerp(this.ballVel.x, pull.x * 11.5 + this.playerVel.x * 0.7, Math.min(1, dt * 13));
      this.ballVel.z = BABYLON.Scalar.Lerp(this.ballVel.z, pull.z * 11.5 + this.playerVel.z * 0.7, Math.min(1, dt * 13));
    }

    // 3. IA
    this._updateAI(dt);
    this._updateGlbSway(dt);

    // 4. Física balón
    this.ball.position.addInPlace(this.ballVel.scale(dt));
    this.ball.rotation.x += this.ballVel.z * dt * 1.8;
    this.ball.rotation.z -= this.ballVel.x * dt * 1.8;

    this.ballVel.y -= 13.8 * dt;

    if (this.ball.position.y < this.ballRadius) {
      this.ball.position.y = this.ballRadius;
      if (this.ballVel.y < -0.5) {
        this.ballVel.y *= -0.52;
      } else {
        this.ballVel.y = 0;
      }
      const groundFriction = Math.pow(0.28, dt);
      this.ballVel.x *= groundFriction;
      this.ballVel.z *= groundFriction;
    } else {
      const airDrag = Math.pow(0.84, dt);
      this.ballVel.x *= airDrag;
      this.ballVel.z *= airDrag;
    }

    if (Math.abs(this.ball.position.x) > this.fieldHalfW) {
      this.ball.position.x = Math.sign(this.ball.position.x) * this.fieldHalfW;
      this.ballVel.x *= -0.65;
    }
    if (Math.abs(this.ball.position.z) > this.fieldHalfL + 1.5) {
      this.ball.position.z = Math.sign(this.ball.position.z) * (this.fieldHalfL + 1.5);
      this.ballVel.z *= -0.65;
    }

    if (this.goalCooldown <= 0 && this.ball.position.z < -49.6 && Math.abs(this.ball.position.x) < 3.6 && this.ball.position.y < 2.45) {
      this.scoreHome += 1;
      this.scoreEl.textContent = `${this.scoreHome} — ${this.scoreAway}`;
      this.resetBallToCenter();
    }

    if (this.goalCooldown <= 0 && this.ball.position.z > 49.6 && Math.abs(this.ball.position.x) < 3.6 && this.ball.position.y < 2.45) {
      this.scoreAway += 1;
      this.scoreEl.textContent = `${this.scoreHome} — ${this.scoreAway}`;
      this.resetBallToCenter();
    }

    // 5. Flecha de apuntado
    if (this.controls.aim.active && distToBall < 4.8) {
      const aimDir = this._cameraRelativeDir(this.controls.aim.x, this.controls.aim.y).normalize();
      const aimAngle = Math.atan2(aimDir.x, aimDir.z);
      this.aimArrow.isVisible = true;
      this.aimArrow.rotation.y = aimAngle;
      this.aimArrow.position.set(
        this.ball.position.x + aimDir.x * 1.5,
        0.07,
        this.ball.position.z + aimDir.z * 1.5
      );
    } else {
      this.aimArrow.isVisible = false;
    }

    // 6. Cámara broadcast3d
    const focusX = BABYLON.Scalar.Lerp(this.player.position.x, this.ball.position.x, 0.35);
    const focusZ = BABYLON.Scalar.Lerp(this.player.position.z, this.ball.position.z, 0.35);
    const targetCamPos = new BABYLON.Vector3(focusX * 0.85, 12.2, focusZ + 18.5);
    this.camera.position = BABYLON.Vector3.Lerp(this.camera.position, targetCamPos, Math.min(1, dt * 4.5));
    this.camera.setTarget(new BABYLON.Vector3(focusX, 1.1, focusZ - 2.5));
  }
}
