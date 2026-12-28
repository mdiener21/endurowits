// Thumb controls laid out like a real motorcycle: clutch and gears left, throttle and front brake right.
import { clamp } from './math.js';
export class Input {
  constructor(root) {
    this.v = { stick: [0, 0], thr: 0, front: 0, rear: 0, clutch: 0 }; this.stand = false; this.on = {}; this.keys = new Set(); this.root = root;
    const $ = (s) => root.querySelector(s), el = this.el = { stick: $('#stick'), knob: $('#stick i'), thr: $('#throttle'), front: $('#front'), rear: $('#rear'), clutch: $('#clutch') };
    this.hold(el.stick, (e, r) => { let x = (e.clientX - r.left) / r.width * 2 - 1, y = (e.clientY - r.top) / r.height * 2 - 1; x = (x - this.off[0]) * 1.25; y = (y - this.off[1]) * 1.25; const l = Math.max(1, Math.hypot(x, y)); this.v.stick = [x / l, y / l]; }, () => { this.v.stick = [0, 0]; }, (e, r) => { this.off = [clamp((e.clientX - r.left) / r.width * 2 - 1, -0.5, 0.5), clamp((e.clientY - r.top) / r.height * 2 - 1, -0.5, 0.5)]; });
    this.hold(el.thr, (e, r) => { this.v.thr = clamp((r.bottom - 14 - e.clientY) / (r.height - 44), 0.06, 1); }, () => { this.v.thr = 0; });
    for (const k of ['front', 'rear']) this.hold(el[k], () => { this.on[k] = 1; }, () => { this.on[k] = 0; });
    // Clutch: touch pulls the lever in, sliding the thumb down lets it out
    let y0 = 0; this.hold(el.clutch, (e) => { this.v.clutch = clamp(1 - Math.max(0, e.clientY - y0) / 95, 0, 1); }, () => { this.v.clutch = 0; }, (e) => { y0 = e.clientY; });
    this.tap($('#up'), () => this.onshift?.(1)); this.tap($('#down'), () => this.onshift?.(-1)); this.tap($('#stand'), () => { this.stand = !this.stand; });
    addEventListener('keydown', (e) => { if (e.repeat || e.metaKey || e.ctrlKey) return; this.keys.add(e.code); if (e.code === 'KeyE') this.onshift?.(1); if (e.code === 'KeyQ') this.onshift?.(-1); if (e.code === 'Space' && this.active) { this.stand = !this.stand; e.preventDefault(); } if (e.code === 'KeyR') this.onreset?.(); if (e.code === 'Escape') this.onpause?.(); if (this.active && e.code.startsWith('Arrow')) e.preventDefault(); });
    addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => this.clear());
    root.addEventListener('contextmenu', (e) => e.preventDefault()); root.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  }
  tap(b, fn) { b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.classList.add('on'); fn(); }); for (const t of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(t, () => b.classList.remove('on')); }
  hold(b, move, end, start) {
    let id = null; const stop = (e) => { if (e.pointerId !== id) return; id = null; b.classList.remove('on'); end(); };
    b.addEventListener('pointerdown', (e) => { if (id !== null) return; e.preventDefault(); id = e.pointerId; try { b.setPointerCapture(id); } catch { /* pointer already gone */ } b.classList.add('on'); const r = b.getBoundingClientRect(); start?.(e, r); move(e, r); });
    b.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e, b.getBoundingClientRect()); }); b.addEventListener('pointerup', stop); b.addEventListener('pointercancel', stop); (this.ends ||= []).push(() => { id = null; b.classList.remove('on'); end(); });
  }
  clear() { this.keys.clear(); this.ends.forEach((f) => f()); }
  read(dt) {
    const k = (c) => this.keys.has(c) ? 1 : 0, v = this.v, ramp = (n, t, up) => { const q = this[n] || 0; return (this[n] = t > q ? Math.min(t, q + up * dt) : Math.max(t, q - 9 * dt)); };
    const kx = k('ArrowRight') - k('ArrowLeft') + k('KeyD') - k('KeyA'), ky = k('KeyK') - k('KeyI');
    this.kx ||= 0; this.kx = kx === 0 ? this.kx * Math.exp(-14 * dt) : clamp(this.kx + kx * 5 * dt, -1, 1);
    const out = { steer: -clamp(v.stick[0] + this.kx, -1, 1), body: clamp(-v.stick[1] - ky, -1, 1), stand: this.stand, thr: Math.max(v.thr, ramp('kt', (k('ArrowUp') || k('KeyW')) * 0.85, 3)), front: ramp('fb', this.on.front || k('KeyL') || k('ArrowDown') || k('KeyS') ? 1 : 0, 1.5), rear: ramp('rb', this.on.rear || k('KeyJ') || k('ArrowDown') || k('KeyS') ? 1 : 0, 1.9), clutch: Math.max(v.clutch, ramp('kc', k('ShiftLeft'), 12)) };
    if (Math.abs(out.body) < 0.18) out.body = 0; else out.body = Math.sign(out.body) * (Math.abs(out.body) - 0.18) / 0.82;
    this.el.knob.style.transform = `translate(${v.stick[0] * 60}%,${v.stick[1] * 60}%)`; this.el.thr.style.setProperty('--v', out.thr); this.el.front.style.setProperty('--v', out.front); this.el.rear.style.setProperty('--v', out.rear); this.el.clutch.style.setProperty('--v', out.clutch); return out;
  }
}
