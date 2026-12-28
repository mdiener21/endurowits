// Places bike and rider parts for the current physics state.
import { M, add, sub, mul, mad, norm, cross, len, clamp, lerp, damp, mix3 } from './math.js';
import { enduroBike, adventureBike, riderParts } from './meshes.js';
import { BIKES } from './physics.js';

const between = (a, b, front) => { const y = sub(b, a), z = norm(cross(cross(norm(y), front), norm(y))), x = cross(norm(y), z); return M.basis(x, y, z, a); };
function bend(a, c, l1, l2, pole) {   // two-bone reach: returns the elbow or knee
  const d = sub(c, a), D = Math.min(len(d), (l1 + l2) * 0.999), u = norm(d), k = (l1 * l1 - l2 * l2 + D * D) / (2 * D), h = Math.sqrt(Math.max(0, l1 * l1 - k * k)), p = norm(mad(pole, u, -(pole[0] * u[0] + pole[1] * u[1] + pole[2] * u[2])));
  return mad(mad(a, u, k), p, h);
}
export class Rig {
  constructor(renderer) {
    this.sets = { enduro: enduroBike(BIKES.enduro), adventure: adventureBike(BIKES.adventure) }; this.rider = riderParts();
    for (const s of Object.values(this.sets)) for (const k of ['body', 'fork', 'low', 'arm', 'fw', 'rw']) s[k] = renderer.part(s[k]);
    for (const k in this.rider) this.rider[k] = renderer.part(this.rider[k]);
    this.dip = 0; this.dv = 0; this.look = 0; this.fall = null;
  }
  update(b, dt, inp) {
    const s = b.spec, S = this.sets[s.id], P = S.pose, droop = s.travel * 0.3, sp = Math.sin(b.pitch), cp = Math.cos(b.pitch), sy = Math.sin(b.yaw), cy = Math.cos(b.yaw);
    const base = [b.x + sp * sy * s.cg, b.y - cp * s.cg, b.z + sp * cy * s.cg], C = M.chain(M.trans(...base), M.rotY(b.yaw), M.rotX(-b.pitch), M.rotZ(-b.roll));
    const lf = s.wb * (1 - s.front), lr = s.wb * s.front, df = b.cf - droop, dr = b.cr - droop, out = [], put = (part, m, mud = b.mud || 0) => out.push({ part, m, mud });
    const ang = clamp(b.steer * lerp(0.55, 0.06, clamp(b.speed / 12, 0, 1)) - (b.vs || 0) * 0.05, -0.6, 0.6), ax = [0, Math.cos(P.rake), -Math.sin(P.rake)];
    const St = M.chain(C, M.trans(...P.head), M.rotX(-P.rake), M.rotY(ang), M.rotX(P.rake), M.trans(...mul(P.head, -1))), Lo = M.mul(St, M.trans(...mul(ax, df)));
    put(S.body, C); put(S.fork, St); put(S.low, Lo); put(S.fw, M.chain(Lo, M.trans(0, s.r, lf), M.rotX(b.af % 6.28318)));
    const pv = [0, 0.42, -0.1], zl = -lr - pv[2], a0 = Math.atan2(s.r - pv[1], -zl), L = Math.hypot(s.r - pv[1], zl), a1 = Math.asin(clamp((s.r + dr - pv[1]) / L, -0.9, 0.9)), A = M.chain(C, M.trans(...pv), M.rotX(a1 - a0), M.trans(...mul(pv, -1)));
    put(S.arm, A); put(S.rw, M.chain(C, M.trans(0, pv[1] + Math.sin(a1) * L, pv[2] - Math.cos(a1) * L), M.rotX(b.ar % 6.28318)));

    // rider: legs and arms act as a second suspension
    const vyc = b.vy, acc = clamp((vyc - (this.vy ?? vyc)) / Math.max(dt, 0.004), -40, 40); this.vy = vyc;
    this.dv += (-this.dip * 160 - this.dv * 17 - acc * (0.35 + 0.75 * b.standing) * 0.9) * dt; this.dip = clamp(this.dip + this.dv * dt, -0.24, 0.07);
    this.look = damp(this.look, clamp(b.steer * 0.7, -0.8, 0.8), 6, dt);
    const st = b.standing, lean = b.lean, up = (p) => [p[0] - Math.tan(b.roll * (0.25 + 0.5 * st)) * Math.max(0, p[1] - 0.45), p[1], p[2]];
    let hip = mix3(P.seat, P.stand, st); hip = up([0, hip[1] + this.dip * (0.25 + 0.75 * st) - Math.abs(lean) * 0.07 * st, hip[2] + lean * (0.13 + 0.12 * st)]);
    const tilt = lerp(0.36, 0.72, st) + lean * 0.22 - this.dip * 0.8, tl = 0.47, sh = up([0, hip[1] + Math.cos(tilt) * tl, hip[2] + Math.sin(tilt) * tl]), R = this.rider;
    let F = C;
    if (b.state === 'crash') {   // thrown clear, rolling to a stop
      if (!this.fall) this.fall = { p: M.point(C, [0, 0.95, 0]), v: [b.vx * 0.95, Math.min(3.2, 1.6 + b.speed * 0.12), b.vz * 0.95], a: 0, w: 2 + b.speed * 0.45, yaw: b.yaw };
      const q = this.fall; q.v[1] -= 9.81 * dt; q.p = mad(q.p, q.v, dt); const g = b.w.raw(q.p[0], q.p[2]) + 0.24; if (q.p[1] < g) { q.p[1] = g; q.v = [q.v[0] * (1 - 3.2 * dt), Math.max(0, -q.v[1] * 0.22), q.v[2] * (1 - 3.2 * dt)]; q.w *= 1 - 2.4 * dt; } q.a += q.w * dt;
      F = M.chain(M.trans(...q.p), M.rotY(q.yaw), M.rotX(q.a + 0.6), M.rotZ(q.a * 0.3), M.trans(0, -1.0, 0.1));
    } else this.fall = null;
    const wF = (p) => M.point(F, p), dF = (v) => M.dir(F, v), hs = (s) => b.state === 'crash' ? wF([0.45 * s, 0.9, 0.5]) : M.point(St, [P.hand[0] * s, P.hand[1], P.hand[2]]);
    const zf = dF([0, 0, 1]), H = wF(hip), Sh = wF(sh); put(R.torso, between(H, Sh, zf));
    const hd = add(sh, [Math.sin(-this.look) * -0.02, 0.10, 0.055]); put(R.head, M.chain(F, M.trans(...hd), M.rotY(this.look), M.rotX(b.pitch * 0.55 + 0.10), M.rotZ(b.roll * 0.45)));
    const xl = norm(dF([1, 0, 0]));
    for (const s of [-1, 1]) {
      const a = mad(Sh, xl, 0.185 * s), h = hs(s), e = bend(a, h, 0.29, 0.29, dF([1.0 * s, 0.35 - 0.5 * (1 - st), -0.35])); put(R.upperArm, between(a, e, zf)); put(R.foreArm, between(e, h, zf)); put(R.glove, M.basis(xl, norm(dF([0, 1, 0])), zf, h));
      const j = mad(H, xl, 0.095 * s); let peg = b.state === 'crash' ? wF([0.24 * s, 0.35, 0.25]) : M.point(C, P.peg.map((v, i) => i ? v : v * s)), foot = mad(peg, dF([0, 1, 0]), 0.055);
      if (s === 1 && b.foot > 0.02 && b.state === 'ride') { const g = M.point(C, [0.44, 0.3, 0.02]); foot = mix3(foot, [g[0], b.w.raw(g[0], g[2]) + 0.05, g[2]], b.foot); }
      const ank = mad(foot, dF([0, 1, 0]), 0.06), kn = bend(j, ank, 0.43, 0.43, dF([0.32 * s, 0.1, 1])); put(R.thigh, between(j, kn, zf)); put(R.shin, between(kn, ank, zf)); put(R.boot, M.basis(xl, norm(dF([0, 1, 0])), zf, foot));
    }
    this.eye = M.point(F, add(hd, [0, 0.12, 0.10])); this.out = out; return out;
  }
}
