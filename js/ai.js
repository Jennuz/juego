import { GRAVITY, RADIUS, aim, airSpeed, curlSpin, lob, rollPower, rollTime, step } from './ball.js';
import { BOX_DEPTH, BOX_HALF, HALF_L, HALF_W, SPOT } from './pitch.js';

// IA de equipo. Trabaja solo en el plano x/z y no depende de Babylon.
// "u" es el avance de un equipo: -52,5 = su propio arco, +52,5 = arco rival.

const BURST = 9.8; // carrera a un pase al espacio
const SPRINT = 9.6; // a fondo, sin balón
const RUN = 8;
const JOG = 5.6;
const CONTROL_DIST = 1.3;
const ARRIVE = 9; // rapidez con la que un pase raso llega al compañero
const THROW_LIFT = 3;

export const DIFFICULTIES = {
  facil: { label: 'FÁCIL', speed: 0.86, react: 0.5, error: 0.13, tackle: 0.24, keeper: 3.4, reach: 1.1 },
  normal: { label: 'NORMAL', speed: 1, react: 0.28, error: 0.065, tackle: 0.42, keeper: 4.9, reach: 1.2 },
  dificil: { label: 'DIFÍCIL', speed: 1.1, react: 0.14, error: 0.03, tackle: 0.6, keeper: 5.4, reach: 1.25 }
};

const LEVELS = Object.values(DIFFICULTIES);

/** Habilidad continua: 0 = fácil, 1 = normal, 2 = difícil (admite intermedios y algo más). */
export function skillAt(strength) {
  const s = Math.max(0, Math.min(2.3, strength));
  const i = Math.min(1, Math.floor(s));
  const mix = {};
  for (const k of ['speed', 'react', 'error', 'tackle', 'keeper', 'reach']) {
    mix[k] = LEVELS[i][k] + (LEVELS[i + 1][k] - LEVELS[i][k]) * (s - i);
  }
  return mix;
}

const STYLE = { line: 0, wide: 1, press: 1, pass: 0, dribble: 0, shoot: 0 };

const MATES = { speed: 1, react: 0.2, error: 0.045, tackle: 0.46, keeper: 4.9, reach: 1.25 };

const PENALTY_U = HALF_L - SPOT; // punto de penal
const FREE_RANGE = 36; // desde aquí un tiro libre se defiende con barrera
export const KICKABLE = ['freekick', 'penalty']; // saques que se pueden tirar al arco
const SKILL_TIME = 0.42; // duración de un regate

/** Un rival muy hábil presiona entre dos solo de cerca; si no, sería imposible salir jugando. */
const pressRange = (skill) => Math.max(3, 12 - Math.max(0, skill.tackle - 0.42) * 50);

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hyp = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const noise = () => Math.random() + Math.random() - 1;

function segmentDist(p, a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const t = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
}

export class MatchAI {
  constructor({ ball, ballVel, ballSpin, ballRadius, home, away, onEvent }) {
    this.ball = ball.position;
    this.ballVel = ballVel;
    this.ballSpin = ballSpin;
    this.ballRadius = ballRadius;
    this.onEvent = onEvent || (() => {});

    this.home = this._makeTeam('home', -1, home, { ...MATES });
    this.away = this._makeTeam('away', 1, away, DIFFICULTIES.normal);
    this.home.rival = this.away;
    this.away.rival = this.home;
    this.agents = [...this.home.agents, ...this.away.agents];
    this.user = this.agents.find((a) => a.user);
    this.home.human = true;
    this.switchCd = 0;
    this.offsideRule = true;

    this.kickoff('home');
  }

  _makeTeam(name, dir, specs, skill) {
    const team = { name, dir, skill, style: STYLE, agents: [] };
    team.agents = specs.map(({ ent, role, x, u, user }, idx) => ({
      ent, role, team, user: !!user, idx, who: idx, energy: 1, cards: 0, wall: false,
      pos: ent.root.position,
      vel: { x: 0, z: 0 },
      base: { x, u },
      noControl: 0, tackleCd: 0, stun: 0, skillTime: 0, skillCd: 0,
      think: Math.random() * 0.4,
      spot: null, spotTimer: Math.random() * 0.6,
      plan: null, carryTime: 0, holdTime: 0, shotSeen: 0
    }));
    team.keeper = team.agents.find((a) => a.role === 'GK');
    team.squad = team.agents.slice();
    team.subs = [6, 7, 8];
    return team;
  }

  setRival(strength, style) {
    this.away.skill = skillAt(strength);
    this.away.style = { ...STYLE, ...style };
  }

  /** Partido nuevo: vuelven los expulsados y se borran las tarjetas. */
  resetSquads() {
    for (const team of [this.home, this.away]) {
      team.agents = team.squad.slice();
      const people = team === this.home && this.people; // plantel de la carrera
      team.subs = [6, 7, 8].filter((i) => !people || people[i]);
      for (const a of team.agents) { a.cards = 0; a.who = a.idx; a.ent.root.setEnabled(true); this._rate(a); }
    }
    this.agents = [...this.home.agents, ...this.away.agents];
  }

  // ---------- Cansancio y cambios ----------

  /** Correr cansa, y esprintar mucho más. Se recupera algo cuando el juego está detenido. */
  _tire(dt) {
    if (!this.home.human || this.duel) return;
    const full = this.matchTime || 240;
    const rest = this.out || this.restart;
    for (const a of this.agents) {
      if (a.role === 'GK') continue;
      const v = Math.hypot(a.vel.x, a.vel.z);
      a.energy = rest ? Math.min(1, a.energy + dt * 0.25 / full) : Math.max(0, a.energy - dt * (v / 8) ** 2 * 1.05 / full);
    }
  }

  /** El cansancio se nota, pero nunca impide correr: a lo más un 10 % menos. */
  pace(a) { return (0.9 + 0.1 * Math.min(1, a.energy / 0.55)) * (a.form || 1); }

  /** El nivel de cada uno en la carrera se nota en su velocidad (±5 %) y en su tiro. */
  _rate(a) {
    const p = a.team === this.home && this.people && this.people[a.who];
    a.rating = p ? p.rating : 0;
    a.energy = p && p.fit ? Math.max(0.45, p.fit) : 1; // en la carrera se llega al partido con el físico que se tenga
    a.form = p ? 1 + clamp((p.rating - 62) * 0.002, -0.04, 0.05) : 1;
  }

  /** who: suplente (6 a 8) que entra por el jugador. */
  substitute(a, who) {
    const { team } = a;
    if (!team.subs.includes(who) || !team.agents.includes(a) || a.role === 'GK') return false;
    const left = a.who;
    team.subs = team.subs.filter((s) => s !== who);
    Object.assign(a, { who, cards: 0, stun: 0 });
    this._rate(a);
    if (this.played) this.played.add(who);
    this.onEvent('sub', a, { left });
    return true;
  }

  _sendOff(a) {
    a.team.agents = a.team.agents.filter((b) => b !== a);
    this.agents = this.agents.filter((b) => b !== a);
    a.ent.root.setEnabled(false);
    if (a === this.user) {
      const next = a.team.agents.filter((b) => b.role !== 'GK').sort((b, c) => hyp(b.pos, a.pos) - hyp(c.pos, a.pos))[0];
      this.setUser(next);
    }
  }

  /** Mejoras compradas por el usuario: niveles de 0 a 5. */
  setClub(levels) {
    const s = this.home.skill;
    s.speed = MATES.speed * (1 + levels.speed * 0.012);
    s.tackle = MATES.tackle + levels.defense * 0.03;
    s.userTackle = levels.defense * 0.04;
    s.keeper = MATES.keeper + levels.keeper * 0.14;
    s.reach = MATES.reach + levels.keeper * 0.02;
  }

  /** Coloca a todos en su campo y entrega el saque a un equipo. */
  kickoff(teamName) {
    this.ball.x = 0;
    this.ball.y = this.ballRadius;
    this.ball.z = 0;
    this.release();
    for (const a of this.agents) {
      const u = a.role === 'GK' ? a.base.u : Math.min(a.base.u, -8);
      a.pos.x = a.base.x;
      a.pos.z = u * a.team.dir;
      a.vel.x = a.vel.z = 0;
      a.noControl = a.stun = a.tackleCd = 0;
      a.spot = null;
    }
    const team = this[teamName];
    for (const a of this.agents) { a.holding = false; a.sliding = 0; a.diveSide = 0; a.plan = null; a.boxSpot = null; a.skillTime = a.skillCd = 0; a.wall = false; a.dive = null; a.down = a.floor = a.shove = 0; a.saving = false; }
    const lead = (t) => t.agents.find((a) => a.role === 'MF') || t.agents.find((a) => a.role !== 'GK');
    const taker = lead(team);
    if (this.home.human) this.setUser(lead(this.home));
    taker.pos.x = 0;
    taker.pos.z = -1.2 * team.dir;
    taker.ent.root.rotation.y = team.dir > 0 ? 0 : Math.PI;
    this.lastTeam = team;
    this.kickoffTimer = 1.6;
  }

  /** Deja el balón sin dueño. */
  release() {
    this.owner = null;
    this.receiver = null;
    this.receiverTimer = 0;
    this.out = null; // balón fuera, a la espera del saque
    this.restart = null; // saque listo para hacerse
    this.airBall = false; // centro o pase alto que se puede cabecear
    this.dip = null; // quien espera que baje un centro para tirarse en palomita
    this.duel = null; // lanzamiento de la tanda de penales
    this._spin(0); // efecto del balón
    this.ahead = null; // quiénes estaban adelantados cuando salió el último pase
    this.goalkick = false;
    this.ballVel.x = this.ballVel.y = this.ballVel.z = 0;
    this.lastPasser = null;
  }

  // ---------- Acciones del usuario ----------

  /** Pasa el control a otro jugador del equipo local. */
  setUser(agent) {
    if (agent === this.user && agent.user) return;
    this.user.user = false;
    this.user.sprinting = false;
    this.user.spot = null;
    agent.user = true;
    this.user = agent;
    this.onEvent('switch', agent);
  }

  /** Entrega (o quita) el equipo local al usuario. Sin usuario, juegan las dos IA. */
  setHuman(on) {
    this.home.human = on;
    this.user.user = on;
  }

  /** Cambio manual: el mejor ubicado para llegar al balón, sin repetir el actual. */
  switchPlayer() {
    let best = null;
    let bestD = Infinity;
    for (const a of this.home.agents) {
      if (a === this.user || a.role === 'GK') continue;
      const d = this._switchDist(a);
      if (d < bestD) { bestD = d; best = a; }
    }
    if (best) this.setUser(best);
    this.switchCd = 3;
  }

  _switchDist(a) {
    const p = this.path[this.owner ? 0 : 5];
    // Castiga a los que quedaron detrás de la jugada
    const behind = (a.pos.z - p.z) * a.team.dir;
    return hyp(a.pos, p) + clamp(behind, 0, 8) * 0.5;
  }

  _autoSwitch(dt) {
    this.switchCd = Math.max(0, this.switchCd - dt);
    if (!this.home.human || this.duel || this.switchCd > 0 || this.out || this.restart || this.user.sliding > 0) return;
    if (this.lastTeam === this.home || (this.owner && this.owner.holding)) return;
    const mine = this._switchDist(this.user);
    if (mine < 8) return;
    let best = null;
    let bestD = mine * 0.6;
    for (const a of this.home.agents) {
      if (a === this.user || a.role === 'GK') continue;
      const d = this._switchDist(a);
      if (d < bestD) { bestD = d; best = a; }
    }
    if (best) {
      this.setUser(best);
      this.switchCd = 1.6;
    }
  }

  /** Barrida del usuario. Devuelve false si no puede hacerla ahora. */
  userSlide() {
    const u = this.user;
    if (u.stun > 0 || u.sliding > 0 || this.owner === u || this.out || this.restart) return false;
    u.sliding = 0.5;
    u.tackleCd = 0;
    return true;
  }

  /** Regate: finta veloz hacia un lado que puede dejar sentado al defensor. */
  userSkill(dir) {
    const u = this.user;
    if (this.owner !== u || u.holding || this.out || this.restart || u.skillCd > 0 || u.stun > 0) return false;
    this._skill(u, Math.atan2(dir.x, dir.z));
    return true;
  }

  _skill(a, ang) {
    const diff = ang - a.ent.root.rotation.y;
    const rel = Math.atan2(Math.sin(diff), Math.cos(diff));
    const kind = Math.abs(rel) > 0.5 && Math.abs(rel) < 2 ? 'finta' : 'ruleta';
    a.skillTime = SKILL_TIME;
    a.skillCd = a.user ? 1.5 : 3.5;
    a.skillDir = { x: Math.sin(ang), z: Math.cos(ang) };
    let beaten = 0;
    for (const r of a.team.rival.agents) {
      if (r.role === 'GK' || r.sliding > 0 || hyp(r.pos, a.pos) > 2.9) continue;
      if (Math.random() < 0.95 - r.team.skill.tackle * 0.6) { r.stun = Math.max(r.stun, 0.75); beaten += 1; }
      r.tackleCd = Math.max(r.tackleCd, 0.35);
    }
    this.onEvent('skill', a, { kind, side: Math.sign(rel) || 1, beaten });
  }

  userCanKick() {
    if (this.out) return false;
    if (this.restart) return this.restart.taker === this.user;
    const d = hyp(this.user.pos, this.ball);
    if (this.owner && this.owner !== this.user) return false;
    return d < 2.6 && this.ball.y < 1.6;
  }

  /** Pase del usuario hacia la dirección indicada. Devuelve false si no hay receptor. */
  userPass(dir) {
    let best = null;
    let bestScore = -Infinity;
    for (const m of this.user.team.agents) {
      if (m === this.user) continue;
      const d = hyp(m.pos, this.ball);
      if (d < 2 || d > 45) continue;
      const dot = ((m.pos.x - this.ball.x) * dir.x + (m.pos.z - this.ball.z) * dir.z) / d;
      const pass = this._evalPass(this.user, m);
      // Primero los que están en la dirección pedida; si no hay, el mejor de los demás
      const score = (dot < 0.5 ? -5 : 0) + dot * 2.2 + pass.safety * 0.6 - d * 0.012 - (m.role === 'GK' ? 0.6 : 0)
        + (m.asks ? 0.25 : 0) - (this._isThrow() && d > 22 ? 8 : 0) - (this._isAhead(m) ? 1.3 : 0);
      if (score > bestScore) { bestScore = score; best = pass; }
    }
    if (!best) return false;
    if (this._crossable(this.user, best)) this._cross(this.user, best.mate, 0.02);
    else this._pass(this.user, best, 0.015);
    return true;
  }

  /** Pase largo por arriba hacia la dirección indicada. */
  userLob(dir) {
    const u = this.user;
    let best = null;
    let bestScore = -Infinity;
    for (const m of u.team.agents) {
      if (m === u || m.role === 'GK') continue;
      const d = hyp(m.pos, this.ball);
      if (d < 9 || d > 52) continue;
      const dot = ((m.pos.x - this.ball.x) * dir.x + (m.pos.z - this.ball.z) * dir.z) / d;
      if (dot < 0.55) continue;
      const score = dot * 2.4 + Math.min(d, 34) * 0.025 + Math.min(this._nearest(m.pos, u.team.rival.agents), 6) * 0.06 - (this._isAhead(m) ? 1.3 : 0);
      if (score > bestScore) { bestScore = score; best = m; }
    }
    if (!best) return false;
    const pass = this._evalPass(u, best, true);
    if (this._crossable(u, pass)) this._cross(u, best, 0.02);
    else this._pass(u, pass, 0.015);
    return true;
  }

  /**
   * Pase al espacio: el balón va por delante de un compañero, que corre a buscarlo.
   * dir: hacia dónde apunta el usuario. Devuelve false si no hay a quién.
   */
  userThrough(dir, high = false) {
    const u = this.user;
    const ahead = u.team.dir;
    let best = null;
    let bestScore = -1;
    for (const m of u.team.agents) {
      if (m === u || m.role === 'GK' || m.stun > 0 || this._isAhead(m)) continue;
      const near = hyp(m.pos, this.ball);
      if (near < 3 || near > 45) continue;
      // Carreras posibles: derecho al arco, hacia donde se apunta y siguiendo su propio impulso
      const runs = [{ x: 0, z: ahead }, dir, { x: dir.x * 0.6, z: dir.z * 0.6 + ahead * 0.8 }, { x: -m.pos.x, z: HALF_L * ahead - m.pos.z }];
      if (Math.hypot(m.vel.x, m.vel.z) > 3) runs.push(m.vel);
      for (const r of runs) {
        const len = Math.hypot(r.x, r.z);
        if (len < 0.2 || (r.z * ahead) / len < -0.2) continue;
        for (let lead = 5; lead <= 21; lead += 4) {
          const target = { x: m.pos.x + (r.x / len) * lead, z: m.pos.z + (r.z / len) * lead };
          if (Math.abs(target.x) > HALF_W - 2.5 || Math.abs(target.z) > HALF_L - 5) continue;
          // Raso si se puede; si hay un rival en el camino, por encima
          let pass = null;
          for (const arrive of high ? [0] : [4, 7, 10, 0]) {
            const p = this._evalThrough(m, target, lead, arrive);
            p.worth = p.safety - (arrive || high ? 0 : 0.15);
            if (!pass || p.worth > pass.worth) pass = p;
          }
          const dot = ((target.x - this.ball.x) * dir.x + (target.z - this.ball.z) * dir.z) / (pass.d || 1);
          const gain = clamp((target.z - m.pos.z) * ahead, -5, 18);
          const score = (dot < 0.5 ? -4 : 0) + dot * 2.2 + pass.worth * 3 + gain * 0.03 + this._threat(target, u.team) * 0.6 - pass.d * 0.01;
          if (score > bestScore) { bestScore = score; best = pass; }
        }
      }
    }
    if (!best) return false;
    this._pass(u, best, 0.012);
    best.mate.noControl = 0;
    best.mate.burst = 3.5;
    this.receiverTimer = 4;
    return true;
  }

  /**
   * Fuerza de un pase a un punto vacío y qué tan probable es que el compañero llegue primero.
   * arrive: rapidez con la que llega un pase raso; 0 = por arriba.
   */
  _evalThrough(mate, target, lead, arrive) {
    const high = !arrive;
    const d = hyp(this.ball, target);
    const run = 0.25 + Math.max(0, lead - 0.8) / (BURST * mate.team.skill.speed * this.pace(mate));
    let power;
    let loft = 1;
    let time;
    if (high) {
      loft = clamp(5.8 + (d - 15) * 0.09, 5.8, 8);
      const air = (2 * loft) / GRAVITY;
      power = clamp(airSpeed(Math.max(3, d - 3.5), air), 6, 32);
      time = air + 0.25;
    } else {
      power = rollPower(d, arrive);
      time = rollTime(power, d);
    }
    let margin = 2;
    for (const r of mate.team.rival.agents) {
      const speed = r.role === 'GK' ? 7.5 : 8;
      const reach = 0.2 + Math.max(0, hyp(r.pos, target) - 1) / speed;
      margin = Math.min(margin, reach - Math.max(run, time));
      if (high) continue;
      for (let f = 0.15; f < 0.95; f += 0.16) {
        const p = { x: this.ball.x + (target.x - this.ball.x) * f, z: this.ball.z + (target.z - this.ball.z) * f };
        margin = Math.min(margin, 0.1 + Math.max(0, hyp(r.pos, p) - 1.1) / speed - rollTime(power, d * f));
      }
    }
    // Lo ideal es que balón y compañero lleguen casi juntos
    const late = Math.max(0, run - time - 0.5);
    const safety = clamp((margin + 0.3) / 0.8, 0, 1) * clamp(1 - late * 0.7, 0.15, 1);
    return { mate, target, power, loft, safety, d };
  }

  /** ¿El portero rival está adelantado como para picarla? */
  canChip(a) {
    const k = a.team.rival.keeper;
    const goal = { x: 0, z: HALF_L * a.team.dir };
    const d = hyp(a.pos, goal);
    return hyp(k.pos, goal) > 3.6 && d > 8 && d < 30 && hyp(k.pos, goal) < d && hyp(k.pos, a.pos) > 2.2;
  }

  /** Picada: sube por encima del portero y cae dentro del arco. */
  chip(x, dir, error) {
    const goalZ = HALF_L * dir;
    const d = Math.hypot(x - this.ball.x, goalZ - this.ball.z);
    const t = clamp(0.85 + d * 0.022, 1, 1.5);
    const vy = (1.1 - this.ball.y + 0.5 * GRAVITY * t * t) / t;
    Object.assign(this.ballVel, lob(this.ball, x + noise() * error * 12, goalZ, vy, 1.1));
    this.ballVel.y += noise() * error * 5;
    this._backspin(12);
    // El portero venía saliendo: tarda en darse vuelta
    const k2 = (dir > 0 ? this.home : this.away).keeper;
    k2.stun = Math.max(k2.stun, 0.36);
  }

  userKicked(isShot) {
    this._kicked(this.user);
    if (isShot) this.onEvent('shot', this.user);
  }

  /** Compañeros libres que levantan la mano para que el usuario se la pase: a lo más dos. */
  _askForBall(dt) {
    this.askTimer = (this.askTimer || 0) - dt;
    const u = this.user;
    const on = this.home.human && this.owner === u && !this.restart && !this.out && !this.duel;
    if (!on) { if (this.asking) { for (const a of this.agents) a.asks = false; this.asking = false; } return; }
    if (this.askTimer > 0) return;
    this.askTimer = 0.35;
    const free = [];
    for (const m of u.team.agents) {
      if (m === u || m.role === 'GK' || m.stun > 0) continue;
      const d = hyp(m.pos, u.pos);
      const room = this._nearest(m.pos, u.team.rival.agents);
      // Al que ya la estaba pidiendo se le exige menos, para que no suba y baje la mano
      if (d < 7 || d > 36 || room < (m.asks ? 3.4 : 4.6) || this._isAhead(m)) continue;
      if (this._laneClear(this.ball, m.pos, u.team) < (m.asks ? 0.35 : 0.55)) continue;
      const gain = (m.pos.z - u.pos.z) * u.team.dir;
      const score = this._threat(m.pos, u.team) + Math.min(room, 10) * 0.05 + gain * 0.015 + (m.asks ? 0.15 : 0);
      if (gain > -6) free.push({ m, score });
    }
    free.sort((a, b) => b.score - a.score);
    // El segundo solo si está en otra parte de la cancha
    const two = free.slice(0, 1).concat(free.slice(1).filter((f) => hyp(f.m.pos, free[0].m.pos) > 9).slice(0, 1));
    for (const m of u.team.agents) m.asks = two.some((f) => f.m === m);
    this.asking = free.length > 0;
  }

  /** El usuario pide el balón a un compañero. */
  callForPass() {
    const o = this.owner;
    if (!o || o.user || o.team !== this.user.team || this.restart) return false;
    this._pass(o, this._evalPass(o, this.user), o.team.skill.error);
    return true;
  }

  // ---------- Bucle principal ----------

  update(dt) {
    this.kickoffTimer = Math.max(0, this.kickoffTimer - dt);
    this.receiverTimer -= dt;
    this.clashCd = Math.max(0, (this.clashCd || 0) - dt);
    this._tire(dt);
    if (this.receiverTimer <= 0) this.receiver = null;
    for (const a of this.agents) {
      a.noControl = Math.max(0, a.noControl - dt);
      a.tackleCd = Math.max(0, a.tackleCd - dt);
      a.stun = Math.max(0, a.stun - dt);
      a.down = Math.max(0, (a.down || 0) - dt);
      a.floor = Math.max(0, (a.floor || 0) - dt); // tendido: no gira ni corre
      a.burst = this.receiver === a ? Math.max(0, (a.burst || 0) - dt) : 0; // pica a buscar un pase al espacio
      a.shove = 0;
      a.skillTime = this.owner === a ? Math.max(0, a.skillTime - dt) : 0;
      a.skillCd = Math.max(0, a.skillCd - dt);
      a.diveSide = 0;
      if (a.sliding > 0) {
        a.sliding = Math.max(0, a.sliding - dt);
        // Barrerse sin llegar al balón te deja un momento en el suelo
        if (a.sliding === 0 && this.owner !== a) a.stun = 0.55;
      }
    }

    if (this.out) {
      this.out.timer -= dt;
      if (this.out.timer <= 0) this._placeRestart();
    } else if (!this.restart) this._updateOwner();
    if (this.airBall && this.ball.y < 0.6 && this.ballVel.y < 0) this.airBall = false;
    this._predictBall();
    this._autoSwitch(dt);

    for (const team of [this.home, this.away]) {
      team.line = this._offsideLine(team);
      this._updateTeam(team, dt);
    }
    this._separate();
    this._askForBall(dt);
    if (this.restart) this._updateRestart(dt);
    else if (this.owner) this._carryBall(this.owner, dt);
    if (this.duel && this.duel.kicked && !this.duel.over) {
      this.duel.time += dt;
      if (this.duel.time > 3 || (this.duel.time > 0.4 && Math.hypot(this.ballVel.x, this.ballVel.z) < 1)) this.endDuel(false);
    }
  }

  // ---------- Fuera de juego ----------

  /** Hasta dónde puede adelantarse un equipo (en su dirección de ataque). */
  _offsideLine(team) {
    if (!this.offsideRule || this.duel) return 99;
    const us = team.rival.agents.map((a) => a.pos.z * team.dir).sort((a, b) => b - a);
    return Math.max(us[1] ?? 0, this.ball.z * team.dir, 0);
  }

  /** ¿Estaría en fuera de juego si le pasaran ahora? */
  _isAhead(a) {
    if (this.goalkick || (this.restart && this.restart.type !== 'freekick')) return false;
    return a.role !== 'GK' && a.pos.z * a.team.dir > this._offsideLine(a.team) + 0.35;
  }

  _offside(a) {
    const team = a.team.rival;
    const line = this.ahead.line * a.team.dir;
    for (const b of this.agents) { b.sliding = 0; b.boxSpot = null; }
    this.owner = this.receiver = this.ahead = null;
    this._spin(0);
    this.airBall = false;
    this.lastTeam = team;
    this.ballVel.x = this.ballVel.y = this.ballVel.z = 0;
    const spot = { x: clamp(a.pos.x, -32, 32), z: clamp(a.pos.z, -46.5, 46.5) };
    const taker = team.agents.filter((b) => b.role !== 'GK').reduce((m, b) => (hyp(b.pos, spot) < hyp(m.pos, spot) ? b : m));
    this.out = { type: 'freekick', team, taker, ...spot, timer: 1.7 };
    this.onEvent('offside', a, { line });
  }

  // ---------- Tanda de penales ----------

  startDuel(team, turn) {
    this.release();
    const field = team.agents.filter((a) => a.role !== 'GK').sort((a, b) => b.base.u - a.base.u);
    const taker = field[turn % field.length];
    const keeper = team.rival.keeper;
    this.agents.forEach((a, i) => {
      a.pos.x = (i - (this.agents.length - 1) / 2) * 1.5;
      a.pos.z = 0;
      a.vel.x = a.vel.z = 0;
      a.ent.root.rotation.y = team.dir > 0 ? 0 : Math.PI;
      a.noControl = a.stun = a.sliding = a.diveSide = a.skillTime = 0;
      a.holding = a.wall = false;
      a.boxSpot = a.dive = null;
      a.down = a.floor = 0;
      a.saving = false;
    });
    keeper.pos.x = 0;
    keeper.pos.z = (HALF_L - 0.5) * team.dir;
    keeper.ent.root.rotation.y = team.dir > 0 ? Math.PI : 0;
    this.duel = { team, taker, keeper, time: 0, kicked: false, over: false };
    this.lastTeam = team;
    this._penaltySpot(taker);
    this.setUser(team.human ? taker : this.home.keeper);
    this.onEvent('cut', taker);
  }

  endDuel(scored) {
    if (!this.duel || this.duel.over) return;
    this.duel.over = true;
    this.onEvent('duel', this.duel.taker, scored);
  }

  _penaltySpot(taker) {
    const d = taker.team.dir;
    this.restart = { type: 'penalty', taker, x: 0, z: PENALTY_U * d, time: 0, wait: 1.6 + Math.random() * 0.8 };
    this.owner = taker;
    this.lastTouch = taker;
    taker.vel.x = taker.vel.z = 0;
    taker.ent.root.rotation.y = d > 0 ? 0 : Math.PI;
  }

  // ---------- Faltas ----------

  /** Una entrada fallida puede ser falta. Por detrás y barriéndose, mucho más. */
  _foul(a, victim) {
    if (!this.home.human || a.role === 'GK' || this.duel) return false;
    const yaw = victim.ent.root.rotation.y;
    const d = hyp(a.pos, victim.pos) || 1;
    const behind = Math.max(0, ((victim.pos.x - a.pos.x) * Math.sin(yaw) + (victim.pos.z - a.pos.z) * Math.cos(yaw)) / d);
    const slide = a.sliding > 0;
    const box = this._inBox(a.team, victim.pos);
    // Los rivales no se barren: sus faltas vienen de los choques
    const clash = a.team.human ? 0.04 + behind * 0.05 : 0.13 + behind * 0.1;
    const risk = (slide ? 0.4 + behind * 0.35 : clash) * (box ? 0.55 : 1);
    if (Math.random() > risk) return false;

    const team = victim.team;
    const goal = { x: 0, z: HALF_L * team.dir };
    const toGoal = hyp(victim.pos, goal);
    const lastMan = toGoal < 32 && !a.team.agents.some((b) => b !== a && b.role !== 'GK' && hyp(b.pos, goal) < toGoal);
    const luck = Math.random();
    let card = null;
    if (slide && lastMan && behind > 0.3 && luck < 0.5) card = 'red';
    else if (luck < (slide ? 0.18 + behind * 0.3 : 0.12) + (lastMan ? 0.25 : 0)) card = 'yellow';
    const canLose = a.team.agents.length > 4; // nunca menos de tres en la cancha
    if (card === 'red' && !canLose) card = 'yellow';
    if (card === 'yellow') {
      // Un choque sin barrida nunca te deja con uno menos
      if (a.cards >= 1 && (!canLose || (a.team.human && !slide))) card = null;
      else { a.cards += 1; if (a.cards > 1) card = 'second'; }
    }

    for (const b of this.agents) { b.sliding = 0; b.boxSpot = null; }
    victim.stun = 1.5;
    this.owner = this.receiver = null;
    this._spin(0);
    this.airBall = false;
    this.lastTeam = team;
    this.ballVel.x = this.ballVel.y = this.ballVel.z = 0;
    const field = team.agents.filter((b) => b.role !== 'GK');
    const taker = box ? field.reduce((m, b) => (b.base.u > m.base.u ? b : m)) : victim.role === 'GK' ? field[0] : victim;
    this.out = {
      type: box ? 'penalty' : 'freekick', team, taker,
      x: box ? 0 : clamp(victim.pos.x, -32.5, 32.5),
      z: box ? PENALTY_U * team.dir : clamp(victim.pos.z, -47.5, 47.5),
      timer: card ? 2.7 : 1.7
    };
    this.onEvent('foul', a, { victim, card, penalty: box });
    if (card === 'red' || card === 'second') this._sendOff(a);
    return true;
  }

  /** Coloca barrera, rematadores y marcas para un tiro libre. */
  _placeFreeKick(team, taker, x, z) {
    const d = team.dir;
    const goal = { x: 0, z: HALF_L * d };
    const dist = hyp({ x, z }, goal);
    taker.ent.root.rotation.y = dist < 42 ? Math.atan2(-x, goal.z - z) : Math.atan2(0, d);
    if (dist > FREE_RANGE) return;
    const put = (a, px, pz) => {
      a.pos.x = px; a.pos.z = pz; a.vel.x = a.vel.z = 0;
      a.boxSpot = { x: px, z: pz };
    };
    const gx = -x / dist;
    const gz = (goal.z - z) / dist;
    const rivals = team.rival.agents.filter((a) => a.role !== 'GK').sort((a, b) => hyp(a.pos, { x, z }) - hyp(b.pos, { x, z }));
    const size = Math.min(rivals.length - 1, dist < 26 ? 3 : 2);
    rivals.splice(0, size).forEach((a, i) => {
      const o = (i - (size - 1) / 2) * 0.96;
      put(a, x + gx * 7.3 - gz * o, z + gz * 7.3 + gx * o);
      a.wall = true;
      a.ent.root.rotation.y = Math.atan2(-gx, -gz);
    });
    const spots = [[-6, 42.5], [6, 42.5], [-11, 37.5], [11, 37.5]];
    team.agents.filter((a) => a !== taker && a.role !== 'GK').sort((a, b) => b.base.u - a.base.u).forEach((a, i) => {
      const [sx, su] = spots[i % 4];
      if (Math.hypot(sx - x, su * d - z) > 5) put(a, sx, su * d);
      if (rivals[i]) put(rivals[i], sx * 0.8, (su + 2.2) * d);
    });
    team.rival.keeper.pos.x = clamp(x * 0.05, -1, 1);
    team.rival.keeper.pos.z = (HALF_L - 1.6) * d;
  }

  _placePenalty(team, taker) {
    const d = team.dir;
    let i = 0;
    for (const a of this.agents) {
      if (a === taker || a.role === 'GK') continue;
      a.pos.x = (i - 3.5) * 3.2;
      a.pos.z = (33.8 - (i % 2) * 1.5) * d;
      a.vel.x = a.vel.z = 0;
      a.boxSpot = { x: a.pos.x, z: a.pos.z };
      i += 1;
    }
    const k = team.rival.keeper;
    k.pos.x = 0;
    k.pos.z = (HALF_L - 0.5) * d;
  }

  /** La IA lanza el penal. */
  _penaltyShot(t) {
    const d = t.team.dir;
    const x = (Math.random() < 0.5 ? -1 : 1) * (1.5 + Math.random() * 1.7) + noise() * t.team.skill.error * 9;
    this._aimShot(x, HALF_L * d, 24 + Math.random() * 4, 0.3 + Math.random() * 1.7);
    this._kicked(t);
    this.onEvent('shot', t);
  }

  /** La IA tira un libre directo con efecto, por encima o por fuera de la barrera. */
  _freeShot(t) {
    const d = t.team.dir;
    const k = t.team.rival.keeper;
    const e = t.team.skill.error;
    const x = (k.pos.x > 0 ? -1 : 1) * (1.6 + Math.random() * 1.3) + noise() * (0.9 + e * 16);
    const power = 21 + Math.random() * 2;
    const ax = (Math.random() < 0.5 ? -1 : 1) * (4 + Math.random() * 5);
    this._aimShot(x, HALF_L * d, power, 1.1 + Math.random() * 1.1 + Math.max(0, noise()) * e * 12, ax);
    this._kicked(t);
    this.onEvent('shot', t);
  }

  /** Velocidad para pasar por (x, goalZ) a la altura indicada. bend: aceleración lateral (efecto), en el eje x. */
  _aimShot(x, goalZ, power, height, bend = 0) {
    const d = Math.hypot(x - this.ball.x, goalZ - this.ball.z) || 1;
    this._spin(bend ? curlSpin(bend, (power * (goalZ - this.ball.z)) / d) : 0);
    Object.assign(this.ballVel, aim(this.ball, { x, y: height, z: goalZ }, power, this.ballSpin));
  }

  /** Deja el balón sin giro, salvo el lateral pedido. */
  _spin(side) {
    this.ballSpin.x = this.ballSpin.z = 0;
    this.ballSpin.y = side;
  }

  /** Giro hacia atrás: el balón flota y frena al botar. Negativo: rueda hacia delante. */
  _backspin(rate) {
    const v = this.ballVel;
    const d = Math.hypot(v.x, v.z) || 1;
    this.ballSpin.x = (-v.z / d) * rate;
    this.ballSpin.z = (v.x / d) * rate;
    this.ballSpin.y = 0;
  }

  /** El portero elige lado en un penal. El usuario lo decide con el joystick. */
  _guessPenalty(kicker) {
    const k = kicker.team.rival.keeper;
    const real = this.ball.x + (this.ballVel.x / (Math.abs(this.ballVel.z) || 1)) * (HALF_L - PENALTY_U);
    const aim = this.userAimX || 0;
    let x;
    if (k.team.human && Math.abs(aim) > 0.3) {
      x = Math.sign(aim) === Math.sign(real) && Math.abs(real) > 0.5 ? real : Math.sign(aim) * 2.4;
    } else x = Math.random() < 0.3 ? real : [-2.4, 2.4, 0][Math.floor(Math.random() * 3)];
    k.dive = { x: clamp(x, -3.2, 3.2), t: 1 };
  }

  _setOwner(a) {
    if (this.ahead && this.ahead.who.has(a)) { this._offside(a); return; }
    this.ahead = null;
    const changed = this.lastTeam !== a.team;
    if (this.receiver === a) this.onEvent('passCompleted', a);
    else if (changed) this.onEvent('turnover', a);
    this.owner = a;
    this.lastTeam = a.team;
    this.lastTouch = a;
    this.receiver = null;
    this.airBall = false;
    this._spin(0);
    for (const b of this.agents) { b.boxSpot = null; b.wall = false; }
    a.sliding = 0;
    if (a.team.human && !a.user && a.role !== 'GK') this.setUser(a);
    a.carryTime = 0;
    a.holdTime = 0;
    a.plan = null;
    a.think = a.team.skill.react * (0.6 + Math.random() * 0.6);
  }

  _updateOwner() {
    const o = this.owner;
    if (this.duel) {
      // En la tanda solo importa el portero
      const k = this.duel.keeper;
      if (!this.duel.over && !o && k.noControl <= 0 && this._reaches(k, hyp(k.pos, this.ball))) {
        this._keeperTouch(k);
        this.endDuel(false);
      }
      return;
    }
    if (o) {
      if (o.role === 'GK' && o.holding) return;
      if (hyp(o.pos, this.ball) > 2.4 || this.ball.y > 1.4) this.owner = null;
    }

    if (this.owner) {
      // Entradas de los rivales cercanos
      for (const a of this.owner.team.rival.agents) {
        if (a.tackleCd > 0 || a.stun > 0 || hyp(a.pos, this.ball) > (a.sliding > 0 ? 1.8 : 1.25)) continue;
        this._tackle(a, this.owner);
        if (!this.owner || this.owner === a) break;
      }
      return;
    }

    if (this.airBall && this._tryHeader()) return;

    let best = null;
    let bestD = Infinity;
    const pace = Math.hypot(this.ballVel.x, this.ballVel.z);
    for (const a of this.agents) {
      if (a.noControl > 0 || a.stun > 0) continue;
      const d = hyp(a.pos, this.ball);
      if (a.wall && pace > 12) {
        // La barrera tapa con todo el cuerpo
        if (d < 0.62 && this.ball.y < 1.9) { this._deflect(a, pace); return; }
        continue;
      }
      if (a.role === 'GK' && this._inBox(a.team, this.ball)) {
        if (this._reaches(a, d)) { this._keeperTouch(a); return; }
        continue;
      }
      if (d < CONTROL_DIST && this.ball.y < (pace < 16 && a.role !== 'GK' ? 1.38 : 1.0) && d < bestD) { bestD = d; best = a; }
    }
    if (!best) return;

    const speed = Math.hypot(this.ballVel.x, this.ballVel.z);
    if (speed > 21 && best !== this.receiver) {
      this._deflect(best, speed);
      return;
    }
    const chest = this.ball.y > 1;
    const height = this.ball.y;
    const calm = speed > 6 && best.role !== 'GK' && hyp(best.vel, { x: 0, z: 0 }) < 4.5;
    this._setOwner(best);
    if (chest && this.owner === best) {
      // Lo baja con el pecho
      this.ballVel.x = best.vel.x;
      this.ballVel.z = best.vel.z;
      this.ballVel.y = -1;
      this.onEvent('chest', best);
    } else if (calm && this.owner === best) {
      this.onEvent('control', best, height > 0.5 ? 'rodilla' : 'suelo');
    }
  }

  /** Demasiado fuerte para controlarlo: bloqueo. */
  _deflect(a, speed) {
    const ang = Math.atan2(-this.ballVel.x, -this.ballVel.z) + noise() * 1.1;
    this.ballVel.x = Math.sin(ang) * speed * 0.28;
    this.ballVel.z = Math.cos(ang) * speed * 0.28;
    this.ballVel.y = 2;
    a.noControl = 0.25;
    this.lastTouch = a;
    this.receiver = this.ahead = null;
    this._spin(0);
    for (const b of this.agents) { b.wall = false; b.boxSpot = null; }
    this.onEvent('block', a);
  }

  /** Balón alto al alcance de la cabeza: remate, despeje o bajada. */
  _tryHeader() {
    const y = this.ball.y;
    if (this.dip && (y < 1.15 || this.ballVel.y > 0 || this.dip.stun > 0)) this.dip = null;
    if (y < 1.15 || y > 2.5) return false;
    // Alguien dejó que bajara para tirarse en palomita
    if (!this.dip && !this.dipSeen && y > 1.7 && this.ballVel.y < -1.5) {
      this.dipSeen = true;
      this.dip = this._diver();
    }
    if (this.dip && y > 1.5) {
      // Se lanza hacia donde va a bajar
      const { pos, vel } = this.dip;
      const d = hyp(pos, this.dipAt) || 1;
      vel.x = ((this.dipAt.x - pos.x) / d) * Math.min(8, d * 8);
      vel.z = ((this.dipAt.z - pos.z) / d) * Math.min(8, d * 8);
      return false;
    }
    const diver = this.dip && hyp(this.dip.pos, this.ball) < 2.1 ? this.dip : null;
    this.dip = null;
    let best = null;
    let bestD = Infinity;
    for (const a of this.agents) {
      if (a.noControl > 0 || a.stun > 0 || a.role === 'GK') continue;
      const d = hyp(a.pos, this.ball);
      if (d > 1.15) continue;
      // En medio campo solo se salta si hay disputa; si no, se espera que baje
      const au = a.pos.z * a.team.dir;
      const inZone = au < -28 || Math.hypot(a.pos.x, HALF_L - au) < 17;
      if (!inZone && this._nearest(a.pos, a.team.rival.agents) > 1.6) continue;
      // El defensor que marca llega mejor perfilado
      const score = d + Math.random() * 0.6 - (au < -28 ? 0.25 : 0);
      if (score < bestD) { bestD = score; best = a; }
    }
    if (diver) best = diver;
    if (!best) return false;
    if (this.ahead && this.ahead.who.has(best)) { this._offside(best); return true; }
    this.ahead = null;

    const dir = best.team.dir;
    const u = best.pos.z * dir;
    const toGoal = Math.hypot(best.pos.x, HALF_L - u);
    const v = this.ballVel;
    this.airBall = false;
    if (toGoal < 17) {
      // Remate de cabeza
      const keeper = best.team.rival.keeper;
      const side = best.user && Math.abs(this.userAimX || 0) > 0.3
        ? Math.sign(this.userAimX) : (keeper.pos.x > 0 ? -1 : 1);
      const x = side * 2.1 + noise() * (1.7 + toGoal * 0.16);
      const ang = Math.atan2(x - this.ball.x, HALF_L * dir - this.ball.z);
      const power = 13 + Math.random() * 4;
      v.x = Math.sin(ang) * power;
      v.z = Math.cos(ang) * power;
      v.y = 0.5 + Math.random() * 3.6;
      const stunt = diver ? 'palomita' : this._stunt(best, ang, y, toGoal);
      if (diver) { best.vel.x = Math.sin(ang) * 5; best.vel.z = Math.cos(ang) * 5; best.ent.root.rotation.y = ang; }
      this._kicked(best, 'header', stunt);
      if (stunt) best.stun = best.floor = stunt === 'palomita' ? 1.45 : 1.15;
      this.onEvent('shot', best);
      return true;
    }
    if (u < -28) {
      // Despeje
      v.x = (Math.sign(best.pos.x) || 1) * (3 + Math.random() * 6);
      v.z = dir * (13 + Math.random() * 4);
      v.y = 5;
      this._kicked(best, 'header');
      return true;
    }
    // La baja al pie
    v.x = best.vel.x * 0.8;
    v.z = best.vel.z * 0.8 + dir * 1.5;
    v.y = -2;
    this.lastTouch = best;
    this.onEvent('header', best);
    return true;
  }

  /** Atacante que puede tirarse de cabeza donde el centro baja a media altura. */
  _diver() {
    const v = this.ballVel;
    const t = (v.y + Math.sqrt(v.y * v.y + 2 * GRAVITY * (this.ball.y - 1.45))) / GRAVITY;
    const at = { x: this.ball.x + v.x * t, z: this.ball.z + v.z * t };
    const team = this.lastTeam;
    if (!team || Math.random() < 0.4 || this._nearest(at, team.rival.agents) < 0.9) return null;
    for (const a of team.agents) {
      if (a.role === 'GK' || a.stun > 0 || a.noControl > 0 || (this.ahead && this.ahead.who.has(a))) continue;
      const d = hyp(a.pos, at);
      if (d < 2.9 && Math.hypot(at.x, HALF_L - at.z * team.dir) < 14) { this.dipAt = at; return a; }
    }
    return null;
  }

  /** Un remate de área puede salir de palomita o de chilena, según cómo llega el cuerpo. */
  _stunt(a, ang, y, toGoal) {
    const yaw = a.ent.root.rotation.y;
    const facing = Math.cos(ang - yaw);
    const speed = Math.hypot(a.vel.x, a.vel.z);
    if (y < 1.6 && facing > 0.75 && speed > 3.5) return 'palomita';
    if (y > 1.5 && facing < -0.55 && toGoal < 14 && speed < 4.5 && Math.random() < 0.3) return 'chilena';
    return null;
  }

  // ---------- Saques ----------

  _isThrow() {
    return !!this.restart && this.restart.type === 'throw';
  }

  /** El balón salió del campo. */
  ballOut(overSide) {
    if (this.duel) { if (this.duel.kicked) this.endDuel(false); return; }
    if (this.out || this.restart) return;
    const last = this.lastTouch ? this.lastTouch.team : this.lastTeam;
    const team = last.rival;
    let type = 'throw';
    let x = Math.sign(this.ball.x) * HALF_W;
    let z = clamp(this.ball.z, -HALF_L + 2, HALF_L - 2);
    if (!overSide) {
      const end = Math.sign(this.ball.z); // fondo por el que salió
      const defending = end === -this.home.dir ? this.home : this.away;
      if (last === defending) {
        type = 'corner';
        x = (Math.sign(this.ball.x) || 1) * (HALF_W - 0.3);
        z = end * (HALF_L - 0.3);
      } else type = 'goalkick';
    }
    this.owner = null;
    this.receiver = null;
    this._spin(0);
    this.airBall = false;
    this.lastTeam = team;
    const field = team.agents.filter((a) => a.role !== 'GK');
    const spot = { x, z };
    const taker = type === 'goalkick' ? team.keeper
      : field.reduce((m, a) => (hyp(a.pos, spot) < hyp(m.pos, spot) ? a : m));
    for (const a of this.agents) { a.sliding = 0; a.stun = 0; a.boxSpot = null; a.wall = false; }
    if (type === 'throw') {
      // Dos compañeros se acercan a recibir
      const s = Math.sign(x);
      const spots = [{ x: x - s * 7, z: z + team.dir * 7 }, { x: x - s * 9, z: z - team.dir * 5 }];
      const free = field.filter((a) => a !== taker);
      for (const sp of spots) {
        sp.z = clamp(sp.z, -48.5, 48.5);
        free.sort((a, b) => hyp(a.pos, sp) - hyp(b.pos, sp));
        const mate = free.shift();
        if (mate) mate.boxSpot = sp;
      }
    }
    this.out = { type, team, taker, x, z, timer: type === 'throw' ? 0.9 : 1.2 };
    this.onEvent('out', taker, type);
  }

  _placeRestart() {
    const { type, team, taker, x, z } = this.out;
    this.out = null;
    this.ballVel.x = this.ballVel.y = this.ballVel.z = 0;
    const side = Math.sign(x);
    let jump = type !== 'throw';
    for (const a of this.agents) { a.stun = a.sliding = 0; }

    if (type === 'goalkick') {
      taker.pos.x = 0;
      taker.pos.z = (-HALF_L + 5.5) * team.dir;
      this.onEvent('cut', taker);
      this._setOwner(taker);
      taker.holding = true;
      this.goalkick = true;
      return;
    }
    if (type === 'penalty') {
      this._placePenalty(team, taker);
      this.onEvent('cut', taker);
      this._penaltySpot(taker);
      if (this.home.human && team === this.home) this.setUser(taker);
      return;
    }
    if (type === 'freekick') {
      this._placeFreeKick(team, taker, x, z);
      this.onEvent('cut', taker);
      this.restart = { type, taker, x, z, time: 0, wait: 1.3 + Math.random() * 0.7 };
      this.owner = taker;
      this.lastTouch = taker;
      taker.vel.x = taker.vel.z = 0;
      if (this.home.human && team === this.home) this.setUser(taker);
      return;
    }
    if (type === 'corner') {
      // Cada uno a su sitio en el área
      const d = team.dir;
      const attack = [[-side * 4, 44.5], [side * 2.5, 46.5], [-side * 1, 40.5], [-side * 13, 29.5]];
      const defend = [[side * 3, 49], [-side * 3, 47], [side * 1.5, 44], [-side * 6, 42], [side * 9, 38.5]];
      const line = (agents, spots) => {
        const free = agents.filter((a) => a !== taker && a.role !== 'GK');
        free.sort((a, b) => b.base.u - a.base.u);
        free.forEach((a, i) => {
          const [sx, su] = spots[i % spots.length];
          a.pos.x = sx + noise();
          a.pos.z = (su + noise()) * d;
          a.vel.x = a.vel.z = 0;
          a.boxSpot = { x: a.pos.x, z: a.pos.z };
        });
      };
      line(team.agents, attack);
      line(team.rival.agents, defend);
      team.rival.keeper.pos.x = 0;
      team.rival.keeper.pos.z = (HALF_L - 1.4) * d;
    } else if (hyp(taker.pos, { x, z }) > 5) jump = true;

    if (jump) this.onEvent('cut', taker);
    this.restart = { type, taker, x, z, time: 0, wait: (type === 'corner' ? 1.5 : 0.9) + Math.random() * 0.6 };
    this.owner = taker;
    this.lastTouch = taker;
    taker.holdTime = taker.carryTime = 0;
    taker.vel.x = taker.vel.z = 0;
    taker.ent.root.rotation.y = Math.atan2(-x, (type === 'corner' ? 42 * Math.sign(z) : z * 0.7) - z);
    if (this.home.human && team === this.home) this.setUser(taker);
  }

  _updateRestart(dt) {
    const r = this.restart;
    const t = r.taker;
    r.time += dt;
    const yaw = t.ent.root.rotation.y;
    t.vel.x = t.vel.z = 0;
    if (r.type === 'throw') {
      t.pos.x = r.x + Math.sign(r.x) * 0.25;
      t.pos.z = r.z;
      this.ball.x = t.pos.x + Math.sin(yaw) * 0.12;
      this.ball.z = t.pos.z + Math.cos(yaw) * 0.12;
      this.ball.y = 2.1;
    } else if (KICKABLE.includes(r.type)) {
      // Detrás del balón, mirando hacia donde va a pegarle
      t.pos.x = r.x - Math.sin(yaw) * 0.8;
      t.pos.z = r.z - Math.cos(yaw) * 0.8;
      this.ball.x = r.x;
      this.ball.z = r.z;
      this.ball.y = this.ballRadius;
    } else {
      t.pos.x = r.x + Math.sign(r.x) * 0.55;
      t.pos.z = r.z + Math.sign(r.z) * 0.55;
      this.ball.x = r.x;
      this.ball.z = r.z;
      this.ball.y = this.ballRadius;
    }
    this.ballVel.x = this.ballVel.y = this.ballVel.z = 0;

    // Los rivales respetan la distancia
    const gap = { throw: 3.5, freekick: 7, penalty: 0 }[r.type] ?? 8;
    for (const a of t.team.rival.agents) {
      const d = hyp(a.pos, r);
      if (d < gap) {
        a.pos.x += ((a.pos.x - r.x) / (d || 1)) * (gap - d);
        a.pos.z += ((a.pos.z - r.z) / (d || 1)) * (gap - d);
      }
    }
    // La IA saca sola; al usuario se le da tiempo de elegir
    if (this.charging && t.user) return;
    if (r.time > (t.user ? (KICKABLE.includes(r.type) ? 10 : 6) : r.wait)) this._takeRestart();
  }

  _takeRestart() {
    const r = this.restart;
    const t = r.taker;
    if (r.type === 'penalty') { this._penaltyShot(t); return; }
    if (r.type === 'freekick') {
      const u = r.z * t.team.dir;
      const dist = Math.hypot(r.x, HALF_L - u);
      if (dist < 30 && (HALF_L - u) / dist > 0.5 && Math.random() < 0.85) { this._freeShot(t); return; }
      if (dist < FREE_RANGE) { this.cornerCross(t, t.team.skill.error); return; }
    }
    if (r.type === 'corner') {
      // Varía: primer palo, segundo palo, al mejor ubicado o en corto
      const p = Math.random();
      if (p < 0.55) { this.postCross(t, p < 0.28 ? 'primer' : 'segundo', t.team.skill.error); return; }
      if (p < 0.8) { this.cornerCross(t, t.team.skill.error); return; }
    }
    let best = null;
    for (const m of t.team.agents) {
      if (m === t || m.role === 'GK') continue;
      const p = this._evalPass(t, m);
      if (p.d > 24 && best) continue;
      p.score = p.safety + this._threat(p.target, t.team) * 0.5 - (p.d > 24 ? 2 : 0);
      if (!best || p.score > best.score) best = p;
    }
    this._pass(t, best, t.team.skill.error * 0.5);
  }

  /** Centro preparado al 'primer' o al 'segundo' palo: el que está mejor parado entra a buscarlo. */
  postCross(from, post, error) {
    const d = from.team.dir;
    const s = Math.sign(this.ball.x) || 1;
    const spot = post === 'primer'
      ? { x: s * (2.4 + Math.random() * 1.3), z: (HALF_L - 4.6) * d }
      : { x: -s * (3.2 + Math.random() * 1.6), z: (HALF_L - 6.2) * d };
    const mate = from.team.agents.filter((m) => m !== from && m.role !== 'GK')
      .sort((a, b) => hyp(a.pos, spot) - hyp(b.pos, spot))[0];
    if (!mate) return;
    this._cross(from, mate, error, spot);
  }

  /** Centro al área desde el córner, al mejor ubicado para cabecear. */
  cornerCross(from, error) {
    let best = null;
    let bestScore = -Infinity;
    for (const m of from.team.agents) {
      if (m === from || m.role === 'GK') continue;
      const goal = Math.hypot(m.pos.x, HALF_L - m.pos.z * from.team.dir);
      let score = -goal * 0.12 + Math.min(4, this._nearest(m.pos, from.team.rival.agents)) * 0.25 + Math.random() * 0.8;
      if (from.user && Math.abs(this.userAimX || 0) > 0.3) score += Math.sign(this.userAimX) * m.pos.x * 0.12;
      if (score > bestScore) { bestScore = score; best = m; }
    }
    this._cross(from, best, error);
  }

  /** ¿Este pase conviene darlo por alto al área? */
  _crossable(from, pass) {
    if (this._isThrow()) return false;
    const d = from.team.dir;
    return Math.abs(this.ball.x) > 13 && this.ball.z * d > 20 && pass.d > 13
      && Math.abs(pass.target.x) < 12 && pass.target.z * d > HALF_L - 17;
  }

  /** Balón por alto para que llegue a la altura de la cabeza. */
  _cross(from, mate, error, spot = null) {
    const start = { x: this.ball.x, z: this.ball.z };
    const vy = 8.1;
    const rise = 1.9 - Math.max(this.ballRadius, Math.min(this.ball.y, 1));
    const t = (vy + Math.sqrt(vy * vy - 2 * GRAVITY * rise)) / GRAVITY;
    const target = spot ? { x: spot.x + noise() * error * 14, z: spot.z + noise() * error * 14 } : {
      x: clamp(mate.pos.x + mate.vel.x * t * 0.6, -16, 16) + noise() * error * 14,
      z: clamp(mate.pos.z + mate.vel.z * t * 0.6, -48, 48) + noise() * error * 14
    };
    // El centro viaja con rosca, cerrándose hacia el arco
    this.ballSpin.x = this.ballSpin.z = 0;
    this.ballSpin.y = -Math.sign(start.x || 1) * from.team.dir * 22;
    const v = lob(this.ball, target.x, target.z, vy, 1.9, this.ballSpin);
    this.ballVel.x = v.x;
    this.ballVel.z = v.z;
    this.ballVel.y = vy;
    this._kicked(from);
    this.airBall = true;
    this.receiver = mate;
    this.receiverTimer = 3;
    this.lastPasser = from;
    this.onEvent('pass', from, mate);
  }

  _tackle(a, victim) {
    let chance = a.sliding > 0 ? 0.72 : a.user ? 0.5 + (a.team.skill.userTackle || 0) : a.team.skill.tackle;
    if (a.role === 'GK' && a.team.human && this.rush) chance = 0.45; // salió decidido, a los pies
    if (victim.user && victim.sprinting) chance += 0.16; // el balón va más suelto
    if (victim.carryTime < 0.35) chance *= 0.4;
    if (victim.skillTime > 0) chance *= 0.15;
    a.tackleCd = a.user ? 0.55 : 0.95;
    if (Math.random() < chance) {
      victim.noControl = 0.7;
      const slide = a.sliding > 0;
      victim.stun = victim.user ? 0 : slide ? 0.9 : 0.35;
      if (slide) victim.floor = victim.stun;
      this.onEvent('tackle', a, { victim, slide });
      this._setOwner(a);
      if (a.role === 'GK') a.holding = this._inBox(a.team, a.pos);
    } else if (this._foul(a, victim)) {
      return;
    } else if (!a.user) {
      a.stun = 0.55; // pasó de largo
    }
  }

  /** Al ángulo llega menos: cuanto más alto y esquinado, más corto queda el brazo. */
  _reaches(k, d) {
    const over = Math.max(0, this.ball.y - 1.45);
    return this.ball.y < 2.4 && Math.hypot(d, over * (Math.hypot(this.ballVel.x, this.ballVel.z) > 14 ? 1.15 : 0.5)) < k.team.skill.reach;
  }

  _keeperTouch(k) {
    const speed = Math.hypot(this.ballVel.x, this.ballVel.z);
    const onTarget = speed > 9 && Math.sign(this.ballVel.z) === -k.team.dir;
    if (onTarget) this.onEvent('save', k);
    // Cuanto más fuerte y más estirado llega, más rebota
    const stretch = Math.min(1, hyp(k.pos, this.ball) / k.team.skill.reach);
    this._spin(0);
    if (speed > 13 && Math.random() < clamp((speed - 13) / 24 + stretch * 0.25, 0.08, 0.85)) {
      // Rechace hacia un costado
      this.lastTouch = k;
      const side = Math.sign(this.ball.x - k.pos.x) || 1;
      // Muchas veces la manda al córner
      const wide = Math.random() < 0.55 && Math.abs(this.ball.x) > 1;
      this.ballVel.x = side * (wide ? 9 + Math.random() * 5 : 7 + Math.random() * 5);
      this.ballVel.z = k.team.dir * (wide ? -4 - Math.random() * 3 : 3 + Math.random() * 6);
      if (wide) this.ball.x = k.pos.x + side * Math.max(1, 4.1 - Math.abs(k.pos.x));
      this.ballVel.y = 3.5;
      k.noControl = 0.5;
      this.receiver = null;
      return;
    }
    this._setOwner(k);
    k.holding = true;
  }

  _carryBall(o, dt) {
    o.carryTime += dt;
    const yaw = o.ent.root.rotation.y;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    if (o.holding) {
      // El balón va en las manos, también tendido en el pasto
      const hands = o.ent.animator && o.ent.animator.handsAt && o.carryTime > 0.05 ? o.ent.animator.handsAt() : null;
      const k = hands && hyp(hands, o.pos) < 1.9 ? Math.min(1, dt * 22) : 0;
      const at = k ? hands : { x: o.pos.x + fx * 0.5, y: 1.1, z: o.pos.z + fz * 0.5 };
      for (const c of ['x', 'y', 'z']) this.ball[c] += (at[c] - this.ball[c]) * (k || 1);
      this.ball.y = Math.max(this.ballRadius, this.ball.y);
      this.ball.z = clamp(this.ball.z, -HALF_L + 0.35, HALF_L - 0.35); // nunca entra con el balón
      this.ballVel.x = this.ballVel.y = this.ballVel.z = 0;
      return;
    }
    // Cada zancada lo toca con un pie: sale rápido, el pasto lo frena y el jugador lo alcanza
    const pace = Math.hypot(o.vel.x, o.vel.z);
    const anim = o.ent.animator;
    const stride = anim && anim.phase !== undefined ? anim.phase : o.carryTime * (0.9 + pace * 0.07);
    const foot = o.idx % 3 === 2 ? 0 : 0.5; // algunos son zurdos
    const s = (((stride + foot + 0.04) % 1) + 1) % 1;
    const run = Math.min(1, pace / 5);
    const roll = (o.sprinting ? 1 : 0.5) * run * 4 * s * (1 - s);
    const lead = o.skillTime > 0 ? 0.5 : (o.sprinting ? 0.62 : 0.56) + 0.1 * (1 - run) + roll;
    const aside = o.skillTime > 0 ? 0 : (foot ? 0.13 : -0.13) * (1 - s * 0.5);
    const k = Math.min(1, dt * 20);
    // Conduciendo, el balón no cruza la línea solo (salvo dentro del arco)
    const inGoal = Math.abs(o.pos.x) < 3.2;
    const wantX = clamp(o.pos.x + fx * lead + fz * aside, -HALF_W + 0.3, HALF_W - 0.3);
    const wantZ = inGoal ? o.pos.z + fz * lead : clamp(o.pos.z + fz * lead - fx * aside, -HALF_L + 0.4, HALF_L - 0.4);
    const edgeX = Math.abs(wantX) > HALF_W - 0.5;
    const edgeZ = !inGoal && Math.abs(wantZ) > HALF_L - 0.6;
    const tx = (wantX - this.ball.x) * 15 + (edgeX ? 0 : o.vel.x);
    const tz = (wantZ - this.ball.z) * 15 + (edgeZ ? 0 : o.vel.z);
    this.ballVel.x += (tx - this.ballVel.x) * k;
    this.ballVel.z += (tz - this.ballVel.z) * k;
  }

  _predictBall() {
    const p = { x: this.ball.x, y: this.ball.y, z: this.ball.z };
    const v = { x: this.ballVel.x, y: this.ballVel.y, z: this.ballVel.z };
    const w = { x: this.ballSpin.x, y: this.ballSpin.y, z: this.ballSpin.z };
    const h = 0.1;
    this.path = [{ t: 0, ...p }];
    for (let i = 1; i <= 32; i++) {
      step(p, v, w, h / 2);
      step(p, v, w, h / 2);
      // Fuera del campo ya no se puede jugar
      if (Math.abs(p.x) > HALF_W || Math.abs(p.z) > HALF_L) {
        p.x = clamp(p.x, -HALF_W, HALF_W);
        p.z = clamp(p.z, -HALF_L, HALF_L);
        v.x = v.z = 0;
      }
      this.path.push({ t: i * h, x: p.x, y: p.y, z: p.z });
    }
  }

  _intercept(a) {
    const speed = (a.user ? 8.5 : (a.burst > 0 ? BURST : 8.4) * a.team.skill.speed) * this.pace(a);
    // Solo se ataca por alto donde conviene cabecear; en el resto se espera que baje
    const u = a.pos.z * a.team.dir;
    const reach = this.airBall && (a.role === 'GK' || u > HALF_L - 17 || u < -28) ? 2.2 : 1.1;
    for (const p of this.path) {
      if (p.y < reach && hyp(a.pos, p) - 0.9 <= speed * p.t) return p;
    }
    const last = this.path[this.path.length - 1];
    return { x: last.x, y: last.y, z: last.z, t: last.t + hyp(a.pos, last) / speed };
  }

  // ---------- Táctica de equipo ----------

  _updateTeam(team, dt) {
    if (this.duel) {
      if (team.keeper === this.duel.keeper) this._keeper(team.keeper, dt);
      return;
    }
    const attacking = this.lastTeam === team;
    const owner = this.owner;
    const field = team.agents.filter((a) => a.role !== 'GK');
    const bots = field.filter((a) => !a.user);
    const jobs = new Map();

    if (this.out) {
      if (this.out.team === team && this.out.type !== 'goalkick') jobs.set(this.out.taker, 'fetch');
    } else if (this.restart) {
      if (owner.team === team) jobs.set(owner, 'wait');
    } else if (!owner) {
      if (this.receiver && this.receiver.team === team && !this.receiver.user) {
        jobs.set(this.receiver, 'chase');
      } else if (!(this.receiver && this.receiver.team === team)) {
        const chaser = this._pickChaser(field);
        if (chaser) jobs.set(chaser, 'chase');
      }
    } else if (owner.team === team) {
      if (!owner.user && owner.role !== 'GK') jobs.set(owner, 'carry');
    } else if (!owner.holding && this.kickoffTimer <= 0) {
      const order = field.slice().sort((a, b) => hyp(a.pos, this.ball) - hyp(b.pos, this.ball));
      const userPressing = order[0].user && hyp(order[0].pos, this.ball) < 6;
      const near = order.filter((a) => !a.user);
      if (userPressing) {
        // Ayuda al usuario: en campo propio le caen entre dos; más arriba, le cubre la espalda
        const own = this.ball.z * team.dir < 0 && hyp(near[0].pos, this.ball) < 9;
        jobs.set(near[0], own ? 'press' : 'cover');
        if (own && near[1]) jobs.set(near[1], 'cover');
      } else {
        jobs.set(near[0], 'press');
        if (near[1]) jobs.set(near[1], team.style.press > 1 && hyp(near[1].pos, this.ball) < pressRange(team.skill) ? 'press' : 'cover');
      }
    }

    if (attacking) this._planAttack(team, bots.filter((a) => !jobs.has(a)), dt);
    const markers = attacking ? null : this._assignMarks(team, bots.filter((a) => !jobs.has(a)));
    for (const a of bots) {
      const job = jobs.get(a);
      if (job === 'wait') continue;
      if (job === 'fetch') this._moveTo(a, this.out, 9, dt, 0.2);
      else if (a.boxSpot && !job) this._moveTo(a, a.boxSpot, 7.5, dt, 0.4);
      else if (job === 'carry') this._carry(a, dt);
      else if (job === 'chase') this._chase(a, dt);
      else if (job === 'press') this._press(a, dt);
      else if (job === 'cover') this._cover(a, dt);
      else if (attacking) this._support(a, dt);
      else this._mark(a, markers.get(a), dt);
    }
    this._keeper(team.keeper, dt);
  }

  _pickChaser(field) {
    let best = null;
    let bestT = Infinity;
    for (const a of field) {
      if (a.noControl > 0.3) continue;
      let t = this._intercept(a).t;
      if (a === a.team.prevChaser) t -= 0.25; // evita que dos se alternen
      if (a.user) {
        // Si el usuario está quieto, que vaya un compañero
        const idle = Math.hypot(a.vel.x, a.vel.z) < 0.5 && hyp(a.pos, this.ball) > 3;
        t += idle ? 1.2 : -0.1;
      }
      if (t < bestT) { bestT = t; best = a; }
    }
    if (best && !best.user) best.team.prevChaser = best;
    return best && best.user ? null : best;
  }

  _formation(a, attacking) {
    const dir = a.team.dir;
    const ballU = this.ball.z * dir;
    const u = a.base.u * 0.75 + ballU * 0.62 + (attacking ? 7 : -5) + a.team.style.line;
    const x = a.base.x * a.team.style.wide * (attacking ? 1.25 : 0.75) + this.ball.x * (attacking ? 0.2 : 0.38);
    const maxU = a.role === 'DF' ? 13 : 45.5;
    return { x: clamp(x, -31, 31), z: clamp(u, -46.5, maxU) * dir };
  }

  /**
   * Reparte los papeles del ataque: quién pisa el área, quién abre la cancha, quién se ofrece
   * en corto y quién cuida la espalda. Cada uno deja su papel en a.slot.
   */
  _planAttack(team, free, dt) {
    team.planTimer = (team.planTimer || 0) - dt;
    if (team.planTimer > 0 && free.every((a) => a.slot !== undefined)) return;
    team.planTimer = 0.3;
    for (const a of team.agents) a.slot = null;
    const o = this.owner && this.owner.team === team ? this.owner : null;
    // Hacia dónde va la jugada, no dónde está
    const bx = clamp(this.ball.x + (o ? o.vel.x * 0.5 : 0), -HALF_W, HALF_W);
    const bu = (this.ball.z + (o ? o.vel.z * 0.8 : 0)) * team.dir;
    // Si el del balón arranca, la carrera se mantiene un momento aunque suelte el pase
    team.breaking = o && o.vel.z * team.dir > 6 && bu > -18 ? 2.5 : (team.breaking || 0) - 0.3;
    if (bu < -28 && !(o && o.role === 'GK')) return;
    const s = Math.sign(bx) || 1;
    let slots;
    if (o && o.role === 'GK') {
      // Sale jugando: dos se abren y uno baja por el medio a pedirla
      slots = [{ x: -20, u: -35 }, { x: 20, u: -35 }, { x: 0, u: -24 }];
    } else if (bu > 18 && Math.abs(bx) > 11) {
      // Por la banda: segundo palo, punto de penal, borde del área y uno atrás
      slots = [{ x: -s * 5, u: 46, up: 1 }, { x: s * 1.5, u: 42, up: 1 }, { x: bx * 0.45, u: Math.max(bu - 7, 30) }, { x: 0, u: Math.min(bu - 22, 13), back: 1 }];
    } else if (bu > 18) {
      // Por el centro: uno a cada lado, uno al borde y uno atrás
      slots = [{ x: bx + 10, u: bu + 9, up: 1 }, { x: bx - 10, u: bu + 9, up: 1 }, { x: bx - s * 7, u: bu - 6 }, { x: 0, u: Math.min(bu - 22, 13), back: 1 }];
    } else if (team.breaking > 0 || bu > 2) {
      // Ataque en marcha: dos pican arriba, uno se ofrece en corto y uno cubre
      slots = [{ x: clamp(bx - s * 20, -24, 24), u: bu + 17, up: 1 }, { x: bx + (Math.abs(bx) > 14 ? -s * 4 : s * 11), u: bu + 15, up: 1 }, { x: bx - s * 9, u: bu - 3 }, { x: bx * 0.4, u: bu - 16, back: 1 }];
    } else return; // tocando con calma, cada uno se desmarca cerca de su puesto
    const pool = free.slice();
    for (const q of slots) {
      if (!pool.length) break;
      const p = { x: clamp(q.x, -29, 29), z: clamp(q.u, -46, 47) * team.dir, up: !!q.up };
      const cost = (a) => hyp(a.pos, p) + (q.up && a.role === 'DF' ? 12 : 0) + (q.back && a.role === 'FW' ? 14 : 0);
      let best = pool[0];
      for (const a of pool) if (cost(a) < cost(best)) best = a;
      pool.splice(pool.indexOf(best), 1);
      best.slot = p;
    }
  }

  /** Desmarque: busca cerca de su puesto un sitio libre con línea de pase. */
  _support(a, dt) {
    const { team } = a;
    a.spotTimer -= dt;
    const late = a.pos.z * team.dir > team.line; // adelantado: vuelve rápido
    if (!a.spot || a.spotTimer <= 0) {
      a.spotTimer = 0.4 + Math.random() * 0.25;
      const base = a.slot || this._formation(a, true);
      const wander = a.slot ? (a.slot.up ? 5 : 8) : 11;
      const help = a.slot && !a.slot.up; // se ofrece: lo primero es que se la puedan dar
      const dir = a.team.dir;
      let best = null;
      let bestScore = -Infinity;
      for (let i = 0; i < 12; i++) {
        const p = i === 0 && a.spot ? a.spot : {
          x: clamp(base.x + noise() * wander, -29, 29),
          z: clamp(base.z + noise() * wander + (a.role === 'FW' && !a.slot ? 3 * dir : 0), -47.5, 47.5)
        };
        // No se adelanta a la defensa: espera el pase en línea
        const limit = team.line - 0.7 + (a.slot ? 6 : 0);
        if (p.z * dir > limit) p.z = limit * dir;
        const open = this._nearest(p, a.team.rival.agents);
        const crowd = this._nearest(p, a.team.agents, a);
        const toBall = hyp(p, this.ball);
        let score = Math.min(open, 8) * 0.085 + this._laneClear(this.ball, p, a.team) * (help ? 1 : 0.5);
        score += this._threat(p, a.team) * (a.role === 'DF' || help ? 0.2 : 0.9);
        score -= Math.max(0, 8 - crowd) * 0.07 + Math.max(0, 7 - toBall) * 0.06;
        score -= Math.max(0, toBall - 28) * 0.03 + hyp(p, base) * (!a.slot ? 0.018 : help ? 0.025 : 0.05);
        if (i === 0) score += 0.1;
        if (score > bestScore) { bestScore = score; best = p; }
      }
      a.spot = best;
    }
    // Corre con la línea: avanza a medida que el balón o la defensa se lo permiten
    const to = { x: a.spot.x, z: Math.min(a.spot.z * team.dir, team.line - 0.7) * team.dir };
    const d = hyp(a.pos, to);
    // Si la jugada se le va, corre a fondo para acompañarla
    const lag = (to.z - a.pos.z) * team.dir;
    this._moveTo(a, to, late || d > 9 || lag > 3.5 ? (team.human ? 10.5 : 8.9) : d > 3.5 ? RUN : JOG, dt);
  }

  _assignMarks(team, free) {
    const marks = new Map();
    const pool = free.slice();
    const rivals = team.rival.agents
      .filter((r) => r.role !== 'GK' && r !== this.owner)
      .sort((r, s) => this._threat(s.pos, team.rival) - this._threat(r.pos, team.rival));
    for (const r of rivals) {
      if (!pool.length) break;
      let idx = 0;
      pool.forEach((a, i) => { if (hyp(a.pos, r.pos) < hyp(pool[idx].pos, r.pos)) idx = i; });
      marks.set(pool.splice(idx, 1)[0], r);
    }
    return marks;
  }

  _mark(a, rival, dt) {
    const zone = this._formation(a, false);
    let target = zone;
    if (rival && this.kickoffTimer <= 0) {
      // Entre el rival y el arco propio; más pegado cuanto más peligro
      const goal = { x: 0, z: -HALF_L * a.team.dir };
      const d = hyp(rival.pos, goal) || 1;
      const gap = Math.min(2.2, d * 0.5);
      // Se adelanta a la carrera del rival en vez de perseguirlo
      const ahead = d < 45 ? 0.35 : 0.15;
      const mx = rival.pos.x + rival.vel.x * ahead + ((goal.x - rival.pos.x) / d) * gap;
      const mz = rival.pos.z + rival.vel.z * ahead + ((goal.z - rival.pos.z) / d) * gap;
      const w = a.team.human ? clamp(1.3 - d / 75, 0.5, 0.97) : clamp(1.15 - d / 75, a.role === 'DF' ? 0.45 : 0.35, 0.95);
      target = { x: zone.x + (mx - zone.x) * w, z: zone.z + (mz - zone.z) * w };
    }
    // El que quedó por delante del balón vuelve a toda carrera
    const far = hyp(a.pos, target);
    const beaten = (a.pos.z - this.ball.z) * a.team.dir > 1 && far > 3;
    const top = a.team.human ? SPRINT : 8.6;
    this._moveTo(a, target, beaten || far > 7 ? top : far > (a.team.human ? 2.2 : 4.5) ? RUN : JOG, dt);
  }

  _press(a, dt) {
    const o = this.owner;
    const d = hyp(a.pos, this.ball);
    const goalZ = -HALF_L * a.team.dir;
    const lead = clamp(d * 0.09, 0.1, 0.8);
    const target = { x: this.ball.x + o.vel.x * lead, z: this.ball.z + o.vel.z * lead };
    if (d > 2.6 || a.tackleCd > 0) {
      // Llega por el lado del arco propio para cortar el avance
      const gd = Math.hypot(target.x, goalZ - target.z) || 1;
      const back = a.tackleCd > 0 ? 1.7 : 1.1;
      target.x += (-target.x / gd) * back;
      target.z += ((goalZ - target.z) / gd) * back;
    }
    // Si el dueño tapa el balón con el cuerpo, lo rodea
    if (d < 3.5 && segmentDist(o.pos, a.pos, this.ball) < 0.8 && hyp(a.pos, o.pos) < d) {
      const ox = a.pos.x - o.pos.x;
      const oz = a.pos.z - o.pos.z;
      const bx = this.ball.x - o.pos.x;
      const bz = this.ball.z - o.pos.z;
      const side = ox * bz - oz * bx >= 0 ? 1 : -1;
      const len = Math.hypot(ox, oz) || 1;
      target.x = a.pos.x + side * (oz / len) * -2 + (ox / len) * 0.4;
      target.z = a.pos.z + side * (ox / len) * 2 + (oz / len) * 0.4;
    }
    this._moveTo(a, target, a.team.human ? 9.3 : 8.5, dt, 0.15);
  }

  _cover(a, dt) {
    const goal = { x: 0, z: -HALF_L * a.team.dir };
    const d = hyp(this.ball, goal) || 1;
    const back = Math.min(7, d * 0.45);
    const spot = {
      x: this.ball.x + ((goal.x - this.ball.x) / d) * back,
      z: this.ball.z + ((goal.z - this.ball.z) / d) * back
    };
    this._moveTo(a, spot, !a.team.human ? 7.9 : hyp(a.pos, spot) > 5 ? SPRINT : RUN, dt);
  }

  _chase(a, dt) {
    this._moveTo(a, this._intercept(a), a.burst > 0 ? BURST : a.team.human ? 9.2 : 8.5, dt, 0.1, a.burst > 0 ? 30 : 22);
  }

  // ---------- Decisiones con balón ----------

  _threat(p, team) {
    const u = p.z * team.dir;
    const c = clamp((u + HALF_L) / (2 * HALF_L), 0, 1);
    const d = Math.hypot(p.x, HALF_L - u);
    return c * c * 0.5 + Math.exp(-d / 15) * 0.7;
  }

  _nearest(p, list, except) {
    let best = 99;
    for (const a of list) if (a !== except) best = Math.min(best, hyp(a.pos, p));
    return best;
  }

  _laneClear(from, to, team) {
    let min = 9;
    for (const r of team.rival.agents) {
      if (hyp(r.pos, from) < 1) continue;
      min = Math.min(min, segmentDist(r.pos, from, to));
    }
    return clamp((min - 0.8) / 3, 0, 1);
  }

  /** Calcula fuerza, punto de encuentro y riesgo de un pase. */
  _evalPass(from, mate, high = false) {
    const team = from.team;
    const start = { x: this.ball.x, z: this.ball.z };
    const target = { x: mate.pos.x, z: mate.pos.z };
    let d = hyp(start, target);
    let power = 0;
    let loft = 1;
    let time = 0;
    for (let i = 0; i < 2; i++) {
      if (d < 23 && !high) {
        power = rollPower(d, ARRIVE);
        time = rollTime(power, d);
        loft = 1;
      } else {
        loft = clamp(5.6 + (d - 23) * 0.105, high ? 6.4 : 5.6, 8.2);
        const air = (2 * loft) / GRAVITY;
        power = clamp(airSpeed(Math.max(3, d - 2.5), air), high ? 6 : 12, 34);
        time = air + 0.15;
      }
      target.x = clamp(mate.pos.x + mate.vel.x * time * 0.75, -30, 30);
      target.z = clamp(mate.pos.z + mate.vel.z * time * 0.75, -48.5, 48.5);
      d = hyp(start, target);
    }

    let margin = 2;
    for (const r of team.rival.agents) {
      for (let f = 0.15; f <= 1.01; f += 0.17) {
        if (loft > 5 && f < 0.85) continue; // por alto solo se disputa la caída
        const x = d * f;
        const ballT = loft > 5 ? time * f : rollTime(power, x);
        const px = start.x + (target.x - start.x) * f;
        const pz = start.z + (target.z - start.z) * f;
        const rt = Math.max(0, Math.hypot(r.pos.x - px, r.pos.z - pz) - 1.1) / 7.5;
        margin = Math.min(margin, rt - ballT);
      }
    }
    // Cerca de la banda un pase fuerte se va fuera: llega más suave y vale menos
    const edge = Math.min(HALF_W - Math.abs(target.x), HALF_L - Math.abs(target.z));
    if (edge < 9 && loft < 5) power = Math.max(8, power - (9 - edge) * 0.25);
    const safety = clamp((margin + 0.35) / 0.8, 0, 1) * (loft > 5 ? 0.7 : 1) * (edge < 6 ? 0.88 : 1)
      * (this._isAhead(mate) ? 0.05 : 1);
    return { mate, target, power, loft, safety, d };
  }

  _pass(from, pass, error) {
    if (!from.user && Math.random() < 0.7 && this._crossable(from, pass)) {
      this._cross(from, pass.mate, error * 0.7);
      return;
    }
    const thrown = this._isThrow();
    const pressure = this._nearest(from.pos, from.team.rival.agents) < 2.5 ? 1.5 : 1;
    const ang = Math.atan2(pass.target.x - this.ball.x, pass.target.z - this.ball.z) + noise() * error * pressure;
    this.ball.y = Math.max(this.ballRadius, Math.min(this.ball.y, thrown ? 2.1 : 1.1));
    const fall = (THROW_LIFT + Math.sqrt(THROW_LIFT ** 2 + 2 * GRAVITY * 1.3)) / GRAVITY;
    const power = (thrown ? clamp(airSpeed(pass.d, fall), 5, 17) : pass.power) * (1 + noise() * error);
    this.ballVel.x = Math.sin(ang) * power;
    this.ballVel.z = Math.cos(ang) * power;
    this.ballVel.y = thrown ? THROW_LIFT : pass.loft;
    // Raso sale rodando; por alto, con giro hacia atrás para que caiga manso
    this._backspin(thrown ? 4 : pass.loft > 5 ? 22 : -power / RADIUS);
    this._kicked(from, thrown ? 'throw' : 'kick');
    this.airBall = !thrown && pass.loft > 5;
    this.receiver = pass.mate;
    this.receiverTimer = 3;
    this.lastPasser = from;
    this.onEvent('pass', from, pass.mate);
  }

  _kicked(a, how = 'kick', extra = null) {
    const who = new Set(a.team.agents.filter((b) => b !== a && this._isAhead(b)));
    this.ahead = who.size ? { who, line: this._offsideLine(a.team) } : null;
    this.goalkick = false;
    if (this.restart && this.restart.type === 'penalty') this._guessPenalty(a);
    // La barrera le tapa la salida del balón al portero
    this.blind = this.restart && this.restart.type === 'freekick' ? 0.42 : 0;
    if (this.duel) this.duel.kicked = true;
    this.restart = null;
    this.airBall = false;
    this.dip = null;
    this.dipSeen = false;
    this.owner = null;
    this.receiver = null;
    this.lastTeam = a.team;
    this.lastTouch = a;
    this.onEvent(how, a, extra);
    a.noControl = 0.5;
    a.holding = false;
    a.spot = null;
  }

  _bestPass(a) {
    let best = null;
    let bestScore = -Infinity;
    const here = this._threat(a.pos, a.team);
    for (const m of a.team.agents) {
      if (m === a || m.role === 'GK') continue;
      const p = this._evalPass(a, m);
      if (p.d < 5 || p.d > 42) continue;
      const open = Math.min(this._nearest(p.target, a.team.rival.agents), 8) / 8;
      let score = (this._threat(p.target, a.team) - here) * p.safety;
      score += open * 0.1 - (1 - p.safety) * 0.4;
      if (m === this.lastPasser) score -= 0.05;
      if (m.user) score += 0.07; // el protagonista es el usuario
      if (score > bestScore) { bestScore = score; best = p; }
    }
    return best && { ...best, score: bestScore };
  }

  _bestShot(a) {
    const goalZ = HALF_L * a.team.dir;
    const d = Math.hypot(a.pos.x, goalZ - a.pos.z);
    if (d > 27) return null;
    const angle = Math.abs(goalZ - a.pos.z) / (d || 1);
    const keeper = a.team.rival.keeper;
    let best = null;
    for (const x of [-2.8, 2.8, 0]) {
      const to = { x, z: goalZ };
      let block = 9;
      for (const r of a.team.rival.agents) {
        if (r !== keeper) block = Math.min(block, segmentDist(r.pos, this.ball, to));
      }
      const gap = segmentDist(keeper.pos, this.ball, to);
      const quality = clamp(1.15 - d / 29, 0, 1) * (0.35 + 0.65 * angle)
        * clamp(block / 1.3, 0.1, 1) * clamp(0.35 + gap / 3.2, 0.35, 1);
      if (!best || quality > best.quality) best = { x, quality, d };
    }
    return best;
  }

  _shoot(a, shot) {
    if (this.canChip(a) && Math.random() < 0.12) {
      this.chip(clamp(shot.x, -2.4, 2.4), a.team.dir, 0.08 + a.team.skill.error);
      this._kicked(a);
      this.onEvent('shot', a);
      return;
    }
    const goalZ = HALF_L * a.team.dir;
    const spread = a.team.skill.error * (0.7 + shot.d / 30);
    const x = shot.x + noise() * spread * shot.d;
    const height = 0.3 + Math.random() * 1.7 + Math.max(0, noise()) * spread * shot.d * 0.7;
    // De media distancia busca colocarla con rosca; de cerca, fuerza
    const curled = shot.d > 13 && Math.random() < 0.45;
    const power = curled ? 22.5 + Math.random() * 2.5 : 25.5 + Math.random() * 4;
    const bend = curled ? -(Math.sign(shot.x - this.ball.x) || 1) * (5 + Math.random() * 4) : noise() * 2;
    this._aimShot(x, goalZ, power, height, bend);
    this._kicked(a);
    this.onEvent('shot', a);
  }

  _bestDribble(a) {
    const dir = a.team.dir;
    const goalAng = Math.atan2(-a.pos.x, HALF_L * dir - a.pos.z);
    let best = null;
    for (let i = -5; i <= 5; i++) {
      const ang = goalAng + i * 0.36;
      const end = { x: a.pos.x + Math.sin(ang) * 7, z: a.pos.z + Math.cos(ang) * 7 };
      if (Math.abs(end.x) > 32.5 || Math.abs(end.z) > HALF_L - 2) continue;
      let clear = 9;
      for (const r of a.team.rival.agents) {
        const rp = { x: r.pos.x + r.vel.x * 0.3, z: r.pos.z + r.vel.z * 0.3 };
        clear = Math.min(clear, segmentDist(rp, a.pos, end));
      }
      let score = (this._threat(end, a.team) - this._threat(a.pos, a.team)) * 1.1;
      score += clamp((clear - 1) / 4, 0, 1) * 0.16 - (clear < 1.4 ? 0.14 : 0);
      if (a.plan && Math.abs(a.plan.ang - ang) < 0.4) score += 0.03;
      if (!best || score > best.score) best = { ang, end, clear, score };
    }
    return best || { ang: goalAng, end: { x: 0, z: 0 }, clear: 0, score: -1 };
  }

  _carry(a, dt) {
    if (a.skillTime > 0) {
      this._moveTo(a, { x: a.pos.x + a.skillDir.x * 5, z: a.pos.z + a.skillDir.z * 5 }, 8.6, dt, 0.5, 45);
      return undefined;
    }
    a.think -= dt;
    if (a.think <= 0 || !a.plan) {
      const decideNow = a.think <= 0;
      a.think = a.team.skill.react * (0.7 + Math.random() * 0.6);
      const dribble = this._bestDribble(a);
      if (decideNow) {
        const pressure = this._nearest(a.pos, a.team.rival.agents);
        const shot = this._bestShot(a);
        if (shot && shot.quality > (pressure < 2.5 ? 0.24 : 0.36) - a.team.style.shoot) return this._shoot(a, shot);

        const pass = this._bestPass(a);
        const urge = (pressure < 3.5 ? 0.1 : 0) + Math.min(a.carryTime, 4) * 0.025;
        if (pass && pass.safety > 0.35 && pass.score + urge + a.team.style.pass > dribble.score + a.team.style.dribble) {
          return this._pass(a, pass, a.team.skill.error);
        }
        // Acorralado cerca del arco propio: despeje
        if (a.pos.z * a.team.dir < -28 && pressure < 2.2) {
          this.ballVel.x = (Math.sign(a.pos.x) || 1) * (5 + Math.random() * 6);
          this.ballVel.z = a.team.dir * 23;
          this.ballVel.y = 7;
          this._backspin(15);
          this._kicked(a);
          this.onEvent('clear', a);
          return undefined;
        }
      }
      a.plan = dribble;
      if (decideNow && a.skillCd <= 0 && a.carryTime > 0.6 && Math.abs(a.pos.z) < 46.5 && Math.random() < 0.16
        && this._nearest(a.pos, a.team.rival.agents.filter((r) => r.role !== 'GK')) < 2.4) this._skill(a, dribble.ang);
    }
    const goal = { x: a.pos.x + Math.sin(a.plan.ang) * 6, z: a.pos.z + Math.cos(a.plan.ang) * 6 };
    a.sprinting = a.plan.clear > 4;
    this._moveTo(a, goal, a.sprinting ? 7.7 : 6.5, dt);
    return undefined;
  }

  // ---------- Porteros ----------

  _inBox(team, p) {
    return Math.abs(p.x) < BOX_HALF && p.z * team.dir < BOX_DEPTH - HALF_L;
  }

  _keeper(k, dt) {
    const dir = k.team.dir;
    const goalZ = -HALF_L * dir;
    if (this.owner === k) {
      if (k.down > 0) return; // primero se levanta
      k.holdTime += dt;
      const ahead = (dir > 0 ? 0 : Math.PI) - k.ent.root.rotation.y;
      k.ent.root.rotation.y += Math.atan2(Math.sin(ahead), Math.cos(ahead)) * Math.min(1, dt * 7);
      k.vel.x = k.vel.z = 0;
      if (k.holdTime > 1.1 && !this.duel) {
        // Al más libre; si no hay nadie claro, la manda larga
        let pass = null;
        for (const m of k.team.agents) {
          if (m === k) continue;
          const p = this._evalPass(k, m);
          if (p.d < 7 || p.d > 42) continue;
          p.score = p.safety + this._threat(p.target, k.team) * 0.4;
          if (!pass || p.score > pass.score) pass = p;
        }
        if (pass && pass.safety > (k.holdTime > 2.4 ? 0.45 : 0.65)) this._pass(k, pass, k.team.skill.error * 0.6);
        else if (k.holdTime > 3) {
          this.ballVel.x = noise() * 10;
          this.ballVel.z = dir * 26;
          this.ballVel.y = 8;
          this._backspin(25);
          this._kicked(k);
        }
      }
      return;
    }
    k.holding = false;

    if (this.restart && this.restart.type === 'penalty' && this.restart.taker.team !== k.team) {
      this._moveTo(k, { x: 0, z: goalZ + dir * 0.5 }, 3, dt, 0.1);
      return;
    }
    if (k.dive) {
      k.dive.t -= dt;
      const yaw = k.ent.root.rotation.y;
      const side = (k.dive.x - k.pos.x) * Math.cos(yaw);
      k.diveSide = Math.abs(side) > 0.25 ? Math.sign(side) : k.lastDive || 0;
      k.lastDive = k.diveSide;
      const real = this.path.find((p) => (p.z - goalZ) * dir < 1);
      this._save(k, side, { y: real ? real.y : 0.8, t: 0.3 }, true);
      this._moveTo(k, { x: k.dive.x, z: goalZ + dir * 0.6 }, k.team.skill.keeper * (k.team.human && this.userAimX ? 0.74 : 0.62), dt, 0.05, 40);
      if (k.dive.t <= 0) { k.dive = k.lastDive = null; k.saving = false; }
      return;
    }

    // ¿El balón va a cruzar la línea de gol?
    let shot = null;
    if (!this.owner) {
      for (let i = 1; i < 16; i++) {
        const p = this.path[i];
        const q = this.path[i - 1];
        const line = goalZ + dir * 1.6;
        if ((q.z - line) * dir > 0 && (p.z - line) * dir <= 0) {
          const f = (q.z - line) / (q.z - p.z || 1);
          const x = q.x + (p.x - q.x) * f;
          if (Math.abs(x) < 4.8) shot = { x, z: line, y: q.y + (p.y - q.y) * f, t: q.t + (p.t - q.t) * f };
          break;
        }
      }
    }
    if (shot) {
      k.shotSeen += dt;
      if (k.shotSeen > k.team.skill.react * 0.55 + (this.blind || 0)) {
        // Se acomoda con pasos laterales y recién al final se lanza
        this._moveTo(k, shot, k.team.skill.keeper * (shot.t < 0.4 ? 1.08 : 0.42), dt, 0.05, 40);
        // Estirada: lado según hacia dónde mira el portero
        const yaw = k.ent.root.rotation.y;
        const side = (shot.x - k.pos.x) * Math.cos(yaw) - (shot.z - k.pos.z) * Math.sin(yaw);
        k.diveSide = Math.abs(side) > 0.5 ? Math.sign(side) : 0;
        if (shot.t < 0.4) this._save(k, side, shot);
      }
      return;
    }
    k.shotSeen = 0;
    k.saving = false;

    // El usuario lo manda salir: va al balón sin dejar el área
    if (k.team.human && this.rush && !this.out && !this.restart && !(this.owner && this.owner.team === k.team)) {
      const o = this.owner;
      const lead = clamp(hyp(k.pos, this.ball) * 0.08, 0, 0.6);
      const to = o ? { x: this.ball.x + o.vel.x * lead, z: this.ball.z + o.vel.z * lead } : this._intercept(k);
      if (Math.abs(this.ball.z - goalZ) < 38) {
        const depth = clamp((to.z - goalZ) * dir, 0.5, BOX_DEPTH - 1.5);
        this._moveTo(k, { x: clamp(to.x, -BOX_HALF + 1.5, BOX_HALF - 1.5), z: goalZ + depth * dir }, 8.6, dt, 0.1);
        return;
      }
    }

    // Sale a por un balón suelto si llega claramente antes que los rivales
    if (!this.owner) {
      const mine = this._intercept(k);
      if (!this.out && this._inBox(k.team, mine)) {
        let rivalT = Infinity;
        for (const r of k.team.rival.agents) rivalT = Math.min(rivalT, this._intercept(r).t);
        if (mine.t < rivalT - 0.15) {
          this._moveTo(k, mine, 7.5, dt, 0.1);
          return;
        }
      }
    }

    // Mano a mano: si nadie más puede cerrarle el paso, sale a achicar
    const o = this.owner;
    if (o && o.team !== k.team && !this.restart && this._inBox(k.team, o.pos)) {
      const goal = { x: 0, z: goalZ };
      const g = hyp(o.pos, goal);
      const covered = k.team.agents.some((a) => a !== k && hyp(a.pos, goal) < g && segmentDist(a.pos, o.pos, goal) < 2);
      if (!covered && g > 4) {
        this._moveTo(k, { x: this.ball.x * 0.94, z: this.ball.z + (goalZ - this.ball.z) * 0.06 }, 6, dt, 0.1);
        return;
      }
    }

    // Cierra el ángulo entre el balón y el centro del arco
    const dx = this.ball.x;
    const dz = this.ball.z - goalZ;
    const d = Math.hypot(dx, dz) || 1;
    const out = clamp(d * 0.16, 1.2, 4.8);
    this._moveTo(k, { x: clamp((dx / d) * out, -3.3, 3.3), z: goalZ + (dz / d) * out }, 5.4, dt, 0.1);
  }

  /** Elige con qué gesto va al balón, según por dónde y a qué altura llega. */
  _save(k, side, shot, penalty = false) {
    if (k.saving) return;
    k.saving = true;
    const wide = Math.abs(side);
    const close = Math.hypot(this.ball.x - k.pos.x, this.ball.z - k.pos.z) < 6 && shot.t < 0.3;
    let kind;
    if (wide > (penalty ? 0.5 : 0.8)) kind = close && shot.y < 0.7 && wide < 1.5 ? 'pies' : 'vuelo';
    else if (shot.y > 1.75) kind = 'arriba';
    else if (shot.y > 0.75) kind = 'pecho';
    else kind = close ? 'pies' : 'abajo';
    k.saved = kind;
    // Volar cuesta: después hay que levantarse
    k.down = kind === 'vuelo' ? 1.5 : kind === 'abajo' ? 0.7 : 0.45;
    this.onEvent('dive', k, { kind, side: Math.sign(side) || 1, y: shot.y });
  }

  // ---------- Movimiento ----------

  _moveTo(a, target, speed, dt, stop = 0.5, accel = 22) {
    const dx = target.x - a.pos.x;
    const dz = target.z - a.pos.z;
    const d = Math.hypot(dx, dz);
    let max = a.role === 'GK' ? speed : speed * a.team.skill.speed * this.pace(a);
    if (a.stun > 0) max *= a.floor > 0 ? 0.05 : 0.25;
    if (a.down > 0 && a.down < 1.1 && !a.dive) max *= 0.3; // en el suelo no se corre
    // Frena al llegar para no oscilar sobre el objetivo
    const want = d > stop ? Math.min(max, (d - stop) * 5 + 0.4) : 0;
    const vx = d > 0 ? (dx / d) * want : 0;
    const vz = d > 0 ? (dz / d) * want : 0;
    const ex = vx - a.vel.x;
    const ez = vz - a.vel.z;
    const e = Math.hypot(ex, ez);
    const k = e > accel * dt ? (accel * dt) / e : 1;
    a.vel.x += ex * k;
    a.vel.z += ez * k;
    a.pos.x = clamp(a.pos.x + a.vel.x * dt, -HALF_W, HALF_W);
    a.pos.z = clamp(a.pos.z + a.vel.z * dt, -HALF_L - 1, HALF_L + 1);

    const v = Math.hypot(a.vel.x, a.vel.z);
    const lookAtBall = a.role === 'GK' || v < 0.8;
    const yaw = lookAtBall
      ? Math.atan2(this.ball.x - a.pos.x, this.ball.z - a.pos.z)
      : Math.atan2(a.vel.x, a.vel.z);
    const rot = a.ent.root.rotation;
    const diff = Math.atan2(Math.sin(yaw - rot.y), Math.cos(yaw - rot.y));
    if ((this.owner !== a || !lookAtBall) && !(a.floor > 0)) rot.y += diff * Math.min(1, dt * 11);
  }

  /** Forcejeo corriendo a la par, o choque que desequilibra al más liviano. */
  _contact(a, b, d) {
    if (a.role === 'GK' || b.role === 'GK' || a.stun > 0 || b.stun > 0 || a.sliding > 0 || b.sliding > 0) return;
    const va = Math.hypot(a.vel.x, a.vel.z);
    const vb = Math.hypot(b.vel.x, b.vel.z);
    const sideOf = (p, q) => {
      const yaw = p.ent.root.rotation.y;
      return Math.sign((q.pos.x - p.pos.x) * Math.cos(yaw) - (q.pos.z - p.pos.z) * Math.sin(yaw)) || 1;
    };
    if (va > 2.5 && vb > 2.5 && a.vel.x * b.vel.x + a.vel.z * b.vel.z > 0.6 * va * vb) {
      a.shove = sideOf(a, b);
      b.shove = sideOf(b, a);
      return;
    }
    const hit = Math.hypot(a.vel.x - b.vel.x, a.vel.z - b.vel.z);
    if (d > 0.95 || hit < 6 || this.clashCd > 0 || this.out || this.restart) return;
    this.clashCd = 2.5;
    // Pierde el equilibrio el que venía más lento; quien lleva el balón se cubre mejor
    const loser = va + (this.owner === a ? 2 : 0) + noise() * 2 < vb + (this.owner === b ? 2 : 0) ? a : b;
    const other = loser === a ? b : a;
    const hard = hit > 9 && !loser.user && loser !== this.owner;
    loser.stun = loser.user || loser === this.owner ? 0 : hard ? 1 : 0.4;
    this.onEvent('clash', loser, { side: -sideOf(loser, other), hard });
  }

  _separate() {
    const list = this.agents;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        const d = hyp(a.pos, b.pos);
        if (a.team !== b.team && d < 1.25 && !this.duel) this._contact(a, b, d);
        if (d >= 0.95) continue;
        const nx = d > 0.01 ? (a.pos.x - b.pos.x) / d : 1;
        const nz = d > 0.01 ? (a.pos.z - b.pos.z) / d : 0;
        const push = 0.95 - d;
        // Al usuario no se le empuja: se aparta el otro
        const wa = a.user ? 0 : b.user ? 1 : 0.5;
        a.pos.x += nx * push * wa;
        a.pos.z += nz * push * wa;
        b.pos.x -= nx * push * (1 - wa);
        b.pos.z -= nz * push * (1 - wa);
      }
    }
  }
}
