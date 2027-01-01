// Equipos rivales. hue/sat/val recolorean la carrocería; style cambia su forma de jugar.
// line: metros que adelanta el equipo · press: cuántos presionan · wide: amplitud
// pass / dribble / shoot: cuánto prefiere cada jugada

export const HOME_NAME = 'ÓXIDO';

export const TEAMS = [
  {
    id: 'voltios', name: 'VOLTIOS', color: '#ffc62e', tag: 'EQUILIBRADO',
    fans: ['#ffc62e', '#2b2b2b', '#ffc62e', '#f2f2f2'],
    style: {}
  },
  {
    id: 'laguna', name: 'LAGUNA', color: '#2ee6c8', tag: 'JUEGO DIRECTO', hue: 172, sat: 0.85, val: 1.1,
    fans: ['#2ee6c8', '#f2f2f2', '#2ee6c8', '#0f4f4a'],
    style: { dribble: 0.03, shoot: 0.07, line: 2 }
  },
  {
    id: 'glaciar', name: 'GLACIAR', color: '#59c8ff', tag: 'DEFENSA CERRADA', hue: 200, sat: 0.75, val: 1.05,
    fans: ['#59c8ff', '#f2f2f2', '#59c8ff', '#1f5d8c'],
    style: { line: -9, wide: 0.85, dribble: 0.03 }
  },
  {
    id: 'coral', name: 'CORAL', color: '#ff7a9c', tag: 'ATAQUE POR BANDAS', hue: 345, sat: 0.62, val: 1.1,
    fans: ['#ff7a9c', '#f2f2f2', '#ff7a9c', '#7c2a48'],
    style: { wide: 1.3, line: 3 }
  },
  {
    id: 'nebulosa', name: 'NEBULOSA', color: '#a56bff', tag: 'TOQUE CORTO', hue: 268, sat: 0.8, val: 1,
    fans: ['#a56bff', '#22163d', '#a56bff', '#f2f2f2'],
    style: { pass: 0.07, wide: 0.95, line: 2 }
  },
  {
    id: 'brasas', name: 'BRASAS', color: '#ff4b33', tag: 'PRESIÓN ALTA', hue: 6, sat: 1, val: 0.95,
    fans: ['#e03020', '#1c1c1c', '#e03020', '#f2f2f2'],
    style: { press: 2, line: 8 }
  },
  {
    id: 'titanio', name: 'TITANIO', color: '#e8eef2', tag: 'EL CAMPEÓN', hue: 210, sat: 0.06, val: 1.15, bonus: 0.4,
    fans: ['#f2f2f2', '#8d9aa5', '#f2f2f2', '#1b2126'],
    style: { press: 2, pass: 0.03, shoot: 0.03, line: 4 }
  }
];

export const teamById = (id) => TEAMS.find((t) => t.id === id) || TEAMS[0];

/** Cambia el amarillo de la carrocería por el color del equipo. Modifica los píxeles recibidos. */
export function recolor(px, team) {
  if (team.hue === undefined) return px;
  const h = team.hue / 60;
  const sector = Math.floor(h) % 6;
  const f = h - Math.floor(h);
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i];
    const g = px[i + 1];
    const b = px[i + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    if (max < 40 || r !== max || g < b) continue;
    const sat = (max - min) / max;
    const hue = ((g - b) / (max - min || 1)) * 60;
    if (sat < 0.45 || hue < 22 || hue > 62) continue;
    const mix = Math.min(1, (sat - 0.45) / 0.2); // borde suave con el metal oxidado
    const s = Math.min(1, sat * team.sat);
    const v = Math.min(255, max * team.val);
    const p = v * (1 - s);
    const q = v * (1 - s * f);
    const t = v * (1 - s * (1 - f));
    const [nr, ng, nb] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][sector];
    px[i] = r + (nr - r) * mix;
    px[i + 1] = g + (ng - g) * mix;
    px[i + 2] = b + (nb - b) * mix;
  }
  return px;
}
