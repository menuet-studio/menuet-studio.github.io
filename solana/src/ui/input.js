// Entrées : clavier, souris (orbite caméra), molette, manette, contrôles tactiles.
export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.onKey = null; this.onDrag = null; this.onWheel = null;
    this.steer = 0;
    this.touch = { steer: 0, gas: 0, brake: 0, active: false };
    addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.onKey?.(e.code);
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    let drag = null;
    this.locked = false;
    this.aim = false;
    this.lockEnabled = false;
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse') return;
      if (this.lockEnabled && !this.locked && canvas.requestPointerLock) { try { canvas.requestPointerLock(); } catch (err) { /* ignore */ } }
      if (e.button === 2) this.aim = true;
      if (e.button === 0 && this.locked) this.onFire?.();
      if (!this.locked) { drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); }
    });
    addEventListener('pointerup', (e) => { if (e.button === 2) this.aim = false; drag = null; });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; });
    canvas.addEventListener('pointermove', (e) => {
      if (this.locked) { this.onDrag?.(e.movementX, e.movementY); return; }
      if (!drag) return;
      this.onDrag?.(e.clientX - drag.x, e.clientY - drag.y);
      drag = { x: e.clientX, y: e.clientY };
    });
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.onWheel?.(e.deltaY); }, { passive: false });
  }

  enableTouch() {
    if (!('ontouchstart' in window) && navigator.maxTouchPoints < 1) return;
    const el = document.getElementById('touch');
    el.style.display = 'block';
    const padL = document.getElementById('padL'), padR = document.getElementById('padR');
    const t = this.touch;
    const track = (pad, fn) => {
      const h = (e) => {
        e.preventDefault();
        const r = pad.getBoundingClientRect();
        const p = e.touches ? [...e.touches].find((tt) => tt.target === pad || pad.contains(tt.target)) : e;
        if (!p) { fn(0, 0, false); return; }
        fn((p.clientX - r.left) / r.width * 2 - 1, (p.clientY - r.top) / r.height * 2 - 1, true);
      };
      pad.addEventListener('touchstart', h, { passive: false });
      pad.addEventListener('touchmove', h, { passive: false });
      pad.addEventListener('touchend', (e) => { e.preventDefault(); fn(0, 0, false); }, { passive: false });
    };
    track(padL, (x, y, on) => { t.steer = on ? -Math.max(-1, Math.min(1, x * 1.3)) : 0; t.active = true; });
    track(padR, (x, y, on) => { t.gas = on && y < 0.35 ? 1 : 0; t.brake = on && y >= 0.35 ? 1 : 0; t.active = true; });
  }

  read(dt) {
    const k = this.keys;
    let throttle = (k.has('KeyW') || k.has('ArrowUp') || k.has('KeyZ')) ? 1 : 0;
    let brake = (k.has('KeyS') || k.has('ArrowDown')) ? 1 : 0;
    let steerIn = ((k.has('KeyA') || k.has('ArrowLeft') || k.has('KeyQ')) ? 1 : 0) - ((k.has('KeyD') || k.has('ArrowRight')) ? 1 : 0);
    let hand = k.has('Space');
    let boost = k.has('ShiftLeft') || k.has('ShiftRight');
    // manette (Xbox / PlayStation)
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of pads) {
      if (!gp) continue;
      const ax = gp.axes[0] || 0;
      if (Math.abs(ax) > 0.12) steerIn = -ax;
      const rt = gp.buttons[7]?.value || 0, lt = gp.buttons[6]?.value || 0;
      if (rt > 0.05) throttle = rt;
      if (lt > 0.05) brake = lt;
      if (gp.buttons[0]?.pressed || gp.buttons[5]?.pressed) hand = true;
      if (gp.buttons[1]?.pressed) boost = true;
    }
    if (this.touch.active) {
      if (this.touch.steer) steerIn = this.touch.steer;
      throttle = Math.max(throttle, this.touch.gas); brake = Math.max(brake, this.touch.brake);
    }
    // direction progressive au clavier
    const rate = steerIn === 0 ? 6 : 3.2;
    this.steer += (steerIn - this.steer) * Math.min(1, dt * rate);
    return { throttle, brake, steer: this.steer, steerRaw: steerIn, handbrake: hand, jump: hand, boost, aim: this.aim || k.has('KeyV') };
  }
}
