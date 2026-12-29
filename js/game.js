export class FootballGame {
  constructor(canvas, controls) {
    this.canvas = canvas;
    this.controls = controls;

    this.engine = new BABYLON.Engine(canvas, true, {
      preserveDrawingBuffer: false,
      stencil: false,
      powerPreference: 'high-performance'
    });

    // Escala segura para mantener FPS altos en pantallas Retina / iPhone
    const dpr = window.devicePixelRatio || 1;
    if (dpr > 2) {
      this.engine.setHardwareScalingLevel(2 / dpr);
    }

    this.scene = new BABYLON.Scene(this.engine);
    this.scene.clearColor = new BABYLON.Color4(0.32, 0.52, 0.64, 1.0);
    this.scene.fogMode = BABYLON.Scene.FOGMODE_LINEAR;
    this.scene.fogColor = new BABYLON.Color3(0.32, 0.52, 0.64);
    this.scene.fogStart = 70;
    this.scene.fogEnd = 165;

    this.score = 0;
    this.seconds = 0;
    this.matchTime = 0;
    this.lastKickTime = 0;
    this.goalCooldown = 0;

    this.playerVel = new BABYLON.Vector3(0, 0, 0);
    this.ballVel = new BABYLON.Vector3(0, 0, 0);
    this.ballRadius = 0.28;
    this.fieldHalfW = 34;
    this.fieldHalfL = 50;

    this.scoreEl = document.getElementById('score');
    this.clockEl = document.getElementById('clock');

    this._setupLighting();
    this._buildStadium();
    this._buildPlayer();
    this._buildBall();
    this._buildAimIndicator();
    this._setupCamera();

    this.controls.onPass = () => this.kick(14.5, 2.0);
    this.controls.onShoot = () => this.kick(27.5, 6.2);
    this.controls.onResetBall = () => this.resetBallToCenter();

    window.addEventListener('resize', () => this.engine.resize());
  }

  // Convierte entrada 2D de joystick (x: izq/der, y: atrás/adelante) a coordenadas del campo
  // En broadcast3d la cámara mira hacia -Z, por lo que "adelante" es -Z y "derecha" es +X
  _stickToWorld(x, y) {
    const v = new BABYLON.Vector3(x, 0, -y);
    if (v.lengthSquared() > 1) v.normalize();
    return v;
  }

  resetBallToCenter() {
    this.ball.position.set(0, this.ballRadius, 0);
    this.ballVel.set(0, 0, 0);
    this.goalCooldown = 1.0;
  }

  _setupLighting() {
    const hemi = new BABYLON.HemisphericLight('hemi', new BABYLON.Vector3(0, 1, 0), this.scene);
    hemi.intensity = 0.92;
    hemi.diffuse = new BABYLON.Color3(0.93, 0.97, 1.0);
    hemi.groundColor = new BABYLON.Color3(0.15, 0.30, 0.20);

    const sun = new BABYLON.DirectionalLight('sun', new BABYLON.Vector3(0.45, -1, -0.35), this.scene);
    sun.position = new BABYLON.Vector3(-28, 48, 22);
    sun.intensity = 1.85;
    sun.diffuse = new BABYLON.Color3(1.0, 0.95, 0.86);

    this.shadowGenerator = new BABYLON.ShadowGenerator(1024, sun);
    this.shadowGenerator.useBlurExponentialShadowMap = true;
    this.shadowGenerator.blurKernel = 12;
  }

  _createGrassTexture() {
    const tex = new BABYLON.DynamicTexture('grassTex', { width: 512, height: 512 }, this.scene, true);
    const ctx = tex.getContext();

    const stripes = 8;
    const stripeW = 512 / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#1d6834' : '#25793e';
      ctx.fillRect(i * stripeW, 0, stripeW, 512);
    }

    for (let i = 0; i < 3600; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.055)';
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
    ctx.fillStyle = '#f6f7f2';
    ctx.fillRect(0, 0, 256, 256);

    ctx.fillStyle = '#15191d';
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
    pentagon(40, 60, 22);
    pentagon(216, 60, 22);
    pentagon(40, 196, 22);
    pentagon(216, 196, 22);
    tex.update();
    return tex;
  }

  _buildStadium() {
    const ground = BABYLON.MeshBuilder.CreateGround('field', { width: 76, height: 112 }, this.scene);
    const grassMat = new BABYLON.StandardMaterial('grassMat', this.scene);
    grassMat.diffuseTexture = this._createGrassTexture();
    grassMat.specularColor = new BABYLON.Color3(0.06, 0.1, 0.06);
    ground.material = grassMat;
    ground.receiveShadows = true;

    const addLine = (points) => {
      const line = BABYLON.MeshBuilder.CreateLines('line', { points }, this.scene);
      line.color = new BABYLON.Color3(0.94, 0.97, 0.93);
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
    boardMat.diffuseColor = new BABYLON.Color3(0.07, 0.15, 0.25);
    boardMat.emissiveColor = new BABYLON.Color3(0.03, 0.09, 0.14);

    for (const side of [-1, 1]) {
      const board = BABYLON.MeshBuilder.CreateBox('boardSide', { width: 0.4, height: 1.1, depth: 102 }, this.scene);
      board.position.set(side * 35.5, 0.55, 0);
      board.material = boardMat;
    }

    const postMat = new BABYLON.StandardMaterial('postMat', this.scene);
    postMat.diffuseColor = new BABYLON.Color3(0.96, 0.97, 0.96);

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
      netMat.alpha = 0.24;
      net.material = netMat;
    };

    buildGoal(-50.2, -1);
    buildGoal(50.2, 1);

    const tierColors = [
      new BABYLON.Color3(0.12, 0.20, 0.23),
      new BABYLON.Color3(0.17, 0.26, 0.30),
      new BABYLON.Color3(0.10, 0.17, 0.20)
    ];

    for (let t = 0; t < 3; t++) {
      const tMat = new BABYLON.StandardMaterial(`tierMat_${t}`, this.scene);
      tMat.diffuseColor = tierColors[t];

      for (const side of [-1, 1]) {
        const stand = BABYLON.MeshBuilder.CreateBox(`stand_${side}_${t}`, { width: 5.5, height: 3.2, depth: 112 }, this.scene);
        stand.position.set(side * (40 + t * 4.5), 1.6 + t * 2.6, 0);
        stand.material = tMat;
      }
      for (const end of [-1, 1]) {
        const stand = BABYLON.MeshBuilder.CreateBox(`endStand_${end}_${t}`, { width: 92, height: 3.2, depth: 5.5 }, this.scene);
        stand.position.set(0, 1.6 + t * 2.6, end * (57 + t * 4.5));
        stand.material = tMat;
      }
    }

    const poleMat = new BABYLON.StandardMaterial('poleMat', this.scene);
    poleMat.diffuseColor = new BABYLON.Color3(0.32, 0.38, 0.40);
    const lampMat = new BABYLON.StandardMaterial('lampMat', this.scene);
    lampMat.emissiveColor = new BABYLON.Color3(0.92, 0.97, 1.0);

    for (const x of [-45, 45]) {
      for (const z of [-46, 46]) {
        const pole = BABYLON.MeshBuilder.CreateCylinder('pole', { diameter: 0.7, height: 26 }, this.scene);
        pole.position.set(x, 13, z);
        pole.material = poleMat;

        const panel = BABYLON.MeshBuilder.CreateBox('lampPanel', { width: 5.5, height: 2.2, depth: 1.0 }, this.scene);
        panel.position.set(x, 26, z);
        panel.lookAt(new BABYLON.Vector3(0, 0, 0));
        panel.material = lampMat;
      }
    }
  }

  _buildPlayer() {
    this.player = new BABYLON.TransformNode('playerRoot', this.scene);
    this.player.position.set(0, 0, 12);

    const kitMat = new BABYLON.StandardMaterial('kitMat', this.scene);
    kitMat.diffuseColor = new BABYLON.Color3(0.96, 0.96, 0.96);
    const stripeMat = new BABYLON.StandardMaterial('stripeMat', this.scene);
    stripeMat.diffuseColor = new BABYLON.Color3(0.85, 0.14, 0.18);
    const shortMat = new BABYLON.StandardMaterial('shortMat', this.scene);
    shortMat.diffuseColor = new BABYLON.Color3(0.09, 0.17, 0.32);
    const skinMat = new BABYLON.StandardMaterial('skinMat', this.scene);
    skinMat.diffuseColor = new BABYLON.Color3(0.76, 0.52, 0.36);
    const bootMat = new BABYLON.StandardMaterial('bootMat', this.scene);
    bootMat.diffuseColor = new BABYLON.Color3(0.78, 1.0, 0.27);

    const torso = BABYLON.MeshBuilder.CreateCapsule('torso', { radius: 0.32, height: 1.0 }, this.scene);
    torso.position.y = 1.15;
    torso.material = kitMat;
    torso.parent = this.player;

    const stripe = BABYLON.MeshBuilder.CreateBox('stripe', { width: 0.12, height: 0.95, depth: 0.66 }, this.scene);
    stripe.position.set(0, 1.15, 0);
    stripe.material = stripeMat;
    stripe.parent = this.player;

    const head = BABYLON.MeshBuilder.CreateSphere('head', { diameter: 0.42 }, this.scene);
    head.position.y = 1.88;
    head.material = skinMat;
    head.parent = this.player;

    const shorts = BABYLON.MeshBuilder.CreateBox('shorts', { width: 0.58, height: 0.34, depth: 0.4 }, this.scene);
    shorts.position.y = 0.68;
    shorts.material = shortMat;
    shorts.parent = this.player;

    this.legs = [];
    for (const x of [-0.18, 0.18]) {
      const leg = BABYLON.MeshBuilder.CreateCapsule('leg', { radius: 0.1, height: 0.65 }, this.scene);
      leg.position.set(x, 0.35, 0);
      leg.material = skinMat;
      leg.parent = this.player;

      const boot = BABYLON.MeshBuilder.CreateBox('boot', { width: 0.18, height: 0.12, depth: 0.34 }, this.scene);
      boot.position.set(0, -0.34, 0.08);
      boot.material = bootMat;
      boot.parent = leg;

      this.legs.push(leg);
    }

    this.shadowGenerator.addShadowCaster(torso);
    this.shadowGenerator.addShadowCaster(head);
  }

  _buildBall() {
    this.ball = BABYLON.MeshBuilder.CreateSphere('ball', { diameter: this.ballRadius * 2, segments: 24 }, this.scene);
    this.ball.position.set(0, this.ballRadius, 6);

    const ballMat = new BABYLON.StandardMaterial('ballMat', this.scene);
    ballMat.diffuseTexture = this._createBallTexture();
    ballMat.specularColor = new BABYLON.Color3(0.32, 0.32, 0.32);
    this.ball.material = ballMat;

    this.shadowGenerator.addShadowCaster(this.ball);
  }

  _buildAimIndicator() {
    this.aimArrow = BABYLON.MeshBuilder.CreateBox('aimArrow', { width: 0.24, height: 0.05, depth: 2.5 }, this.scene);
    const arrowMat = new BABYLON.StandardMaterial('arrowMat', this.scene);
    arrowMat.emissiveColor = new BABYLON.Color3(0.78, 1.0, 0.27);
    arrowMat.disableLighting = true;
    arrowMat.alpha = 0.9;
    this.aimArrow.material = arrowMat;
    this.aimArrow.isVisible = false;
  }

  _setupCamera() {
    this.camera = new BABYLON.TargetCamera('broadcast3d', new BABYLON.Vector3(0, 12, 26), this.scene);
    this.camera.fov = 0.76;
    this.camera.setTarget(this.player.position);
  }

  kick(power, loft) {
    const now = performance.now();
    if (now - this.lastKickTime < 260) return;

    const toBall = this.ball.position.subtract(this.player.position);
    toBall.y = 0;
    if (toBall.length() > 2.4) return;

    this.lastKickTime = now;

    let dir;
    if (this.controls.aim.active) {
      dir = this._stickToWorld(this.controls.aim.x, this.controls.aim.y).normalize();
    } else {
      dir = new BABYLON.Vector3(Math.sin(this.player.rotation.y), 0, Math.cos(this.player.rotation.y)).normalize();
    }

    this.ballVel.x = dir.x * power;
    this.ballVel.z = dir.z * power;
    this.ballVel.y = loft;
  }

  start() {
    this.engine.runRenderLoop(() => {
      const dt = Math.min(this.engine.getDeltaTime() / 1000, 0.033);
      this._update(dt);
      this.scene.render();
    });
  }

  _update(dt) {
    if (this.goalCooldown > 0) this.goalCooldown = Math.max(0, this.goalCooldown - dt);

    // Cronómetro
    this.seconds += dt;
    if (this.seconds >= 1) {
      this.seconds -= 1;
      this.matchTime += 1;
      const m = String(Math.floor(this.matchTime / 60)).padStart(2, '0');
      const s = String(this.matchTime % 60).padStart(2, '0');
      this.clockEl.textContent = `${m}:${s}`;
    }

    // 1. Movimiento directo y consistente en mundo
    const desiredDir = this._stickToWorld(this.controls.move.x, this.controls.move.y);
    const maxSpeed = this.controls.sprinting ? 11.4 : 6.8;
    const desiredVel = desiredDir.scale(maxSpeed);

    this.playerVel = BABYLON.Vector3.Lerp(this.playerVel, desiredVel, Math.min(1, dt * 11));
    this.player.position.addInPlace(this.playerVel.scale(dt));

    this.player.position.x = BABYLON.Scalar.Clamp(this.player.position.x, -this.fieldHalfW + 1, this.fieldHalfW - 1);
    this.player.position.z = BABYLON.Scalar.Clamp(this.player.position.z, -this.fieldHalfL + 1, this.fieldHalfL - 1);

    const speed = Math.hypot(this.playerVel.x, this.playerVel.z);
    if (speed > 0.35) {
      this.player.rotation.y = Math.atan2(this.playerVel.x, this.playerVel.z);
      const freq = this.controls.sprinting ? 15 : 10;
      const phase = performance.now() * 0.001 * freq;
      this.legs[0].rotation.x = Math.sin(phase) * 0.55;
      this.legs[1].rotation.x = -Math.sin(phase) * 0.55;
    } else {
      this.legs[0].rotation.x *= 0.85;
      this.legs[1].rotation.x *= 0.85;
    }

    // 2. Conducción manual suave (dribbling)
    const toBall = this.ball.position.subtract(this.player.position);
    toBall.y = 0;
    const distToBall = toBall.length();
    const canDribble = (performance.now() - this.lastKickTime) > 220;

    if (canDribble && distToBall < 1.25 && this.ball.position.y < 0.9 && speed > 0.45) {
      const forward = new BABYLON.Vector3(Math.sin(this.player.rotation.y), 0, Math.cos(this.player.rotation.y));
      const dribbleTarget = this.player.position.add(forward.scale(0.95));
      const pull = dribbleTarget.subtract(this.ball.position);
      this.ballVel.x = BABYLON.Scalar.Lerp(this.ballVel.x, pull.x * 11 + this.playerVel.x * 0.65, Math.min(1, dt * 12));
      this.ballVel.z = BABYLON.Scalar.Lerp(this.ballVel.z, pull.z * 11 + this.playerVel.z * 0.65, Math.min(1, dt * 12));
    }

    // 3. Física y rotación del balón
    this.ball.position.addInPlace(this.ballVel.scale(dt));
    this.ball.rotation.x += this.ballVel.z * dt * 1.8;
    this.ball.rotation.z -= this.ballVel.x * dt * 1.8;

    this.ballVel.y -= 13.5 * dt;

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

    // Gol
    if (this.goalCooldown <= 0 && Math.abs(this.ball.position.z) > 49.6 && Math.abs(this.ball.position.x) < 3.6 && this.ball.position.y < 2.45) {
      this.score += 1;
      this.scoreEl.textContent = `${this.score} — 0`;
      this.resetBallToCenter();
    }

    // 4. Indicador de apuntado alineado al mismo vector mundo
    if (this.controls.aim.active && distToBall < 4.5) {
      const aimDir = this._stickToWorld(this.controls.aim.x, this.controls.aim.y).normalize();
      const aimAngle = Math.atan2(aimDir.x, aimDir.z);
      this.aimArrow.isVisible = true;
      this.aimArrow.rotation.y = aimAngle;
      this.aimArrow.position.set(
        this.ball.position.x + aimDir.x * 1.45,
        0.07,
        this.ball.position.z + aimDir.z * 1.45
      );
    } else {
      this.aimArrow.isVisible = false;
    }

    // 5. Cámara Broadcast3D
    const focusX = BABYLON.Scalar.Lerp(this.player.position.x, this.ball.position.x, 0.35);
    const focusZ = BABYLON.Scalar.Lerp(this.player.position.z, this.ball.position.z, 0.35);
    const targetCamPos = new BABYLON.Vector3(focusX * 0.85, 11.5, focusZ + 17.5);
    this.camera.position = BABYLON.Vector3.Lerp(this.camera.position, targetCamPos, Math.min(1, dt * 4.5));
    this.camera.setTarget(new BABYLON.Vector3(focusX, 1.0, focusZ - 2.0));
  }
}
