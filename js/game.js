import { KICKABLE, MatchAI } from './ai.js';
import { Stadium } from './stadium.js';
import { RobotAnimator } from './animator.js';
import { GameAudio } from './audio.js';
import { Match } from './match.js';
import { Replay } from './replay.js';
import { Cinema, Effects } from './effects.js';
import { HOME_NAME, nameOf, recolor, setNames } from './teams.js';
import { PlayerFactory, REFEREE, homeKitFor, lookOf } from './players.js';
import { RADIUS, addCurl, aim, curlSpin, step, turn } from './ball.js';
import { GOAL_H, GOAL_HALF, HALF_L, HALF_W } from './pitch.js';
import { Commentary } from './commentary.js';
import { Referee } from './referee.js';

export const MODEL_URLS = {
  home: new URL('../assets/team-home.glb', import.meta.url).href,
  away: new URL('../assets/team-away.glb', import.meta.url).href
};

// Altura, distancia detrás de la jugada y cuánto mira hacia adelante
// Cámaras laterales: a qué distancia del juego y a qué altura. Atacas siempre hacia la derecha.
const SIDE_VIEWS = {
  'tv-cerca': { height: 13, back: 23 },
  tv: { height: 16, back: 29 },
  'tv-lejos': { height: 18.5, back: 35 }
};
const SIDE_MAX = 47; // más atrás se metería en la tribuna alta
const CAMERA_VIEWS = {
  cerca: { height: 10.8, back: 18.5, ahead: 7, maxZ: 65.5 },
  media: { height: 15, back: 24, ahead: 8, maxZ: 71 },
  lejos: { height: 17.8, back: 30, ahead: 9, maxZ: 73.5 }
};

const LOB_TIME = 0.28; // mantener PASE este tiempo lo manda por arriba
const CHARGE_TIME = 0.85; // segundos para cargar el tiro al máximo

export class FootballGame {
  constructor(canvas, controls) {
    this.canvas = canvas;
    this.controls = controls;

    this.engine = new BABYLON.Engine(canvas, true, {
      preserveDrawingBuffer: false,
      stencil: false
    });

    this._setResolution();

    this.scene = new BABYLON.Scene(this.engine);
    this.scene.skipPointerMovePicking = true; // nadie toca objetos 3D: no buscarlos
    this.scene.clearColor = new BABYLON.Color4(0.70, 0.82, 0.88, 1.0);
    this.scene.fogMode = BABYLON.Scene.FOGMODE_LINEAR;
    this.scene.fogColor = new BABYLON.Color3(0.70, 0.82, 0.88);
    this.scene.fogStart = 90;
    this.scene.fogEnd = 420;

    this.scoreHome = 0;
    this.scoreAway = 0;
    this.simTime = 0;
    this.lastKickTime = -1;
    this.playerVel = new BABYLON.Vector3(0, 0, 0);
    this.ballVel = new BABYLON.Vector3(0, 0, 0);
    this.ballSpin = new BABYLON.Vector3(0, 0, 0);
    this.ballRadius = RADIUS;
    this.fieldHalfW = HALF_W;
    this.fieldHalfL = HALF_L;

    this.scoreEl = document.getElementById('score');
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
    this.referee = new Referee(this);
    this._buildOffsideLine();
    this._buildSpots();
    this.audio = new GameAudio();
    this.replay = new Replay(this);
    this.effects = new Effects(this);
    this.cinema = new Cinema(this.scene, this.camera);
    this.comment = new Commentary(this);
    this.match = new Match(this, this.audio);

    this.touch = !window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    this.controls.onLost = () => { this.cancelCharge(); this.passHold = null; };
    this.controls.onThrough = () => this.throughDown();
    this.controls.onThroughEnd = () => this.throughUp();
    this.controls.onPass = () => this.passDown();
    this.controls.onPassEnd = () => this.passUp();
    this.passHold = null;
    this.after = null; // efecto que se da justo después de patear
    this.penAim = 0;
    this.controls.onShoot = () => this.shootDown();
    this.controls.onShootEnd = () => this.shootUp();
    this.controls.onSprint = () => this.pressFarPost();
    this.controls.onSkill = (flick) => this.pressSkill(flick);
    this.charge = null;
    this.powerEl = document.getElementById('power');
    this.fadeEl = document.getElementById('fade');

    window.addEventListener('resize', () => this.engine.resize());
  }

  resetBallToCenter() {
    this.ball.position.set(0, this.ballRadius, 0);
    this.ai.release();
  }

  /** Robot que controla el usuario en este momento. */
  get player() {
    return this.ai.user.ent.root;
  }

  setScore(home, away) {
    this.scoreHome = home;
    this.scoreAway = away;
    this.scoreEl.textContent = `${home} — ${away}`;
  }

  /** Viste al equipo visitante y a su hinchada. */
  setRival(team) {
    if (this.rival === team) return;
    this.rival = team;
    this.stadium.setAway(team);
    this._paintRival();
  }

  /** Hora del partido: luz, cielo y reflectores. */
  setTime(name) {
    this.stadium.setTime(name, this.hemi, this.sun);
    this.audio.setRain(this.stadium.raining);
  }

  /** Aplica las mejoras y el uniforme de tu equipo. */
  setClub(club) {
    this.club = club;
    this.ai.setClub(club.levels);
    this.paintHome();
  }

  /** Plantel de la carrera: 9 puestos con { name, look, number, rating }; null: el equipo de siempre. */
  setSquad(people) {
    this.ai.people = people;
    setNames(people && people.map((p) => (p ? p.name : '')));
    if (!this.factory || !this.factory.detail) return;
    this.factory.setNumbers(people && Object.fromEntries(people.filter(Boolean).map((p) => [p.look, p.number])));
  }

  paintHome() {
    if (!this.club || !this.rival) return;
    const kit = homeKitFor(this.club.kit, this.rival.kit);
    if (kit !== this.fansKit) { this.fansKit = kit; this.stadium.setHome(kit, HOME_NAME); }
    if (!this.factory || !this.factory.detail) return;
    if (kit === this.homeKitShown) return;
    this.homeKitShown = kit;
    this.factory.paintHome(kit);
    if (this.rival && this.rival.kit) this.factory.paintReferee(kit, this.rival.kit);
  }

  async _paintRival() {
    const team = this.rival;
    if (team && this.factory && this.factory.detail && team !== this.kitShown) {
      this.kitShown = team;
      this.factory.paintAway(team.kit);
      this.paintHome();
    }
    const mats = [...this.opponents, this.keeper].map((e) => e.skin).filter(Boolean);
    if (!team || !mats.length) return; // se pinta al terminar de cargar los modelos
    try {
      if (!this.basePaint) {
        const tex = mats[0].albedoTexture;
        const { width, height } = tex.getSize();
        this.basePaint = { tex, width, height, px: new Uint8Array(await tex.readPixels()) };
      }
      const { tex, width, height, px } = this.basePaint;
      if (this.rival !== team) return;
      let next = tex;
      if (team.hue !== undefined) {
        next = BABYLON.RawTexture.CreateRGBATexture(recolor(px.slice(), team), width, height, this.scene, true, false, BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
        next.wrapU = tex.wrapU;
        next.wrapV = tex.wrapV;
        next.coordinatesIndex = tex.coordinatesIndex;
      }
      for (const m of mats) m.albedoTexture = next;
      if (this.paint && this.paint !== tex) this.paint.dispose();
      this.paint = next;
    } catch (err) {
      console.warn('No se pudo pintar el equipo rival:', err);
    }
  }

  /** Partido de exhibición (las dos IA) detrás del menú. */
  setDemo(on) {
    this.everyone.forEach((e) => e.ring.setEnabled(true));
    this.demo = on;
    this.passHold = this.after = null;
    this.ai.resetSquads();
    if (this.humans) this.ai.agents.forEach((a) => this._embody(a));
    this.playerVel.set(0, 0, 0);
    this.ai.setHuman(!on);
    this.ai.kickoff(on && Math.random() > 0.5 ? 'away' : 'home');
  }

  /** minor: comentario que cede ante los avisos importantes. Devuelve si se mostró. */
  say(text, minor = false) {
    if (this.demo) return false;
    const now = performance.now();
    if (minor && now < (this.sayLock || 0)) return false;
    this.sayLock = now + (minor ? 1100 : 1900);
    this._setHint(text);
    return true;
  }

  teamName(home) { return home ? HOME_NAME : this.rival.name; }

  /** Viste al jugador como la persona que ahora ocupa su puesto. */
  _embody(a) {
    if (!this.factory || !this.humans) return;
    const i = this.everyone.indexOf(a.ent);
    const mate = a.team.name === 'home' && this.ai.people && this.ai.people[a.who];
    const index = mate ? mate.look : lookOf(a.team.name === 'home', a.who);
    this.people = this.people || {};
    if (index > 11 && !this.people[index]) this.people[index] = this.factory.createSub(index, a.ent.root);
    const model = index > 11 ? this.people[index] : this.starters[index];
    if (this.humans[i] === model) return;
    model.pivot.parent = a.ent.root;
    this.humans[i] = model;
    if (this.playerLook !== 'robots' && this.referee.ready) this._dress(a.ent, model);
  }

  /** El rival también refresca a los cansados, con el juego detenido. */
  _rivalSub() {
    const { away } = this.ai;
    if (!this.match || this.match.half !== 2 || !away.subs.length || this.ai.duel) return;
    const tired = away.agents.filter((a) => a.role !== 'GK' && a.who < 6).sort((a, b) => a.energy - b.energy)[0];
    if (tired && tired.energy < 0.55) this.ai.substitute(tired, away.subs[0]);
  }

  _setHint(text) {
    if (!this.hintEl) return;
    this.hintEl.textContent = text;
    this.hintEl.classList.add('show');
    clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => this.hintEl.classList.remove('show'), 2400);
  }

  _setupLighting() {
    const hemi = new BABYLON.HemisphericLight('hemi', new BABYLON.Vector3(0, 1, 0), this.scene);
    this.hemi = hemi;
    hemi.intensity = 0.95;
    hemi.diffuse = new BABYLON.Color3(0.94, 0.98, 1.0);
    hemi.groundColor = new BABYLON.Color3(0.14, 0.28, 0.18);

    const sun = new BABYLON.DirectionalLight('sun', new BABYLON.Vector3(0.45, -1, -0.35), this.scene);
    sun.position = new BABYLON.Vector3(-30, 52, 24);
    this.sun = sun;
    sun.intensity = 2.0;
    sun.diffuse = new BABYLON.Color3(1.0, 0.95, 0.85);

    this.shadowGenerator = new BABYLON.ShadowGenerator(1024, sun);
    this.shadowGenerator.useBlurExponentialShadowMap = true;
    this.shadowGenerator.blurKernel = 12;
  }

  /** Los 32 gajos de siempre: 12 pentágonos negros, 20 hexágonos blancos y sus costuras. */
  _createBallTexture() {
    const W = 512;
    const H = 256;
    const tex = new BABYLON.DynamicTexture('ballTex', { width: W, height: H }, this.scene, true);
    const ctx = tex.getContext();
    const image = ctx.createImageData(W, H);
    const g = (1 + Math.sqrt(5)) / 2;
    const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
    const black = [];
    for (const a of [-1, 1]) for (const b of [-g, g]) black.push(unit([0, a, b]), unit([a, b, 0]), unit([b, 0, a]));
    const white = [];
    for (const a of [-1, 1]) {
      for (const b of [-1, 1]) {
        for (const c of [-1, 1]) white.push(unit([a, b, c]));
        white.push(unit([0, a / g, b * g]), unit([a / g, b * g, 0]), unit([b * g, 0, a / g]));
      }
    }
    for (let y = 0; y < H; y++) {
      const lat = (y / H) * Math.PI;
      for (let x = 0; x < W; x++) {
        const lon = (x / W) * Math.PI * 2;
        const p = [Math.sin(lat) * Math.cos(lon), Math.cos(lat), Math.sin(lat) * Math.sin(lon)];
        const near = (list, k) => list.map((c) => (c[0] * p[0] + c[1] * p[1] + c[2] * p[2]) * k).sort((i, j) => j - i);
        // Los planos de los pentágonos quedan un poco más lejos del centro que los de los hexágonos
        const five = near(black, 1)[0] / 0.9393;
        const six = near(white, 1 / 0.9149);
        const seam = Math.min(Math.abs(five - six[0]), five > six[0] ? 1 : six[0] - six[1]);
        const line = Math.min(1, seam / 0.012);
        const base = five > six[0] ? [22, 25, 30] : [247, 248, 244];
        const i = (y * W + x) * 4;
        for (let c = 0; c < 3; c++) image.data[i + c] = base[c] * (0.35 + 0.65 * line);
        image.data[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
    tex.update();
    tex.anisotropicFilteringLevel = 4;
    return tex;
  }

  _createCharacterMesh(name, options) {
    const { shirtColor, accentColor, shortsColor, skinColor, bootColor } = options;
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

    // Aro en el césped: solo se ve en quien juegas y en quien recibe
    const circle = (r) => Array.from({ length: 33 }, (_, i) => new BABYLON.Vector3(Math.cos(i * Math.PI / 16) * r, Math.sin(i * Math.PI / 16) * r, 0));
    const ring = BABYLON.MeshBuilder.CreateRibbon(`${name}_ring`, { pathArray: [circle(0.56), circle(0.8)], sideOrientation: BABYLON.Mesh.DOUBLESIDE }, this.scene);
    ring.isVisible = false;
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.04;
    ring.parent = root;
    const ringMat = new BABYLON.StandardMaterial(`${name}_ringMat`, this.scene);
    ringMat.disableLighting = true;
    ringMat.emissiveColor = new BABYLON.Color3(0.1, 0.14, 0.12);
    ringMat.alpha = 0.25;
    ring.scaling.setAll(0.7);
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

    this.playerEntity = this._createCharacterMesh('user_player', homeStyle);

    for (let idx = 0; idx < 4; idx++) {
      this.teammates.push(this._createCharacterMesh(`mate_${idx}`, homeStyle));
    }
    for (let idx = 0; idx < 5; idx++) {
      this.opponents.push(this._createCharacterMesh(`opp_${idx}`, awayStyle));
    }

    this.keeper = this._createCharacterMesh('keeper_away', {
      shirtColor: new BABYLON.Color3(0.92, 0.42, 0.12),
      accentColor: new BABYLON.Color3(0.15, 0.15, 0.15),
      shortsColor: new BABYLON.Color3(0.14, 0.14, 0.14),
      skinColor: new BABYLON.Color3(0.70, 0.48, 0.34),
      bootColor: new BABYLON.Color3(0.98, 0.98, 0.98)
    });
    this.homeKeeper = this._createCharacterMesh('keeper_home', {
      ...homeStyle,
      shirtColor: new BABYLON.Color3(0.20, 0.70, 0.42)
    });
    this.keeper.isKeeper = true;
    this.homeKeeper.isKeeper = true;
    this.everyone = [this.playerEntity, ...this.teammates, this.homeKeeper, ...this.opponents, this.keeper];
  }

  _setupAI() {
    const [m0, m1, m2, m3] = this.teammates;
    const [o0, o1, o2, o3, o4] = this.opponents;
    // x = banda, u = avance (negativo hacia el arco propio)
    this.ai = new MatchAI({
      ball: this.ball,
      ballVel: this.ballVel,
      ballSpin: this.ballSpin,
      ballRadius: this.ballRadius,
      home: [
        { ent: this.playerEntity, role: 'MF', x: 0, u: -8, user: true },
        { ent: m0, role: 'DF', x: -11, u: -24 },
        { ent: m1, role: 'DF', x: 11, u: -24 },
        { ent: m2, role: 'FW', x: -15, u: 10 },
        { ent: m3, role: 'FW', x: 15, u: 10 },
        { ent: this.homeKeeper, role: 'GK', x: 0, u: -50.5 }
      ],
      away: [
        { ent: o0, role: 'DF', x: -11, u: -24 },
        { ent: o1, role: 'DF', x: 11, u: -24 },
        { ent: o2, role: 'MF', x: 0, u: -8 },
        { ent: o3, role: 'FW', x: -14, u: 10 },
        { ent: o4, role: 'FW', x: 14, u: 10 },
        { ent: this.keeper, role: 'GK', x: 0, u: -50.5 }
      ],
      onEvent: (type, agent, extra) => this._onMatchEvent(type, agent, extra)
    });

    this.ai.agents.forEach((a) => { a.ent.agent = a; });

  }

  _onMatchEvent(type, agent, extra) {
    const home = agent.team.name === 'home';
    if (type === 'switch') {
      this.playerVel.set(agent.vel.x, 0, agent.vel.z);
      return;
    }
    if (type === 'shot') { this.lastShooter = agent; this.replay.mark(agent); }
    else if (type === 'passCompleted' || type === 'turnover') this.lastShooter = null;
    if (type === 'kick') {
      const power = Math.hypot(this.ballVel.x, this.ballVel.z);
      if (power > 15 && this.ball.position.y < 0.5) this.effects.turf(this.ball.position.x, this.ball.position.z, this.ballVel.x * 0.12, this.ballVel.z * 0.12, 9);
      if (agent.ent.animator) {
        const b = this.ball.position;
        const yaw = agent.ent.root.rotation.y;
        const side = (b.x - agent.pos.x) * Math.cos(yaw) - (b.z - agent.pos.z) * Math.sin(yaw);
        agent.ent.animator.startKick({ power: Math.hypot(this.ballVel.x, this.ballVel.z), high: b.y > 0.62 && !agent.holding, up: this.ballVel.y, left: side < -0.14 });
      }
      if (!this.demo) this.audio.kick(Math.hypot(this.ballVel.x, this.ballVel.z));
      return;
    }
    if (type === 'header') {
      const anim = agent.ent.animator;
      if (extra && anim && anim.startStunt) { anim.startStunt(extra); this.effects.turfLater(0.4, agent, 10); } else if (anim) anim.startHeader();
      if (!this.demo) { this.audio.kick(extra ? 15 : 9); this.comment.tell(extra || 'cabeza', { j: this.nameOf(agent) }, !!extra); }
      return;
    }
    if (type === 'throw') {
      if (agent.ent.animator && agent.ent.animator.startThrow) agent.ent.animator.startThrow();
      return;
    }
    if (type === 'control') {
      if (agent.ent.animator && agent.ent.animator.startTrap) agent.ent.animator.startTrap(extra);
      return;
    }
    if (type === 'dive') {
      if (extra.kind === 'vuelo') this.effects.turfLater(0.6, agent, 12);
      if (agent.ent.animator && agent.ent.animator.startSave) agent.ent.animator.startSave(extra.kind, extra.side, extra.y);
      return;
    }
    if (type === 'clash') {
      const anim = agent.ent.animator;
      if (anim && anim.startTrip) { if (extra.hard) { anim.startFall('manos'); this.effects.turfLater(0.3, agent, 8); } else anim.startTrip(extra.side); }
      if (!this.demo) this.audio.tackle();
      return;
    }
    if (type === 'tackle' && extra) {
      const anim = extra.victim.ent.animator;
      if (anim && anim.startTrip) { if (extra.slide && !extra.victim.user) anim.startFall('manos'); else anim.startTrip(Math.random() < 0.5 ? 1 : -1, true); }
    }
    if (type === 'chest') {
      if (agent.ent.animator && agent.ent.animator.startChest) agent.ent.animator.startChest();
      return;
    }
    if (type === 'skill') {
      if (agent.ent.animator && agent.ent.animator.startSkill) agent.ent.animator.startSkill(extra.kind, extra.side);
      if (!this.demo && agent.user && extra.beaten) { this.comment.tell('regate', { j: this.nameOf(agent) }, true); this.audio.clap(0.6); }
      return;
    }
    if (type === 'cut') {
      this.offLine.isVisible = false;
      this.cardShot = null;
      this.pointTo = null;
      this.penAim = 0;
      if (!this.demo) this._rivalSub();
      // Corte de cámara: la jugada se reacomoda detrás de un fundido breve
      this.cameraCut = true;
      if (!this.demo) {
        this.fadeEl.classList.add('on');
        setTimeout(() => this.fadeEl.classList.remove('on'), 90);
      }
      return;
    }
    if (!this.match || this.demo) return;
    this.match.onEvent(type, agent, extra);
    if (type === 'duel') return;
    if (type === 'sub') {
      this.replay.clear();
      this._embody(agent);
      const id = home ? 'you' : this.rival.id;
      this.match.showCard('sub', `${nameOf(id, agent.who)} ENTRA POR ${nameOf(id, extra.left)}`);
      if (home) this.audio.clap();
      return;
    }
    if (type === 'passCompleted') {
      if (this.comment.passed(home) && home) this.audio.ole();
      return;
    }
    if (type === 'turnover') { this.comment.run = 0; return; }
    if (type === 'foul') {
      this.cancelCharge();
      this.audio.whistle(1);
      if (!home) this.audio.boo();
      const fallen = extra.victim.ent.animator;
      if (fallen && fallen.startFall) fallen.startFall();
      this.effects.turfLater(0.3, extra.victim, 10);
      const what = extra.penalty ? '¡PENAL!' : 'FALTA';
      this.say(`${what} · ${home ? 'PARA EL RIVAL' : 'A TU FAVOR'}`);
      if (extra.card) {
        this.match.showCard(extra.card, this.nameOf(agent));
        this.pointTo = null;
        this.referee.book(agent, extra.victim, extra.card);
        if (this.referee.ready) this.cardShot = { at: this.simTime + 0.55, x: agent.pos.x, z: agent.pos.z };
      } else {
        this.referee.sign('whistle', 0.7, extra.victim.pos);
        this.pointTo = { time: 0.7, at: { x: 0, z: 60 * extra.victim.team.dir } };
      }
      return;
    }
    if (type === 'offside') {
      this.cancelCharge();
      this.audio.whistle(1);
      this.referee.sign('up', 1.5, agent.pos);
      this.offLine.position.z = extra.line;
      this.offLine.isVisible = true;
      this.say(`FUERA DE JUEGO · ${home ? 'TUYO' : 'DEL RIVAL'}`);
      return;
    }
    if (type === 'out') {
      this.cancelCharge();
      this.audio.whistle(1);
      const name = { throw: 'LATERAL', corner: 'CÓRNER', goalkick: 'SAQUE DE ARCO' }[extra];
      this.say(`${name} · ${home ? 'TU EQUIPO' : 'RIVAL'}`);
      return;
    }
    if (type === 'save') {
      if (home) { this.audio.gasp(); this.audio.clap(); } else this.audio.ooh();
      this.stadium.excite(1.4);
      this.comment.tell(home ? 'ataja' : 'atajaRival', { p: this.nameOf(agent) }, true);
    } else if (type === 'tackle') {
      this.audio.tackle();
      if (home) this.audio.clap(0.35);
      this.comment.tell(home ? 'robo' : 'roboRival', { j: this.nameOf(agent), e: this.teamName(false) });
    } else if (type === 'shot' && !this.ai.duel) {
      const far = Math.hypot(agent.pos.x, HALF_L - Math.abs(agent.pos.z)) > 22;
      this.comment.tell(!home ? 'tiroRival' : far ? 'lejos' : 'tiro', { j: this.nameOf(agent) }, !home);
    }
  }

  _splitUrl(url) {
    const parsed = new URL(url);
    const idx = parsed.pathname.lastIndexOf('/');
    return {
      rootUrl: `${parsed.origin}${parsed.pathname.substring(0, idx + 1)}`,
      fileName: parsed.pathname.substring(idx + 1)
    };
  }

  _attachContainerToEntity(container, entity, longLegs) {
    const clone = container.instantiateModelsToScene((n) => `${entity.name}_${n}`, true);
    const modelRoot = clone.rootNodes[0];

    // Nodo intermedio para inclinar el cuerpo sin tocar la orientación propia del modelo
    const pivot = new BABYLON.TransformNode(`${entity.name}_pivot`, this.scene);
    pivot.parent = entity.root;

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

    const skin = modelRoot.getChildMeshes(false).find((m) => m.material && m.material.albedoTexture);
    entity.skin = skin ? skin.material : null;
    return { pivot, meshes: modelRoot.getChildMeshes(false), animator: new RobotAnimator(modelRoot, pivot, longLegs) };
  }

  _animate(dt) {
    if (dt <= 0) return;
    const party = this.match.celebrating;
    const ref = this.referee;
    if (this.pointTo) {
      this.pointTo.time -= dt;
      if (this.pointTo.time <= 0) { ref.sign('point', 1, this.pointTo.at); this.pointTo = null; }
    }
    if (this.match.state !== 'intro') ref.update(dt);
    if (ref.ready) {
      const turn = ref.root.rotation.y - (ref.lastYaw ?? ref.root.rotation.y);
      ref.lastYaw = ref.root.rotation.y;
      ref.ent.animator.update(dt, {
        speed: Math.hypot(ref.vel.x, ref.vel.z),
        turn: Math.atan2(Math.sin(turn), Math.cos(turn)) / dt / 5,
        look: this._lookAngle(ref),
        sign: ref.signal && ref.signal.kind
      });
    }
    // En el festejo y los primeros planos sobran los controles y los aros
    const scene = party || !!(this.cardShot && this.cardShot.on);
    if (scene !== this.scenic) { this.scenic = scene; document.body.classList.toggle('scene', scene && !this.demo); }
    for (const a of this.ai.agents) {
      a.ent.ring.setEnabled(!party && !['intro', 'replay'].includes(this.match.state));
      const anim = a.ent.animator;
      if (!anim) continue;
      const speed = Math.hypot(a.vel.x, a.vel.z);
      const yaw = a.ent.root.rotation.y;
      const forward = speed > 0.3 ? (a.vel.x * Math.sin(yaw) + a.vel.z * Math.cos(yaw)) / speed : 1;
      const side = speed > 0.3 ? (a.vel.x * Math.cos(yaw) - a.vel.z * Math.sin(yaw)) / speed : 0;
      const spin = yaw - (a.ent.lastYaw ?? yaw);
      const turn = Math.atan2(Math.sin(spin), Math.cos(spin));
      a.ent.lastYaw = yaw;
      const won = party && (a.team.name === 'home') === this.match.scoredHome;
      anim.update(dt, {
        speed,
        forward,
        side,
        turn: dt > 0 ? turn / dt / 5 : 0,
        look: party || this.match.state === 'intro' || a === this.ai.owner ? 0 : this._lookAngle(a),
        sliding: a.sliding > 0,
        diveSide: party ? 0 : a.diveSide,
        shove: a.shove || 0,
        holding: !!a.holding,
        sign: a.asks && !party && !a.sliding ? 'ask' : null,
        overhead: !!this.ai.restart && this.ai.restart.type === 'throw' && this.ai.restart.taker === a,
        celebrating: won,
        sad: party && !won
      });
    }
  }

  /** Cuánto debe girar la cabeza para mirar el balón. */
  _lookAngle(a) {
    const b = this.ball.position;
    const ang = Math.atan2(b.x - a.pos.x, b.z - a.pos.z) - a.ent.root.rotation.y;
    const rel = Math.atan2(Math.sin(ang), Math.cos(ang));
    // Lo que queda a la espalda no se mira
    return Math.abs(rel) > 2.3 ? 0 : Math.max(-1.15, Math.min(1.15, rel));
  }

  /** Cambia el aspecto de los jugadores: 'futbolistas' o 'robots'. */
  async setLook(look) {
    clearTimeout(this.lookTimer);
    this.playerLook = look;
    this.models = this.models || {};
    try {
      if (!this.models[look]) this.models[look] = look === 'robots' ? this._loadRobots() : this._loadPlayers();
      const list = await this.models[look];
      if (this.playerLook === look) this._wear(list);
    } catch (err) {
      console.warn(`No se pudieron cargar los ${look}:`, err);
      delete this.models[look];
      if (this.playerLook !== look) return;
      if (look !== 'robots') {
        // Robots solo de emergencia: se sigue intentando traer a los futbolistas
        await this.setLook('robots');
        this._retryLook(look);
      }
      else this._setHint('MODELOS 3D NO DISPONIBLES');
    }
  }

  _retryLook(look) {
    clearTimeout(this.lookTimer);
    this.lookTimer = setTimeout(() => {
      if (['goal', 'replay'].includes(this.match.state)) this._retryLook(look);
      else this.setLook(look);
    }, 8000);
  }

  _wear(list) {
    this.replay.clear();
    this.everyone.forEach((ent, i) => this._dress(ent, list[i]));
    this.referee.show(list === this.humans);
    this.modelsReady = true;
    this._paintRival();
  }

  _dress(ent, model) {
    if (ent.model === model) return;
    // Si otro puesto ya se quedó con ese cuerpo, no se toca
    if (ent.model && !this.everyone.some((e) => e !== ent && e.model === ent.model)) {
      ent.model.pivot.setEnabled(false);
      ent.model.meshes.forEach((m) => this.shadowGenerator.removeShadowCaster(m));
    }
    ent.model = model;
    ent.model.pivot.setEnabled(true);
    // El pelo no aporta a la sombra y ahorra trabajo
    ent.model.meshes.forEach((m) => { if (!m.name.includes('part_hair')) this.shadowGenerator.addShadowCaster(m); });
    ent.placeholder.setEnabled(false);
    ent.usingGlb = true;
    ent.glbPivot = ent.model.pivot;
    ent.animator = ent.model.animator;
  }

  async _loadPlayers() {
    const factory = new PlayerFactory(this.scene);
    await factory.load();
    this.factory = factory;
    const list = this.everyone.map((ent, i) => factory.create(ent.name, i, ent.root));
    this.referee.wear(factory.create('referee', REFEREE, this.referee.root));
    this.referee.model.meshes.forEach((m) => { if (!m.name.includes('part_hair')) this.shadowGenerator.addShadowCaster(m); });
    this.humans = list;
    this.starters = list.slice();
    // Por si hubo cambios antes de que terminaran de cargar
    if (this.ai.people) this.setSquad(this.ai.people);
    for (const b of this.ai.agents) this._embody(b);
    return list;
  }

  async _loadRobots() {
    const team = async (url, entities, longLegs) => {
      const { rootUrl, fileName } = this._splitUrl(url);
      const container = await BABYLON.SceneLoader.LoadAssetContainerAsync(rootUrl, fileName, this.scene);
      return entities.map((ent) => this._attachContainerToEntity(container, ent, longLegs));
    };
    const [home, away] = await Promise.all([
      team(MODEL_URLS.home, this.everyone.slice(0, 6), true),
      team(MODEL_URLS.away, this.everyone.slice(6), false)
    ]);
    return [...home, ...away];
  }

  _buildBall() {
    this.ball = BABYLON.MeshBuilder.CreateSphere('ball', { diameter: this.ballRadius * 2, segments: 24 }, this.scene);
    this.ball.position.set(0, this.ballRadius, 8);
    this.ball.rotationQuaternion = BABYLON.Quaternion.Identity();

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

  _buildOffsideLine() {
    this.offLine = BABYLON.MeshBuilder.CreateBox('offLine', { width: 68, height: 0.02, depth: 0.22 }, this.scene);
    const m = new BABYLON.StandardMaterial('offLineMat', this.scene);
    m.disableLighting = true;
    m.emissiveColor = new BABYLON.Color3(1, 0.3, 0.2);
    m.alpha = 0.8;
    this.offLine.material = m;
    this.offLine.position.y = 0.06;
    this.offLine.isVisible = false;
  }

  /** Todos los que salen en la repetición. */
  get cast() {
    return this.referee.ready ? [...this.ai.agents, this.referee] : this.ai.agents;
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

  /** Apellido del jugador. */
  nameOf(agent) {
    return nameOf(agent.team.name === 'home' ? 'you' : this.rival.id, agent.who);
  }

  /** PASE: un toque va por abajo; mantenido, por arriba y más lejos. */
  passDown() {
    if (this.match.state !== 'play' || this.ai.out) return;
    const r = this.ai.restart;
    if (!this.ai.userCanKick() || (r && r.type === 'throw')) { this.pressPass(); return; }
    this.cancelCharge();
    this.passHold = { agent: this.ai.user, time: 0 };
  }

  passUp() {
    const hold = this.passHold;
    if (!hold || hold.through) return;
    this.passHold = null;
    if (hold.agent === this.ai.user && this.ai.userCanKick()) this.pressPass();
  }

  /** AL ESPACIO: con balón, pase al hueco (mantenido, por arriba). Sin balón, el portero sale mientras se aprieta. */
  throughDown() {
    if (this.match.state !== 'play' || this.ai.out || this.ai.duel || this._onSpot()) return;
    const r = this.ai.restart;
    const { owner, user, home } = this.ai;
    if (r && r.taker !== user) return;
    if ((r && r.type === 'throw') || (owner && owner !== user && owner.team === home)) { this.pressPass(); return; }
    if (!this.ai.userCanKick()) { this.ai.rush = true; return; }
    this.cancelCharge();
    this.passHold = { agent: user, time: 0, through: true };
  }

  throughUp() {
    this.ai.rush = false;
    const hold = this.passHold;
    if (!hold || !hold.through) return;
    this.passHold = null;
    if (hold.agent === this.ai.user && this.ai.userCanKick()) this._through(false);
  }

  _through(high) {
    if (this.match.state !== 'play' || this.simTime - this.lastKickTime < 0.25) return;
    const dir = this._kickDir();
    if (this.ai.userThrough(dir, high)) { this.lastKickTime = this.simTime; return; }
    // Nadie llega al hueco: pase normal
    if (high && this.ai.userLob(dir)) { this.lastKickTime = this.simTime; return; }
    this.pressPass();
  }

  _updatePassHold(dt) {
    const hold = this.passHold;
    if (!hold) return;
    if (hold.agent !== this.ai.user || !this.ai.userCanKick()) { this.passHold = null; return; }
    hold.time += dt;
    if (hold.time < LOB_TIME) return;
    this.passHold = null;
    if (this._onSpot()) return;
    if (hold.through) { this._through(true); return; }
    this.lastKickTime = this.simTime;
    const dir = this._kickDir();
    if (this.ai.userLob(dir)) return;
    this.ballVel.set(dir.x * 18, 7.1, dir.z * 18);
    this.ai._backspin(22);
    this.ai.userKicked(false);
  }

  /** ¿El usuario está por lanzar un penal? */
  _onSpot() {
    const r = this.ai.restart;
    return !!r && r.type === 'penalty' && r.taker === this.ai.user;
  }

  /** PASE con balón; PEDIR si lo tiene tu portero; CAMBIAR de jugador si no. */
  pressPass() {
    if (this.match.state !== 'play' || this.ai.out || this.ai.duel || this._onSpot()) return;
    this.cancelCharge();
    if (this.ai.userCanKick()) {
      if (this.simTime - this.lastKickTime < 0.25) return;
      this.lastKickTime = this.simTime;
      const dir = this._kickDir();
      if (this.ai.userPass(dir)) return;
      this.ballVel.set(dir.x * 15, 1.4, dir.z * 15);
      this.ai._backspin(-50);
      this.ai.userKicked(false);
    } else if (!this.ai.callForPass()) {
      this.ai.switchPlayer();
    }
  }

  /** REGATE hacia donde se empuja el joystick derecho, el izquierdo o al frente. */
  pressSkill(flick) {
    if (this.match.state !== 'play') return;
    let dir;
    if (Math.hypot(flick.x, flick.y) > 0.45) dir = this._cameraRelativeDir(flick.x, flick.y).normalize();
    else dir = this._kickDir();
    if (this.ai.userSkill(dir)) this.cancelCharge();
  }

  /** ¿El usuario puede centrar en este saque? 'centro': solo centros; 'tiro': además puede tirar al arco. */
  _crossSpot() {
    const r = this.ai.restart;
    if (this.demo || !r || r.taker !== this.ai.user) return '';
    if (r.type === 'corner') return 'centro';
    if (r.type !== 'freekick') return '';
    const deep = HALF_L + r.z;
    const d = Math.hypot(r.x, deep);
    return d > 42 || d < 14 ? '' : deep / d < 0.62 ? 'centro' : 'tiro';
  }

  /** El botón extra de un córner o tiro libre (Shift en el teclado): centro al segundo palo. Devuelve si lo usó. */
  pressFarPost() {
    if (this.match.state !== 'play' || this.ai.out || !this._crossSpot()) return false;
    this.cancelCharge();
    this.ai.postCross(this.ai.user, 'segundo', 0.03);
    return true;
  }

  /** Empieza a cargar el tiro (o hace lo que toque si no tienes el balón). */
  shootDown() {
    if (this.match.state !== 'play') return;
    const r = this.ai.restart;
    if (this._crossSpot() === 'centro') { this.ai.postCross(this.ai.user, 'primer', 0.03); return; }
    if ((r && !KICKABLE.includes(r.type)) || !this.ai.userCanKick()) { this.pressShoot(); return; }
    this.passHold = null;
    if (this.simTime - this.lastKickTime < 0.25) return;
    this.charge = { agent: this.ai.user, time: 0 };
  }

  shootUp() {
    if (!this.charge) return;
    const power = Math.min(1, this.charge.time / CHARGE_TIME);
    const same = this.charge.agent === this.ai.user;
    this.cancelCharge();
    if (same && this.ai.userCanKick()) this.pressShoot(power, power < 0.24);
  }

  cancelCharge() {
    this.charge = null;
    this.ai.charging = false;
    if (this.powerEl) this.powerEl.classList.remove('show');
  }

  _updateCharge(dt) {
    this.ai.charging = !!this.charge;
    if (!this.charge) return;
    if (this.charge.agent !== this.ai.user || !this.ai.userCanKick()) { this.cancelCharge(); return; }
    this.charge.time += dt;
    const p = Math.min(1, this.charge.time / CHARGE_TIME);
    this.powerEl.classList.toggle('show', this.charge.time > 0.12);
    this.powerEl.classList.toggle('over', p > 0.9);
    this.powerEl.firstElementChild.style.transform = `scaleX(${p})`;
    if (this.charge.time > CHARGE_TIME + 0.35) this.shootUp();
  }

  /** TIRO con balón (charge de 0 a 1); CENTRO en un córner; BARRIDA si no lo tienes. */
  pressShoot(charge = 0.55, tap = false) {
    if (this.match.state !== 'play' || this.ai.out) return;
    const spot = this.ai.restart;
    if (spot && spot.taker !== this.ai.user) return;
    if (spot && !KICKABLE.includes(spot.type)) {
      if (this.ai.restart.type === 'corner') this.ai.postCross(this.ai.user, 'primer', 0.03);
      else this.pressPass();
      return;
    }
    if (!this.ai.userCanKick()) {
      if (this.ai.duel) return;
      if (this.ai.owner && this.ai.owner.team === this.ai.home) return;
      if (this.ai.userSlide()) this.audio.tackle();
      return;
    }
    if (this.simTime - this.lastKickTime < 0.25) return;
    this.lastKickTime = this.simTime;

    const ball = this.ball.position;
    const dir = this._kickDir();
    const toGoal = HALF_L + ball.z;
    this.after = { x: this._stickX(), t: 0.6 };
    if (spot && spot.type === 'penalty') {
      // El joystick elige el lado; pasarse de fuerza la hace imprecisa
      const wild = 0.6 + Math.max(0, charge - 0.75) * 3.2;
      const x = this.penAim * 3.1 + (Math.random() - 0.5) * 2 * wild;
      const height = 0.3 + charge * 1.7 + Math.max(0, charge - 0.85) * 4 * Math.random();
      this.ai._aimShot(x, -HALF_L, 21 + charge * 8, height);
      this.after = null;
      this.ai.userKicked(true);
      return;
    }
    // Más carga: más fuerte y más alto. Pasarse la manda por arriba
    const { rating } = this.ai.user; // en la carrera cuenta el nivel del que remata
    const level = rating ? Math.max(0, Math.min(5, (rating - 55) / 6)) : this.club ? this.club.levels.shot : 0;
    const power = ((spot ? 19 : 23) + charge * (spot ? 8 : 12)) * (1 + level * 0.015);
    const loft = 1.4 + charge * 4.5;
    const goalAng = Math.atan2(-ball.x, -toGoal);
    const ang = Math.atan2(dir.x, dir.z);
    const diff = Math.abs(Math.atan2(Math.sin(ang - goalAng), Math.cos(ang - goalAng)));
    const near = toGoal > 1 && toGoal < (spot ? 38 : 34) && diff < 0.75;
    if (near && tap && !spot && this.ai.canChip(this.ai.user)) {
      const hit = dir.z < -0.05 ? ball.x + (dir.x / -dir.z) * toGoal : 0;
      this.ai.chip(Math.max(-2.4, Math.min(2.4, hit)), -1, 0.08);
      this.ai.userKicked(true);
      this.say('¡LA PICÓ!');
      return;
    }
    if (near) {
      // Ayuda de puntería: respeta el lado elegido, pero lo mete entre los palos
      const hit = dir.z < -0.05 ? ball.x + (dir.x / -dir.z) * toGoal : Math.sign(dir.x) * 9;
      const x = Math.max(-3.1, Math.min(3.1, hit)) + (Math.random() - 0.5) * (0.35 + toGoal * 0.04) * (0.7 + charge) * (1 - level * 0.07);
      dir.set(x - ball.x, 0, -toGoal);
      const height = 0.35 + charge * 1.5 + Math.random() * 0.35 + (charge > 0.9 ? 0.4 + Math.random() * 1.2 : 0);
      // A media fuerza la coloca con rosca: sale abierta y se cierra hacia el palo. Con todo, va derecha
      const placed = Math.max(0, 1 - Math.abs(charge - 0.45) / 0.35);
      const cross = Math.max(-1, Math.min(1, (x - ball.x) / 6));
      this.ai._spin(curlSpin(-cross * (2 + placed * 6), (-power * toGoal) / dir.length()));
      const v = aim(ball, { x, y: height, z: -HALF_L }, power, this.ballSpin);
      this.ballVel.set(v.x, v.y, v.z);
    } else {
      this.ballVel.set(dir.x * power, loft, dir.z * power);
      this.ai._backspin(10);
    }
    this.ai.userKicked(true);
  }

  /** Joystick de mover, llevado al eje x de la cancha. */
  _stickX() {
    const { move } = this.controls;
    return Math.hypot(move.x, move.y) > 0.3 ? this._cameraRelativeDir(move.x, move.y).x : 0;
  }

  /** Tras el tiro, mover el joystick hacia un lado le da efecto al balón. */
  _updateAfterTouch(dt) {
    const a = this.after;
    if (!a) return;
    a.t -= dt;
    if (a.t <= 0 || this.ai.owner || this.ai.out || this.match.state !== 'play') { this.after = null; return; }
    const { move } = this.controls;
    if (Math.hypot(move.x, move.y) < 0.3) return;
    const bend = Math.max(-1, Math.min(1, this._stickX() - a.x));
    if (Math.abs(bend) < 0.25) return;
    // El efecto queda en el giro del balón, que sigue curvando hasta que lo pierde
    addCurl(this.ballSpin, bend * 26 * dt, this.ballVel.z);
  }

  _kickDir() {
    const { aim, move } = this.controls;
    if (aim.active) return this._cameraRelativeDir(aim.x, aim.y).normalize();
    if (Math.hypot(move.x, move.y) > 0.3) return this._cameraRelativeDir(move.x, move.y).normalize();
    return new BABYLON.Vector3(Math.sin(this.player.rotation.y), 0, Math.cos(this.player.rotation.y));
  }

  start() {
    let last = performance.now();
    this.engine.runRenderLoop(() => {
      const now = performance.now();
      const fps = this._targetFps(now);
      // Margen de 4 ms: la pantalla nunca avisa en el instante exacto
      if (now - last < 1000 / fps - 4) return;
      const dt = Math.min((now - last) / 1000, 0.034);
      last = now;
      this.frame(fps < 10 ? 0 : dt);
      this._watchPerformance(now);
    });
  }

  /** Un cuadro. Con cuadros largos la física avanza en dos pasos: se juega igual a 30 que a 60. */
  frame(dt) {
    const steps = dt > 0.024 ? 2 : 1;
    for (let i = 0; i < steps; i++) this._update(dt / steps);
    this.scene.render();
  }

  /** Cuadros por segundo que valen la pena ahora: dibujar de más solo calienta el teléfono. */
  _targetFps(now) {
    const { state } = this.match;
    if (state !== this.fpsState) { this.fpsState = state; this.fpsSince = now; }
    const full = this.light || this.slow ? 30 : 60;
    const fps = state === 'play' || state === 'goal' ? full
      : state === 'menu' || state === 'intro' || state === 'replay' ? 30
        : now - this.fpsSince < 1500 ? 30 : 4; // pausa y pantallas quietas
    // A 60 las sombras se recalculan cuadro por medio
    const rate = fps > 30 ? 2 : 1;
    if (rate !== this.shadowRate) {
      this.shadowRate = rate;
      this.shadowGenerator.getShadowMap().refreshRate = rate;
    }
    return this.match.choosing ? 4 : fps;
  }

  /** Versión del juego. light (teléfono): 30 cuadros, sin sombras calculadas y estadio quieto. */
  setVersion(light) {
    this.light = light;
    this.slow = false;
    this.perf = null;
    this._setResolution();
    this.scene.shadowsEnabled = !light;
    this._setFinish(!light);
    this.stadium.setLight(light);
    this.spots.setEnabled(light);
  }

  /** Acabado de la versión PC: viñeta suave y sombras nítidas. En el teléfono no se paga. */
  _setFinish(rich) {
    const image = this.scene.imageProcessingConfiguration;
    image.exposure = rich ? 1.08 : 1;
    image.vignetteEnabled = rich;
    image.vignetteWeight = 0.7;
    image.vignetteColor.set(0, 0, 0, 0);
    if (!rich || this.sharp) return;
    this.sharp = true;
    const s = this.shadowGenerator;
    s.mapSize = 2048;
    s.usePercentageCloserFiltering = true;
    s.filteringQuality = BABYLON.ShadowGenerator.QUALITY_MEDIUM;
    this.sun.autoCalcShadowZBounds = true;
    s.bias = 0.003;
    s.normalBias = 0.01;
    s.darkness = 0;
  }

  /** Mancha suave bajo cada jugador y el balón: sin sombras parecerían flotar. Se dibujan todas juntas. */
  _buildSpots() {
    const tex = new BABYLON.DynamicTexture('spotTex', 64, this.scene, true);
    const ctx = tex.getContext();
    const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 31);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    tex.hasAlpha = true;
    tex.update();
    const mat = new BABYLON.StandardMaterial('spotMat', this.scene);
    mat.opacityTexture = tex;
    mat.diffuseColor = mat.specularColor = mat.emissiveColor = BABYLON.Color3.Black();
    mat.disableLighting = true;
    mat.alpha = 0.55;
    this.spots = BABYLON.MeshBuilder.CreateGround('spots', { width: 1, height: 1 }, this.scene);
    this.spots.material = mat;
    this.spots.isPickable = false;
    this.spots.alwaysSelectAsActiveMesh = true;
    const data = new Float32Array((this.everyone.length + 2) * 16);
    this.spots.thinInstanceSetBuffer('matrix', data, 16, false);
    const put = (i, x, z, size) => {
      const k = i * 16;
      data[k] = data[k + 5] = data[k + 10] = size;
      data[k + 12] = x;
      data[k + 13] = 0.045;
      data[k + 14] = z;
      data[k + 15] = 1;
    };
    this.scene.onBeforeRenderObservable.add(() => {
      if (!this.light) return;
      const all = [...this.everyone, this.referee];
      all.forEach((e, i) => put(i, e.root.position.x, e.root.position.z, e.root.isEnabled() ? 1.7 : 0));
      // La del balón se achica con la altura: ayuda a calcular dónde cae
      const p = this.ball.position;
      put(all.length, p.x, p.z, Math.max(0.45, 1 - p.y * 0.07));
      this.spots.thinInstanceBufferUpdated('matrix');
    });
  }

  _setResolution() {
    const dpr = window.devicePixelRatio || 1;
    // Un iPhone (3x) dibuja a 1,5 veces el tamaño de la página; en la versión liviana, a 1,25
    const level = (dpr > 2 ? 2 / dpr : 1) * (this.light ? 1.2 : 1) * (this.blurry || 1);
    if (Math.abs(level - this.engine.getHardwareScalingLevel()) > 1e-3) this.engine.setHardwareScalingLevel(level);
  }

  // Si el teléfono no da abasto (o se calentó), primero baja a 30 cuadros parejos y después el detalle
  _watchPerformance(now) {
    if (!this.perf) this.perf = { from: now + 6000, frames: 0 };
    const p = this.perf;
    if (this.match.state !== 'play') { p.from = now + 1000; p.frames = 0; return; }
    if (now < p.from) return;
    if (document.hidden || now - p.from > 8000) { p.from = now; p.frames = 0; return; }
    p.frames += 1;
    if (now - p.from < 4000) return;
    const fps = (p.frames * 1000) / (now - p.from);
    p.from = now;
    p.frames = 0;
    if (!this.light && !this.slow) { if (fps < 46) this.slow = true; return; }
    if (fps >= 25 || this.blurry) return;
    if (!this.stadium.lowDetail) this.stadium.reduceDetail();
    else { this.blurry = 1.35; this._setResolution(); }
  }

  /** Nombre y energía de quien controlas, y aviso si alguien no da más. */
  _updateEnergy() {
    if (this.demo) return;
    const u = this.ai.user;
    this._label('whoName', this.nameOf(u));
    const pct = Math.round(u.energy * 20) * 5;
    if (pct !== this.whoPct) {
      this.whoPct = pct;
      const bar = document.getElementById('whoBar');
      bar.style.width = `${pct}%`;
      bar.className = pct < 35 ? 'low' : pct < 65 ? 'mid' : '';
    }
    const { home } = this.ai;
    if (!home.subs.length || this.match.half !== 2 || this.tiredSaid === this.match.stats) return;
    const spent = home.agents.find((a) => a.role !== 'GK' && a.energy < 0.35);
    if (spent && this.say(`${this.nameOf(spent)} ESTÁ CANSADO · CAMBIOS EN PAUSA`, true)) this.tiredSaid = this.match.stats;
  }

  _updateRingsAndLegs() {
    this._updateEnergy();
    for (const a of this.ai.home.agents) {
      const look = a.user ? (a.sprinting ? 'sprint' : 'user') : this.ai.receiver === a || this.ai.owner === a ? 'lit' : a.asks ? 'ask' : 'off';
      const ent = a.ent;
      if (ent.ringLook === look) continue;
      ent.ringLook = look;
      const [r, g, b, alpha, size] = {
        user: [0.78, 1.0, 0.27, 0.85, 1],
        sprint: [0.3, 0.85, 1.0, 0.95, 1.2],
        lit: [0.22, 0.74, 0.97, 0.85, 0.8],
        ask: [1, 1, 1, 0.6, 0.75],
        off: [0.1, 0.14, 0.12, 0.25, 0.7]
      }[look];
      ent.ringMat.emissiveColor.set(r, g, b);
      ent.ringMat.alpha = alpha;
      ent.ring.scaling.setAll(size);
      ent.ring.isVisible = look !== 'off';
    }
    for (const a of this.ai.agents) {
      if (a.ent.usingGlb) continue;
      const swing = Math.min(1, Math.hypot(a.vel.x, a.vel.z) / 5) * 0.55;
      const phase = Math.sin(this.simTime * 12) * swing;
      a.ent.legs[0].rotation.x = phase;
      a.ent.legs[1].rotation.x = -phase;
    }

    // Los botones dicen lo que harán
    const { owner, user, home } = this.ai;
    const can = this.ai.userCanKick();
    const keeperHas = owner && owner !== user && owner.team === home;
    const skill = owner === user && !this.ai.restart;
    if (skill !== this.skillShown) {
      this.skillShown = skill;
      document.getElementById('padAim').classList.toggle('skill', skill);
    }
    const mine = this.ai.restart && this.ai.restart.taker === user && this.ai.restart.type;
    const pen = this.demo ? '' : this._onSpot() ? 'pen-kick' : this.ai.duel || (this.ai.restart && this.ai.restart.type === 'penalty') ? 'pen-wait' : '';
    if (pen !== this.penShown) {
      document.body.classList.remove('pen-kick', 'pen-wait');
      if (pen) document.body.classList.add(pen);
      this.penShown = pen;
    }
    const cross = this._crossSpot();
    this._label('lblSprint', cross === 'tiro' ? 'CENTRO' : '2.º PALO');
    if (this.farShown !== !!cross) {
      this.farShown = !!cross;
      document.getElementById('btnSprint').hidden = !cross;
      document.getElementById('btnThrough').hidden = !!cross;
    }
    this._label('lblThrough', mine === 'throw' ? 'SACAR' : can ? 'AL ESPACIO' : keeperHas ? 'PEDIR' : 'PORTERO');
    this._label('lblPass', mine === 'throw' ? 'SACAR' : mine === 'corner' ? 'CORTO' : can ? 'PASE' : keeperHas ? 'PEDIR' : 'CAMBIAR');
    this._label('lblShoot', mine === 'throw' ? 'SACAR' : cross === 'centro' ? '1.er PALO' : can || keeperHas ? 'TIRO' : 'BARRIDA');
  }

  /** Los dos equipos formados en el centro, mirando a la cámara. */
  lineUp() {
    this.ai.release();
    this.everyone.forEach((e) => e.ring.setEnabled(false));
    this.ball.position.set(0, this.ballRadius, 1.6);
    [this.ai.home, this.ai.away].forEach((team, t) => {
      const keeperFirst = [...team.agents].sort((a, b) => (b.role === 'GK') - (a.role === 'GK'));
      keeperFirst.forEach((a, i) => {
        a.pos.x = (t ? -1 : 1) * (1.6 + i * 1.15);
        a.pos.z = 0;
        a.vel.x = a.vel.z = 0;
        a.holding = false;
        a.sliding = a.diveSide = 0;
        a.ent.root.rotation.y = 0;
      });
    });
    this.playerVel.set(0, 0, 0);
    this.referee.signal = null;
    this.referee.stand(0, 0.4, 0, 20);
  }

  _label(id, text) {
    this.labels = this.labels || {};
    if (this.labels[id] === text) return;
    this.labels[id] = text;
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  _goal(byHome) {
    if (this.ai.duel) {
      if (!this.ai.duel.over) this.stadium.celebrate(byHome);
      this.ai.endDuel(true);
      return;
    }
    this.playerVel.set(0, 0, 0);
    this.stadium.celebrate(byHome);
    this.audio.net();
    this.ai.ahead = null;
    for (const a of this.ai.agents) if (a.ent.animator && a.ent.animator.newParty) a.ent.animator.newParty();
    this.referee.sign('point', 1.6, { x: 0, z: 0 });
    const touch = this.ai.lastTouch;
    const mine = touch && (touch.team.name === 'home') === byHome;
    // Si la desvió un defensor, el gol es de quien remató
    const shooter = this.lastShooter && (this.lastShooter.team.name === 'home') === byHome ? this.lastShooter : null;
    this.match.goal(byHome, mine ? touch : shooter);
    const kit = byHome ? homeKitFor(this.club ? this.club.kit : 0, this.rival.kit) : this.rival.kit;
    this.effects.goal(byHome, Math.sign(this.ball.position.z), [kit.shirt, kit.trim], mine ? touch : shooter);
    this.ai.owner = null;
  }

  _update(dt) {
    if (this.match.state === 'replay') {
      if (!this.replay.step(dt)) this.match.endReplay();
      this.stadium.update(dt);
      const b = this.ball.position;
      if (this.replay.kicked) { this.replay.kicked = false; if (b.y < 0.6) this.effects.turf(b.x, b.z, 0, this.replay.end * 2, 16); }
      this.effects.update(dt * this.replay.speed);
      this._updateCamera(dt);
      return;
    }
    if (this.match.state === 'intro') {
      this.match.stepIntro(dt);
      this._animate(dt);
      this.stadium.update(dt);
      this._updateCamera(dt);
      return;
    }
    if (!this.match.update(dt)) {
      this.stadium.update(dt);
      return;
    }
    this.simTime += dt;

    if (this.match.celebrating) {
      this._party(dt);
    } else {
      if (!this.demo) {
        this._updateUser(dt);
        this._updateCharge(dt);
        this._updatePassHold(dt);
        this._updateAfterTouch(dt);
        this.audio.update(dt);
      }
      this.ai.update(dt);
    }
    this._updateRingsAndLegs();
    this._animate(dt);
    this.stadium.update(dt);
    this.effects.update(dt);
    if (!this.demo) {
      const near = Math.max(0, (Math.abs(this.ball.position.z) - 22) / 28);
      this.audio.setExcitement(Math.min(1, near));
    }

    // 3. Física balón
    const prevBallZ = this.ball.position.z;
    step(this.ball.position, this.ballVel, this.ballSpin, dt);
    turn(this.ball.rotationQuaternion, this.ballSpin, dt);

    // Vallas: detienen el balón cuando ya salió del campo
    const p = this.ball.position;
    if (Math.abs(p.x) > 36.2) { p.x = Math.sign(p.x) * 36.2; this.ballVel.x *= -0.35; }
    if (Math.abs(p.z) > HALF_L + 3.8) { p.z = Math.sign(p.z) * (HALF_L + 3.8); this.ballVel.z *= -0.35; }

    this._checkGoalLine(prevBallZ);
    if (!this.match.celebrating && Math.abs(p.x) > this.fieldHalfW + 0.28) this.ai.ballOut(true);

    const toBall = this.ball.position.subtract(this.player.position);
    toBall.y = 0;
    const distToBall = toBall.length();

    // 5. Flecha de apuntado
    if (!this.demo && this.controls.aim.active && distToBall < 4.8) {
      const aimDir = this._cameraRelativeDir(this.controls.aim.x, this.controls.aim.y).normalize();
      const aimAngle = Math.atan2(aimDir.x, aimDir.z);
      this.aimArrow.isVisible = true;
      this.aimArrow.rotation.y = aimAngle;
      this.aimArrow.position.set(
        this.ball.position.x + aimDir.x * 1.5,
        0.07,
        this.ball.position.z + aimDir.z * 1.5
      );
    } else if (!this.demo && this.ai.restart && this.ai.restart.taker === this.ai.user && KICKABLE.includes(this.ai.restart.type)) {
      const yaw = this.player.rotation.y;
      this.aimArrow.isVisible = true;
      this.aimArrow.rotation.y = yaw;
      this.aimArrow.position.set(p.x + Math.sin(yaw) * 1.9, 0.07, p.z + Math.cos(yaw) * 1.9);
    } else {
      this.aimArrow.isVisible = false;
    }

    this._updateCamera(dt);
    if (!this.demo && this.match.recording) this.replay.record(dt);
  }

  /** Festejo: el goleador corre hacia la cámara y los compañeros lo alcanzan. */
  _party(dt) {
    const star = this.match.scorer;
    const run = this.match.goalTimer > 1.5;
    this.ai.agents.forEach((a, i) => {
      if (star && a === star) {
        const to = { x: a.pos.x * 0.97, z: Math.min(a.pos.z + 4, 48.5) };
        if (run) { this.ai._moveTo(a, to, 5.4, dt); return; }
        // De rodillas se desliza un poco antes de quedar quieto
        const k = Math.pow(a.ent.animator && a.ent.animator.party === 3 ? 0.12 : 0.02, dt);
        a.vel.x *= k; a.vel.z *= k;
        a.pos.x += a.vel.x * dt; a.pos.z += a.vel.z * dt;
        a.ent.root.rotation.y *= 0.9; // mira a la cámara
        return;
      }
      if (star && a.team === star.team && a.role !== 'GK') {
        const ang = -Math.PI / 2 + ((i % 6) / 4 - 0.5) * 2.4;
        const spot = { x: star.pos.x + Math.cos(ang) * 2.4, z: star.pos.z + Math.sin(ang) * 1.9 };
        if (Math.hypot(spot.x - a.pos.x, spot.z - a.pos.z) > 0.7) { this.ai._moveTo(a, spot, 7, dt); return; }
        a.ent.root.rotation.y *= 0.9;
      }
      a.vel.x *= 0.9; a.vel.z *= 0.9;
    });
  }

  _updateUser(dt) {
    const u = this.ai.user;
    const move = this._cameraRelativeDir(this.controls.move.x, this.controls.move.y);
    this.ai.userAimX = move.x;
    if (this.ai.restart && this.ai.restart.taker === u) {
      // En un saque solo se elige la dirección
      const aim = this.controls.aim.active ? this._cameraRelativeDir(this.controls.aim.x, this.controls.aim.y) : move;
      if (this.ai.restart.type === 'penalty') {
        if (aim.length() > 0.2) this.penAim = aim.x;
        this.player.rotation.y = Math.PI - Math.atan(this.penAim * 0.31);
      } else if (aim.length() > 0.3) this.player.rotation.y = Math.atan2(aim.x, aim.z);
      this.playerVel.set(0, 0, 0);
      return;
    }
    if (this.ai.duel) { this.playerVel.set(0, 0, 0); return; }
    const hasBall = this.ai.owner === u;
    // Sprint: siempre a fondo, aunque el joystick esté a medio recorrido
    const sprint = this.controls.sprinting && move.length() > 0.2;
    if (sprint) move.normalize();
    // Con el balón se corre apenas menos; el precio es que va más suelto y es más fácil perderlo
    let maxSpeed = sprint ? (hasBall ? 10.9 : 11.4) : (hasBall ? 6.7 : 7.0);
    if (this.club) maxSpeed *= 1 + this.club.levels.speed * 0.012;
    maxSpeed *= this.ai.pace(u);
    if (u.stun > 0) maxSpeed *= u.floor > 0 ? 0.05 : 0.25;
    let desired = move.scale(maxSpeed);
    if (u.skillTime > 0) desired = new BABYLON.Vector3(u.skillDir.x, 0, u.skillDir.z).scale(9.6);
    if (u.sliding > 0) {
      const yaw = this.player.rotation.y;
      desired = new BABYLON.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).scale(5 + u.sliding * 14);
    }
    this.playerVel = BABYLON.Vector3.Lerp(this.playerVel, desired, Math.min(1, dt * (u.sliding > 0 || u.skillTime > 0 ? 25 : 12)));
    const pos = this.player.position;
    pos.x = BABYLON.Scalar.Clamp(pos.x + this.playerVel.x * dt, -this.fieldHalfW, this.fieldHalfW);
    pos.z = BABYLON.Scalar.Clamp(pos.z + this.playerVel.z * dt, -this.fieldHalfL, this.fieldHalfL);

    const speed = Math.hypot(this.playerVel.x, this.playerVel.z);
    if (speed > 0.35 && u.sliding <= 0 && !(u.floor > 0)) {
      const yaw = Math.atan2(this.playerVel.x, this.playerVel.z);
      const rot = this.player.rotation;
      rot.y += Math.atan2(Math.sin(yaw - rot.y), Math.cos(yaw - rot.y)) * Math.min(1, dt * 18);
    }
    u.vel.x = this.playerVel.x;
    u.vel.z = this.playerVel.z;
    u.sprinting = sprint && speed > 7.2;
  }

  /** Gol, palos y red. */
  _checkGoalLine(prevZ) {
    const p = this.ball.position;
    const v = this.ballVel;
    const LINE = HALF_L;
    const side = Math.sign(p.z);
    const ax = Math.abs(p.x);

    if (this.match.celebrating) {
      // El balón queda dentro de la red
      if (Math.abs(p.z) > LINE && ax < 3.9) {
        if (Math.abs(p.z) > LINE + 1.5 && Math.abs(v.z) > 3) this.stadium.shakeNet(p.x, p.y, p.z, Math.abs(v.z));
        if (Math.abs(p.z) > LINE + 1.5) { p.z = side * (LINE + 1.5); v.z *= -0.08; v.x *= 0.3; }
        if (ax > 3.4) { p.x = Math.sign(p.x) * 3.4; v.x *= -0.1; }
      }
      return;
    }
    if (!this.ai.out && !this.ai.restart && Math.abs(prevZ) <= LINE && Math.abs(p.z) > LINE) {
      const inside = ax < 3.5 && p.y < 2.28;
      const frame = !inside && ax < 3.9 && p.y < 2.68;
      if (frame) {
        // Rebota según por qué lado del caño le pegó: puede salir, cruzarse o meterse
        const post = ax >= 3.5;
        const off = Math.max(-0.95, Math.min(0.95, post ? (ax - GOAL_HALF) / 0.24 : (p.y - GOAL_H) / 0.24));
        const nz = -side * Math.sqrt(1 - off * off);
        const nx = post ? off * Math.sign(p.x) : 0;
        const ny = post ? 0 : off;
        const hit = Math.min(0, v.x * nx + v.y * ny + v.z * nz);
        v.x -= 1.65 * hit * nx;
        v.y -= 1.65 * hit * ny;
        v.z -= 1.65 * hit * nz;
        this.ballSpin.scaleInPlace(0.3);
        if (v.z * side > 0) {
          if (off < 0) {
            // ¡Palo y gol!
            if (post) p.x = Math.sign(p.x) * 3.4; else p.y = 2.2;
            this.audio.post();
            this._goal(side < 0);
            return;
          }
          v.z = -side * Math.max(2, Math.abs(v.z) * 0.3);
        }
        p.z = side * (LINE - 0.05);
        this.audio.post();
        this.audio.ooh();
        this.stadium.excite(1.6);
        this.comment.tell('palo', {}, true);
      } else if (inside) {
        this._goal(side < 0);
      } else {
        if (ax < 7 && p.y < 6 && Math.abs(v.z) > 12 && !this.demo) { this.audio.ooh(); this.stadium.excite(1.1); this.cercaText = true; }
        this.ai.ballOut(false);
        if (this.cercaText) { this.cercaText = false; this.comment.tell('cerca', {}, true); }
      }
    } else if (Math.abs(p.z) > LINE && ax < 3.8 && p.y < 2.5) {
      // Balón por fuera de la red: no puede entrar por el costado
      p.x = Math.sign(p.x || 1) * 3.8;
      v.x = Math.sign(p.x) * Math.max(1, Math.abs(v.x) * 0.3);
    }
  }

  /** Cámara de transmisión: desde la tribuna, a lo largo de la cancha. */
  _sideCamera(view, fx, fz, dt) {
    // Deja más cancha por delante del que ataca
    const team = this.ai.lastTeam;
    const ahead = team ? team.dir * 5 : 0;
    this.sideAhead = BABYLON.Scalar.Lerp(this.sideAhead || 0, ahead, Math.min(1, dt * 0.9));
    const z = BABYLON.Scalar.Clamp(fz + this.sideAhead, -41, 41);
    const x = Math.max(fx - view.back, -SIDE_MAX);
    // Cerca de la línea de abajo se apunta más adentro, para no mirar de tan arriba
    return { pos: new BABYLON.Vector3(x, view.height, z), look: new BABYLON.Vector3(Math.max(fx - 3, x + view.back * 0.6), 0, z) };
  }

  _updateCamera(dt) {
    const ball = this.ball.position;
    const star = this.match.state === 'goal' && this.match.scorer;
    let pos;
    let look;
    let rate = 4.5;
    if (this.demo) {
      // Menú: toma lateral de televisión
      pos = new BABYLON.Vector3(31, 11, ball.z * 0.6 + 6);
      look = new BABYLON.Vector3(ball.x * 0.5, 1, ball.z * 0.8);
      rate = 1.2;
    } else if (star) {
      const s = star.pos;
      pos = new BABYLON.Vector3(s.x * 0.95, 2.6, Math.min(s.z + 7.5, 57.5));
      look = new BABYLON.Vector3(s.x, 1.3, s.z);
      rate = 3;
    } else {
      const p = this.player.position;
      // Cuanto más lejos está la jugada, más manda el balón
      const far = Math.hypot(ball.x - p.x, ball.z - p.z);
      const w = 0.45 + Math.min(0.45, Math.max(0, far - 10) / 30);
      const fx = BABYLON.Scalar.Lerp(p.x, ball.x, w);
      const fz = BABYLON.Scalar.Lerp(p.z, ball.z, w);
      const side = SIDE_VIEWS[this.match.camera];
      const c = this.ai.restart;
      // En un córner lo que importa es el área, no el que lo tira
      if (side && c && c.type === 'corner') ({ pos, look } = this._sideCamera(side, c.x * 0.1 - 2, Math.sign(c.z) * 41, dt));
      else if (side) ({ pos, look } = this._sideCamera(side, fx, fz, dt));
      const view = CAMERA_VIEWS[this.match.camera];
      if (view) pos = new BABYLON.Vector3(fx * 0.85, view.height, Math.min(fz + view.back, view.maxZ));
      if (view) look = new BABYLON.Vector3(fx, 1.1, fz - view.ahead);
    }
    // Al esprintar se abre un poco el plano, para sentir la velocidad
    const fov = !this.demo && !star && this.ai.user.sprinting ? 0.82 : 0.75;
    this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 5);
    if (this.match.state === 'replay') {
      const view = this.replay.camera();
      ({ pos, look } = view);
      rate = 7;
      this.camera.fov = view.fov;
      if (view.cut) this.cameraCut = true;
    }
    const film = this.match.state === 'replay' && !this.light && !this.slow;
    this.cinema.use(film, film ? BABYLON.Vector3.Distance(pos, look) : 0, film && this.replay.near ? 1 : 0);
    if (this.match.state === 'intro') {
      ({ pos, look } = this.match.introCamera());
      rate = 60;
    }
    const r = this.ai.restart;
    const behind = this.demo || !SIDE_VIEWS[this.match.camera];
    let shotKind = star ? 'gol' : 'juego';
    if (r && r.type === 'corner' && !this.demo && behind) {
      // En los córners la cámara abre hacia el área
      const s = Math.sign(r.z);
      pos = new BABYLON.Vector3(r.x * 0.45, 15, Math.min(s * 42.5 + 24, 72.5));
      look = new BABYLON.Vector3(r.x * 0.38, 1, s * 43.5);
    }
    if (r && r.type === 'throw' && !this.demo && behind) {
      pos.x = r.x * 0.45;
      look.x = r.x * 0.62;
    }
    if (!this.demo && this.match.state === 'play') {
      if (r && r.type === 'penalty') { this.penTeam = r.taker.team; this.penUntil = this.simTime + 0.9; }
      const pen = this.ai.duel ? this.ai.duel.team : this.simTime < (this.penUntil || 0) ? this.penTeam : null;
      if (pen) {
        // Penal: detrás del que patea, o detrás de tu portero si patea el rival
        pos = pen.human ? new BABYLON.Vector3(1.6, 3, -32.5) : new BABYLON.Vector3(0, 3.4, HALF_L + 6);
        look = pen.human ? new BABYLON.Vector3(0, 1.1, -50.5) : new BABYLON.Vector3(0, 1, 43.5);
        rate = 8;
        shotKind = 'penal';
      } else if (r && r.type === 'freekick' && r.taker.team.human) {
        const d = Math.hypot(r.x, r.z + HALF_L);
        if (d < 42) {
          const bx = r.x / d;
          const bz = (r.z + HALF_L) / d;
          pos = new BABYLON.Vector3(r.x + bx * 9.5, 4.6, r.z + bz * 9.5);
          look = new BABYLON.Vector3(r.x - bx * 12, 1, r.z - bz * 12);
          rate = 8;
          this.freeView = { pos, look, until: this.simTime + 1 };
          shotKind = 'libre';
        }
      } else if (!behind && this.freeView && this.simTime < this.freeView.until) {
        // Se queda un momento detrás del que pateó, para ver a dónde va
        ({ pos } = this.freeView);
        look = new BABYLON.Vector3(ball.x, Math.max(1, ball.y * 0.7), ball.z);
        shotKind = 'libre';
      }
    }
    // Desde el costado, los cambios de toma son cortes, como en televisión
    if (!behind && shotKind !== this.shotKind) this.cameraCut = true;
    this.shotKind = shotKind;
    const shot = this.cardShot;
    if (shot && this.match.state === 'play' && this.simTime > shot.at) {
      // Primer plano del árbitro al mostrar la tarjeta
      const f = this.referee.pos;
      const dx = shot.x - f.x;
      const dz = shot.z - f.z;
      const d = Math.hypot(dx, dz) || 1;
      pos = new BABYLON.Vector3(f.x + (dx / d) * 3 + (dz / d) * 1.3, 1.9, f.z + (dz / d) * 3 - (dx / d) * 1.3);
      look = new BABYLON.Vector3(f.x, 1.85, f.z);
      if (!shot.on) { shot.on = true; this.cameraCut = true; }
    }
    if (this.cameraCut) {
      this.cameraCut = false;
      this.camera.position = pos;
      this.look = look.clone();
    }
    const k = Math.min(1, dt * rate);
    this.camera.position = BABYLON.Vector3.Lerp(this.camera.position, pos, k);
    this.look = this.look ? BABYLON.Vector3.Lerp(this.look, look, Math.min(1, k * 1.6)) : look;
    this.camera.setTarget(this.look);
  }
}
