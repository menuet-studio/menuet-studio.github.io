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
    let moveY = throttle - brake, moveX = steerIn, padAim = false;
    // manette USB / Bluetooth (Xbox, PlayStation : disposition standard)
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    this.padHorn = false;
    for (const gp of pads) {
      if (!gp || !gp.connected) continue;
      if (!this.padSeen) { this.padSeen = true; this.onPad?.(gp.id); }
      const dz = (v) => (Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86);
      const ax = dz(gp.axes[0] || 0), ay = dz(gp.axes[1] || 0), rx = dz(gp.axes[2] || 0), ry = dz(gp.axes[3] || 0);
      const B = (i) => !!gp.buttons[i]?.pressed;
      if (ax) { steerIn = -ax; moveX = -ax; }
      if (ay) moveY = -ay;
      const rt = gp.buttons[7]?.value || 0, lt = gp.buttons[6]?.value || 0;
      if (rt > 0.05) throttle = rt;
      if (lt > 0.05) { brake = lt; padAim = lt > 0.3; }
      if (B(0)) hand = true;
      if (B(1) || B(10)) boost = true;
      if (B(13)) this.padHorn = true;
      if (rx || ry) this.onDrag?.(rx * 900 * dt, ry * 600 * dt);
      // boutons « à l'appui »
      const prev = this.padPrev || [];
      const map = { 3: 'KeyE', 4: 'Tab', 5: 'KeyX', 2: 'KeyR', 8: 'KeyM', 9: 'Escape', 11: 'KeyC', 12: 'KeyH', 15: 'KeyT', 14: 'KeyP' };
      gp.buttons.forEach((b, i) => {
        if (b.pressed && !prev[i]) { if (map[i]) this.onKey?.(map[i]); if (i === 7) this.onPadTrigger?.(); }
      });
      this.padPrev = gp.buttons.map((b) => b.pressed);
      if (rt > 0.6 && this.padAimHeld) this.onPadHold?.();
      this.padAimHeld = padAim;
      break;
    }
    if (this.touch.active) {
      if (this.touch.steer) steerIn = this.touch.steer;
      throttle = Math.max(throttle, this.touch.gas); brake = Math.max(brake, this.touch.brake);
    }
    // direction progressive au clavier
    const rate = steerIn === 0 ? 6 : 3.2;
    this.steer += (steerIn - this.steer) * Math.min(1, dt * rate);
    return { throttle, brake, steer: this.steer, steerRaw: steerIn, moveX, moveY, handbrake: hand, jump: hand, boost, aim: this.aim || k.has('KeyV') || padAim };
  }
}
