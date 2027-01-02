// Relato del partido: frases cortas según la jugada, en pantalla y, si se quiere, con voz.

const LINES = {
  tiro: ['¡Remata {j}!', '¡Prueba {j}!', '¡Le pega {j}!', '¡Se anima {j}!'],
  lejos: ['¡{j} desde lejos!', '¡Bombazo de {j}!', '¡{j} prueba de media distancia!'],
  tiroRival: ['¡Dispara {j}!', '¡Cuidado con {j}!', '¡Remata el rival!'],
  ataja: ['¡Atajó {p}!', '¡Gigante {p}!', '¡Qué mano de {p}!', '¡Lo salva {p}!'],
  atajaRival: ['¡Atajó {p}!', '¡{p} dijo que no!', '¡Se lució {p}!', '¡Era gol, pero apareció {p}!'],
  palo: ['¡Al palo!', '¡El palo lo salva!', '¡Qué cerca, al palo!'],
  cerca: ['¡Uy, por poco!', '¡Se va apenas afuera!', '¡Rozó el palo!'],
  robo: ['¡Recupera {j}!', '¡Gran quite de {j}!', '¡Se la robó {j}!', '¡Bien ahí {j}!'],
  roboRival: ['La pierde {e}', 'Roba {j}', 'Recupera {e}'],
  toque: ['¡Toca y toca {e}!', '¡Lindo juego de {e}!', '¡La hinchada canta olé!'],
  regate: ['¡Lo dejó atrás {j}!', '¡Qué regate de {j}!', '¡Magia de {j}!'],
  cabeza: ['¡Cabezazo de {j}!', '¡Gana arriba {j}!'],
  palomita: ['¡De palomita {j}!', '¡Se tiró en palomita {j}!'],
  chilena: ['¡CHILENA de {j}!', '¡Se colgó del aire {j}, de chilena!'],
  abre: ['¡{j} abre el marcador!', '¡Primer gol del partido: {j}!'],
  empata: ['¡{j} lo empata!', '¡Hay partido de nuevo!'],
  adelanta: ['¡{j} pone arriba a {e}!', '¡{e} pasa al frente!'],
  amplia: ['¡{j} estira la ventaja!', '¡Otro más de {e}!'],
  descuenta: ['¡Descuenta {j}!', '¡{e} no se rinde!'],
  doblete: ['¡Doblete de {j}!', '¡Dos goles de {j}!'],
  triplete: ['¡Triplete de {j}!', '¡{j} está imparable!'],
  finalGanas: ['Últimos minutos: a cuidar la ventaja', 'Queda poco y {e} gana'],
  finalPierdes: ['Últimos minutos: ¡hay que ir por el gol!', 'Queda poco, ¡todos arriba!'],
  finalEmpate: ['Últimos minutos, ¡esto está abierto!', '¡Queda poco y nadie afloja!']
};

const proper = (s) => s.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());

export class Commentary {
  constructor(game) {
    this.game = game;
    this.voice = false; // lo enciende el usuario en AJUSTES
    this.last = {};
    this.reset();
  }

  reset() {
    this.run = 0;
    this.warned = false;
  }

  /** Elige una frase distinta de la anterior. big: interrumpe a las demás. */
  tell(kind, { j = '', p = '', e = '' } = {}, big = false) {
    const list = LINES[kind].filter((l) => l !== this.last[kind] && (j || !l.includes('{j}')));
    if (!list.length || this.game.demo) return;
    const line = list[Math.floor(Math.random() * list.length)];
    const text = line.replace('{j}', proper(j)).replace('{p}', proper(p)).replace('{e}', proper(e));
    if (!this.game.say(text.toUpperCase(), !big)) return;
    this.last[kind] = line;
    this.speak(text, big);
  }

  speak(text, big = false) {
    const synth = window.speechSynthesis;
    if (!this.voice || !this.game.audio.enabled || !synth) return;
    if (synth.speaking && !big) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/[¡·]/g, ' '));
    u.lang = 'es-CL';
    const all = synth.getVoices().filter((v) => v.lang.toLowerCase().startsWith('es'));
    u.voice = all.find((v) => /cl|mx|us|419|ar/i.test(v.lang.slice(3))) || all[0] || null;
    u.rate = big ? 1.25 : 1.15;
    u.pitch = big ? 1.15 : 1;
    synth.speak(u);
  }

  quiet() {
    if (window.speechSynthesis) window.speechSynthesis.cancel();
  }

  /** Suma pases seguidos de tu equipo. Devuelve true si la hinchada canta olé. */
  passed(home) {
    this.run = home ? this.run + 1 : 0;
    if (this.run < 6) return false;
    if (this.run % 6 === 0) this.tell('toque', { e: this.game.teamName(true) });
    return true;
  }

  goal(home, scorer, count, before, after) {
    const g = this.game;
    const vars = { j: scorer ? g.nameOf(scorer) : '', e: g.teamName(home) };
    const [mine, theirs] = home ? after : [after[1], after[0]];
    let kind = mine === theirs ? 'empata' : mine < theirs ? 'descuenta' : mine - theirs === 1 ? 'adelanta' : 'amplia';
    if (before[0] + before[1] === 0) kind = 'abre';
    if (count === 2) kind = 'doblete';
    if (count >= 3) kind = 'triplete';
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { if (g.match.state === 'goal') this.tell(kind, vars, true); }, 1500);
    this.speak(scorer ? `¡Goool de ${proper(vars.j)}!` : '¡Gol en contra!', true);
  }

  /** Aviso de los últimos minutos. */
  ending(home, away) {
    if (this.warned) return;
    this.warned = true;
    this.tell(home > away ? 'finalGanas' : home < away ? 'finalPierdes' : 'finalEmpate', { e: this.game.teamName(true) }, true);
  }
}
