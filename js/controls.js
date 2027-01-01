export class TouchControls {
  constructor() {
    this.holds = []; // controles que se pueden mantener apretados
    this._watchFingers();
    this.onLost = null; // se perdieron los dedos (cambio de aplicación, pausa)

    this.move = { x: 0, y: 0 };
    this.aim = { x: 0, y: 0, active: false };
    this.sprinting = false;
    this.sprintHold = false; // botón apretado
    this.sprintLock = false; // fijado con un toque
    this.sprintKey = false; // tecla Shift

    this.onPass = null; // al apretar PASE
    this.onPassEnd = null; // al soltarlo
    this.onShoot = null; // al apretar TIRO
    this.onShootEnd = null; // al soltarlo
    this.onSprint = null; // al apretar SPRINT; si devuelve true, ya se usó para otra cosa

    this._initJoystick('padMove', 'stickMove', 42, (vec) => {
      this.move.x = vec.x;
      this.move.y = vec.y;
      // Al soltar el joystick se acaba el sprint fijado
      clearTimeout(this.lockTimer);
      if (!vec.x && !vec.y && this.sprintLock) {
        this.lockTimer = setTimeout(() => { this.sprintLock = false; this._syncSprint(); }, 350);
      }
    });

    this.onSkill = null; // toque rápido en el joystick derecho
    let touched = 0;
    let flick = { x: 0, y: 0 };
    this._initJoystick('padAim', 'stickAim', 38, (vec, active, phase) => {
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
    if (this._dropSprint) this._dropSprint();
  }

  _initJoystick(padId, stickId, maxRadius, callback) {
    const pad = document.getElementById(padId);
    const stick = document.getElementById(stickId);

    const updateStick = (e, phase) => {
      const rect = pad.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = e.clientX - cx;
      let dy = e.clientY - cy;

      const dist = Math.hypot(dx, dy);
      if (dist > maxRadius) {
        dx = (dx / dist) * maxRadius;
        dy = (dy / dist) * maxRadius;
      }

      const deadzone = maxRadius * 0.14;
      let nx = 0;
      let ny = 0;
      let isActive = false;

      if (dist > deadzone) {
        const mag = Math.min(1, (dist - deadzone) / (maxRadius - deadzone));
        nx = (dx / dist) * mag;
        // En pantalla: arriba es -dy, por lo que ny=+1 significa "hacia adelante/arriba"
        ny = (-dy / dist) * mag;
        isActive = true;
      }

      stick.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      callback({ x: nx, y: ny }, isActive, phase);
    };

    const resetStick = (phase) => {
      stick.style.transform = 'translate(-50%, -50%)';
      callback({ x: 0, y: 0 }, false, phase);
    };

    this._track(pad, {
      down: (e) => updateStick(e, 'down'),
      move: (e) => updateStick(e),
      end: (e) => resetStick(e && e.type === 'pointerup' ? 'up' : undefined)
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
      else if (e.code === 'KeyL' || e.code === 'KeyC') this.onSkill && this.onSkill({ x: 0, y: 0 });
      else if (e.code === 'KeyK' || e.code === 'KeyX' || e.code === 'Space') {
        e.preventDefault();
        if (this.onShoot) this.onShoot();
      }
    });
    window.addEventListener('keyup', (e) => {
      if (held.delete(e.code)) apply();
      else if (e.code === 'KeyJ' || e.code === 'KeyZ') this.onPassEnd && this.onPassEnd();
      else if (['KeyK', 'KeyX', 'Space'].includes(e.code)) this.onShootEnd && this.onShootEnd();
      else if (e.code.startsWith('Shift')) { this.sprintKey = false; this._syncSprint(); }
    });
    window.addEventListener('blur', () => {
      if (held.size) { held.clear(); apply(); }
    });
  }

  _initButtons() {
    const btnPass = document.getElementById('btnPass');
    const btnShoot = document.getElementById('btnShoot');
    const btnSprint = document.getElementById('btnSprint');

    if (btnPass) this._initHold(btnPass, () => this.onPass && this.onPass(), () => this.onPassEnd && this.onPassEnd());
    if (btnShoot) this._initHold(btnShoot, () => this.onShoot && this.onShoot(), () => this.onShootEnd && this.onShootEnd());

    if (btnSprint) this._initSprint(btnSprint);
  }

  /** Botón que distingue apretar y soltar: TIRO carga potencia, PASE mantenido va por arriba. */
  _initHold(btn, down, up) {
    this._track(btn, {
      down: () => { btn.classList.add('active'); down(); },
      end: () => { btn.classList.remove('active'); up(); }
    });
  }

  /**
   * Mantener: corre mientras aprietas, aunque el dedo se deslice fuera del botón.
   * Toque corto: queda fijo hasta tocar de nuevo o soltar el joystick.
   */
  _initSprint(btn) {
    const TAP = 260;
    let since = 0;
    let wasLocked = false;
    this._track(btn, {
      down: () => {
        if (this.onSprint && this.onSprint()) { since = -1e9; return; }
        since = performance.now();
        wasLocked = this.sprintLock;
        this.sprintLock = false;
        this.sprintHold = true;
        this._syncSprint();
      },
      end: (e) => {
        this.sprintHold = false;
        const tap = !!e && e.type === 'pointerup' && performance.now() - since < TAP;
        this.sprintLock = tap && !wasLocked;
        this._syncSprint();
      }
    });
    this._dropSprint = () => {
      this.sprintHold = this.sprintLock = this.sprintKey = false;
      this._syncSprint();
    };
  }

  _syncSprint() {
    this.sprinting = this.sprintHold || this.sprintLock || this.sprintKey;
    const btn = document.getElementById('btnSprint');
    if (!btn) return;
    btn.classList.toggle('active', this.sprinting);
    btn.classList.toggle('locked', this.sprintLock);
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
