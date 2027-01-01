// Reglas del partido y pantallas: menú, tiempos, pausa, gol, final y estadísticas.
import { DIFFICULTIES } from './ai.js';
import { Cup } from './cup.js';
import { HOME_NAME, TEAMS, teamById } from './teams.js';

const LENGTHS = [2, 4, 6]; // minutos reales de todo el partido
const GOAL_TIME = 3;
const BUTTONS = { suaves: 'TRANSPARENTES', minimos: 'CASI INVISIBLES', solidos: 'SÓLIDOS' };
const STRENGTH = { facil: 0, normal: 1, dificil: 2 };
const CAMERAS = { cerca: 'CERCA', media: 'AMPLIA', lejos: 'MUY AMPLIA' };

const load = (key, fallback) => {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
};
const save = (key, value) => {
  try { localStorage.setItem(key, value); } catch { /* sin almacenamiento */ }
};
const $ = (id) => document.getElementById(id);

export class Match {
  constructor(game, audio) {
    this.game = game;
    this.audio = audio;
    this.state = 'menu';

    this.level = load('fm-level', 'normal');
    if (!DIFFICULTIES[this.level]) this.level = 'normal';
    this.length = Number(load('fm-length', 4));
    if (!LENGTHS.includes(this.length)) this.length = 4;
    this.sound = load('fm-sound', '0') === '1';
    this.camera = load('fm-camera', 'media');
    if (!CAMERAS[this.camera]) this.camera = 'media';

    this.cup = new Cup();
    this.look = load('fm-look', 'futbolistas') === 'robots' ? 'robots' : 'futbolistas';
    this.game.setLook(this.look);
    this._bind('optLook', () => {
      this.look = this.look === 'robots' ? 'futbolistas' : 'robots';
      save('fm-look', this.look);
      this.game.setLook(this.look);
      this._options();
    });
    this.buttons = load('fm-buttons', 'suaves');
    if (!BUTTONS[this.buttons]) this.buttons = 'suaves';
    this._bind('optButtons', () => {
      const all = Object.keys(BUTTONS);
      this.buttons = all[(all.indexOf(this.buttons) + 1) % all.length];
      save('fm-buttons', this.buttons);
      this._options();
    });
    this.mode = 'friendly';
    this.rival = teamById(load('fm-rival', 'voltios'));

    this._bind('btnPlay', () => this._primary());
    this._bind('btnCup', () => this.openCup());
    this._bind('btnNewCup', () => { this.cup.start(this.level); this.openCup(); });
    this._bind('optRival', () => {
      this.rival = TEAMS[(TEAMS.indexOf(this.rival) + 1) % TEAMS.length];
      save('fm-rival', this.rival.id);
      this._options();
    });
    const skip = () => { if (this.state === 'replay' && this.game.replay.at - this.game.replay.frames[0].t > 0.15) this.endReplay(); };
    window.addEventListener('pointerdown', skip);
    window.addEventListener('keydown', (e) => { if (!e.repeat && ['Space', 'Enter', 'KeyJ', 'KeyK'].includes(e.code)) skip(); });
    this._bind('btnQuit', () => this.toMenu());
    this._bind('btnCenter', () => { this.game.resetBallToCenter(); this.resume(); });
    this._bind('btnPause', () => this.pause());
    this._bind('optLevel', () => {
      const keys = Object.keys(DIFFICULTIES);
      this.level = keys[(keys.indexOf(this.level) + 1) % keys.length];
      save('fm-level', this.level);
      this._options();
    });
    this._bind('optLength', () => {
      this.length = LENGTHS[(LENGTHS.indexOf(this.length) + 1) % LENGTHS.length];
      save('fm-length', this.length);
      this._options();
    });
    this._bind('optCamera', () => {
      const keys = Object.keys(CAMERAS);
      this.camera = keys[(keys.indexOf(this.camera) + 1) % keys.length];
      save('fm-camera', this.camera);
      this._options();
    });
    this._bind('optSound', () => {
      this.sound = !this.sound;
      save('fm-sound', this.sound ? '1' : '0');
      this._options();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause();
    });
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (this.state === 'paused') this.resume();
        else this.pause();
      } else if (e.code === 'Enter' && this.overlayOpen) {
        e.preventDefault();
        this._primary();
      }
    });
    this.toMenu();
  }

  _bind(id, fn) {
    const el = $(id);
    if (!el) return;
    el.addEventListener('click', () => { fn(); el.blur(); });
  }

  _options() {
    $('optLevel').textContent = `NIVEL: ${DIFFICULTIES[this.level].label}`;
    document.body.dataset.buttons = this.buttons;
    $('optButtons').textContent = `BOTONES: ${BUTTONS[this.buttons]}`;
    $('optLook').textContent = `JUGADORES: ${this.look.toUpperCase()}`;
    $('optRival').textContent = `RIVAL: ${this.rival.name} · ${this.rival.tag}`;
    $('optLength').textContent = `DURACIÓN: ${this.length} MIN`;
    $('optCamera').textContent = `CÁMARA: ${CAMERAS[this.camera]}`;
    $('optSound').textContent = `SONIDO: ${this.sound ? 'SÍ' : 'NO'}`;
    // En el torneo cada ronda es un poco más difícil que la anterior
    const inCup = this.mode === 'cup' && this.cup.data;
    const team = inCup ? this.cup.rival : this.rival;
    const base = STRENGTH[inCup ? this.cup.data.level : this.level] + (team.bonus || 0);
    this.foe = team;
    this.game.setRival(team);
    this.game.ai.setRival(this.state === 'menu' ? 1 : base + (inCup ? this.cup.round * 0.2 - 0.1 : 0), team.style);
    $('nameAway').textContent = team.name;
    this.audio.setEnabled(this.sound && this.state !== 'paused');
  }

  get overlayOpen() {
    return ['menu', 'paused', 'half', 'over', 'cup'].includes(this.state);
  }

  _primary() {
    if (this.state === 'menu') { this.mode = 'friendly'; this.start(); }
    else if (this.state === 'cup') {
      if (this.cup.active) this.start();
      else { this.cup.start(this.level); this.openCup(); }
    } else if (this.state === 'over') {
      if (this.mode === 'cup') this.openCup();
      else this.start();
    }
    else if (this.state === 'paused') this.resume();
    else if (this.state === 'half') this._secondHalf();
  }

  _show(title, text, button, stats) {
    $('overlayTitle').textContent = title;
    $('overlayText').textContent = text;
    $('btnPlay').textContent = button;
    $('overlayStats').innerHTML = stats ? this._statsHtml() : '';
    const menu = this.state === 'menu';
    const cup = this.state === 'cup';
    $('bracket').innerHTML = cup ? this.cup.html() : '';
    $('overlay').classList.toggle('cup', cup);
    $('overlay').classList.toggle('stats', !!stats);
    $('optCamera').hidden = $('optSound').hidden = $('optButtons').hidden = cup || this.state === 'over';
    $('btnCup').hidden = !menu;
    $('optLook').hidden = !menu;
    $('btnCup').textContent = this.cup.active ? `TORNEO · ${this.cup.roundName}` : 'TORNEO';
    $('btnNewCup').hidden = !(cup && this.cup.active);
    $('optRival').hidden = !(menu || (this.state === 'over' && this.mode === 'friendly'));
    $('optLevel').hidden = this.mode === 'cup' && !menu && !(cup && !this.cup.active);
    $('confetti').innerHTML = '';
    $('btnQuit').hidden = menu;
    $('btnCenter').hidden = this.state !== 'paused';
    $('optLength').hidden = this.state === 'paused' || this.state === 'half';
    $('overlay').classList.add('open');
    document.body.classList.add('no-hud');
    this._options();
  }

  _hide() {
    $('overlay').classList.remove('open');
    document.body.classList.remove('no-hud');
    this._options();
  }

  _newStats() {
    const side = () => ({ shots: 0, saves: 0, passes: 0, good: 0, corners: 0, time: 0 });
    this.stats = { home: side(), away: side() };
  }

  _statsHtml() {
    const { home, away } = this.stats;
    const total = home.time + away.time || 1;
    const poss = Math.round((home.time / total) * 100);
    const acc = (s) => `${s.passes ? Math.round((s.good / s.passes) * 100) : 0}%`;
    const rows = [
      [`${poss}%`, 'POSESIÓN', `${100 - poss}%`],
      [home.shots, 'TIROS', away.shots],
      [acc(home), 'PASES BUENOS', acc(away)],
      [home.saves, 'ATAJADAS', away.saves],
      [home.corners, 'CÓRNERS', away.corners]
    ];
    return rows.map(([a, n, b]) => `<div><b>${a}</b><span>${n}</span><b>${b}</b></div>`).join('');
  }

  // ---------- Estados ----------

  toMenu() {
    this.state = 'menu';
    this.mode = 'friendly';
    this._clearGoal();
    this._newStats();
    this.half = 1;
    this.time = 0;
    this.game.setScore(0, 0);
    this.game.setDemo(true);
    this._clock();
    const [w, d, l] = this._record();
    const played = w + d + l;
    const cups = Number(load('fm-trophies', 0)) || 0;
    const record = played ? `HISTORIAL · ${w} G · ${d} E · ${l} P` : 'FÚTBOL 6 CONTRA 6';
    this._show('FOOTBALL MATCH', cups ? `🏆 ${cups} · ${record}` : record, 'AMISTOSO', false);
  }

  /** Cuadro del torneo. */
  openCup() {
    if (this.state !== 'over' && this.state !== 'menu' && this.state !== 'cup') return;
    if (!this.cup.data || (this.cup.data.over && this.state === 'menu')) this.cup.start(this.level);
    this.state = 'cup';
    this.mode = 'cup';
    if (this.cup.active) {
      const r = this.cup.rival;
      const level = DIFFICULTIES[this.cup.data.level].label;
      this._show('TORNEO', `${this.cup.roundName} · ${level} · ${r.name}: ${r.tag}`, `JUGAR CONTRA ${r.name}`, false);
    } else {
      const won = this.cup.data.champion === 'you';
      this._show(won ? '¡CAMPEÓN!' : 'ELIMINADO', won ? `${HOME_NAME} GANÓ EL TORNEO` : `TE GANÓ ${this.cup.rival.name}`, 'NUEVO TORNEO', false);
      if (won) this._confetti();
    }
  }

  _confetti() {
    const colors = ['#c8ff45', '#38bdf8', '#ffc62e', '#ff4b33', '#ffffff'];
    $('confetti').innerHTML = Array.from({ length: 70 }, (_, i) => {
      const s = `left:${Math.random() * 100}%;background:${colors[i % 5]};animation-delay:${(-Math.random() * 4).toFixed(2)}s;animation-duration:${(2.6 + Math.random() * 2).toFixed(2)}s`;
      return `<i style="${s}"></i>`;
    }).join('');
  }

  _clearGoal() {
    this.demoGoal = false;
    this.scorer = null;
    document.body.classList.remove('replay');
    $('banner').className = '';
  }

  start() {
    this.state = 'play';
    this._clearGoal();
    this._newStats();
    this.half = 1;
    this.time = 0;
    this.game.setScore(0, 0);
    this.game.setDemo(false);
    this.game.ai.kickoff('home');
    this._hide();
    this._clock();
    this.audio.whistle(1);
    this.game.replay.clear();
    this.game.say(`${this.mode === 'cup' ? this.cup.roundName : 'AMISTOSO'} · CONTRA ${this.foe.name}`);
    $('matchKind').textContent = this.mode === 'cup' ? this.cup.roundName : 'AMISTOSO';
  }

  _secondHalf() {
    this.state = 'play';
    this.half = 2;
    this.time = 0;
    this.game.ai.kickoff('away');
    this._hide();
    this.audio.whistle(1);
    this.game.say(`SEGUNDO TIEMPO · SACA ${this.foe.name}`);
  }

  pause() {
    if (!['play', 'goal', 'replay'].includes(this.state)) return;
    this.game.cancelCharge();
    this.before = this.state;
    this.state = 'paused';
    this._show('PAUSA', this._scoreLine(), 'SEGUIR', false);
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = this.before;
    this._hide();
  }

  goal(byHome, scorer) {
    this.scoredHome = byHome;
    this.scorer = scorer;
    this.goalTimer = GOAL_TIME;
    if (this.state === 'menu') { this.goalTimer = 1.5; this.demoGoal = true; return; }
    this.state = 'goal';
    this.game.setScore(this.game.scoreHome + (byHome ? 1 : 0), this.game.scoreAway + (byHome ? 0 : 1));
    this.audio.goal(byHome);
    const banner = $('banner');
    banner.textContent = byHome ? '¡GOOOL!' : `GOL DE ${this.foe.name}`;
    banner.className = byHome ? 'show' : 'show rival';
  }

  _startReplay() {
    $('banner').className = '';
    if (!this.game.replay.begin()) { this._afterGoal(); return; }
    this.state = 'replay';
    this.game.cameraCut = true;
    document.body.classList.add('replay');
  }

  endReplay() {
    if (this.state !== 'replay') return;
    document.body.classList.remove('replay');
    this.game.cameraCut = true;
    this._afterGoal();
  }

  _afterGoal() {
    this.game.replay.clear();
    this.demoGoal = false;
    $('banner').className = '';
    if (this.half === 3) { this._finish(); return; } // gol de oro
    this.game.ai.kickoff(this.scoredHome ? 'away' : 'home');
    if (this.state === 'menu') return;
    this.state = 'play';
    this.audio.whistle(1);
    this.game.say(this.scoredHome ? `SACA ${this.foe.name}` : 'SACAS TÚ');
  }

  _goldenGoal() {
    this.half = 3;
    this.time = 0;
    this.game.replay.clear();
    this.game.ai.kickoff(Math.random() < 0.5 ? 'home' : 'away');
    this.audio.whistle(2);
    this.game.say('EMPATE · EL PRÓXIMO GOL GANA');
  }

  _finish() {
    const { scoreHome: h, scoreAway: a } = this.game;
    const rec = this._record();
    rec[h > a ? 0 : h === a ? 1 : 2] += 1;
    save('fm-record', rec.join(','));
    this.state = 'over';
    this.audio.whistle(3);
    let title = h > a ? '¡GANASTE!' : h === a ? 'EMPATE' : 'PERDISTE';
    if (this.mode === 'cup') {
      const round = this.cup.roundName;
      const result = this.cup.report(h, a);
      if (result === 'champion') {
        save('fm-trophies', (Number(load('fm-trophies', 0)) || 0) + 1);
        this.audio.goal(true);
      }
      title = result === 'out' ? 'ELIMINADO' : result === 'champion' ? '¡CAMPEÓN!' : round === 'CUARTOS' ? '¡A LA SEMIFINAL!' : '¡A LA FINAL!';
      this._show(title, this._scoreLine(), 'VER TORNEO', true);
      if (result === 'champion') this._confetti();
      return;
    }
    this._show(title, this._scoreLine(), 'REVANCHA', true);
  }

  _scoreLine() {
    return `${HOME_NAME} ${this.game.scoreHome} — ${this.game.scoreAway} ${this.foe.name}`;
  }

  _record() {
    const r = String(load('fm-record', '0,0,0')).split(',').map(Number);
    return r.length === 3 && r.every(Number.isFinite) ? r : [0, 0, 0];
  }

  _clock() {
    if (this.half === 3) {
      if (this.clockText !== 'GOL DE ORO') $('clock').textContent = this.clockText = 'GOL DE ORO';
      return;
    }
    const halfLen = this.length * 30;
    const min = Math.min(45, (this.time / halfLen) * 45) + (this.half - 1) * 45;
    const m = Math.floor(min);
    const s = Math.floor((min - m) * 60);
    const text = `${this.half}T ${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    if (text !== this.clockText) {
      this.clockText = text;
      $('clock').textContent = text;
    }
  }

  onEvent(type, agent, extra) {
    if (this.state !== 'play') return;
    const s = this.stats[agent.team.name];
    if (type === 'shot') s.shots += 1;
    else if (type === 'save') s.saves += 1;
    else if (type === 'out' && extra === 'corner') s.corners += 1;
    else if (type === 'pass') s.passes += 1;
    else if (type === 'passCompleted') s.good += 1;
  }

  /** Devuelve true si el juego debe avanzar en este cuadro. */
  update(dt) {
    if (this.state === 'play') {
      this.time += dt;
      const ai = this.game.ai;
      if (ai.owner) this.stats[ai.owner.team.name].time += dt;
      this._clock();
      // No corta una jugada con el balón en vuelo hacia el arco
      const halfLen = this.length * 30;
      const shooting = !ai.owner && Math.hypot(this.game.ballVel.x, this.game.ballVel.z) > 15;
      if (this.half < 3 && this.time >= halfLen && (!shooting || this.time > halfLen + 4)) {
        if (this.half === 2) {
          if (this.mode === 'cup' && this.game.scoreHome === this.game.scoreAway) { this._goldenGoal(); return true; }
          this._finish();
        } else {
          this.state = 'half';
          this.audio.whistle(2);
          this._show('DESCANSO', this._scoreLine(), 'SEGUNDO TIEMPO', true);
        }
        return false;
      }
      return true;
    }
    if (this.state === 'goal' || this.demoGoal) {
      this.goalTimer -= dt;
      if (this.goalTimer <= 0) {
        if (this.state === 'goal') this._startReplay();
        else this._afterGoal();
      }
      return true;
    }
    return this.state === 'menu';
  }

  /** La repetición necesita la jugada, no todo el festejo. */
  get recording() {
    return this.state === 'play' || (this.state === 'goal' && this.goalTimer > GOAL_TIME - 0.7);
  }

  get celebrating() {
    return this.state === 'goal' || (this.state === 'menu' && !!this.demoGoal);
  }
}
