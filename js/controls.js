export class TouchControls {
  constructor() {
    this.move = { x: 0, y: 0 };
    this.aim = { x: 0, y: 0, active: false };
    this.sprinting = false;

    this.onPass = null;
    this.onShoot = null;
    this.onResetBall = null;
    this.onLevel = null;

    this._initJoystick('padMove', 'stickMove', 42, (vec) => {
      this.move.x = vec.x;
      this.move.y = vec.y;
    });

    this._initJoystick('padAim', 'stickAim', 38, (vec, active) => {
      this.aim.x = vec.x;
      this.aim.y = vec.y;
      this.aim.active = active;
    });

    this._initButtons();
  }

  _initJoystick(padId, stickId, maxRadius, callback) {
    const pad = document.getElementById(padId);
    const stick = document.getElementById(stickId);
    let activePointerId = null;

    const updateStick = (e) => {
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
      callback({ x: nx, y: ny }, isActive);
    };

    const resetStick = () => {
      activePointerId = null;
      stick.style.transform = 'translate(-50%, -50%)';
      callback({ x: 0, y: 0 }, false);
    };

    pad.addEventListener('pointerdown', (e) => {
      if (activePointerId !== null) return;
      e.preventDefault();
      activePointerId = e.pointerId;
      pad.setPointerCapture(activePointerId);
      updateStick(e);
    });

    pad.addEventListener('pointermove', (e) => {
      if (e.pointerId === activePointerId) {
        e.preventDefault();
        updateStick(e);
      }
    });

    pad.addEventListener('pointerup', (e) => {
      if (e.pointerId === activePointerId) resetStick();
    });

    pad.addEventListener('pointercancel', (e) => {
      if (e.pointerId === activePointerId) resetStick();
    });
  }

  _initButtons() {
    const btnPass = document.getElementById('btnPass');
    const btnShoot = document.getElementById('btnShoot');
    const btnSprint = document.getElementById('btnSprint');
    const btnResetBall = document.getElementById('btnResetBall');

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
    bindTap(btnShoot, () => this.onShoot && this.onShoot());
    bindTap(document.getElementById('btnLevel'), () => this.onLevel && this.onLevel());
    bindTap(btnResetBall, () => this.onResetBall && this.onResetBall());

    if (btnSprint) {
      btnSprint.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.sprinting = true;
        btnSprint.classList.add('active');
      });

      ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => {
        btnSprint.addEventListener(ev, () => {
          this.sprinting = false;
          btnSprint.classList.remove('active');
        });
      });
    }
  }
}
