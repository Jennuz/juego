// Liga corta: 8 equipos, todos contra todos a una vuelta. Se guarda sola en el teléfono.
import { HOME_NAME, TEAMS, nameOf, teamById } from './teams.js';

const KEY = 'fm-league';
const YOU = 'you';
export const ROUNDS = TEAMS.length;
const HOURS = ['dia', 'tarde', 'noche', 'lluvia', 'tarde', 'dia', 'noche'];
const FORCE = { titanio: 2.3, brasas: 1.7, nebulosa: 1.6, acero: 1.7, condor: 1.9 };

export class League {
  constructor(key = KEY, teams = TEAMS) {
    this.key = key;
    this.teams = teams;
    const IDS = this.ids = [YOU, ...teams.map((t) => t.id)];
    this.data = null;
    try {
      const d = JSON.parse(localStorage.getItem(this.key));
      const ok = d && Array.isArray(d.rounds) && d.rounds.length === ROUNDS && Number.isInteger(d.round)
        && d.round >= 0 && d.round <= ROUNDS && d.table && IDS.every((id) => d.table[id]) && d.goals;
      if (ok) this.data = d;
    } catch { /* guardado ilegible: se empieza de nuevo */ }
  }

  get active() { return !!this.data && this.data.round < ROUNDS; }

  get roundName() { return `FECHA ${Math.min(ROUNDS, this.data.round + 1)}`; }

  get hour() { return HOURS[this.data.round % HOURS.length]; }

  get rival() {
    const r = Math.min(ROUNDS - 1, this.data.round);
    const m = this.data.rounds[r].find((g) => g.includes(YOU));
    return teamById(m[0] === YOU ? m[1] : m[0]);
  }

  start(level) {
    // El más fuerte queda para la última fecha
    const boss = this.teams[this.teams.length - 1].id;
    const rest = this.teams.map((t) => t.id).filter((id) => id !== boss);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    let ring = [...rest, boss];
    const rounds = [];
    for (let r = 0; r < ROUNDS; r++) {
      const list = [[YOU, ring[0]]];
      for (let i = 1; i <= 3; i++) list.push([ring[i], ring[ring.length - i]]);
      rounds.push(list);
      ring = [...ring.slice(1), ring[0]];
    }
    const table = {};
    for (const id of this.ids) table[id] = { p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0 };
    this.data = { level, round: 0, rounds, table, goals: {} };
    this._save();
  }

  /** Registra tu partido (scorers: lista de 'equipo:jugador') y simula los demás. */
  report(mine, theirs, scorers) {
    const d = this.data;
    for (const [a, b] of d.rounds[d.round]) {
      if (a === YOU) {
        this._add(a, b, mine, theirs);
        for (const s of scorers) d.goals[s] = (d.goals[s] || 0) + 1;
      } else {
        const ga = this._goals(a);
        const gb = this._goals(b);
        this._add(a, b, ga, gb);
        this._score(a, ga);
        this._score(b, gb);
      }
    }
    d.round += 1;
    this._save();
    return this.active ? 'next' : this.order()[0] === YOU ? 'champion' : 'out';
  }

  _goals(id) { return Math.floor(Math.random() * ((FORCE[id] || 1.3) + 1.6)); }

  _score(id, n) {
    for (let i = 0; i < n; i++) {
      const who = [3, 4, 3, 4, 2, 2, 0][Math.floor(Math.random() * 7)];
      const key = `${id}:${who}`;
      this.data.goals[key] = (this.data.goals[key] || 0) + 1;
    }
  }

  _add(a, b, ga, gb) {
    for (const [id, f, c] of [[a, ga, gb], [b, gb, ga]]) {
      const t = this.data.table[id];
      t.gf += f;
      t.ga += c;
      if (f > c) { t.w += 1; t.p += 3; } else if (f === c) { t.d += 1; t.p += 1; } else t.l += 1;
    }
  }

  order() {
    const t = this.data.table;
    return this.ids.slice().sort((a, b) => t[b].p - t[a].p || (t[b].gf - t[b].ga) - (t[a].gf - t[a].ga) || t[b].gf - t[a].gf || (b === YOU) - (a === YOU));
  }

  get place() { return this.order().indexOf(YOU) + 1; }

  _save() {
    try { localStorage.setItem(this.key, JSON.stringify(this.data)); } catch { /* sin almacenamiento */ }
  }

  html() {
    const info = (id) => (id === YOU ? { name: HOME_NAME, color: '#f4f4f2' } : teamById(id));
    const rows = this.order().map((id, i) => {
      const t = this.data.table[id];
      const diff = t.gf - t.ga;
      return `<tr class="${id === YOU ? 'you' : ''}"><td>${i + 1}</td><td><i style="background:${info(id).color}"></i>${info(id).name}</td>`
        + `<td>${t.w + t.d + t.l}</td><td>${t.w}</td><td>${t.d}</td><td>${t.l}</td><td>${diff > 0 ? '+' : ''}${diff}</td><td><b>${t.p}</b></td></tr>`;
    }).join('');
    const top = Object.entries(this.data.goals).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([key, n]) => {
      const [id, who] = key.split(':');
      return `<li class="${id === YOU ? 'you' : ''}"><i style="background:${info(id).color}"></i>${/^\d+$/.test(who) ? nameOf(id, Number(who)) : who}<b>${n}</b></li>`;
    }).join('');
    return `<table><thead><tr><th></th><th>EQUIPO</th><th>PJ</th><th>G</th><th>E</th><th>P</th><th>DIF</th><th>PTS</th></tr></thead><tbody>${rows}</tbody></table>`
      + `<section><h2>GOLEADORES</h2><ol>${top || '<li>AÚN NO HAY GOLES</li>'}</ol></section>`;
  }
}
