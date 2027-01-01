// Reglas del partido y pantallas: menú, tiempos, pausa, gol, final y estadísticas.
import { DIFFICULTIES } from './ai.js';

const LENGTHS = [2, 4, 6]; // minutos reales de todo el partido
const GOAL_TIME = 3.4;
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

    this._bind('btnPlay', () => this._primary());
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
    $('optLevel').textContent = `RIVAL: ${DIFFICULTIES[this.level].label}`;
    $('optLength').textContent = `DURACIÓN: ${this.length} MIN`;
    $('optCamera').textContent = `CÁMARA: ${CAMERAS[this.camera]}`;
    $('optSound').textContent = `SONIDO: ${this.sound ? 'SÍ' : 'NO'}`;
    this.game.ai.setDifficulty(this.state === 'menu' ? 'normal' : this.level);
    this.audio.setEnabled(this.sound && this.state !== 'paused');
  }

  get overlayOpen() {
    return ['menu', 'paused', 'half', 'over'].includes(this.state);
  }

  _primary() {
    if (this.state === 'menu' || this.state === 'over') this.start();
    else if (this.state === 'paused') this.resume();
    else if (this.state === 'half') this._secondHalf();
  }

  _show(title, text, button, stats) {
    $('overlayTitle').textContent = title;
    $('overlayText').textContent = text;
    $('btnPlay').textContent = button;
    $('overlayStats').innerHTML = stats ? this._statsHtml() : '';
    $('btnQuit').hidden = this.state === 'menu';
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
    this._clearGoal();
    this._newStats();
    this.half = 1;
    this.time = 0;
    this.game.setScore(0, 0);
    this.game.setDemo(true);
    this._clock();
    const [w, d, l] = this._record();
    const played = w + d + l;
    this._show('FOOTBALL MATCH', played ? `HISTORIAL · ${w} G · ${d} E · ${l} P` : 'ROBOTS · 6 CONTRA 6', 'JUGAR', false);
  }

  _clearGoal() {
    this.demoGoal = false;
    this.scorer = null;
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
    this.game.say('¡EMPIEZA EL PARTIDO!');
  }

  _secondHalf() {
    this.state = 'play';
    this.half = 2;
    this.time = 0;
    this.game.ai.kickoff('away');
    this._hide();
    this.audio.whistle(1);
    this.game.say('SEGUNDO TIEMPO · SACA EL RIVAL');
  }

  pause() {
    if (this.state !== 'play' && this.state !== 'goal') return;
    this.game.cancelCharge();
    this.before = this.state;
    this.state = 'paused';
    this._show('PAUSA', `LOCAL ${this.game.scoreHome} — ${this.game.scoreAway} VISITA`, 'SEGUIR', false);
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
    banner.textContent = byHome ? '¡GOOOL!' : 'GOL RIVAL';
    banner.className = byHome ? 'show' : 'show rival';
  }

  _finish() {
    const { scoreHome: h, scoreAway: a } = this.game;
    const rec = this._record();
    rec[h > a ? 0 : h === a ? 1 : 2] += 1;
    save('fm-record', rec.join(','));
    this.state = 'over';
    this.audio.whistle(3);
    const title = h > a ? '¡GANASTE!' : h === a ? 'EMPATE' : 'PERDISTE';
    this._show(title, `LOCAL ${h} — ${a} VISITA`, 'REVANCHA', true);
  }

  _record() {
    const r = String(load('fm-record', '0,0,0')).split(',').map(Number);
    return r.length === 3 && r.every(Number.isFinite) ? r : [0, 0, 0];
  }

  _clock() {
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
      if (this.time >= halfLen && (!shooting || this.time > halfLen + 4)) {
        if (this.half === 2) this._finish();
        else {
          this.state = 'half';
          this.audio.whistle(2);
          this._show('DESCANSO', `LOCAL ${this.game.scoreHome} — ${this.game.scoreAway} VISITA`, 'SEGUNDO TIEMPO', true);
        }
        return false;
      }
      return true;
    }
    if (this.state === 'goal' || this.demoGoal) {
      this.goalTimer -= dt;
      if (this.goalTimer <= 0) {
        this.demoGoal = false;
        $('banner').className = '';
        this.game.ai.kickoff(this.scoredHome ? 'away' : 'home');
        if (this.state === 'goal') {
          this.state = 'play';
          this.audio.whistle(1);
          this.game.say(this.scoredHome ? 'SACA EL RIVAL' : 'SACAS TÚ');
        }
      }
      return true;
    }
    return this.state === 'menu';
  }

  get celebrating() {
    return this.state === 'goal' || (this.state === 'menu' && !!this.demoGoal);
  }
}
