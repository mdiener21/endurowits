// Motorcycle physics. The bike is solved in its own vertical plane (two sprung wheels, pitch,
// engine, clutch, gearbox, brakes) and steered by lean. Wheel forces are impulses solved
// together each substep, so wheelspin, lock-up, stalls, wheelies and stoppies all emerge.
import { clamp, lerp, smooth, damp } from './math.js';
import { SURFACE } from './world.js';

const G = 9.81;
export const BIKES = {
  enduro: {
    id: 'enduro', name: 'Wits 300 E', kind: 'Enduro and motocross', weight: 108, m: 188, wb: 1.48, r: 0.345, cg: 0.62, front: 0.47, travel: 0.30, k: 9200, c: 780,
    Ip: 34, torque: 42, Ie: 0.04, Iw: 0.9, clutch: 95, idle: 1700, red: 9800, gears: [25, 19.5, 16, 13.4, 11.7, 10.4], fb: 480, rb: 210, agile: 1, body: 0.17, crash: 9.5, cyl: 1, stall: 0.74,
  },
  adventure: {
    id: 'adventure', name: 'Wits 900 A', kind: 'Adventure', weight: 228, m: 312, wb: 1.57, r: 0.35, cg: 0.66, front: 0.49, travel: 0.22, k: 18500, c: 1700,
    Ip: 66, torque: 92, Ie: 0.09, Iw: 1.4, clutch: 190, idle: 1350, red: 8200, gears: [17.5, 12.6, 9.8, 8.1, 7, 6.2], fb: 900, rb: 330, agile: 0.66, body: 0.09, crash: 6.6, cyl: 2, stall: 0.64,
  },
};
export const ASSISTS = {
  full: { clutch: 1, shift: 1, traction: 1, abs: 1, balance: 1 },
  some: { clutch: 1, shift: 0, traction: 0.5, abs: 0.5, balance: 0.55 },
  off: { clutch: 0, shift: 0, traction: 0, abs: 0, balance: 0.15 },
};

export class Bike {
  constructor(world, spec) { this.w = world; this.spec = spec; this.assist = { ...ASSISTS.full }; this.events = []; this.place(0, 0, 0); }

  place(x, z, yaw, running = true) {
    const b = this.spec, y = this.w.height(x, z);
    Object.assign(this, {
      x, z, yaw, y: y + b.cg + 0.04, vx: 0, vy: 0, vz: 0, pitch: Math.atan2(this.w.raw(x + Math.sin(yaw), z + Math.cos(yaw)) - this.w.raw(x - Math.sin(yaw), z - Math.cos(yaw)), 2), pr: 0,
      yr: 0, roll: 0, steer: 0, wf: 0, wr: 0, af: 0, ar: 0, rpm: running ? b.idle : 0, running, gear: 0, shiftT: 0, engage: 0, standing: 0, lean: 0,
      cf: 0, cr: 0, Nf: 0, Nr: 0, slipF: 0, slipR: 0, vs: 0, upset: 0, air: 0, lastAir: 0, speed: 0, v: 0, surf: 'grass', surfF: 'grass', state: 'ride', stateT: 0, why: '', bogT: 0, thr: 0, stallT: 0, foot: 1, brakeF: 0, brakeR: 0,
    });
    this.events.length = 0; this.sT = 0; this.depth = 0; this.lockT = 0; this.cfPrev = this.crPrev = undefined;
    for (let i = 0; i < 90; i++) this.sub({ steer: 0, body: 0, thr: 0, front: 1, rear: 1, clutch: 1 }, 1 / 240);
    this.x = x; this.z = z; this.vx = this.vz = this.v = 0;
  }
  emit(type, v = 0) { this.events.push({ type, v }); }

  shift(d, clutchIn) {
    if (this.shiftT > 0 || this.state !== 'ride') return;
    const n = clamp(this.gear + d, 0, 6); if (n === this.gear) return;
    // Without assistance, first gear from neutral needs the clutch
    if (!this.assist.clutch && this.gear === 0 && !clutchIn && this.running) { this.emit('grind'); return; }
    const ow = this.wr * this.spec.gears[Math.max(n - 1, 0)] * 9.549;
    if (n && d < 0 && ow > this.spec.red * 1.08) { this.emit('overrev'); return; }
    this.gear = n; this.shiftT = 0.16; this.emit('shift', n);
  }
  start() { if (!this.running && this.state === 'ride') { this.running = true; this.rpm = this.spec.idle * 1.1; this.emit('start'); } }
  crash(why) { if (this.state === 'ride') { this.state = 'crash'; this.stateT = 0; this.why = why; this.running = false; this.emit('crash', why); } }

  step(input, dt) {   // input: steer, body (-1 back .. 1 forward), stand, thr, front, rear, clutch
    const n = Math.max(1, Math.ceil(dt * 240));
    for (let i = 0; i < n; i++) this.sub(input, dt / n);
    this.stateT += dt; this.shiftT = Math.max(0, this.shiftT - dt);
    if (this.state !== 'ride') return;
    const b = this.spec, a = this.assist;
    if (!this.running) { this.stallT += dt; if (a.clutch && this.stallT > 0.9) { this.start(); if (this.gear > 1) this.gear = 1; } } else this.stallT = 0;
    if (a.shift && this.shiftT <= 0 && this.running) {
      const back = this.wr * 9.549, th = this.thr;
      if (this.gear === 0 && input.thr > 0.05) this.shift(1, true);
      else if (this.gear && this.gear < 6 && this.slipR < 3 && this.Nr > 0 && this.rpm > lerp(b.red * 0.6, b.red * 0.88, th) && Math.abs(back * b.gears[this.gear - 1] - this.rpm) < 1200) this.shift(1, true);
      else if (this.gear > 1 && back * b.gears[this.gear - 1] < lerp(b.idle * 1.55, b.red * 0.42, th)) this.shift(-1, true);
    }
  }

  // Ground contact for a wheel: samples across the tyre so it rolls over stones and logs
  wheelGround(x, z, sx, sz) {
    const r = this.spec.r; let h = -1e9;
    for (let i = -2; i <= 2; i++) { const o = i * r * 0.42, y = this.w.height(x + sx * o, z + sz * o) + Math.sqrt(r * r - o * o) - r; if (y > h) h = y; }
    return h;
  }

  sub(inp, dt) {
    const b = this.spec, a = this.assist, sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), sp = Math.sin(this.pitch), cp = Math.cos(this.pitch);
    const down = this.state !== 'ride';
    this.standing = damp(this.standing, inp.stand && !down ? 1 : 0, 7, dt); this.lean = damp(this.lean, down ? 0 : inp.body, 8, dt);
    this.thr = damp(this.thr, down ? 0 : inp.thr, 22, dt);

    let v = this.vx * sy + this.vz * cy, vs = this.vx * cy - this.vz * sy;      // forward and sideways speed
    // ---- suspension ----
    const lf = b.wb * (1 - b.front), lr = b.wb * b.front, sag = b.cg;
    const wheel = (d) => {
      const px = this.x + sy * (cp * d + sp * sag), pz = this.z + cy * (cp * d + sp * sag), py = this.y + sp * d - cp * sag;   // contact at rest
      const g = this.wheelGround(px, pz, sy, cy), e = 0.7, s = (this.w.height(px + sy * e, pz + cy * e) - this.w.height(px - sy * e, pz - cy * e)) / (2 * e);
      return { px, pz, g, s: clamp(s, -1.6, 1.6), c: g - py };
    };
    const F = wheel(lf), R = wheel(-lr), droop = b.travel * 0.3;
    const load = (w, old, share) => {
      const c = w.c + droop, cd = clamp((w.c - old) / dt, -6, 6); if (c <= 0) return 0;
      const k = b.k * share, over = Math.max(0, c - b.travel);
      return clamp((k * c + b.c * cd * (cd > 0 ? 0.75 : 1.25) * share * 2 * (1 + 0.35 * this.standing)) + over * over * 9e5 + over * 4 * k, 0, b.m * G * 9);
    };
    const kf = 1 / (2 * droop) * b.m * G / b.k * 2;   // normalise so both bikes sit at the same sag
    const Nf = load(F, this.cfPrev ?? F.c, b.front * kf), Nr = load(R, this.crPrev ?? R.c, (1 - b.front) * kf);
    if (this.air > 0.12 && (Nf > 0 || Nr > 0)) {
      const hit = -this.vy + (v * (Nr > 0 ? R.s : F.s));
      this.lastAir = this.air; this.emit('land', hit);
      const slope = Math.atan((F.s + R.s) / 2), off = Math.abs(this.pitch - slope);
      const limit = b.crash * (0.75 + 0.25 * this.standing) * (1 + 0.5 * a.balance);
      if (hit > limit && !down) this.crash('Landed too hard. Aim for the down slope and stay standing.');
      else if (off > 0.8 + 0.3 * a.balance && !down) this.crash(this.pitch < slope ? 'Front wheel landed first. A little throttle in the air lifts it.' : 'Rear wheel landed too low. A tap of rear brake in the air drops the front.');
    }
    this.cfPrev = F.c; this.crPrev = R.c; this.cf = clamp(F.c + droop, 0, b.travel); this.cr = clamp(R.c + droop, 0, b.travel); this.Nf = Nf; this.Nr = Nr;
    const grounded = Nf > 0 || Nr > 0; this.air = grounded ? 0 : this.air + dt;

    // ---- surface ----
    if ((this.sT = (this.sT || 0) - dt) <= 0) { this.sT = 0.05; this.surf = this.w.surface(R.px, R.pz); this.surfF = this.w.surface(F.px, F.pz); this.depth = Math.max(0, -this.w.raw(this.x, this.z)); }
    const Sf = SURFACE[this.surfF], Sr = SURFACE[this.surf], knob = b.id === 'enduro' ? (this.surf === 'asphalt' ? 0.9 : 1.08) : (this.surf === 'asphalt' ? 1.05 : 0.95);
    const muF = Sf.mu * knob, muR = Sr.mu * knob * (1 + 0.22 * a.traction);

    // ---- engine and drivetrain, solved as impulses ----
    const rad = this.rpm / 9.549, ratio = this.gear && this.shiftT <= 0 ? b.gears[this.gear - 1] : 0;
    let wE = rad, wR = this.wr, wF = this.wf;
    if (this.running) {
      const x = this.rpm / b.red, curve = clamp(0.62 + 1.25 * x - 1.05 * x * x, 0, 1) * (x > 1 ? 0 : 1);
      let thr = this.thr;
      if (a.traction && this.slipR > 1.2) thr *= 1 - a.traction * clamp((this.slipR - 1.2) / 3, 0, 0.92);
      thr *= 1 - a.traction * clamp((Math.abs(this.vs) - 0.8) / 2.5, 0, 0.95);
      if (a.balance > 0.1 && this.pitch - Math.atan(R.s) > 0.16 && Nf <= 0) thr *= 1 - a.balance * smooth(0.16, 0.5, this.pitch - Math.atan(R.s));
      const idle = this.rpm < b.idle ? clamp((b.idle - this.rpm) / b.idle * 2, 0, 0.24) : 0;
      const drag = b.torque * (0.06 + 0.17 * x) * (1 - thr) * (this.rpm > b.idle ? 1 : 0.3);
      wE += (b.torque * Math.max(curve * thr, idle) - drag) / b.Ie * dt;
    } else wE *= 1 - 3 * dt;
    let en;
    const lever = 1 - clamp((inp.clutch - 0.25) / 0.45, 0, 1);
    if (a.clutch) {
      const auto = clamp((this.rpm - b.idle * 1.02) / (b.idle * 0.95), 0, 1), roll = wR * ratio * 9.549 > b.idle * 0.98 ? 1 : 0;
      en = Math.min(lever, Math.max(roll, auto * auto));
    } else en = lever;
    this.engage = en;
    const Tc = ratio ? b.clutch * Math.pow(en, 1.6) * dt : 0;
    let fr = down ? 0.25 : inp.front, rr = down ? 0.4 : inp.rear;
    if (a.abs) { if (this.slipF < -1) fr *= 1 - a.abs * 0.85; if (this.slipR < -1.4) rr *= 1 - a.abs * 0.7; }
    const nose = Math.atan(F.s) - this.pitch;
    if (a.balance > 0.1 && Nr <= 0 && nose > 0.05) fr *= 1 - a.balance * smooth(0.05, 0.3, nose);
    this.brakeF = fr; this.brakeR = rr;
    const TF = fr * b.fb * dt, TR = rr * b.rb * dt, r = b.r, m = b.m;
    const cosR = 1 / Math.hypot(1, R.s), cosF = 1 / Math.hypot(1, F.s);
    let vt = v; const slide = (s) => (Math.abs(s) > 1.5 ? 0.86 : 1);
    const capR = muR * Nr * dt * slide(this.slipR), capF = muF * Nf * dt * slide(this.slipF);
    const sideUse = clamp(Math.abs(v * this.yr) / (0.95 * muR * G), 0, 0.85), left = Math.sqrt(1 - sideUse * sideUse);
    let jc = 0, jr = 0, jb = 0, jf = 0, jg = 0;
    for (let i = 0; i < 7; i++) {
      if (Tc) { let j = (wE - wR * ratio) / (1 / b.Ie + ratio * ratio / b.Iw); const n = clamp(jc + j, -Tc, Tc); j = n - jc; jc = n; wE -= j / b.Ie; wR += j * ratio / b.Iw; }
      { let j = -wR * b.Iw; const n = clamp(jb + j, -TR, TR); j = n - jb; jb = n; wR += j / b.Iw; }
      { let j = (wR * r - vt / cosR) / (r * r / b.Iw + 1 / m); const n = clamp(jr + j, -capR * left, capR * left); j = n - jr; jr = n; wR -= j * r / b.Iw; vt += j / m * cosR; }
      { let j = -wF * b.Iw; const n = clamp(jg + j, -TF, TF); j = n - jg; jg = n; wF += j / b.Iw; }
      { let j = (wF * r - vt / cosF) / (r * r / b.Iw + 1 / m); const n = clamp(jf + j, -capF * left, capF * left); j = n - jf; jf = n; wF -= j * r / b.Iw; vt += j / m * cosF; }
    }
    const Fr = jr / dt, Ff = jf / dt;                                // traction along the ground
    const oldR = this.wr; this.wr = wR; this.wf = wF; this.ar += wR * dt; this.af += wF * dt;
    this.slipR = Nr > 0 ? wR * r - vt / cosR : 0; this.slipF = Nf > 0 ? wF * r - vt / cosF : 0;
    this.rpm = clamp(wE * 9.549, 0, b.red * 1.12);
    if (this.running && this.rpm < b.idle * b.stall) { this.running = false; this.emit('stall'); }

    // ---- forces in the vertical plane ----
    let fx = 0, fy = -m * G, tq = 0;
    const cgF = this.lean * b.body * (0.75 + 0.5 * this.standing);   // rider weight moves the centre of mass
    const apply = (N, T, w, d) => {
      const cs = 1 / Math.hypot(1, w.s), sn = w.s * cs, hx = -N * sn + T * cs, hy = N * cs + T * sn;
      fx += hx; fy += hy;
      const ax = cp * (d - cgF) + sp * sag, ay = sp * (d - cgF) - cp * sag;
      tq += ax * hy - ay * hx;
    };
    apply(Nf, Ff, F, lf); apply(Nr, Fr, R, -lr);
    const sf = Math.abs(v), roll = (Sf.drag * Nf + Sr.drag * Nr) + (down ? 0.5 * m * G * (grounded ? 1 : 0) : 0) + this.depth * 900 * Math.min(1, sf / 3);
    const res = Math.min(roll, sf * m / dt) * Math.sign(v) + 0.36 * v * sf;
    fx -= res;
    // reaction of the rear wheel tilts the bike in the air: throttle lifts the nose, brake drops it
    if (!grounded) { tq += (this.wr - oldR) / dt * b.Iw * 1.5 + this.lean * -14 * b.agile; }
    // assistance: level the bike towards the slope below, or its flight path
    const vh = Math.max(3, sf), want = grounded ? Math.atan((F.g - R.g) / b.wb) : clamp(Math.atan2(this.vy, vh) * 0.7, -0.6, 0.5);
    const help = grounded ? (Nf > 0 && Nr > 0 ? 0 : a.balance * 5) : 2 + a.balance * 12;
    tq += b.Ip * (help * (want - this.pitch) - (grounded ? 1.2 : 1.1 + 4 * a.balance) * this.pr);
    const bump = (Math.abs(Nf - (this.pNf || Nf)) + Math.abs(Nr - (this.pNr || Nr))) / (m * G); this.pNf = Nf; this.pNr = Nr;
    this.pr = clamp(this.pr + tq / b.Ip * dt, -7, 7); this.pitch += this.pr * dt;
    v += fx / m * dt; this.vy += fy / m * dt; this.y += this.vy * dt;
    const floor = this.w.raw(this.x, this.z) + 0.3; if (this.y < floor) { this.y = floor; if (this.vy < 0) this.vy = 0; }

    // ---- steering, lean and sideways grip ----
    const st = down ? 0 : inp.steer, sv = Math.abs(v);
    this.steer = damp(this.steer, st, 6 + 5 * b.agile, dt);
    const shaped = this.steer * (0.55 + 0.45 * Math.abs(this.steer));
    const frontUse = capF > 0 ? clamp(Math.abs(jf) / capF, 0, 1) : 0, gripF = muF * (Nf > 0 ? 1 : 0) * Math.sqrt(1 - 0.8 * frontUse * frontUse);
    const aLat = G * Math.max(0.05, gripF) * (0.92 + 0.1 * this.standing * (this.surfF === 'asphalt' ? 0 : 1)), rate = 3.2 + 3.8 * b.agile;
    const kmax = Math.min(0.44 * (0.8 + 0.2 * b.agile), (aLat * (1.05 - 0.2 * a.balance)) / Math.max(0.5, v * v));
    let yr = v * kmax * shaped * (Nf > 0 ? 1 : 0.15);
    const spinning = Math.min(1, Math.abs(this.slipR) / 7) * (Nr > 0 ? 1 : 0);
    yr += shaped * spinning * (1 - 0.6 * a.traction) * Math.min(1, sv / 4) * 1.3;   // a loose rear steps out
    if (this.upset > 0.35 && !down) yr += Math.sin(this.stateT * 17) * (this.upset - 0.35) * 0.9 * (1 - 0.6 * a.balance);
    this.yr = damp(this.yr, grounded ? yr : this.yr * 0.98, rate, dt);
    const dy = this.yr * dt; this.yaw += dy;
    // velocity keeps its direction while the bike turns under it; tyres pull it back in line
    const c = Math.cos(dy), s = Math.sin(dy), v2 = v * c + vs * s; vs = vs * c - v * s; v = v2;
    const rearCap = muR * Nr / m * Math.sqrt(Math.max(0.08, 1 - Math.min(1, Math.abs(jr) / (capR || 1)) ** 2 * 0.85)) * (spinning > 0.3 ? 0.8 : 1), cap = (rearCap * 0.55 + aLat * Math.min(2, Nf / (m * G * b.front)) * 0.5) * 1.12 * dt;
    // hillside pulls the bike down the fall line
    const sl = grounded ? (this.w.raw(this.x + cy * 0.6, this.z - sy * 0.6) - this.w.raw(this.x - cy * 0.6, this.z + sy * 0.6)) / 1.2 : 0;
    vs -= clamp(sl, -1, 1) * G * 0.55 * dt;
    const cut = clamp(vs, -cap, cap); vs -= cut; this.vs = vs;
    if (sv > 0.5 && !down) v += Math.sign(v) * Math.abs(cut) * 0.45 * Math.min(1, Math.abs(vs));   // rolling tyres turn part of a slide into forward speed
    if (!down && grounded) {
      const ang = Math.atan2(Math.abs(vs), Math.max(1, sv)), lim = lerp(0.62, 1.15, a.balance);
      if (sv > 4 && ang > lim && Math.abs(vs) > (a.balance > 0.9 ? 7 : 3.4)) this.crash(Math.abs(this.slipF) > 1 ? 'The front wheel locked and slid away. Squeeze the lever, never grab it.' : 'The rear came round. Ease the throttle and look where you want to go.');
      if (this.slipF < -2 && fr > 0.5 && a.abs < 0.4) { this.lockT = (this.lockT || 0) + dt; if (this.lockT > (Math.abs(this.steer) > 0.25 ? 0.18 : 0.75)) this.crash('Front wheel locked. Squeeze progressively and release if it slides.'); } else this.lockT = 0;
      // bumps upset a seated rider far more than a standing one
      this.upset = clamp(this.upset + bump * (this.standing > 0.6 ? 0.05 : 0.19) * Math.min(1, sv / 6) - dt * (this.standing > 0.6 ? 0.9 : 0.55), 0, 1.2);
      if (this.upset > 1.15 && a.balance < 0.3) this.crash('Shaken off balance. Stand up and let your knees absorb the bumps.');
    }
    const ref = down ? this.pitch : this.pitch - Math.atan((F.s + R.s) / 2);
    if (!down && (ref < -1.15 || ref > 1.2 || Math.abs(this.pitch) > 1.5)) this.crash(this.pitch > 0 ? 'Looped out. Lean forward, close the throttle or cover the rear brake.' : 'Over the bars. Weight back and less front brake.');
    this.vx = sy * v + cy * vs; this.vz = cy * v - sy * vs;
    const ny = Math.sin(this.yaw), nc = Math.cos(this.yaw); v = this.vx * ny + this.vz * nc;
    this.x += this.vx * dt; this.z += this.vz * dt; this.v = v; this.speed = Math.hypot(this.vx, this.vz);

    // visual lean: balance the cornering force, and tip over at a standstill with a foot down
    const lt = down ? Math.sign(this.roll || 1) * 1.45 : clamp(Math.atan(v * this.yr / G) * (1.12 + 0.25 * this.standing), -0.95, 0.95);
    this.roll = damp(this.roll, lt, down ? 5 : 9, dt);
    this.foot = damp(this.foot, sv < 1.1 && !down ? 1 : 0, 7, dt);

    if (!down) {
      const list = this.w.solid?.get(`${Math.floor(this.x / 8)},${Math.floor(this.z / 8)}`);
      if (list) for (const [ox, oz, or] of list) {
        const dx = this.x - ox, dz = this.z - oz, d = Math.hypot(dx, dz), rr2 = or + 0.38;
        if (d < rr2) {
          const nx = dx / (d || 1), nz = dz / (d || 1), hit = -(this.vx * nx + this.vz * nz);
          this.x = ox + nx * rr2; this.z = oz + nz * rr2; if (hit > 0) { this.vx += nx * hit * 1.2; this.vz += nz * hit * 1.2; }
          if (hit > 5 + 3 * a.balance) this.crash('You go where you look. Pick the gap, not the tree.');
        }
      }
      if (this.depth > 0.85) this.crash('Too deep. The engine drank the lake.');
    }
    this.x = clamp(this.x, -756, 756); this.z = clamp(this.z, -756, 756);
  }
}
