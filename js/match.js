// Reglas del partido y pantallas: menú, tiempos, pausa, gol, final y estadísticas.
import { DIFFICULTIES } from './ai.js';
import { Club, UPGRADES } from './club.js';
import { Cup } from './cup.js';
import { Career } from './career.js';
import { League } from './league.js';
import { HOME_KITS } from './players.js';
import { HOME_NAME, TEAMS, teamById } from './teams.js';
import { Bench } from './bench.js';
import { HALF_L } from './pitch.js';

const LENGTHS = [2, 4, 6]; // minutos reales de todo el partido
const GOAL_TIME = 3.4;
const BUTTONS = { suaves: 'TRANSPARENTES', minimos: 'CASI INVISIBLES', solidos: 'SÓLIDOS' };
const TIMES = { noche: 'NOCHE', tarde: 'ATARDECER', dia: 'DÍA', lluvia: 'LLUVIA' };
const KICKS = 5; // penales por equipo antes de la muerte súbita
const TIPS = [
  'REGATE: TOQUE RÁPIDO EN EL JOYSTICK DERECHO',
  'AL ESPACIO: PASE AL HUECO PARA QUE TU COMPAÑERO CORRA',
  'SIN BALÓN, MANTÉN PORTERO PARA QUE SALGA',
  'PASE LARGO: MANTÉN APRETADO PASE',
  'EFECTO: MUEVE EL JOYSTICK A UN LADO JUSTO DESPUÉS DEL TIRO',
  'PICADA: TOQUE CORTO DE TIRO SI SALE EL PORTERO',
  'OJO: BARRERSE POR DETRÁS ES FALTA Y TARJETA',
  'EL FUERA DE JUEGO SE PUEDE APAGAR EN AJUSTES',
  'CON LA CÁMARA LATERAL ATACAS HACIA LA DERECHA',
  'SI UN COMPAÑERO LEVANTA LA MANO, ESTÁ LIBRE',
  'CÓRNER: HAY UN BOTÓN PARA CADA PALO'
];
const CARDS = { yellow: 'AMARILLA', red: 'ROJA DIRECTA', second: 'SEGUNDA AMARILLA' };
const CUP_TIMES = ['dia', 'tarde', 'noche']; // la final siempre es de noche
const INTRO_TIME = 6;
const STRENGTH = { facil: 0, normal: 1, dificil: 2 };
const CAMERAS = { tv: 'LATERAL', 'tv-lejos': 'LATERAL AMPLIA', 'tv-cerca': 'LATERAL CERCA', media: 'DE ATRÁS', lejos: 'DE ATRÁS AMPLIA', cerca: 'DE ATRÁS CERCA' };

const VERSIONS = { telefono: 'TELÉFONO', pc: 'PC' };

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
    this.camera = load('fm-view', 'tv');
    if (!CAMERAS[this.camera]) this.camera = 'tv';

    this.cup = new Cup();
    this.league = new League();
    this._bind('btnLeague', () => this.openLeague());
    this.career = new Career();
    this._bind('btnCareer', () => this.openCareer());
    $('career').addEventListener('click', (e) => {
      const el = e.target.closest('button');
      const c = this.career;
      if (!el || el.disabled || this.state !== 'career') return;
      const d = el.dataset;
      if (d.tab) { c.tab = d.tab; c.pick = null; c.note = ''; }
      if (d.id) c.tap(Number(d.id));
      if (d.best) c.best();
      if (d.sell) c.sell();
      if (d.buy) c.buy(Number(d.buy));
      this.openCareer();
    });
    this.club = new Club();
    this.hour = load('fm-time', 'noche');
    if (!TIMES[this.hour]) this.hour = 'noche';
    this._bind('optTime', () => {
      const all = Object.keys(TIMES);
      this.hour = all[(all.indexOf(this.hour) + 1) % all.length];
      save('fm-time', this.hour);
      this._options();
    });
    this.offside = load('fm-offside', '1') !== '0';
    this._bind('optOffside', () => {
      this.offside = !this.offside;
      save('fm-offside', this.offside ? '1' : '0');
      this._options();
    });
    this._bind('optSettings', () => this._settings());
    this.voice = load('fm-voice', '0') === '1';
    this._bind('optVoice', () => {
      this.voice = !this.voice;
      save('fm-voice', this.voice ? '1' : '0');
      this._options();
      if (this.voice) this.game.comment.speak('Aquí comienza el partido', true);
    });
    this.bench = new Bench();
    this._bind('btnSubs', () => this._changes());
    $('bench').addEventListener('click', (e) => {
      const d = e.target.dataset;
      if (!d || (!d.in && !d.out)) return;
      this.bench.tap(this.game.ai.home, d);
      $('bench').innerHTML = this.bench.html(this.game.ai.home);
    });
    this._bind('btnClub', () => this.openClub());
    this._bind('optKit', () => { this.club.nextKit(); this.openClub(); });
    $('club').addEventListener('click', (e) => {
      const key = e.target.dataset && e.target.dataset.up;
      if (UPGRADES[key] && this.club.buy(key)) this.openClub();
    });
    this.look = 'futbolistas'; // siempre se empieza con humanos; los robots duran hasta cerrar el juego
    this.game.setLook(this.look);
    this._bind('optLook', () => {
      this.look = this.look === 'robots' ? 'futbolistas' : 'robots';
      this.game.setLook(this.look);
      this._options();
    });
    // Teléfono o PC: se pregunta la primera vez y queda guardado en este aparato
    this.version = load('fm-version', '');
    this.choosing = !VERSIONS[this.version];
    if (this.choosing) this._chooseVersion();
    this.game.setVersion(this.version !== 'pc');
    this._bind('optVersion', () => this._setVersion(this.version === 'pc' ? 'telefono' : 'pc'));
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
    this._bind('btnNewCup', () => {
      // Dos toques, para no perder una competencia a medias por accidente
      if (!this.sure) {
        this.sure = true;
        $('btnNewCup').textContent = '¿SEGURO? TOCA OTRA VEZ';
        return;
      }
      if (this.state === 'career') { this.career.start(this.level); this.openCareer(); } else if (this.state === 'league') { this.league.start(this.level); this.openLeague(); } else { this.cup.start(this.level); this.openCup(); }
    });
    this._bind('optRival', () => {
      this.rival = TEAMS[(TEAMS.indexOf(this.rival) + 1) % TEAMS.length];
      save('fm-rival', this.rival.id);
      this._options();
    });
    const skip = () => {
      if (this.state === 'intro' && this.introTime > 0.3) { this.endIntro(); return; }
      if (this.state === 'replay' && this.game.replay.seen > 0.25) this.endReplay();
    };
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
      save('fm-view', this.camera);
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
      if (e.repeat || this.choosing) return;
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (this.tuning || this.changing) this._primary();
        else if (this.state === 'paused') this.resume();
        else this.pause();
      } else if (e.code === 'Enter' && this.overlayOpen) {
        e.preventDefault();
        this._primary();
      }
    });
    this.toMenu();
  }

  /** Primera pantalla: marca como recomendada la que corresponde a este aparato. */
  _chooseVersion() {
    const touch = window.matchMedia('(pointer: coarse)').matches;
    $('choose').hidden = false;
    for (const [id, key] of [['pickPhone', 'telefono'], ['pickPc', 'pc']]) {
      const best = touch === (key === 'telefono');
      $(id).classList.toggle('best', best);
      if (best) $(id).focus();
      this._bind(id, () => {
        $('choose').hidden = true;
        this.choosing = false;
        this._setVersion(key);
      });
    }
  }

  _setVersion(key) {
    this.version = key;
    save('fm-version', key);
    this.game.setVersion(key !== 'pc');
    this._options();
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
    $('optVersion').textContent = `VERSIÓN: ${VERSIONS[this.version] || ''}`;
    $('optVoice').textContent = `RELATOR CON VOZ: ${!this.voice ? 'NO' : this.sound ? 'SÍ' : 'SÍ (FALTA SONIDO)'}`;
    this.game.comment.voice = this.voice;
    $('optOffside').textContent = `FUERA DE JUEGO: ${this.offside ? 'SÍ' : 'NO'}`;
    this.game.ai.offsideRule = this.offside;
    $('optLook').textContent = `JUGADORES: ${this.look.toUpperCase()}`;
    $('optTime').textContent = `AMBIENTE: ${TIMES[this.hour]}`;
    $('optRival').textContent = `RIVAL: ${this.rival.name} · ${this.rival.tag}`;
    $('optLength').textContent = `DURACIÓN: ${this.length} MIN`;
    $('optCamera').textContent = `CÁMARA: ${CAMERAS[this.camera]}`;
    $('optSound').textContent = `SONIDO: ${this.sound ? 'SÍ' : 'NO'}`;
    // En el torneo cada ronda es un poco más difícil que la anterior
    const inCup = this.mode === 'cup' && this.cup.data;
    const inLeague = this.mode === 'league' && this.league.data;
    const inCareer = this.mode === 'career' && this.career.active;
    const comp = inCup ? this.cup : inLeague ? this.league : inCareer ? this.career.league : null;
    const team = comp ? comp.rival : this.rival;
    const base = inCareer ? Math.min(2.7, STRENGTH[this.level] + this.career.boost + (team.bonus || 0)) : STRENGTH[comp ? comp.data.level : this.level] + (team.bonus || 0);
    this.foe = team;
    this.game.setRival(team);
    this.game.ai.setRival(this.state === 'menu' ? 1 : base + (inCup ? this.cup.round * 0.2 - 0.1 : 0), team.style);
    $('nameAway').textContent = team.name;
    if (!this.playing) this.game.setTime(inCup && this.cup.active ? this._cupHour() : (inLeague || inCareer) && comp.active ? comp.hour : this.hour);
    this.game.setClub(inCareer ? { kit: this.club.kit, levels: this.career.levels() } : this.club);
    this.audio.setEnabled(this.sound && this.state !== 'paused');
  }

  /** Algunas semifinales se juegan con lluvia. */
  _cupHour() {
    const wet = this.cup.round === 1 && this.cup.rival.id.length % 2 === 0;
    return wet ? 'lluvia' : CUP_TIMES[this.cup.round];
  }

  /** Con el partido en marcha el clima no cambia. */
  get playing() {
    return ['play', 'goal', 'replay', 'paused', 'half'].includes(this.state);
  }

  get kind() {
    return this.mode === 'cup' ? this.cup.roundName : this.mode === 'league' ? `LIGA · ${this.league.roundName}` : this.mode === 'career' ? `${this.career.division} · ${this.career.league.roundName}` : 'AMISTOSO';
  }

  get overlayOpen() {
    return ['menu', 'paused', 'half', 'over', 'cup', 'club', 'league', 'career'].includes(this.state);
  }

  _primary() {
    if (this.tuning || this.changing) { this._show(...this.shown); return; }
    if (this.state === 'menu') { this.mode = 'friendly'; this.intro(); }
    else if (this.state === 'club') this.toMenu();
    else if (this.state === 'career') {
      if (this.career.league.active) this.intro();
      else { this.career.nextSeason(this.level); this.openCareer(); }
    }
    else if (this.state === 'cup') {
      if (this.cup.active) this.intro();
      else { this.cup.start(this.level); this.openCup(); }
    } else if (this.state === 'league') {
      if (this.league.active) this.intro();
      else { this.league.start(this.level); this.openLeague(); }
    } else if (this.state === 'over') {
      if (this.mode === 'cup') this.openCup();
      else if (this.mode === 'league') this.openLeague();
      else if (this.mode === 'career') this.openCareer();
      else this.start();
    }
    else if (this.state === 'paused') this.resume();
    else if (this.state === 'half') this._secondHalf();
  }

  /** Pantalla de cambios: se hacen efectivos al volver al partido. */
  _changes() {
    this._settings();
    this.tuning = false;
    this.changing = true;
    $('overlay').classList.add('changing');
    $('overlayTitle').textContent = 'CAMBIOS';
    for (const id of ['optVersion', 'optOffside', 'optVoice', 'optCamera', 'optButtons', 'optSound', 'optTime', 'optLook', 'optLength']) $(id).hidden = true;
    $('bench').innerHTML = this.bench.html(this.game.ai.home);
  }

  _applyChanges() {
    const { ai } = this.game;
    for (const [a, who] of this.bench.plan) ai.substitute(a, who);
    if (this.bench.plan.size) {
      this.game.cameraCut = true;
      $('fade').classList.add('on');
      setTimeout(() => $('fade').classList.remove('on'), 120);
    }
    this.bench.clear();
  }

  /** Todo lo que se cambia pocas veces, en su propia pantalla. */
  _settings() {
    this.tuning = true;
    $('overlayTitle').textContent = 'AJUSTES';
    $('overlayText').textContent = '';
    $('btnPlay').textContent = 'LISTO';
    for (const id of ['overlayStats', 'league', 'career', 'bracket', 'club', 'confetti']) $(id).innerHTML = '';
    $('btnSubs').hidden = true;
    for (const id of ['btnCup', 'btnCareer', 'btnLeague', 'btnClub', 'btnNewCup', 'btnQuit', 'btnCenter', 'optRival', 'optLevel', 'optSettings', 'optKit']) $(id).hidden = true;
    for (const id of ['optVersion', 'optOffside', 'optVoice', 'optCamera', 'optButtons', 'optSound']) $(id).hidden = false;
    $('optTime').hidden = $('optLook').hidden = this.state !== 'menu';
    $('optLength').hidden = this.state === 'paused' || this.state === 'half';
    $('overlay').classList.remove('cup', 'stats', 'squad');
    $('overlay').classList.add('tuning');
  }

  _show(title, text, button, stats) {
    this.tuning = this.changing = false;
    $('bench').innerHTML = '';
    this.shown = [title, text, button, stats];
    $('overlay').classList.remove('tuning', 'changing');
    $('overlayTitle').textContent = title;
    $('overlayText').textContent = text;
    $('btnPlay').textContent = button;
    $('overlayStats').innerHTML = stats ? this._statsHtml() : '';
    const menu = this.state === 'menu';
    const cup = this.state === 'cup';
    const club = this.state === 'club';
    const league = this.state === 'league';
    const career = this.state === 'career';
    $('career').innerHTML = career ? this.career.html() : '';
    $('btnCareer').hidden = !menu;
    $('btnCareer').textContent = this.career.active ? `CARRERA · ${this.career.roundName}` : 'CARRERA';
    $('league').innerHTML = league ? this.league.html() : '';
    $('btnLeague').hidden = !menu;
    $('btnLeague').textContent = this.league.active ? `LIGA · ${this.league.roundName}` : 'LIGA';
    this.sure = false;
    $('btnNewCup').textContent = 'EMPEZAR DE NUEVO';
    $('bracket').innerHTML = cup ? this.cup.html() : '';
    $('club').innerHTML = club ? this.club.html() : '';
    $('btnClub').hidden = !menu;
    $('btnClub').classList.toggle('ready', this.club.canBuy);
    $('optKit').hidden = !club;
    for (const id of ['optTime', 'optLook', 'optLength', 'optCamera', 'optSound', 'optButtons', 'optOffside', 'optVoice', 'optVersion']) $(id).hidden = true;
    const live = (this.state === 'paused' && this.half !== 4) || this.state === 'half';
    const left = this.game.ai.home.subs.length - this.bench.plan.size;
    $('btnSubs').hidden = !live || (!left && !this.bench.plan.size);
    $('btnSubs').textContent = this.bench.plan.size ? `CAMBIOS: ${this.bench.plan.size} LISTO${this.bench.plan.size > 1 ? 'S' : ''}` : `CAMBIOS (${left})`;
    $('optSettings').hidden = club || career || this.state === 'over';
    $('overlay').classList.toggle('cup', cup || league || career);
    $('overlay').classList.toggle('squad', career);
    $('overlay').classList.toggle('stats', !!stats || club);
    $('btnCup').hidden = !menu;
    $('btnCup').textContent = this.cup.active ? `TORNEO · ${this.cup.roundName}` : 'TORNEO';
    $('btnNewCup').hidden = !((cup && this.cup.active) || (league && this.league.active) || career);
    $('optRival').hidden = !(menu || (this.state === 'over' && this.mode === 'friendly'));
    const fresh = (cup && !this.cup.active) || (league && !this.league.active);
    $('optLevel').hidden = club || (!career && this.mode !== 'friendly' && !menu && !fresh);
    $('confetti').innerHTML = '';
    $('btnQuit').hidden = menu || club;
    $('btnCenter').hidden = this.state !== 'paused' || this.half === 4;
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
    const side = () => ({ shots: 0, saves: 0, passes: 0, good: 0, corners: 0, fouls: 0, yellow: 0, red: 0, time: 0 });
    this.stats = { home: side(), away: side() };
    this.scorers = [];
    this.pens = null;
  }

  _statsHtml() {
    const { home, away } = this.stats;
    const total = home.time + away.time || 1;
    const poss = Math.round((home.time / total) * 100);
    const acc = (s) => `${s.passes ? Math.round((s.good / s.passes) * 100) : 0}%`;
    const cards = (s) => `${s.fouls}${s.yellow ? ` 🟨${s.yellow}` : ''}${s.red ? ` 🟥${s.red}` : ''}`;
    const rows = [
      [`${poss}%`, 'POSESIÓN', `${100 - poss}%`],
      [home.shots, 'TIROS', away.shots],
      [acc(home), 'PASES BUENOS', acc(away)],
      [home.saves, 'ATAJADAS', away.saves],
      [home.corners, 'CÓRNERS', away.corners],
      [cards(home), 'FALTAS', cards(away)]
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
    this._newAdded();
    this.game.setScore(0, 0);
    this.game.setSquad(null);
    this.game.setDemo(true);
    this._clock();
    const [w, d, l] = this._record();
    const played = w + d + l;
    const cups = Number(load('fm-trophies', 0)) || 0;
    const record = played ? `HISTORIAL · ${w} G · ${d} E · ${l} P` : 'FÚTBOL 6 CONTRA 6';
    this._show('FOOTBALL MATCH', cups ? `🏆 ${cups} · ${record}` : record, 'AMISTOSO', false);
  }

  /** Mejoras y uniforme de tu equipo. */
  openClub() {
    if (this.state !== 'menu' && this.state !== 'club') return;
    this.state = 'club';
    const next = HOME_KITS.find((k) => k.need > this.club.total);
    $('optKit').textContent = `UNIFORME: ${HOME_KITS[this.club.kit].name}`;
    this._show('MI EQUIPO', `${this.club.points} PUNTOS${next ? ` · NUEVO UNIFORME A LOS ${next.need} GANADOS (LLEVAS ${this.club.total})` : ''}`, 'LISTO', false);
  }

  /** Presentación de los equipos; se salta con un toque. */
  intro() {
    this._clearGoal();
    this.game.setScore(0, 0);
    this.game.setSquad(this.mode === 'career' ? this.career.lineup() : null);
    this.game.setDemo(false);
    this.state = 'intro';
    this.introTime = 0;
    this.introSide = null;
    this.game.replay.clear();
    this._hide();
    document.body.classList.add('intro');
    this.game.lineUp();
    this.game.cameraCut = true;
    this.audio.gasp();
  }

  stepIntro(dt) {
    this.introTime += dt;
    const side = this.introTime < INTRO_TIME / 2 ? 'home' : 'away';
    if (side !== this.introSide) {
      this.introSide = side;
      const home = side === 'home';
      const card = $('introCard');
      $('introName').textContent = home ? HOME_NAME : this.foe.name;
      $('introTag').textContent = home ? (this.mode === 'cup' ? `TORNEO · ${this.cup.roundName}` : this.mode === 'league' || this.mode === 'career' ? this.kind : 'TU EQUIPO') : this.foe.tag;
      card.style.borderColor = home ? '#c8ff45' : this.foe.color;
      card.classList.remove('show');
      void card.offsetWidth; // reinicia la animación
      card.classList.add('show');
    }
    if (this.introTime >= INTRO_TIME) this.endIntro();
  }

  /** La cámara recorre la fila de cada equipo. */
  introCamera() {
    const half = INTRO_TIME / 2;
    const home = this.introTime < half;
    const k = (this.introTime % half) / half;
    const x = (home ? 1 : -1) * (7.6 - k * 5);
    return { pos: new BABYLON.Vector3(x - (home ? 1 : -1) * 0.9, 1.75, 5.2), look: new BABYLON.Vector3(x, 1.35, 0) };
  }

  endIntro() {
    if (this.state !== 'intro') return;
    document.body.classList.remove('intro');
    this.game.cameraCut = true;
    this.start();
  }

  /** Tabla de la liga. */
  openLeague() {
    if (!['over', 'menu', 'league'].includes(this.state)) return;
    if (!this.league.data || (!this.league.active && this.state === 'menu')) this.league.start(this.level);
    this.state = 'league';
    this.mode = 'league';
    if (this.league.active) {
      const r = this.league.rival;
      const level = DIFFICULTIES[this.league.data.level].label;
      this._show('LIGA', `${this.league.roundName} DE 7 · ${level} · ${r.name}: ${r.tag}`, `JUGAR CONTRA ${r.name}`, false);
    } else {
      const won = this.league.place === 1;
      this._show(won ? '¡CAMPEÓN DE LIGA!' : `TERMINASTE ${this.league.place}.º`, won ? `${HOME_NAME} GANÓ LA LIGA` : 'LA PRÓXIMA TEMPORADA ES TUYA', 'NUEVA LIGA', false);
      if (won) this._confetti();
    }
  }

  /** Tu plantel, el mercado y la tabla del modo carrera. */
  openCareer() {
    if (!['over', 'menu', 'career'].includes(this.state)) return;
    const c = this.career;
    if (!c.active) c.start(this.level);
    this.state = 'career';
    this.mode = 'career';
    const { league } = c;
    if (league.active) {
      const r = league.rival;
      this._show('CARRERA', `TEMPORADA ${c.data.season} · ${c.division} · ${league.roundName} DE 7${league.data.round ? ` · VAS ${league.place}.º` : ''}${c.data.titles ? ` · 🏆 ${c.data.titles}` : ''}`, `JUGAR CONTRA ${r.name}`, false);
      return;
    }
    const end = c.outcome;
    const title = { campeon: '¡CAMPEÓN DE PRIMERA!', sube: '¡ASCENDISTE A PRIMERA!', baja: 'DESCENDISTE', sigue: `TERMINASTE ${league.place}.º` }[end];
    if (this.seasonSeen !== c.data.season) { this.seasonSeen = c.data.season; c.tab = 'tabla'; }
    this._show(title, c.data.division === 2 ? 'LOS DOS PRIMEROS SUBEN A PRIMERA' : 'LOS DOS ÚLTIMOS BAJAN A SEGUNDA', `TEMPORADA ${c.data.season + 1}`, false);
    if (end === 'campeon' || end === 'sube') this._confetti();
  }

  /** Tarjeta en pantalla unos segundos. */
  showCard(card, name) {
    const el = $('card');
    // Dos cambios a la vez se anuncian uno detrás del otro
    const now = performance.now();
    const wait = card === 'sub' ? (this.cardFree || 0) - now : 0;
    if (wait > 0) {
      this.cardFree += 1700;
      setTimeout(() => { if (this.playing) this._paintCard(el, card, name); }, wait);
      return;
    }
    this.cardFree = now + 1700;
    this._paintCard(el, card, name);
  }

  _paintCard(el, card, name) {
    el.className = `show ${card}`;
    el.lastElementChild.textContent = CARDS[card] ? `${name} · ${CARDS[card]}` : name;
    clearTimeout(this.cardTimer);
    this.cardTimer = setTimeout(() => { el.className = ''; }, 2600);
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
    document.body.classList.remove('replay', 'intro');
    $('banner').className = '';
  }

  start() {
    this.state = 'play';
    this._clearGoal();
    this._newStats();
    this.half = 1;
    this.time = 0;
    this._newAdded();
    this.game.setScore(0, 0);
    this.game.setSquad(this.mode === 'career' ? this.career.lineup() : null);
    this.game.setDemo(false);
    this.game.ai.matchTime = this.length * 60;
    this.bench.clear();
    this.game.ai.played = new Set([0, 1, 2, 3, 4, 5]);
    this.game.comment.reset();
    this.game.ai.kickoff('home');
    this._hide();
    this._clock();
    this.audio.whistle(1);
    this.game.replay.clear();
    this.game.say(`${this.kind} · CONTRA ${this.foe.name}`);
    $('matchKind').textContent = this.kind;
    // Un consejo nuevo por partido, hasta verlos todos
    const tip = Number(load('fm-tip', 0)) || 0;
    if (this.game.touch && load('fm-run-tip', '') !== 'si') {
      setTimeout(() => {
        if (this.state !== 'play') return;
        save('fm-run-tip', 'si');
        this.game.say('PARA CORRER, EMPUJA EL JOYSTICK A FONDO');
      }, 2400);
    } else if (tip < TIPS.length) {
      setTimeout(() => {
        if (this.state !== 'play' || this.half === 4 || this.game.ai.out || this.game.ai.restart) return;
        save('fm-tip', tip + 1);
        this.game.say(TIPS[tip]);
      }, 2800);
    }
  }

  _secondHalf() {
    this.state = 'play';
    this.half = 2;
    this.time = 0;
    for (const a of this.game.ai.agents) a.energy = Math.min(1, a.energy + 0.15); // descanso
    this.game.ai.kickoff('away');
    this._applyChanges();
    this._newAdded();
    this._hide();
    this.audio.whistle(1);
    this.game.say(`SEGUNDO TIEMPO · SACA ${this.foe.name}`);
  }

  pause() {
    if (!['play', 'goal', 'replay'].includes(this.state)) return;
    this.game.cancelCharge();
    this.before = this.state;
    this.game.comment.quiet();
    this.state = 'paused';
    this._show('PAUSA', this._scoreLine(), 'SEGUIR', false);
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = this.before;
    this._applyChanges();
    this._hide();
  }

  goal(byHome, scorer) {
    this.scoredHome = byHome;
    this.scorer = scorer;
    if (this.state !== 'menu') {
      const min = this._minute();
      const id = byHome ? 'you' : this.foe.id;
      if (scorer) this.scorers.push(`${id}:${scorer.who}`);
      this.game.say(scorer ? `GOL DE ${this.game.nameOf(scorer)} · ${min}'` : `GOL EN CONTRA · ${min}'`);
    }
    this.goalTimer = GOAL_TIME;
    if (this.state === 'menu') { this.goalTimer = 1.5; this.demoGoal = true; return; }
    this.state = 'goal';
    this.lost += 0.5;
    this.advantage = null;
    this.game.setScore(this.game.scoreHome + (byHome ? 1 : 0), this.game.scoreAway + (byHome ? 0 : 1));
    this.audio.goal(byHome);
    const now = [this.game.scoreHome, this.game.scoreAway];
    this.game.comment.goal(byHome, scorer, scorer ? this.scorers.filter((s) => s === this.scorers[this.scorers.length - 1]).length : 0, [now[0] - (byHome ? 1 : 0), now[1] - (byHome ? 0 : 1)], now);
    const banner = $('banner');
    banner.textContent = byHome ? '¡GOOOL!' : `GOL DE ${this.foe.name}`;
    banner.className = byHome ? 'show' : 'show rival';
  }

  _startReplay() {
    $('banner').className = '';
    if (!this.game.replay.begin()) { this._afterGoal(); return; }
    this.state = 'replay';
    this.game.cameraCut = true;
    this.game.ai.agents.forEach((a) => a.ent.ring.setEnabled(false));
    this.game.effects.clear();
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
    this.game.ai.kickoff(this.scoredHome ? 'away' : 'home');
    if (this.state === 'menu') return;
    this.state = 'play';
    this.audio.whistle(1);
    this.game.say(this.scoredHome ? `SACA ${this.foe.name}` : 'SACAS TÚ');
  }

  // ---------- Tanda de penales ----------

  _shootout() {
    this.half = 4;
    this.pens = { home: [], away: [] };
    this.game.cancelCharge();
    this.game.passHold = null;
    this.game.replay.clear();
    this.audio.whistle(2);
    this.first = Math.random() < 0.5 ? 'home' : 'away';
    this._nextKick();
  }

  _nextKick() {
    const { home, away } = this.pens;
    const ai = this.game.ai;
    const other = this.first === 'home' ? 'away' : 'home';
    const side = home.length + away.length === 0 || this.pens[this.first].length === this.pens[other].length ? this.first : other;
    this.kickWait = null;
    $('banner').className = '';
    ai.startDuel(ai[side], this.pens[side].length);
    this.game.say(side === 'home' ? 'APUNTA CON EL JOYSTICK Y MANTÉN TIRO' : 'MUEVE EL JOYSTICK HACIA DONDE TE QUIERES TIRAR');
    this._clock();
  }

  _kicked(byHome, scored) {
    this.pens[byHome ? 'home' : 'away'].push(scored);
    const banner = $('banner');
    banner.textContent = scored ? '¡GOL!' : byHome ? 'FALLÓ' : '¡NO ENTRÓ!';
    banner.className = scored === byHome ? 'show' : 'show rival';
    if (scored) this.audio.goal(byHome); else this.audio.gasp();
    this.kickWait = 1.7;
    this._clock();
  }

  _penScore(side) { return this.pens[side].filter(Boolean).length; }

  /** ¿Ya hay ganador en la tanda? */
  get _pensDecided() {
    const h = this._penScore('home');
    const a = this._penScore('away');
    const left = (s) => Math.max(0, KICKS - this.pens[s].length);
    if (left('home') || left('away')) return h > a + left('away') || a > h + left('home');
    return this.pens.home.length === this.pens.away.length && h !== a;
  }

  _finish() {
    const { scoreHome: h, scoreAway: a } = this.game;
    const pens = this.pens && [this._penScore('home'), this._penScore('away')];
    const edge = h - a || (pens ? pens[0] - pens[1] : 0);
    const rec = this._record();
    rec[edge > 0 ? 0 : edge ? 2 : 1] += 1;
    $('banner').className = '';
    save('fm-record', rec.join(','));
    this.state = 'over';
    this.audio.whistle(3);
    let title = h > a ? '¡GANASTE!' : h === a ? 'EMPATE' : 'PERDISTE';
    if (this.mode === 'cup') {
      const round = this.cup.roundName;
      const strength = STRENGTH[this.cup.data.level];
      const result = this.cup.report(h, a, pens);
      const won = this.club.earn(h + (pens && edge > 0 ? 1 : 0), a, strength, result === 'champion');
      if (result === 'champion') {
        save('fm-trophies', (Number(load('fm-trophies', 0)) || 0) + 1);
        this.audio.goal(true);
      }
      title = result === 'out' ? 'ELIMINADO' : result === 'champion' ? '¡CAMPEÓN!' : round === 'CUARTOS' ? '¡A LA SEMIFINAL!' : '¡A LA FINAL!';
      this._show(title, `${this._scoreLine()} · +${won} PUNTOS`, 'VER TORNEO', true);
      if (result === 'champion') this._confetti();
      return;
    }
    if (this.mode === 'league') {
      const mine = this.scorers.filter((s) => s.startsWith('you:'));
      const theirs = this.scorers.filter((s) => !s.startsWith('you:'));
      const result = this.league.report(h, a, [...mine, ...theirs]);
      const won = this.club.earn(h, a, STRENGTH[this.league.data.level], result === 'champion');
      if (result === 'champion') {
        save('fm-trophies', (Number(load('fm-trophies', 0)) || 0) + 1);
        this.audio.goal(true);
      }
      this._show(title, `${this._scoreLine()} · +${won} PUNTOS`, 'VER TABLA', true);
      return;
    }
    const won = this.club.earn(h, a, STRENGTH[this.level], false);
    if (this.mode === 'career') {
      const { ai } = this.game;
      const tired = ai.home.agents.filter((b) => b.energy < 0.35).map((b) => b.who);
      const { prize } = this.career.report(h, a, this.scorers, [...ai.played], tired);
      if (!this.career.league.active && this.career.outcome === 'campeon') {
        save('fm-trophies', (Number(load('fm-trophies', 0)) || 0) + 1);
        this.audio.goal(true);
      }
      this.seasonSeen = 0;
      this._show(title, `${this._scoreLine()} · +$${prize}`, 'VER PLANTEL', true);
      return;
    }
    this._show(title, `${this._scoreLine()} · +${won} PUNTOS`, 'REVANCHA', true);
  }

  _scoreLine() {
    const pens = this.pens ? ` (${this._penScore('home')}-${this._penScore('away')} EN PENALES)` : '';
    return `${HOME_NAME} ${this.game.scoreHome} — ${this.game.scoreAway} ${this.foe.name}${pens}`;
  }

  _record() {
    const r = String(load('fm-record', '0,0,0')).split(',').map(Number);
    return r.length === 3 && r.every(Number.isFinite) ? r : [0, 0, 0];
  }

  /** Minuto de juego, como se dice en la tele: 37, 45+2… */
  _minute() {
    const min = (this.time / (this.length * 30)) * 45;
    const base = (this.half - 1) * 45;
    return min < 45 ? `${Math.floor(min) + base + 1}` : `${base + 45}+${Math.floor(min - 45) + 1}`;
  }

  // ---------- Tiempo agregado ----------

  _newAdded() {
    this.lost = 0; // minutos perdidos en faltas, tarjetas, cambios y goles
    this.added = null; // minutos que agrega el árbitro; se saben al llegar a los 45
    this.advantage = null; // ataque que se deja terminar con el tiempo cumplido
    this.flight = 0; // segundos que lleva en el aire el último tiro
  }

  /** Equipo que va camino al gol: pasó los 3/4 de cancha, o quedó casi solo frente al portero. */
  _attackOn() {
    const ai = this.game.ai;
    const stop = ai.out || ai.restart;
    if (stop) {
      const team = stop.team || stop.taker.team;
      const at = stop === ai.out ? stop : ai.ball;
      // Un córner o una falta cerca del área son parte de la jugada
      return ['corner', 'freekick', 'penalty'].includes(stop.type) && at.z * team.dir > HALF_L / 2 ? team : null;
    }
    const o = ai.owner;
    if (o && (o.holding || o.role === 'GK')) return null;
    const team = o ? o.team : ai.lastTeam;
    const u = ai.ball.z * team.dir;
    if (u > HALF_L / 2) return team;
    if (this.advantage && this.advantage.team === team && u > 0) return team;
    const between = team.rival.agents.filter((a) => a.role !== 'GK' && a.pos.z * team.dir > u).length;
    return o && u > 0 && between < 2 ? team : null;
  }

  /** ¿Pita el final del tiempo? Agrega lo perdido y nunca corta un ataque. */
  _timeUp(dt) {
    const ai = this.game.ai;
    const halfLen = this.length * 30;
    const minute = halfLen / 45;
    if (this.time < halfLen) return false;
    if (this.added === null) {
      this.added = this.lost > 0 ? Math.min(6, Math.max(1, Math.round(this.lost))) : 0;
      if (this.added) {
        this.game.say(`SE AGREGA${this.added > 1 ? 'N' : ''} ${this.added} MINUTO${this.added > 1 ? 'S' : ''}`);
        this.game.referee.sign('up', 1.5, ai.ball);
      }
      this._clock();
    }
    if (this.time < halfLen + this.added * minute) return false;
    const stop = ai.out || ai.restart;
    if (stop && stop.type === 'penalty') return false; // un penal siempre se alcanza a tirar
    const team = this._attackOn();
    if (!this.advantage && team) {
      // Unos 2 minutos de juego, y nunca menos de 8 segundos reales
      this.advantage = { team, left: Math.max(8, 2 * minute), gone: 0 };
      this.game.say('EL ÁRBITRO DEJA SEGUIR LA JUGADA');
    }
    const adv = this.advantage;
    if (adv && adv.left > 0) {
      // Un rebote o un toque del rival no termina la jugada: tiene que perderla de verdad
      adv.gone = team === adv.team ? 0 : adv.gone + dt;
      if (!stop) adv.left -= dt;
      if (adv.gone < 0.8) { this.flight = 0; return false; }
    }
    // Tampoco corta con el balón en vuelo hacia el arco
    const { ballVel } = this.game;
    const shot = !ai.owner && !stop && Math.hypot(ballVel.x, ballVel.z) > 15 && ballVel.z * ai.lastTeam.dir > 0 && ai.ball.z * ai.lastTeam.dir > 0;
    this.flight += dt;
    return !shot || this.flight > 4;
  }

  _clock() {
    if (this.half === 4) {
      const text = `PENALES ${this._penScore('home')}-${this._penScore('away')}`;
      if (this.clockText !== text) $('clock').textContent = this.clockText = text;
      return;
    }
    const halfLen = this.length * 30;
    const min = (this.time / halfLen) * 45 + (this.half - 1) * 45;
    const m = Math.floor(min);
    const s = Math.floor((min - m) * 60);
    const text = `${this.half}T ${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${this.added ? ` +${this.added}` : ''}`;
    if (text !== this.clockText) {
      this.clockText = text;
      $('clock').textContent = text;
    }
  }

  onEvent(type, agent, extra) {
    if (this.state !== 'play') return;
    if (type === 'duel') { this._kicked(agent.team.name === 'home', extra); return; }
    if (this.half === 4) return;
    const s = this.stats[agent.team.name];
    if (type === 'sub') this.lost += 0.5;
    if (type === 'shot') s.shots += 1;
    else if (type === 'save') s.saves += 1;
    else if (type === 'foul') {
      s.fouls += 1;
      this.lost += extra.card ? (extra.card === 'yellow' ? 1 : 1.5) : 0.6;
      if (extra.card === 'yellow') s.yellow += 1;
      else if (extra.card) s.red += 1;
    } else if (type === 'out' && extra === 'corner') s.corners += 1;
    else if (type === 'pass') s.passes += 1;
    else if (type === 'passCompleted') s.good += 1;
  }

  /** Devuelve true si el juego debe avanzar en este cuadro. */
  update(dt) {
    if (this.state === 'play' && this.half === 4) {
      if (this.kickWait !== null) {
        this.kickWait -= dt;
        if (this.kickWait <= 0) {
          if (this._pensDecided) { this._finish(); return false; }
          this._nextKick();
        }
      }
      return true;
    }
    if (this.state === 'play') {
      this.time += dt;
      const ai = this.game.ai;
      if (ai.owner) this.stats[ai.owner.team.name].time += dt;
      this._clock();
      const halfLen = this.length * 30;
      if (this.half === 2 && this.time > halfLen * 0.85 && !ai.out && !ai.restart) this.game.comment.ending(this.game.scoreHome, this.game.scoreAway);
      if (this._timeUp(dt)) {
        if (this.half === 2) {
          if (this.mode === 'cup' && this.game.scoreHome === this.game.scoreAway) { this._shootout(); return true; }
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
