export class TouchControls {
  constructor() {
    this.holds = []; // controles que se pueden mantener apretados
    this._watchFingers();
    this.onLost = null; // se perdieron los dedos (cambio de aplicación, pausa)

    this.move = { x: 0, y: 0 };
    this.aim = { x: 0, y: 0, active: false };
    this.sprinting = false;
    this.sprintPush = false; // joystick empujado más allá del aro
    this.sprintKey = false; // tecla Shift

    this.onPass = null; // al apretar PASE
    this.onPassEnd = null; // al soltarlo
    this.onThrough = null; // al apretar AL ESPACIO
    this.onThroughEnd = null; // al soltarlo
    this.onShoot = null; // al apretar TIRO
    this.onShootEnd = null; // al soltarlo
    this.onSprint = null; // segundo centro en un córner o tiro libre; si devuelve true, se usó

    // El de mover aparece donde se apoya el pulgar; empujado a fondo, corre
    this._initJoystick('padMove', 'stickMove', { radius: 42, far: 60, floats: true }, (vec, active, phase, push) => {
      this.move.x = vec.x;
      this.move.y = vec.y;
      this.sprintPush = push;
      this._syncSprint();
    });

    this.onSkill = null; // toque rápido en el joystick derecho
    let touched = 0;
    let flick = { x: 0, y: 0 };
    this._initJoystick('padAim', 'stickAim', { radius: 38 }, (vec, active, phase) => {
      if (phase === 'down') touched = performance.now();
      if (phase === 'up' && performance.now() - touched < 230 && this.onSkill) this.onSkill(flick);
      flick = { x: vec.x, y: vec.y };
      this.aim.x = vec.x;
      this.aim.y = vec.y;
      this.aim.active = active;
    });

    this._initButtons();
    this._initKeyboard();
    this._blockZoom();
  }

  /**
   * Sigue un dedo (o el mouse) desde que aprieta "el" hasta que lo suelta.
   * Se escucha en toda la ventana: en un gol los controles se ocultan y el teléfono ya no le avisa al control.
   * end recibe el evento, o null si el dedo desapareció sin avisar.
   */
  _track(el, { down, move, end }) {
    const hold = { el, pointer: null, since: 0, touch: false };
    hold.drop = (e = null) => {
      if (hold.pointer === null) return;
      hold.pointer = null;
      end(e);
    };
    this.holds.push(hold);
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      // Un segundo dedo en el mismo control no cuenta, salvo que el primero ya no exista
      if (hold.pointer !== null) { if (performance.now() - hold.since < 120 || this._alive(hold)) return; hold.drop(); }
      hold.pointer = e.pointerId;
      hold.since = performance.now();
      hold.touch = e.pointerType === 'touch';
      try { el.setPointerCapture(e.pointerId); } catch { /* el puntero ya no existe */ }
      down(e);
    });
    window.addEventListener('pointermove', (e) => {
      if (e.pointerId !== hold.pointer) return;
      if (e.pointerType === 'mouse' && !e.buttons) { hold.drop(); return; } // se soltó fuera de la ventana
      if (move) { e.preventDefault(); move(e); }
    }, true);
    for (const ev of ['pointerup', 'pointercancel']) {
      window.addEventListener(ev, (e) => { if (e.pointerId === hold.pointer) hold.drop(e); }, true);
    }
  }

  /** ¿Sigue en la pantalla el dedo que apretó este control? */
  _alive(hold) {
    return !!this.touches && Array.from(this.touches).some((t) => hold.el.contains(t.target));
  }

  /** Cada toque trae la lista de dedos reales: se suelta todo control que ya no tenga el suyo. */
  _watchFingers() {
    const check = (e) => {
      this.touches = e.touches;
      const now = performance.now();
      for (const h of this.holds) if (h.pointer !== null && h.touch && now - h.since > 120 && !this._alive(h)) h.drop();
    };
    for (const ev of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) window.addEventListener(ev, check, { capture: true, passive: true });
    window.addEventListener('blur', () => this.releaseAll());
    window.addEventListener('pagehide', () => this.releaseAll());
    document.addEventListener('visibilitychange', () => this.releaseAll());
  }

  /** Suelta todo, sin patear ni pasar. */
  releaseAll() {
    if (this.onLost) this.onLost();
    for (const h of this.holds) h.drop();
    this.sprintKey = false;
    this._syncSprint();
  }

  /**
   * radius: recorrido del joystick. far: desde dónde cuenta como empujado a fondo (sprint).
   * floats: el aro nace bajo el dedo. En todos, el aro sigue al dedo si se pasa de largo.
   */
  _initJoystick(padId, stickId, { radius, far = 0, floats = false }, callback) {
    const pad = document.getElementById(padId);
    const ring = pad.querySelector('.pad-ring');
    const stick = document.getElementById(stickId);
    const leash = far ? far + 12 : radius + 14; // más lejos que esto, arrastra el aro
    let cx = 0; // centro del aro en la pantalla
    let cy = 0;
    let push = false;

    const home = () => {
      const r = pad.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    };
    // El aro nunca se sale de la pantalla ni llega al otro lado
    const place = (x, y) => {
      const h = home();
      const edge = radius + 14;
      const { innerWidth: w, innerHeight: t } = window;
      cx = floats ? Math.max(edge, Math.min(w * 0.4, x)) : Math.max(h.x - 16, Math.min(h.x + 16, x));
      cy = floats ? Math.max(t * 0.3, Math.min(t - edge, y)) : Math.max(h.y - 16, Math.min(h.y + 16, y));
      ring.style.transform = `translate(${cx - h.x}px, ${cy - h.y}px)`;
    };

    // Junto al borde de la pantalla hay menos espacio: basta con empujar menos para correr
    const roomFor = (x, y) => {
      const wide = x < 0 ? cx / -x : Infinity;
      const tall = y > 0 ? (window.innerHeight - cy) / y : Infinity;
      return Math.max(radius + 4, Math.min(far, wide - 10, tall - 10));
    };

    const updateStick = (e, phase) => {
      let dx = e.clientX - cx;
      let dy = e.clientY - cy;
      let dist = Math.hypot(dx, dy);
      if (dist > leash) {
        const k = 1 - leash / dist;
        place(cx + dx * k, cy + dy * k);
        dx = e.clientX - cx;
        dy = e.clientY - cy;
        dist = Math.hypot(dx, dy);
      }
      // Para dejar de correr hay que volver un poco más adentro: así no parpadea
      const reach = far && roomFor(dx / (dist || 1), dy / (dist || 1));
      push = far > 0 && dist > (push ? reach - 8 : reach);

      const deadzone = radius * 0.14;
      let nx = 0;
      let ny = 0;
      const isActive = dist > deadzone;
      if (isActive) {
        const mag = Math.min(1, (dist - deadzone) / (radius - deadzone));
        nx = (dx / dist) * mag;
        // En pantalla: arriba es -dy, por lo que ny=+1 significa "hacia adelante/arriba"
        ny = (-dy / dist) * mag;
      }
      const shown = Math.min(1, (push ? far : radius) / (dist || 1));
      stick.style.transform = `translate(calc(-50% + ${dx * shown}px), calc(-50% + ${dy * shown}px))`;
      callback({ x: nx, y: ny }, isActive, phase, push);
    };

    this._track(pad, {
      down: (e) => {
        pad.classList.add('held');
        push = false;
        const h = home();
        place(floats ? e.clientX : h.x, floats ? e.clientY : h.y);
        updateStick(e, 'down');
      },
      move: (e) => updateStick(e),
      end: (e) => {
        pad.classList.remove('held');
        push = false;
        ring.style.transform = '';
        stick.style.transform = 'translate(-50%, -50%)';
        callback({ x: 0, y: 0 }, false, e && e.type === 'pointerup' ? 'up' : undefined, false);
      }
    });
  }

  _initKeyboard() {
    const axis = {
      KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1],
      KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0]
    };
    const held = new Set();
    const apply = () => {
      let x = 0;
      let y = 0;
      for (const k of held) { x += axis[k][0]; y += axis[k][1]; }
      x = Math.sign(x);
      y = Math.sign(y);
      const len = Math.hypot(x, y) || 1;
      this.move.x = x / len;
      this.move.y = y / len;
    };
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (axis[e.code]) {
        e.preventDefault();
        held.add(e.code);
        apply();
      } else if (e.code.startsWith('Shift')) {
        if (!e.repeat && this.onSprint && this.onSprint()) return;
        this.sprintKey = true;
        this._syncSprint();
      } else if (e.repeat) return;
      else if (e.code === 'KeyJ' || e.code === 'KeyZ') this.onPass && this.onPass();
      else if (e.code === 'KeyI' || e.code === 'KeyV') this.onThrough && this.onThrough();
      else if (e.code === 'KeyL' || e.code === 'KeyC') this.onSkill && this.onSkill({ x: 0, y: 0 });
      else if (e.code === 'KeyK' || e.code === 'KeyX' || e.code === 'Space') {
        e.preventDefault();
        if (this.onShoot) this.onShoot();
      }
    });
    window.addEventListener('keyup', (e) => {
      if (held.delete(e.code)) apply();
      else if (e.code === 'KeyJ' || e.code === 'KeyZ') this.onPassEnd && this.onPassEnd();
      else if (e.code === 'KeyI' || e.code === 'KeyV') this.onThroughEnd && this.onThroughEnd();
      else if (['KeyK', 'KeyX', 'Space'].includes(e.code)) this.onShootEnd && this.onShootEnd();
      else if (e.code.startsWith('Shift')) { this.sprintKey = false; this._syncSprint(); }
    });
    window.addEventListener('blur', () => {
      if (held.size) { held.clear(); apply(); }
      if (this.onThroughEnd) this.onThroughEnd();
    });
  }

  _initButtons() {
    const btnPass = document.getElementById('btnPass');
    const btnShoot = document.getElementById('btnShoot');
    const btnSprint = document.getElementById('btnSprint');
    const btnThrough = document.getElementById('btnThrough');
    if (btnThrough) this._initHold(btnThrough, () => this.onThrough && this.onThrough(), () => this.onThroughEnd && this.onThroughEnd());

    if (btnPass) this._initHold(btnPass, () => this.onPass && this.onPass(), () => this.onPassEnd && this.onPassEnd());
    if (btnShoot) this._initHold(btnShoot, () => this.onShoot && this.onShoot(), () => this.onShootEnd && this.onShootEnd());

    // Solo aparece en córners y tiros libres, para el otro centro
    if (btnSprint) this._initHold(btnSprint, () => this.onSprint && this.onSprint(), () => {});
  }

  /** Botón que distingue apretar y soltar: TIRO carga potencia, PASE mantenido va por arriba. */
  _initHold(btn, down, up) {
    this._track(btn, {
      down: () => { btn.classList.add('active'); down(); },
      end: () => { btn.classList.remove('active'); up(); }
    });
  }

  _syncSprint() {
    this.sprinting = this.sprintPush || this.sprintKey;
    document.getElementById('padMove').classList.toggle('running', this.sprintPush);
  }

  /** El navegador no debe hacer zoom ni desplazar la página mientras se juega. */
  _blockZoom() {
    const stop = (e) => { if (e.cancelable) e.preventDefault(); };
    const opts = { passive: false };
    for (const ev of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick']) {
      document.addEventListener(ev, stop, opts);
    }
    document.addEventListener('touchmove', (e) => {
      if (e.touches.length > 1 || !e.target.closest('#overlay')) stop(e);
    }, opts);
    // Los controles usan eventos de puntero: anular el toque evita el zoom por doble toque
    for (const el of [document.getElementById('renderCanvas'), document.querySelector('.bottom')]) {
      if (el) el.addEventListener('touchstart', stop, opts);
    }
  }
}
