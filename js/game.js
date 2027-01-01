import { MatchAI, DIFFICULTIES } from './ai.js';
import { Stadium } from './stadium.js';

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
    this.scene.clearColor = new BABYLON.Color4(0.70, 0.82, 0.88, 1.0);
    this.scene.fogMode = BABYLON.Scene.FOGMODE_LINEAR;
    this.scene.fogColor = new BABYLON.Color3(0.70, 0.82, 0.88);
    this.scene.fogStart = 90;
    this.scene.fogEnd = 420;

    this.scoreHome = 0;
    this.scoreAway = 0;
    this.seconds = 0;
    this.matchTime = 0;
    this.simTime = 0;
    this.lastKickTime = -1;
    this.goalCooldown = 0;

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
    this.homeKeeper = null;

    this._setupLighting();
    this.stadium = new Stadium(this.scene);
    this._buildSquads();
    this._buildBall();
    this._buildAimIndicator();
    this._setupCamera();
    this._setupAI();

    this.controls.onPass = () => this.kick(17.5, 1.8, true);
    this.controls.onShoot = () => this.kick(29.5, 6.2, false);
    this.controls.onResetBall = () => this.resetBallToCenter();

    window.addEventListener('resize', () => this.engine.resize());
  }

  resetBallToCenter() {
    this.ball.position.set(0, this.ballRadius, 0);
    this.ai.release();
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
    this.player.position.set(0, 0, 14);

    for (let idx = 0; idx < 4; idx++) {
      this.teammates.push(this._createCharacterMesh(`mate_${idx}`, { ...homeStyle, isUser: false }));
    }
    for (let idx = 0; idx < 5; idx++) {
      this.opponents.push(this._createCharacterMesh(`opp_${idx}`, { ...awayStyle, isUser: false }));
    }

    this.keeper = this._createCharacterMesh('keeper_away', {
      shirtColor: new BABYLON.Color3(0.92, 0.42, 0.12),
      accentColor: new BABYLON.Color3(0.15, 0.15, 0.15),
      shortsColor: new BABYLON.Color3(0.14, 0.14, 0.14),
      skinColor: new BABYLON.Color3(0.70, 0.48, 0.34),
      bootColor: new BABYLON.Color3(0.98, 0.98, 0.98),
      isUser: false
    });
    this.homeKeeper = this._createCharacterMesh('keeper_home', {
      ...homeStyle,
      shirtColor: new BABYLON.Color3(0.20, 0.70, 0.42),
      isUser: false
    });
    this.keeper.isKeeper = true;
    this.homeKeeper.isKeeper = true;
    this.everyone = [this.playerEntity, ...this.teammates, this.homeKeeper, ...this.opponents, this.keeper];
  }

  _setupAI() {
    const [m0, m1, m2, m3] = this.teammates;
    const [o0, o1, o2, o3, o4] = this.opponents;
    // x = banda, u = avance (-50 arco propio, +50 arco rival)
    this.ai = new MatchAI({
      ball: this.ball,
      ballVel: this.ballVel,
      ballRadius: this.ballRadius,
      home: [
        { ent: this.playerEntity, role: 'MF', x: 0, u: -8, user: true },
        { ent: m0, role: 'DF', x: -11, u: -24 },
        { ent: m1, role: 'DF', x: 11, u: -24 },
        { ent: m2, role: 'FW', x: -15, u: 10 },
        { ent: m3, role: 'FW', x: 15, u: 10 },
        { ent: this.homeKeeper, role: 'GK', x: 0, u: -48 }
      ],
      away: [
        { ent: o0, role: 'DF', x: -11, u: -24 },
        { ent: o1, role: 'DF', x: 11, u: -24 },
        { ent: o2, role: 'MF', x: 0, u: -8 },
        { ent: o3, role: 'FW', x: -14, u: 10 },
        { ent: o4, role: 'FW', x: 14, u: 10 },
        { ent: this.keeper, role: 'GK', x: 0, u: -48 }
      ],
      onEvent: (type, agent) => this._onMatchEvent(type, agent)
    });

    this.ai.agents.forEach((a) => { a.ent.agent = a; });

    const btn = document.getElementById('btnLevel');
    const keys = Object.keys(DIFFICULTIES);
    let level = 'normal';
    try { level = localStorage.getItem('fm-level') || level; } catch { /* sin almacenamiento */ }
    if (!DIFFICULTIES[level]) level = 'normal';
    const apply = () => {
      this.ai.setDifficulty(level);
      if (btn) btn.textContent = `RIVAL: ${DIFFICULTIES[level].label}`;
    };
    apply();
    this.controls.onLevel = () => {
      level = keys[(keys.indexOf(level) + 1) % keys.length];
      try { localStorage.setItem('fm-level', level); } catch { /* sin almacenamiento */ }
      apply();
    };
  }

  _onMatchEvent(type, agent) {
    const home = agent.team.name === 'home';
    if (type === 'save') this._setHint(home ? '¡ATAJÓ TU PORTERO!' : '¡ATAJÓ EL PORTERO RIVAL!');
    else if (type === 'tackle') this._setHint(home ? '¡BALÓN RECUPERADO!' : 'EL RIVAL RECUPERÓ EL BALÓN');
    else if (type === 'shot' && !agent.user) this._setHint(home ? '¡DISPARA TU COMPAÑERO!' : '¡DISPARA EL RIVAL!');
    else if (type === 'passCompleted' && agent.user) this._setHint('LA TIENES TÚ');
    else if (type === 'passCompleted' && home) this._setHint('TOCA PASE PARA PEDIR EL BALÓN');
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
    for (const ent of this.everyone) {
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
      // Los porteros se mueven de lado, así que no se inclinan hacia adelante
      ent.glbPivot.rotation.x = ent.isKeeper ? 0 : 0.12 * ent.swayAmount;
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
      loadTeam(MODEL_URLS.home, [this.playerEntity, ...this.teammates, this.homeKeeper], 'LOCAL'),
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

  kick(power, loft, isPass) {
    if (this.simTime - this.lastKickTime < 0.25) return;
    if (!this.ai.userCanKick()) {
      // Sin balón, PASE sirve para pedirlo
      if (isPass && this.ai.callForPass()) {
        this.lastKickTime = this.simTime;
        this._setHint('¡PEDISTE EL BALÓN!');
      }
      return;
    }
    this.lastKickTime = this.simTime;

    const dir = this.controls.aim.active
      ? this._cameraRelativeDir(this.controls.aim.x, this.controls.aim.y).normalize()
      : new BABYLON.Vector3(Math.sin(this.player.rotation.y), 0, Math.cos(this.player.rotation.y));

    if (isPass && this.ai.userPass(dir)) return;

    this.ballVel.set(dir.x * power, loft, dir.z * power);
    this.ai.userKicked();
  }

  start() {
    this.engine.runRenderLoop(() => {
      const dt = Math.min(this.engine.getDeltaTime() / 1000, 0.033);
      this._update(dt);
      this.scene.render();
      this._watchPerformance();
    });
  }

  // Si el teléfono no alcanza ~27 fps de forma sostenida, baja el detalle por pasos
  _watchPerformance() {
    const now = performance.now();
    if (!this.perf) this.perf = { from: now + 6000, frames: 0, level: 0 };
    const p = this.perf;
    if (p.level >= 2 || now < p.from) return;
    if (document.hidden || now - p.from > 8000) { p.from = now; p.frames = 0; return; }
    p.frames += 1;
    if (now - p.from < 4000) return;
    const fps = (p.frames * 1000) / (now - p.from);
    p.from = now;
    p.frames = 0;
    if (fps >= 27) return;
    p.level += 1;
    if (p.level === 1) this.stadium.reduceDetail();
    else this.engine.setHardwareScalingLevel(this.engine.getHardwareScalingLevel() * 1.35);
  }

  _updateRingsAndLegs() {
    for (const mate of [...this.teammates, this.homeKeeper]) {
      const a = mate.agent;
      const lit = this.ai.owner === a || this.ai.receiver === a;
      if (mate.ringLit !== lit) {
        mate.ringLit = lit;
        mate.ringMat.emissiveColor = lit
          ? new BABYLON.Color3(0.22, 0.74, 0.97)
          : new BABYLON.Color3(0.1, 0.14, 0.12);
        mate.ringMat.alpha = lit ? 0.85 : 0.25;
      }
    }
    for (const a of this.ai.agents) {
      if (a.ent.usingGlb) continue;
      const swing = Math.min(1, Math.hypot(a.vel.x, a.vel.z) / 5) * 0.55;
      const phase = Math.sin(this.simTime * 12) * swing;
      a.ent.legs[0].rotation.x = phase;
      a.ent.legs[1].rotation.x = -phase;
    }
  }

  _goal(byHome) {
    if (byHome) this.scoreHome += 1;
    else this.scoreAway += 1;
    this.scoreEl.textContent = `${this.scoreHome} — ${this.scoreAway}`;
    this.goalCooldown = 1.2;
    this.playerVel.set(0, 0, 0);
    this.stadium.celebrate();
    this.ai.kickoff(byHome ? 'away' : 'home');
    this._setHint(byHome ? '¡GOOOL! SACA EL RIVAL' : 'GOL DEL RIVAL · SACAS TÚ');
  }

  _update(dt) {
    if (this.goalCooldown > 0) this.goalCooldown = Math.max(0, this.goalCooldown - dt);

    this.simTime += dt;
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
    const hasBall = this.ai.owner === this.ai.user;
    // Con el balón se corre algo menos, para que los rivales puedan alcanzarte
    const maxSpeed = this.controls.sprinting ? (hasBall ? 9.2 : 10.4) : 7.0;
    const desiredVel = desiredDir.scale(maxSpeed);

    this.playerVel = BABYLON.Vector3.Lerp(this.playerVel, desiredVel, Math.min(1, dt * 12));
    this.player.position.addInPlace(this.playerVel.scale(dt));

    this.player.position.x = BABYLON.Scalar.Clamp(this.player.position.x, -this.fieldHalfW + 1, this.fieldHalfW - 1);
    this.player.position.z = BABYLON.Scalar.Clamp(this.player.position.z, -this.fieldHalfL + 1, this.fieldHalfL - 1);

    const speed = Math.hypot(this.playerVel.x, this.playerVel.z);
    if (speed > 0.35) {
      this.player.rotation.y = Math.atan2(this.playerVel.x, this.playerVel.z);
    }
    this.ai.user.vel.x = this.playerVel.x;
    this.ai.user.vel.z = this.playerVel.z;
    this.ai.user.sprinting = this.controls.sprinting && speed > 7;

    // 2. IA de ambos equipos, posesión y conducción del balón
    this.ai.update(dt);
    this._updateRingsAndLegs();
    this._updateGlbSway(dt);
    this.stadium.update(dt);

    // 3. Física balón
    const prevBallZ = this.ball.position.z;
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

    // 4. Gol: solo si cruza la línea desde dentro del campo
    const line = this.fieldHalfL - 0.4;
    const ballZ = this.ball.position.z;
    if (this.goalCooldown <= 0 && Math.abs(prevBallZ) <= line && Math.abs(ballZ) > line
      && Math.abs(this.ball.position.x) < 3.6 && this.ball.position.y < 2.45) {
      this._goal(ballZ < 0);
    }

    const toBall = this.ball.position.subtract(this.player.position);
    toBall.y = 0;
    const distToBall = toBall.length();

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
    const targetCamPos = new BABYLON.Vector3(focusX * 0.85, 10.8, Math.min(focusZ + 18.5, 65.5));
    this.camera.position = BABYLON.Vector3.Lerp(this.camera.position, targetCamPos, Math.min(1, dt * 4.5));
    this.camera.setTarget(new BABYLON.Vector3(focusX, 1.1, focusZ - 7));
  }
}
