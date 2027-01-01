// Banca de suplentes: pantalla de CAMBIOS, hecha para dos toques (quién entra y quién sale).
import { nameOf } from './teams.js';

const ROLES = { DF: 'DEFENSA', MF: 'MEDIO', FW: 'DELANTERO' };

export class Bench {
  constructor() { this.clear(); }

  clear() {
    this.plan = new Map(); // jugador en cancha -> suplente
    this.pick = null;
  }

  /** Suplentes que todavía no tienen lugar. */
  free(team) {
    const used = new Set(this.plan.values());
    return team.subs.filter((s) => !used.has(s));
  }

  /** Toque sobre un suplente o sobre un jugador de la cancha. */
  tap(team, data) {
    if (data.in) this.pick = Number(data.in);
    if (data.out) {
      const a = team.agents.find((b) => b.idx === Number(data.out));
      if (!a) return;
      if (this.plan.has(a)) { this.plan.delete(a); return; }
      const free = this.free(team);
      const who = free.includes(this.pick) ? this.pick : free[0];
      if (who !== undefined) this.plan.set(a, who);
      this.pick = null;
    }
  }

  html(team) {
    const free = this.free(team);
    const pick = free.includes(this.pick) ? this.pick : free[0];
    const chips = free.map((s) => `<button class="mini-btn ${s === pick ? 'on' : ''}" type="button" data-in="${s}">${nameOf('you', s)}</button>`).join('');
    const rows = team.agents.filter((a) => a.role !== 'GK').sort((a, b) => a.energy - b.energy).map((a) => {
      const next = this.plan.get(a);
      const pct = Math.round(a.energy * 100);
      const level = pct < 35 ? 'low' : pct < 65 ? 'mid' : '';
      const label = next !== undefined ? 'DESHACER' : free.length ? 'SACAR' : '—';
      return `<div class="${next !== undefined ? 'going' : ''}"><span><b>${nameOf('you', a.who)}</b><small>${next !== undefined ? `ENTRA ${nameOf('you', next)}` : ROLES[a.role]}</small></span>`
        + `<em class="${level}"><u style="width:${pct}%"></u></em><strong>${pct}%</strong>`
        + `<button class="mini-btn" type="button" data-out="${a.idx}" ${next === undefined && !free.length ? 'disabled' : ''}>${label}</button></div>`;
    }).join('');
    return `<p>${chips ? `ENTRA: ${chips}` : 'NO QUEDAN SUPLENTES'}</p>${rows}`;
  }
}
