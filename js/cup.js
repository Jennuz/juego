// Torneo de 8 equipos a eliminación directa. Se guarda solo en el teléfono.
import { TEAMS, teamById, HOME_NAME } from './teams.js';

const KEY = 'fm-cup';
const ROUNDS = ['CUARTOS', 'SEMIFINAL', 'FINAL'];
const YOU = 'you';

export class Cup {
  constructor() {
    this.data = null;
    try {
      const d = JSON.parse(localStorage.getItem(KEY));
      if (d && Array.isArray(d.rounds) && d.rounds.length && d.rounds[0].length === 4) this.data = d;
    } catch { /* guardado ilegible: se empieza de nuevo */ }
  }

  get active() { return !!this.data && !this.data.over; }

  get round() { return this.data.rounds.length - 1; }

  get roundName() { return ROUNDS[this.round]; }

  get myMatch() {
    return this.data.rounds[this.round].find((m) => m.a === YOU || m.b === YOU);
  }

  get rival() {
    const m = this.myMatch;
    return teamById(m.a === YOU ? m.b : m.a);
  }

  start(level) {
    // El campeón siempre espera en la otra mitad del cuadro
    const rest = TEAMS.filter((t) => t.id !== 'titanio').map((t) => t.id);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    const [a, b, c, d, e, f] = rest;
    this.data = {
      level,
      over: false,
      champion: null,
      rounds: [[[YOU, a], [b, c], ['titanio', d], [e, f]].map(([x, y]) => ({ a: x, b: y }))]
    };
    this._save();
  }

  /** Registra tu resultado, simula los demás y arma la ronda siguiente. */
  report(mine, theirs, pens) {
    const list = this.data.rounds[this.round];
    for (const m of list) {
      if (m === this.myMatch) {
        m.ga = m.a === YOU ? mine : theirs;
        m.gb = m.a === YOU ? theirs : mine;
        if (pens) [m.pa, m.pb] = m.a === YOU ? pens : [pens[1], pens[0]];
      } else this._simulate(m);
    }
    const winners = list.map((m) => (m.ga + (m.pa || 0) / 100 > m.gb + (m.pb || 0) / 100 ? m.a : m.b));
    if (!winners.includes(YOU) || winners.length === 1) {
      this.data.over = true;
      this.data.champion = winners.length === 1 ? winners[0] : null;
      this._save();
      return winners[0] === YOU && winners.length === 1 ? 'champion' : 'out';
    }
    const next = [];
    for (let i = 0; i < winners.length; i += 2) next.push({ a: winners[i], b: winners[i + 1] });
    this.data.rounds.push(next);
    this._save();
    return 'next';
  }

  _simulate(m) {
    const force = (id) => 1.3 + (id === 'titanio' ? 1.6 : 0);
    const goals = (k) => Math.floor(Math.random() * (k + 1.5));
    m.ga = goals(force(m.a));
    m.gb = goals(force(m.b));
    if (m.ga === m.gb) {
      if (m.a === 'titanio' || (m.b !== 'titanio' && Math.random() < 0.5)) m.ga += 1;
      else m.gb += 1;
    }
  }

  _save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* sin almacenamiento */ }
  }

  html() {
    const team = (id, goals, other, pens, otherPens) => {
      if (!id) return '<li class="tbd">POR DEFINIR</li>';
      const t = id === YOU ? { name: HOME_NAME, color: '#f4f4f2' } : teamById(id);
      const cls = [id === YOU ? 'you' : '', goals !== undefined && (goals < other || pens < otherPens) ? 'lost' : ''].join(' ');
      return `<li class="${cls}"><i style="background:${t.color}"></i>${t.name}<b>${goals ?? ''}${pens !== undefined ? ` (${pens})` : ''}</b></li>`;
    };
    return ROUNDS.map((name, r) => {
      const games = this.data.rounds[r] || Array.from({ length: 4 >> r }, () => ({}));
      return `<section><h2>${name}</h2>${games.map((m) => `<ul>${team(m.a, m.ga, m.gb, m.pa, m.pb)}${team(m.b, m.gb, m.ga, m.pb, m.pa)}</ul>`).join('')}</section>`;
    }).join('');
  }
}
