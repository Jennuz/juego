// Tu equipo: puntos ganados, mejoras y uniformes. Se guarda solo en el teléfono.
import { HOME_KITS } from './players.js';

const KEY = 'fm-club';
export const MAX_LEVEL = 5;
export const UPGRADES = {
  speed: { name: 'VELOCIDAD', text: 'Todo tu equipo corre más' },
  shot: { name: 'TIRO', text: 'Disparos más fuertes y precisos' },
  defense: { name: 'DEFENSA', text: 'Robas más balones' },
  keeper: { name: 'PORTERO', text: 'Llega a más pelotas' }
};
const cost = (level) => (level + 1) * 10;
const int = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

export class Club {
  constructor() {
    let d = {};
    try { d = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* guardado ilegible */ }
    this.points = int(d.points);
    this.total = int(d.total);
    this.kit = HOME_KITS[d.kit] && HOME_KITS[d.kit].need <= this.total ? d.kit : 0;
    this.levels = {};
    for (const k of Object.keys(UPGRADES)) this.levels[k] = Math.min(MAX_LEVEL, int(d.levels && d.levels[k]));
  }

  /** Puntos de un partido: más si ganas y si el nivel es alto. */
  earn(goalsFor, goalsAgainst, strength, champion) {
    const base = goalsFor > goalsAgainst ? 10 : goalsFor === goalsAgainst ? 5 : 3;
    const won = Math.round(base * (1 + Math.max(0, strength) * 0.5)) + Math.min(5, goalsFor) + (champion ? 30 : 0);
    this.points += won;
    this.total += won;
    this._save();
    return won;
  }

  cost(key) { return this.levels[key] >= MAX_LEVEL ? null : cost(this.levels[key]); }

  buy(key) {
    const price = this.cost(key);
    if (price === null || price > this.points) return false;
    this.points -= price;
    this.levels[key] += 1;
    this._save();
    return true;
  }

  nextKit() {
    do this.kit = (this.kit + 1) % HOME_KITS.length; while (HOME_KITS[this.kit].need > this.total);
    this._save();
  }

  get canBuy() { return Object.keys(UPGRADES).some((k) => this.cost(k) !== null && this.cost(k) <= this.points); }

  html() {
    return Object.entries(UPGRADES).map(([k, u]) => {
      const price = this.cost(k);
      const dots = Array.from({ length: MAX_LEVEL }, (_, i) => `<i class="${i < this.levels[k] ? 'on' : ''}"></i>`).join('');
      const off = price === null || price > this.points ? 'disabled' : '';
      return `<div><span><b>${u.name}</b><small>${u.text}</small></span><em>${dots}</em>`
        + `<button class="mini-btn" type="button" data-up="${k}" ${off}>${price === null ? 'MÁXIMO' : `${price} PTS`}</button></div>`;
    }).join('');
  }

  _save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ points: this.points, total: this.total, kit: this.kit, levels: this.levels }));
    } catch { /* sin almacenamiento */ }
  }
}
