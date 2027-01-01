// Modo carrera: un plantel propio que crece, se lesiona, se compra y se vende. Dos divisiones de 7 fechas.
// Se guarda solo en este aparato.
import { League } from './league.js';
import { SECOND, TEAMS } from './teams.js';

const KEY = 'fm-career';
const MAX = 12; // jugadores en el plantel
const MIN = 9;
const SLOTS = ['MF', 'DF', 'DF', 'FW', 'FW', 'GK']; // puestos titulares; 6 a 8 son la banca
const POS = { GK: 'POR', DF: 'DEF', MF: 'MED', FW: 'DEL' };
const LONG = { GK: 'PORTERO', DF: 'DEFENSA', MF: 'MEDIO', FW: 'DELANTERO' };
// Aspectos disponibles (ver LOOKS en players.js)
const FIELD_LOOKS = [0, 1, 2, 3, 4, 13, 14, 15, 19, 20, 21, 22, 23, 24, 25, 26];
const KEEPER_LOOKS = [5, 27, 28];
const PRIZES = [250, 180, 130, 90, 60, 40, 30, 20];
const START = [
  ['VERA', 'MF', 60, 24, 10], ['ROJAS', 'DF', 58, 27, 2], ['PINO', 'DF', 55, 21, 4], ['LUNA', 'FW', 59, 22, 7], ['SOTO', 'FW', 56, 30, 9],
  ['ARCE', 'GK', 57, 28, 1], ['NÚÑEZ', 'MF', 53, 19, 8], ['SILVA', 'DF', 54, 31, 11], ['LEÓN', 'FW', 52, 18, 5]
];
const NAMES = ['AGUILAR', 'ARAYA', 'BARRÍA', 'BUSTOS', 'CAMPOS', 'CÁRDENAS', 'CASTRO', 'CERDA', 'CORTÉS', 'DÍAZ', 'DURÁN', 'ESPINOZA', 'FARÍAS', 'FUENTES', 'GALLARDO', 'GODOY', 'HERRERA', 'IBARRA', 'JARA', 'LAGOS', 'LEIVA', 'MANCILLA', 'MATUS', 'MOLINA', 'MONDACA', 'MUÑOZ', 'NAVARRO', 'OLIVARES', 'OSORIO', 'PAREDES', 'PEÑA', 'QUIROZ', 'REYES', 'RIQUELME', 'SAAVEDRA', 'SALAZAR', 'TAPIA', 'TORO', 'URRUTIA', 'VALDÉS', 'VIDELA', 'YÁÑEZ', 'ZAMORA', 'ZÚÑIGA'];

const FRESH = { fit: 100, games: 0, allGames: 0, allGoals: 0, boots: 0 }; // físico, partidos y goles
const any = (list) => list[Math.floor(Math.random() * list.length)];
const between = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const limit = (v, a, b) => Math.max(a, Math.min(b, v));

/** Valor en miles: sube rápido con el nivel y baja con la edad. */
export function valueOf(p) {
  const age = p.age <= 22 ? 1.3 : p.age <= 28 ? 1 : p.age <= 31 ? 0.7 : 0.4;
  return Math.max(5, Math.round((Math.max(0, p.rating - 44) ** 2 * 0.5 * age) / 5) * 5);
}

export class Career {
  constructor() {
    this.tab = 'plantel';
    this.pick = null;
    this.sure = false;
    this.data = null;
    try {
      const d = JSON.parse(localStorage.getItem(KEY));
      const good = (p) => p && Number.isInteger(p.id) && /^[A-ZÁÉÍÓÚÑÜ ]{2,14}$/.test(p.name) && POS[p.pos]
        && [p.rating, p.age, p.look, p.pot, p.number, p.inj, p.goals].every(Number.isFinite);
      if (d && Array.isArray(d.squad) && d.squad.length >= MIN && d.squad.every(good) && Array.isArray(d.market) && d.market.every(good)
        && Number.isFinite(d.money) && Number.isInteger(d.season) && (d.division === 1 || d.division === 2)) this.data = d;
      // Las carreras guardadas antes no traen el físico, la ficha ni los objetivos
      if (this.data) {
        for (const p of [...d.squad, ...d.market]) for (const [k, v] of Object.entries(FRESH)) if (!Number.isFinite(p[k])) p[k] = v;
        d.past = Array.isArray(d.past) ? d.past.filter((q) => q && [q.season, q.division, q.place].every(Number.isInteger)) : [];
        const fine = (a) => a && ['puesto', 'goles', 'valla', 'figura', 'joven'].includes(a.kind) && Number.isFinite(a.n) && Number.isFinite(a.prize);
        if (!Array.isArray(d.aims) || !d.aims.length || !d.aims.every(fine)) d.aims = null;
      }
    } catch { /* guardado ilegible: se empieza de nuevo */ }
    this._league();
    if (this.data && !this.league.data) this.data = null;
    if (this.data && !this.data.aims) this._aims();
  }

  _league() {
    const second = this.data && this.data.division === 2;
    this.league = new League('fm-career-league', second ? SECOND : TEAMS);
  }

  get active() { return !!this.data; }

  get division() { return this.data.division === 1 ? 'PRIMERA' : 'SEGUNDA'; }

  get roundName() { return `T${this.data.season} · ${this.league.roundName}`; }

  /** Cuánto más fuertes son los rivales según la división y las temporadas. */
  get boost() { return (this.data.division === 1 ? 0.3 : -0.35) + Math.min(0.3, (this.data.season - 1) * 0.06); }

  start(level) {
    this.data = { season: 1, division: 2, money: 150, next: 1, squad: [], market: [], news: [], titles: 0, past: [] };
    START.forEach(([name, pos, rating, age, number], i) => {
      this.data.squad.push({ id: this.data.next++, name, pos, rating, age, number, look: [0, 1, 2, 3, 4, 5, 13, 14, 15][i], pot: rating + between(8, 22), inj: 0, goals: 0, ...FRESH });
    });
    this._league();
    this.league.start(level);
    this._market();
    this._aims();
    this.tab = 'plantel';
    this._save();
  }

  // ---------- Plantel ----------

  /** Los titulares y la banca son los primeros 9 del plantel, en el orden de los puestos. */
  rating(p, slot) {
    const want = SLOTS[slot];
    if (!want || want === p.pos) return p.rating;
    if (want === 'GK' || p.pos === 'GK') return p.rating - 25;
    return p.rating - (want === 'MF' || p.pos === 'MF' ? 3 : 7); // fuera de puesto rinde menos
  }

  /** Lo que el partido necesita de cada puesto (0 a 8); null si no puede entrar. */
  lineup() {
    return this.data.squad.slice(0, 9).map((p, i) => (i > 5 && (p.inj || p.pos === 'GK') ? null
      : { id: p.id, name: p.name, look: p.look, number: p.number, rating: this.rating(p, i), fit: p.fit / 100 }));
  }

  /** Nivel de equipo en la misma escala que las mejoras de MI EQUIPO (0 a 5). */
  levels() {
    const s = this.data.squad;
    const mean = (ids) => ids.reduce((n, i) => n + this.rating(s[i], i), 0) / ids.length;
    const level = (r) => limit((r - 55) / 6, 0, 5);
    return { speed: 0, shot: level(mean([0, 3, 4])), defense: level(mean([0, 1, 2])), keeper: level(mean([5])) };
  }

  /** Nadie lesionado de titular, y un portero en el arco. */
  _tidy() {
    const s = this.data.squad;
    for (let i = 0; i < 6; i++) {
      const fits = (p) => !p.inj && (i === 5) === (p.pos === 'GK');
      if (fits(s[i])) continue;
      let best = -1;
      for (let j = 6; j < s.length; j++) if (fits(s[j]) && (best < 0 || this.rating(s[j], i) > this.rating(s[best], i))) best = j;
      if (best >= 0) [s[i], s[best]] = [s[best], s[i]];
    }
    // En la banca, primero los que pueden entrar
    const ready = (p) => (p.inj || p.pos === 'GK' ? 1 : 0);
    this.data.squad = [...s.slice(0, 6), ...s.slice(6).sort((a, b) => ready(a) - ready(b))];
  }

  /** Toque en un jugador: el primero lo elige y el segundo los cambia de lugar. */
  tap(id) {
    const s = this.data.squad;
    const a = s.findIndex((p) => p.id === this.pick);
    const b = s.findIndex((p) => p.id === id);
    this.sure = false;
    this.note = '';
    if (b < 0) return;
    if (a < 0 || a === b) { this.pick = a === b ? null : id; return; }
    const [p, q] = [s[a], s[b]];
    const wrong = (x, slot) => slot < 6 && ((slot === 5) !== (x.pos === 'GK') || x.inj > 0);
    if (wrong(p, b) || wrong(q, a)) {
      this.note = p.inj && b < 6 ? `${p.name} ESTÁ EN RECUPERACIÓN` : q.inj && a < 6 ? `${q.name} ESTÁ EN RECUPERACIÓN` : 'EN EL ARCO SOLO PUEDE IR UN PORTERO';
      this.pick = id;
      return;
    }
    [s[a], s[b]] = [q, p];
    this.pick = null;
    this._save();
  }

  /** Arma el mejor equipo posible, dejando descansar a los cansados. */
  best() {
    const s = this.data.squad;
    const left = s.slice();
    const worth = (p, i) => this.rating(p, i) - Math.max(0, 75 - p.fit) * 0.3;
    const take = (i, fits) => {
      const list = left.filter(fits).sort((a, b) => worth(b, i) - worth(a, i));
      const p = list[0];
      if (p) left.splice(left.indexOf(p), 1);
      return p;
    };
    const team = [5, 0, 1, 2, 3, 4].map((i) => [i, take(i, (p) => !p.inj && (i === 5) === (p.pos === 'GK'))]);
    if (team.some(([, p]) => !p)) return;
    const first = team.sort((a, b) => a[0] - b[0]).map(([, p]) => p);
    this.data.squad = [...first, ...left.sort((a, b) => worth(b, 9) - worth(a, 9))];
    this._tidy();
    this.pick = null;
    this.note = 'EQUIPO LISTO: LOS MÁS CANSADOS DESCANSAN';
    this._save();
  }

  // ---------- Objetivos ----------

  /** Dos metas por temporada: una de posición y otra al azar. */
  _aims() {
    const d = this.data;
    const last = d.past[d.past.length - 1];
    const same = last && last.division === d.division;
    const place = d.division === 2 ? (d.season === 1 ? 4 : 2) : same ? Math.max(1, last.place - 1) : 5;
    const more = d.division === 1 ? 1.5 : 1;
    const extra = [['goles', d.division === 1 ? 11 : 13, 90], ['valla', 9, 90], ['figura', 5, 80]];
    if (d.squad.some((p) => p.age <= 21 && p.pos !== 'GK')) extra.push(['joven', 4, 80]);
    const [kind, n, prize] = any(extra);
    d.aims = [{ kind: 'puesto', n: Math.min(7, place), prize: Math.round((place <= 2 ? 200 : 140) * more) }, { kind, n, prize: Math.round(prize * more) }];
  }

  /** Cómo va una meta: { text, now, ok }. */
  aim(a) {
    const t = this.league.data.table.you;
    const over = !this.league.active;
    if (a.kind === 'puesto') {
      const { place } = this.league;
      return { text: a.n === 1 ? 'SAL CAMPEÓN' : `TERMINA ENTRE LOS ${a.n} PRIMEROS`, now: this.league.data.round ? `VAS ${place}.º` : 'POR JUGAR', ok: over && place <= a.n };
    }
    if (a.kind === 'goles') return { text: `MARCA ${a.n} GOLES`, now: `${t.gf} DE ${a.n}`, ok: t.gf >= a.n };
    if (a.kind === 'valla') return { text: `NO RECIBAS MÁS DE ${a.n} GOLES`, now: `LLEVAS ${t.ga}`, ok: over && t.ga <= a.n };
    if (a.kind === 'figura') {
      const top = [...this.data.squad].sort((p, q) => q.goals - p.goals)[0];
      return { text: `QUE UN JUGADOR TUYO HAGA ${a.n} GOLES`, now: top.goals ? `${top.name}: ${top.goals}` : 'NADIE AÚN', ok: top.goals >= a.n };
    }
    const kid = this.data.squad.filter((p) => p.age <= 21 && p.pos !== 'GK').sort((p, q) => q.games - p.games)[0];
    return { text: `HAZ JUGAR ${a.n} PARTIDOS A UN MENOR DE 22`, now: kid ? `${kid.name}: ${kid.games}` : 'NO TIENES', ok: !!kid && kid.games >= a.n };
  }

  /** Al terminar la última fecha se pagan las metas y el premio al goleador. */
  _close() {
    const d = this.data;
    const news = [];
    for (const a of d.aims) {
      a.done = this.aim(a).ok;
      if (!a.done) continue;
      d.money += a.prize;
      news.push(`META CUMPLIDA: +$${a.prize}`);
    }
    const top = Object.entries(this.league.data.goals).sort((a, b) => b[1] - a[1]);
    const star = top.length && top.find(([key, n]) => n === top[0][1] && key.startsWith('you:'));
    const p = star && d.squad.find((q) => `you:${q.name}` === star[0]);
    if (p) {
      const prize = d.division === 1 ? 150 : 100;
      p.boots += 1;
      d.money += prize;
      news.push(`${p.name} ES EL GOLEADOR DE LA LIGA: +$${prize}`);
    }
    d.past = [...d.past, { season: d.season, division: d.division, place: this.league.place }].slice(-6);
    return news;
  }

  // ---------- Mercado ----------

  _free(looks) {
    const used = new Set([...this.data.squad, ...this.data.market].map((p) => p.look));
    return looks.filter((l) => !used.has(l));
  }

  _make(pos, rating, age) {
    const d = this.data;
    const all = [...d.squad, ...d.market];
    const look = any(this._free(pos === 'GK' ? KEEPER_LOOKS : FIELD_LOOKS));
    const name = any(NAMES.filter((n) => !all.some((p) => p.name === n)));
    let number = pos === 'GK' ? 12 : 3;
    while (all.some((p) => p.number === number)) number += 1;
    return { id: d.next++, name, pos, rating, age, number, look, pot: limit(rating + between(2, Math.max(4, 30 - age) + 4), 0, 92), inj: 0, goals: 0, ...FRESH };
  }

  _market() {
    const d = this.data;
    d.market = [];
    const level = Math.round(d.squad.slice(0, 6).reduce((n, p) => n + p.rating, 0) / 6);
    const keepers = this._free(KEEPER_LOOKS).length;
    for (const pos of ['DF', 'MF', 'FW', keepers && Math.random() < 0.4 ? 'GK' : any(['DF', 'MF', 'FW'])]) {
      const age = between(17, 32);
      // Los jóvenes llegan más verdes, pero crecen
      d.market.push(this._make(pos, limit(level + between(-4, 9) - Math.max(0, 21 - age) * 2, 45, 90), age));
    }
  }

  buy(id) {
    const d = this.data;
    const p = d.market.find((q) => q.id === id);
    if (!p || this.blocked(p)) return;
    d.money -= valueOf(p);
    d.market = d.market.filter((q) => q !== p);
    d.squad.push(p);
    this._tidy();
    this.note = `${p.name} YA ES TUYO · PONLO EN EL PLANTEL`;
    this._save();
  }

  blocked(p) {
    const d = this.data;
    if (d.squad.length >= MAX) return 'PLANTEL LLENO';
    if (p.pos === 'GK' && d.squad.filter((q) => q.pos === 'GK').length > 1) return 'YA TIENES 2';
    return valueOf(p) > d.money ? 'NO ALCANZA' : '';
  }

  /** Motivo por el que no se puede vender, o vacío. */
  keep(p) {
    const { squad } = this.data;
    if (squad.length <= MIN) return 'MÍNIMO 9 JUGADORES';
    if (p.pos === 'GK' && squad.filter((q) => q.pos === 'GK').length < 2) return 'ES TU ÚNICO PORTERO';
    return squad.filter((q) => q !== p && q.pos !== 'GK' && !q.inj).length < 6 ? 'NO QUEDARÍAN SUPLENTES' : '';
  }

  sell() {
    const d = this.data;
    const p = d.squad.find((q) => q.id === this.pick);
    if (!p || this.keep(p)) return;
    if (!this.sure) { this.sure = true; return; }
    const i = d.squad.indexOf(p);
    // El mejor de afuera ocupa su lugar
    if (i < 6) {
      let j = -1;
      d.squad.forEach((q, n) => { if (n > 5 && !q.inj && (q.pos === 'GK') === (i === 5) && (j < 0 || this.rating(q, i) > this.rating(d.squad[j], i))) j = n; });
      if (j < 0) return;
      d.squad[i] = d.squad[j];
      d.squad.splice(j, 1);
    } else d.squad.splice(i, 1);
    const paid = Math.round(valueOf(p) * 0.8);
    d.money += paid;
    this.pick = null;
    this.sure = false;
    this.note = `VENDISTE A ${p.name} EN $${paid}`;
    this._tidy();
    this._save();
  }

  // ---------- Después del partido ----------

  /** scorers: 'equipo:puesto'; played: puestos (0 a 8) que jugaron; tired: puestos que terminaron agotados. */
  report(mine, theirs, scorers, played, tired) {
    const d = this.data;
    const team = d.squad.slice(0, 9);
    const news = [];
    const goals = scorers.map((s) => {
      const [id, who] = s.split(':');
      const p = id === 'you' && team[who];
      if (!p) return s;
      p.goals += 1;
      p.allGoals += 1;
      return `you:${p.name}`;
    });
    for (const p of d.squad) if (p.inj > 0) { p.inj -= 1; if (!p.inj) news.push(`${p.name} SE RECUPERÓ`); }
    team.forEach((p, slot) => {
      const on = played.includes(slot);
      const worn = p.fit;
      if (on) { p.games += 1; p.allGames += 1; }
      if (p.inj && !on) return;
      let chance = p.age <= 21 ? 0.55 : p.age <= 25 ? 0.4 : p.age <= 29 ? 0.22 : p.age <= 32 ? 0.08 : 0;
      if (!on) chance *= 0.4;
      else chance += (mine > theirs ? 0.08 : 0) + (goals.includes(`you:${p.name}`) ? 0.25 : 0);
      if (p.rating < p.pot && Math.random() < chance) { p.rating += 1; news.push(`${p.name} SUBE A ${p.rating}`); }
      const hurt = d.squad.filter((q) => q.inj).length;
      const spare = d.squad.filter((q) => q !== p && !q.inj && q.pos !== 'GK').length > 5;
      if (on && p.pos !== 'GK' && hurt < 2 && spare && Math.random() < (tired.includes(slot) ? 0.09 : 0.03) + (worn < 50 ? 0.08 : 0)) {
        p.inj = between(1, 3);
        news.unshift(`${p.name} LESIONADO: ${p.inj} FECHA${p.inj > 1 ? 'S' : ''}`);
      }
    });
    // Jugar todas las fechas desgasta; quedarse en la banca recupera
    d.squad.forEach((p, slot) => {
      const on = slot < 9 && played.includes(slot);
      const cost = !on ? -30 : p.pos === 'GK' ? 2 : slot > 5 ? 4 : p.age > 30 ? 18 : p.age < 22 ? 11 : 14;
      p.fit = limit(p.fit - cost, 30, 100);
    });
    const worn = d.squad.slice(0, 6).filter((p) => p.fit < 60).length;
    if (worn) news.push(worn > 1 ? `${worn} TITULARES CANSADOS` : '1 TITULAR CANSADO');
    const pay = (mine > theirs ? 110 : mine === theirs ? 60 : 30) + Math.min(5, mine) * 10;
    const prize = d.division === 1 ? Math.round(pay * 1.5) : pay;
    d.money += prize;
    const result = this.league.report(mine, theirs, goals);
    if (!this.league.active) news.unshift(...this._close());
    d.news = news.slice(0, 4);
    this.tab = 'plantel';
    this.note = '';
    this.pick = null;
    this._tidy();
    this._market();
    this._save();
    return { prize, result };
  }

  /** Cómo terminó la temporada: 'campeon', 'sube', 'baja' o 'sigue'. */
  get outcome() {
    const { place } = this.league;
    if (this.data.division === 2) return place <= 2 ? 'sube' : 'sigue';
    return place === 1 ? 'campeon' : place >= 7 ? 'baja' : 'sigue';
  }

  nextSeason(level) {
    const d = this.data;
    const news = [];
    const prize = PRIZES[this.league.place - 1] * (d.division === 1 ? 2 : 1);
    const { outcome } = this;
    d.money += prize;
    if (outcome === 'campeon') d.titles += 1;
    d.division = outcome === 'sube' ? 1 : outcome === 'baja' ? 2 : d.division;
    d.season += 1;
    d.market = [];
    d.squad = d.squad.map((p) => {
      p.age += 1;
      p.inj = 0;
      p.goals = p.games = 0;
      p.fit = 100;
      if (p.age > 32) p.rating = Math.max(45, p.rating - between(1, 3));
      if (p.age < 36) return p;
      // Se retira y sube un juvenil a su puesto
      const kid = this._make(p.pos === 'GK' && !this._free(KEEPER_LOOKS).length ? 'MF' : p.pos, between(52, 58), 18);
      if (p.pos === 'GK' && kid.pos !== 'GK') return p;
      news.push(`${p.name} SE RETIRA · SUBE ${kid.name}`);
      return kid;
    });
    this._league();
    this.league.start(level);
    this._tidy();
    this._market();
    this._aims();
    d.news = [`PREMIO DE LA TEMPORADA: $${prize}`, ...news].slice(0, 4);
    this._save();
  }

  _save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* sin almacenamiento */ }
  }

  // ---------- Pantalla ----------

  html() {
    const tabs = [['plantel', 'PLANTEL'], ['fichajes', 'FICHAJES'], ['tabla', 'TABLA'], ['metas', 'METAS']]
      .map(([id, name]) => `<button class="mini-btn ${id === this.tab ? 'on' : ''}" type="button" data-tab="${id}">${name}</button>`).join('');
    const body = this.tab === 'tabla' ? `<div class="league">${this.league.html()}</div>` : this.tab === 'metas' ? this._aimsHtml() : this.tab === 'fichajes' ? this._marketHtml() : this._squadHtml();
    return `<nav>${tabs}<b>$${this.data.money}</b></nav>${body}`;
  }

  _aimsHtml() {
    const d = this.data;
    const over = !this.league.active;
    const rows = d.aims.map((a) => {
      const { text, now, ok } = this.aim(a);
      const done = over ? a.done : ok;
      return `<div class="${done ? 'ok' : over ? 'lost' : ''}"><i>${done ? '✔' : over ? '✕' : '●'}</i><span>${text}<small>${now}</small></span><b>$${a.prize}</b></div>`;
    }).join('');
    const extra = '<div><i>●</i><span>TEN AL GOLEADOR DE LA LIGA<small>PREMIO EXTRA</small></span>'
      + `<b>$${d.division === 1 ? 150 : 100}</b></div>`;
    const past = d.past.slice(-4).map((q) => `T${q.season} ${q.division === 1 ? 'PRIMERA' : 'SEGUNDA'} ${q.place}.º`).join(' · ');
    return `<div class="market aims">${rows}${extra}</div><p class="news">${past || 'LAS METAS SE PAGAN AL TERMINAR LA TEMPORADA'}</p>`;
  }

  _squadHtml() {
    const s = this.data.squad;
    const row = (p, i) => {
      const out = SLOTS[i] && SLOTS[i] !== p.pos;
      const extra = p.inj ? `<u>✚ ${p.inj}</u>` : p.goals ? `<small>⚽ ${p.goals}</small>` : '<small></small>';
      return `<button type="button" data-id="${p.id}" class="${p.id === this.pick ? 'on' : ''} ${p.inj ? 'hurt' : ''}">`
        + `<i class="${out ? 'out' : ''}">${POS[SLOTS[i] || p.pos]}</i><span>${p.name}</span>${extra}<em class="${p.fit < 50 ? 'low' : p.fit < 70 ? 'mid' : ''}"><s style="width:${p.fit}%"></s></em><b>${this.rating(p, i)}</b></button>`;
    };
    const p = s.find((q) => q.id === this.pick);
    let foot = this.note || this.data.news.join(' · ') || 'TOCA DOS JUGADORES PARA CAMBIARLOS DE LUGAR';
    if (!p) foot += '<button class="mini-btn" type="button" data-best="1">ARMAR EQUIPO</button>';
    if (p) {
      const why = this.keep(p);
      const price = Math.round(valueOf(p) * 0.8);
      foot = `<span>${this.note || `${p.name} · ${LONG[p.pos]} · ${p.age} AÑOS · ${p.rating < p.pot ? 'PUEDE CRECER ▲ · ' : ''}FÍSICO ${Math.round(p.fit)} %<br>TEMPORADA: ${p.games} PJ, ${p.goals} G · CARRERA: ${p.allGames} PJ, ${p.allGoals} G${p.boots ? ` · GOLEADOR DE LIGA ×${p.boots}` : ''}`}</span>`
        + `<button class="mini-btn" type="button" data-sell="1" ${why ? 'disabled' : ''}>${why || (this.sure ? `¿SEGURO? $${price}` : `VENDER $${price}`)}</button>`;
    }
    return `<div class="squad"><section><h2>TITULARES</h2>${s.slice(0, 6).map(row).join('')}</section>`
      + `<section><h2>BANCA Y RESERVA</h2>${s.slice(6).map((q, i) => row(q, i + 6)).join('')}</section></div><p class="news">${foot}</p>`;
  }

  _marketHtml() {
    const rows = this.data.market.map((p) => {
      const why = this.blocked(p);
      return `<div><i>${POS[p.pos]}</i><span>${p.name}<small>${p.age} AÑOS${p.pot - p.rating > 7 ? ' · PROMESA' : ''}</small></span><b>${p.rating}</b>`
        + `<button class="mini-btn" type="button" data-buy="${p.id}" ${why ? 'disabled' : ''}>${why || `FICHAR $${valueOf(p)}`}</button></div>`;
    }).join('');
    return `<div class="market">${rows || '<p>YA FICHASTE A TODOS</p>'}</div><p class="news">${this.note || `NUEVAS OFERTAS DESPUÉS DE CADA PARTIDO · PLANTEL ${this.data.squad.length} DE ${MAX}`}</p>`;
  }
}
