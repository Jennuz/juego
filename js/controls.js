export class TouchControls {
  constructor() {
    this.move = { x: 0, y: 0 };
    this.aim = { x: 0, y: 0, active: false };
    this.sprinting = false;
    this.sprintHold = false; // botón apretado
    this.sprintLock = false; // fijado con un toque
    this.sprintKey = false; // tecla Shift

    this.onPass = null;
    this.onShoot = null; // al apretar TIRO
    this.onShootEnd = null; // al soltarlo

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

  _initJoystick(padId, stickId, maxRadius, callback) {
    const pad = document.getElementById(padId);
    const stick = document.getElementById(stickId);
    let activePointerId = null;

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
      activePointerId = null;
      stick.style.transform = 'translate(-50%, -50%)';
      callback({ x: 0, y: 0 }, false, phase);
    };

    pad.addEventListener('pointerdown', (e) => {
      if (activePointerId !== null) return;
      e.preventDefault();
      activePointerId = e.pointerId;
      pad.setPointerCapture(activePointerId);
      updateStick(e, 'down');
    });

    pad.addEventListener('pointermove', (e) => {
      if (e.pointerId === activePointerId) {
        e.preventDefault();
        updateStick(e);
      }
    });

    pad.addEventListener('pointerup', (e) => {
      if (e.pointerId === activePointerId) resetStick('up');
    });

    pad.addEventListener('pointercancel', (e) => {
      if (e.pointerId === activePointerId) resetStick();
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
      } else if (e.code.startsWith('Shift')) { this.sprintKey = true; this._syncSprint(); }
      else if (e.repeat) return;
      else if (e.code === 'KeyJ' || e.code === 'KeyZ') this.onPass && this.onPass();
      else if (e.code === 'KeyL' || e.code === 'KeyC') this.onSkill && this.onSkill({ x: 0, y: 0 });
      else if (e.code === 'KeyK' || e.code === 'KeyX' || e.code === 'Space') {
        e.preventDefault();
        if (this.onShoot) this.onShoot();
      }
    });
    window.addEventListener('keyup', (e) => {
      if (held.delete(e.code)) apply();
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

    const bindTap = (el, fn) => {
      if (!el) return;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        el.classList.add('active');
        if (fn) fn();
      });
      ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => {
        el.addEventListener(ev, () => el.classList.remove('active'));
      });
    };

    bindTap(btnPass, () => this.onPass && this.onPass());
    if (btnShoot) this._initShoot(btnShoot);

    if (btnSprint) this._initSprint(btnSprint);
  }

  /** TIRO se mantiene para cargar potencia y se suelta para disparar. */
  _initShoot(btn) {
    let pointer = null;
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (pointer !== null) return;
      pointer = e.pointerId;
      try { btn.setPointerCapture(pointer); } catch { /* el puntero ya no existe */ }
      btn.classList.add('active');
      if (this.onShoot) this.onShoot();
    });
    const release = (e) => {
      if (e.pointerId !== pointer) return;
      pointer = null;
      btn.classList.remove('active');
      if (this.onShootEnd) this.onShootEnd();
    };
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) btn.addEventListener(ev, release);
    window.addEventListener('blur', () => { pointer = null; btn.classList.remove('active'); });
  }

  /**
   * Mantener: corre mientras aprietas, aunque el dedo se deslice fuera del botón.
   * Toque corto: queda fijo hasta tocar de nuevo o soltar el joystick.
   */
  _initSprint(btn) {
    const TAP = 260;
    let pointer = null;
    let since = 0;
    let wasLocked = false;

    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (pointer !== null) return;
      pointer = e.pointerId;
      since = performance.now();
      wasLocked = this.sprintLock;
      this.sprintLock = false;
      this.sprintHold = true;
      try { btn.setPointerCapture(pointer); } catch { /* el puntero ya no existe */ }
      this._syncSprint();
    });
    const release = (e) => {
      if (e.pointerId !== pointer) return;
      pointer = null;
      this.sprintHold = false;
      const tap = e.type === 'pointerup' && performance.now() - since < TAP;
      this.sprintLock = tap && !wasLocked;
      this._syncSprint();
    };
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('lostpointercapture', release);
    this._dropSprint = () => {
      pointer = null;
      this.sprintHold = this.sprintLock = this.sprintKey = false;
      this._syncSprint();
    };
    window.addEventListener('blur', this._dropSprint);
    document.addEventListener('visibilitychange', this._dropSprint);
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
