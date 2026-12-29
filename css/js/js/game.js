export class FootballGame {
  constructor(canvas, controls) {
    this.canvas = canvas;
    this.controls = controls;

    this.engine = new BABYLON.Engine(canvas, true, {
      preserveDrawingBuffer: false,
      stencil: false,
      powerPreference: 'high-performance'
    });

    this.scene = new BABYLON.Scene(this.engine);
    this.scene.clearColor = new BABYLON.Color4(0.56, 0.72, 0.76, 1.0);
    this.scene.fogMode = BABYLON.Scene.FOGMODE_LINEAR;
    this.scene.fogColor = new BABYLON.Color3(0.56, 0.72, 0.76);
    this.scene.fogStart = 55;
    this.scene.fogEnd = 135;

    // Estado del juego
    this.score = 0;
    this.seconds = 0;
    this.matchTime = 0;
    this.lastKickTime = 0;

    // Vectores de física
    this.playerVel = new BABYLON.Vector3(0, 0, 0);
    this.ballVel = new BABYLON.Vector3(0, 0, 0);
    this.ballRadius = 0.28;
    this.fieldHalfW = 34;
    this.fieldHalfL = 50;

    // Referencias HUD
    this.scoreEl = document.getElementById('score');
    this.clockEl = document.getElementById('clock');

    this._setupLighting();
    this._buildStadium();
    this._buildPlayer();
    this._buildBall();
    this._buildAimIndicator();
    this._setupCamera();

    // Conectar acciones de botones
    this.controls.onPass = () => this.kick(14, 2.2);
    this.controls.onShoot = () => this.kick(25, 6.0);

    window.addEventListener('resize', () => this.engine.resize());
  }

  _setupLighting() {
    const hemi = new BABYLON.HemisphericLight('hemi', new BABYLON.Vector3(0, 1, 0), this.scene);
    hemi.intensity = 0.9;
    hemi.diffuse = new BABYLON.Color3(0.9, 0.96, 1.0);
    hemi.groundColor = new BABYLON.Color3(0.2, 0.34, 0.24);

    const sun = new BABYLON.DirectionalLight('sun', new BABYLON.Vector3(0.5, -1, -0.4), this.scene);
    sun.position = new BABYLON.Vector3(-25, 42, 20);
    sun.intensity = 1.6;
    sun.diffuse = new BABYLON.Color3(1.0, 0.96, 0.88);

    this.shadowGenerator = new BABYLON.ShadowGenerator(1024, sun);
    this.shadowGenerator.useBlurExponentialShadowMap = true;
    this.shadowGenerator.blurKernel = 16;
  }

  _buildStadium() {
    // Césped base
    const ground = BABYLON.MeshBuilder.CreateGround('field', { width: 72, height: 108 }, this.scene);
    const grassMat = new BABYLON.StandardMaterial('grassMat', this.scene);
    grassMat.diffuseColor = new BABYLON.Color3(0.15, 0.45, 0.24);
    grassMat.specularColor = new BABYLON.Color3(0.05, 0.08, 0.05);
    ground.material = grassMat;
    ground.receiveShadows = true;

    // Franjas de corte de césped
    for (let i = 0; i < 10; i++) {
      const stripe = BABYLON.MeshBuilder.CreateGround(`stripe_${i}`, { width: 6.8, height: 100 }, this.scene);
      stripe.position.set(-30.6 + i * 6.8, 0.01, 0);
      const sMat = new BABYLON.StandardMaterial(`sMat_${i}`, this.scene);
      sMat.diffuseColor = i % 2 === 0
        ? new BABYLON.Color3(0.14, 0.42, 0.22)
        : new BABYLON.Color3(0.17, 0.48, 0.25);
      sMat.specularColor = BABYLON.Color3.Black();
      stripe.material = sMat;
      stripe.receiveShadows = true;
    }

    // Líneas blancas reglamentarias
    const lineMat = new BABYLON.StandardMaterial('lineMat', this.scene);
    lineMat.emissiveColor = new BABYLON.Color3(0.92, 0.95, 0.9);
    lineMat.disableLighting = true;

    const addLine = (points) => {
      const line = BABYLON.MeshBuilder.CreateLines('line', { points }, this.scene);
      line.color = new BABYLON.Color3(0.92, 0.95, 0.9);
    };

    const y = 0.04;
    // Contorno y mediocampo
    addLine([
      new BABYLON.Vector3(-34, y, -50), new BABYLON.Vector3(34, y, -50),
      new BABYLON.Vector3(34, y, 50), new BABYLON.Vector3(-34, y, 50),
      new BABYLON.Vector3(-34, y, -50)
    ]);
    addLine([new BABYLON.Vector3(-34, y, 0), new BABYLON.Vector3(34, y, 0)]);

    // Círculo central
    const circlePts = [];
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      circlePts.push(new BABYLON.Vector3(9.15 * Math.cos(a), y, 9.15 * Math.sin(a)));
    }
    addLine(circlePts);

    // Áreas grandes
    for (const zSign of [-1, 1]) {
      addLine([
        new BABYLON.Vector3(-20, y, zSign * 34),
        new BABYLON.Vector3(20, y, zSign * 34),
        new BABYLON.Vector3(20, y, zSign * 50),
        new BABYLON.Vector3(-20, y, zSign * 50),
        new BABYLON.Vector3(-20, y, zSign * 34)
      ]);
    }

    // Arcos
    const postMat = new BABYLON.StandardMaterial('postMat', this.scene);
    postMat.diffuseColor = new BABYLON.Color3(0.95, 0.96, 0.95);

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

    // Gradas perimetrales básicas
    const standMat = new BABYLON.StandardMaterial('standMat', this.scene);
    standMat.diffuseColor = new BABYLON.Color3(0.14, 0.22, 0.2);

    for (const side of [-1, 1]) {
      const stand = BABYLON.MeshBuilder.CreateBox('stand', { width: 10, height: 10, depth: 112 }, this.scene);
      stand.position.set(side * 42, 5, 0);
      stand.material = standMat;
    }
    for (const end of [-1, 1]) {
      const stand = BABYLON.MeshBuilder.CreateBox('endStand', { width: 84, height: 10, depth: 10 }, this.scene);
      stand.position.set(0, 5, end * 58);
      stand.material = standMat;
    }
  }

  _buildPlayer() {
    this.player = new BABYLON.TransformNode('playerRoot', this.scene);
    this.player.position.set(0, 0, 12);

    const kitMat = new BABYLON.StandardMaterial('kitMat', this.scene);
    kitMat.diffuseColor = new BABYLON.Color3(0.95, 0.95, 0.95);
    const shortMat = new BABYLON.StandardMaterial('shortMat', this.scene);
    shortMat.diffuseColor = new BABYLON.Color3(0.08, 0.14, 0.24);
    const skinMat = new BABYLON.StandardMaterial('skinMat', this.scene);
    skinMat.diffuseColor = new BABYLON.Color3(0.75, 0.5, 0.35);

    const torso = BABYLON.MeshBuilder.CreateCapsule('torso', { radius: 0.32, height: 1.0 }, this.scene);
    torso.position.y = 1.15;
    torso.material = kitMat;
    torso.parent = this.player;

    const head = BABYLON.MeshBuilder.CreateSphere('head', { diameter: 0.42 }, this.scene);
    head.position.y = 1.88;
    head.material = skinMat;
    head.parent = this.player;

    const shorts = BABYLON.MeshBuilder.CreateBox('shorts', { width: 0.56, height: 0.34, depth: 0.38 }, this.scene);
    shorts.position.y = 0.68;
    shorts.material = shortMat;
    shorts.parent = this.player;

    this.legs = [];
    for (const x of [-0.18, 0.18]) {
      const leg = BABYLON.MeshBuilder.CreateCapsule('leg', { radius: 0.1, height: 0.65 }, this.scene);
      leg.position.set(x, 0.35, 0);
      leg.material = skinMat;
      leg.parent = this.player;
      this.legs.push(leg);
    }

    this.shadowGenerator.addShadowCaster(torso);
    this.shadowGenerator.addShadowCaster(head);
  }

  _buildBall() {
    this.ball = BABYLON.MeshBuilder.CreateSphere('ball', { diameter: this.ballRadius * 2 }, this.scene);
    this.ball.position.set(0, this.ballRadius, 6);

    const ballMat = new BABYLON.StandardMaterial('ballMat', this.scene);
    ballMat.diffuseColor = new BABYLON.Color3(0.98, 0.98, 0.96);
    ballMat.specularColor = new BABYLON.Color3(0.25, 0.25, 0.25);
    this.ball.material = ballMat;

    this.shadowGenerator.addShadowCaster(this.ball);
  }

  _buildAimIndicator() {
    // Flecha en el césped que muestra la dirección manual del joystick derecho
    this.aimArrow = BABYLON.MeshBuilder.CreateBox('aimArrow', { width: 0.18, height: 0.04, depth: 2.2 }, this.scene);
    const arrowMat = new BABYLON.StandardMaterial('arrowMat', this.scene);
    arrowMat.emissiveColor = new BABYLON.Color3(0.22, 0.74, 0.97);
    arrowMat.disableLighting = true;
    arrowMat.alpha = 0.85;
    this.aimArrow.material = arrowMat;
    this.aimArrow.isVisible = false;
  }

  _setupCamera() {
    // Cámara Broadcast3D elevada y detrás de la acción mirando hacia el arco rival (-Z)
    this.camera = new BABYLON.TargetCamera('broadcast3d', new BABYLON.Vector3(0, 12, 26), this.scene);
    this.camera.fov = 0.78;
    this.camera.setTarget(this.player.position);
  }

  kick(power, loft) {
    const now = performance.now();
    if (now - this.lastKickTime < 280) return;

    const toBall = this.ball.position.subtract(this.player.position);
    toBall.y = 0;
    const dist = toBall.length();

    // Solo patea si está cerca del balón (evita patear desde lejos)
    if (dist > 2.3) return;

    this.lastKickTime = now;

    // Prioriza el joystick derecho si el usuario está apuntando
    let dir;
    if (this.controls.aim.active) {
      dir = new BABYLON.Vector3(this.controls.aim.x, 0, this.controls.aim.y).normalize();
    } else {
      // Si no mueve el joystick derecho, dispara hacia donde mira el jugador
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
    // Cronómetro
    this.seconds += dt;
    if (this.seconds >= 1) {
      this.seconds -= 1;
      this.matchTime += 1;
      const m = String(Math.floor(this.matchTime / 60)).padStart(2, '0');
      const s = String(this.matchTime % 60).padStart(2, '0');
      this.clockEl.textContent = `${m}:${s}`;
    }

    // 1. Movimiento del jugador (relativo a cámara broadcast3d: +Y joystick = -Z en mundo / hacia el arco rival)
    const inputX = this.controls.move.x;
    const inputZ = this.controls.move.y;
    const desired = new BABYLON.Vector3(inputX, 0, inputZ);

    const maxSpeed = this.controls.sprinting ? 11.2 : 6.8;
    if (desired.length() > 0.01) {
      desired.scaleInPlace(maxSpeed);
    }

    this.playerVel = BABYLON.Vector3.Lerp(this.playerVel, desired, Math.min(1, dt * 11));
    this.player.position.addInPlace(this.playerVel.scale(dt));

    // Límites de la cancha
    this.player.position.x = BABYLON.Scalar.Clamp(this.player.position.x, -this.fieldHalfW + 1, this.fieldHalfW - 1);
    this.player.position.z = BABYLON.Scalar.Clamp(this.player.position.z, -this.fieldHalfL + 1, this.fieldHalfL - 1);

    // Orientación y animación básica de piernas
    const speed = Math.hypot(this.playerVel.x, this.playerVel.z);
    if (speed > 0.35) {
      const targetAngle = Math.atan2(this.playerVel.x, this.playerVel.z);
      this.player.rotation.y = targetAngle;

      const freq = this.controls.sprinting ? 15 : 10;
      const phase = performance.now() * 0.001 * freq;
      this.legs[0].rotation.x = Math.sin(phase) * 0.55;
      this.legs[1].rotation.x = -Math.sin(phase) * 0.55;
    } else {
      this.legs[0].rotation.x *= 0.85;
      this.legs[1].rotation.x *= 0.85;
    }

    // 2. Conducción manual (dribbling físico al acercarse al balón)
    const toBall = this.ball.position.subtract(this.player.position);
    toBall.y = 0;
    const distToBall = toBall.length();
    if (distToBall < 1.15 && this.ball.position.y < 1.0 && speed > 0.5) {
      const pushDir = toBall.normalize();
      const pushForce = Math.max(speed * 1.12, 4.2);
      this.ballVel.x = BABYLON.Scalar.Lerp(this.ballVel.x, pushDir.x * pushForce, Math.min(1, dt * 10));
      this.ballVel.z = BABYLON.Scalar.Lerp(this.ballVel.z, pushDir.z * pushForce, Math.min(1, dt * 10));
    }

    // 3. Física del balón (gravedad, rebotes y fricción)
    this.ball.position.addInPlace(this.ballVel.scale(dt));
    this.ballVel.y -= 13.5 * dt; // Gravedad

    if (this.ball.position.y < this.ballRadius) {
      this.ball.position.y = this.ballRadius;
      if (this.ballVel.y < -0.5) {
        this.ballVel.y *= -0.52; // Rebote
      } else {
        this.ballVel.y = 0;
      }
      // Fricción de césped
      const groundFriction = Math.pow(0.28, dt);
      this.ballVel.x *= groundFriction;
      this.ballVel.z *= groundFriction;
    } else {
      // Resistencia del aire
      const airDrag = Math.pow(0.82, dt);
      this.ballVel.x *= airDrag;
      this.ballVel.z *= airDrag;
    }

    // Rebote en bordes laterales y fondo
    if (Math.abs(this.ball.position.x) > this.fieldHalfW) {
      this.ball.position.x = Math.sign(this.ball.position.x) * this.fieldHalfW;
      this.ballVel.x *= -0.65;
    }
    if (Math.abs(this.ball.position.z) > this.fieldHalfL + 1.5) {
      this.ball.position.z = Math.sign(this.ball.position.z) * (this.fieldHalfL + 1.5);
      this.ballVel.z *= -0.65;
    }

    // Detección simple de gol
    if (Math.abs(this.ball.position.z) > 49.6 && Math.abs(this.ball.position.x) < 3.6 && this.ball.position.y < 2.45) {
      this.score += 1;
      this.scoreEl.textContent = `${this.score} — 0`;
      this.ball.position.set(0, this.ballRadius, 0);
      this.ballVel.set(0, 0, 0);
    }

    // 4. Indicador visual de apuntado (Joystick derecho)
    if (this.controls.aim.active && distToBall < 4.5) {
      this.aimArrow.isVisible = true;
      const aimAngle = Math.atan2(this.controls.aim.x, this.controls.aim.y);
      this.aimArrow.rotation.y = aimAngle;
      this.aimArrow.position.set(
        this.ball.position.x + Math.sin(aimAngle) * 1.3,
        0.06,
        this.ball.position.z + Math.cos(aimAngle) * 1.3
      );
    } else {
      this.aimArrow.isVisible = false;
    }

    // 5. Cámara Broadcast3D con seguimiento suave entre jugador y balón
    const focusX = BABYLON.Scalar.Lerp(this.player.position.x, this.ball.position.x, 0.35);
    const focusZ = BABYLON.Scalar.Lerp(this.player.position.z, this.ball.position.z, 0.35);
    const targetCamPos = new BABYLON.Vector3(focusX * 0.85, 11.5, focusZ + 17.5);
    this.camera.position = BABYLON.Vector3.Lerp(this.camera.position, targetCamPos, Math.min(1, dt * 4.5));
    this.camera.setTarget(new BABYLON.Vector3(focusX, 1.0, focusZ - 2.0));
  }
}
