// Procedural geometry. Everything is a bent grid, so normals stay smooth and shapes stay light.
import { add, cross, mad, mul, norm, sub, rng, M } from './math.js';

export class Mesh {
  constructor() { this.p = []; this.n = []; this.c = []; this.m = []; this.i = []; this.xf = null; }
  // fn(u, v) -> [x, y, z] over a (a x b) grid. mat: [metal, rough, wear]
  grid(a, b, fn, col, mat, flip = false) {
    const base = this.p.length / 3, P = [];
    for (let j = 0; j <= b; j++) for (let i = 0; i <= a; i++) P.push(fn(i / a, j / b));
    const at = (i, j) => P[j * (a + 1) + i], same = (q, r) => Math.hypot(q[0] - r[0], q[1] - r[1], q[2] - r[2]) < 1e-5;
    const loopU = [...Array(b + 1).keys()].every((j) => same(at(0, j), at(a, j)));
    for (let j = 0; j <= b; j++) for (let i = 0; i <= a; i++) {
      const l = i ? at(i - 1, j) : loopU ? at(a - 1, j) : at(0, j), r = i < a ? at(i + 1, j) : loopU ? at(1, j) : at(a, j);
      let d = at(i, Math.max(0, j - 1)), u = at(i, Math.min(b, j + 1)), n = cross(sub(r, l), sub(u, d));
      if (Math.hypot(...n) < 1e-9) n = j < b / 2 ? sub(at(i, 0), at(i, 1)) : sub(at(i, b), at(i, b - 1));
      n = norm(n); if (flip) n = mul(n, -1); this.v(at(i, j), n, col, mat);
    }
    for (let j = 0; j < b; j++) for (let i = 0; i < a; i++) { const k = base + j * (a + 1) + i, q = [k, k + 1, k + a + 1, k + 1, k + a + 2, k + a + 1]; if (flip) q.reverse(); this.i.push(...q); }
    return this;
  }
  v(p, n, c, m) { if (this.xf) { p = M.point(this.xf, p); n = norm(M.dir(this.xf, n)); } this.p.push(...p); this.n.push(...n); this.c.push(...c); this.m.push(...m); }
  // Tube through points; r is a radius or a function of 0..1
  tube(pts, r, col, mat, sides = 8, steps = 0) {
    const n = pts.length - 1, S = steps || (n > 1 ? n * 5 : 1), at = (t) => { if (n === 1) return add(mul(pts[0], 1 - t), mul(pts[1], t)); const f = Math.min(t * n, n - 1e-6), i = f | 0, u = f - i, a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[i + 1], d = pts[Math.min(n, i + 2)]; return [0, 1, 2].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * u + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u * u + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * u * u * u)); };
    const R = typeof r === 'function' ? r : () => r;
    return this.grid(sides, S + 2, (u, v) => {
      const j = Math.round(v * (S + 2)), t = Math.min(1, Math.max(0, (j - 1) / S)), cap = j === 0 || j === S + 2 ? 1e-4 : 1, p = at(t), d = norm(sub(at(Math.min(1, t + 0.02)), at(Math.max(0, t - 0.02)))), x = norm(cross(Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], d)), y = cross(d, x), a = u * Math.PI * 2, q = R(t) * cap;
      return mad(mad(p, x, Math.cos(a) * q), y, Math.sin(a) * q);
    }, col, mat);
  }
  // Body along z from rounded cross-sections: [z, y, half width, half height, squareness]
  loft(sec, col, mat, sides = 16, x = 0) {
    const s = [[...sec[0].slice(0, 2), 1e-3, 1e-3, 2], ...sec, [...sec.at(-1).slice(0, 2), 1e-3, 1e-3, 2]], n = s.length - 1;
    return this.grid(sides, n, (u, v) => { const q = s[Math.round(v * n)], a = u * Math.PI * 2, c = Math.cos(a), t = Math.sin(a), e = 2 / (q[4] || 2.6); return [x + Math.sign(c) * Math.abs(c) ** e * q[2], q[1] + Math.sign(t) * Math.abs(t) ** e * q[3], q[0]]; }, col, mat);
  }
  // Ring around the x axis
  torus(R, r, col, mat, a = 32, b = 8, squash = 1, x = 0, bump = null) { return this.grid(b, a, (u, v) => { const p = u * Math.PI * 2, t = v * Math.PI * 2, q = R + Math.cos(p) * r * squash + (bump ? bump(u, v) : 0); return [x + Math.sin(p) * r, Math.cos(t) * q, Math.sin(t) * q]; }, col, mat, true); }
  disc(r0, r1, w, x, col, mat, n = 24) { const pr = [[r0, -w], [r1, -w], [r1, w], [r0, w], [r0, -w]]; for (let k = 0; k < 4; k++) this.grid(1, n, (u, v) => { const a = v * Math.PI * 2, q = pr[k + Math.round(u)]; return [x + q[1], Math.cos(a) * q[0], Math.sin(a) * q[0]]; }, col, mat); return this; }
  box(c, s, col, mat, round = 0.12) { return this.loft([-1, -1 + round, 1 - round, 1].map((t, i) => [c[2] + t * s[2], c[1], s[0] * (i % 3 ? 1 : 1 - round), s[1] * (i % 3 ? 1 : 1 - round), 9]), col, mat, 16, c[0]); }
  ball(c, r, col, mat, a = 14, b = 10) { return this.grid(a, b, (u, v) => { const t = u * Math.PI * 2, p = v * Math.PI, s = Math.sin(p); return [c[0] + Math.cos(t) * s * r[0], c[1] - Math.cos(p) * r[1], c[2] - Math.sin(t) * s * r[2]]; }, col, mat); }
  at(m, fn) { const o = this.xf; this.xf = o ? M.mul(o, m) : m; fn(this); this.xf = o; return this; }
  attrs() { return { p: new Float32Array(this.p), n: new Float32Array(this.n), c: new Float32Array(this.c), m: new Float32Array(this.m), i: new Uint32Array(this.i) }; }
}

export function spruce(tiers, spikes) {   // drooping star-shaped skirts around a trunk, 12 m tall
  const p = [], n = [], idx = [], H = 12.5;
  for (let t = 0; t < tiers; t++) {
    const f = t / tiers, y0 = 1.1 + (H - 1.6) * Math.pow(f, 0.92), y1 = Math.min(H, y0 + (H - 1.4) / tiers * 1.75), R = 2.55 * Math.pow(1 - f, 0.85) + 0.28, b = p.length / 3, k = spikes * 2;
    p.push(0, y1, 0); n.push(0, 1, 0);
    for (let i = 0; i < k; i++) { const a = (i / k) * 6.2832 + t * 1.3, r = R * (i % 2 ? 0.58 : 1 + 0.12 * Math.sin(i * 7 + t * 3)), y = y0 - (i % 2 ? -0.25 : 0.18 * R); p.push(Math.cos(a) * r, y, Math.sin(a) * r); n.push(Math.cos(a) * 0.8, 0.6, Math.sin(a) * 0.8); }
    for (let i = 0; i < k; i++) idx.push(b, b + 1 + (i + 1) % k, b + 1 + i);
  }
  const b = p.length / 3; for (let i = 0; i < 5; i++) { const a = i / 5 * 6.2832; for (const y of [0, 2.4]) { p.push(Math.cos(a) * 0.17, y, Math.sin(a) * 0.17); n.push(Math.cos(a), 2, Math.sin(a)); } }
  for (let i = 0; i < 5; i++) { const q = b + i * 2, r = b + ((i + 1) % 5) * 2; idx.push(q, q + 1, r, r, q + 1, r + 1); }
  return { p: new Float32Array(p), n: new Float32Array(n), i: new Uint32Array(idx) };
}
export function boulder(seed = 3) {
  const r = rng(seed), planes = Array.from({ length: 13 }, () => [norm([r() - 0.5, (r() - 0.5) * 0.9, r() - 0.5]), 0.62 + 0.3 * r()]);
  const m = new Mesh(); m.grid(18, 12, (u, v) => { const t = u * 6.28318, p = v * Math.PI, s = Math.sin(p), d = [Math.cos(t) * s, -Math.cos(p), -Math.sin(t) * s]; let l = 1; for (const [n, k] of planes) { const c = n[0] * d[0] + n[1] * d[1] + n[2] * d[2]; if (c > 0.05) l = Math.min(l, k / c); } return mul(d, l); }, [1, 1, 1], [0, 0, 0]);
  return m.attrs();
}

// ---------- motorcycles. Origin: on the ground below the centre of mass, z forward ----------
const PLASTIC = [0, 0.38, 0.22], RUBBER = [0, 0.86, 0], STEEL = [1, 0.34, 0.75], ALU = [1, 0.42, 0.5], BLACK = [0.2, 0.5, 0.35], SEAT = [0, 0.78, 0];
const yellow = [0.86, 0.42, 0.012], white = [0.78, 0.77, 0.73], ink = [0.022, 0.023, 0.026], grey = [0.56, 0.56, 0.55], darkm = [0.16, 0.16, 0.165], gum = [0.02, 0.02, 0.021], green = [0.028, 0.105, 0.075], sand = [0.52, 0.42, 0.27], gold = [0.72, 0.46, 0.13], red = [0.55, 0.02, 0.018];

function wheel(R, tyre, rim, spokes, disc, side, hub) {
  const m = new Mesh(), n = 60;
  m.torus(R - tyre * 0.92, tyre, gum, RUBBER, n * 2, 10, 0.92, 0, (u, v) => { const c = Math.cos(u * 6.2832); return c > 0.25 ? ((Math.floor(v * n + (Math.sin(u * 6.2832) > 0 ? 0.5 : 0)) % 2 ? 0 : 0.012)) : 0; });
  m.torus(R - tyre * 1.95, 0.024, rim, [1, 0.3, 0.4], 40, 8, 0.6);
  m.tube([[-0.07, 0, 0], [0.07, 0, 0]], hub, darkm, ALU, 12); m.tube([[-0.055, 0, 0], [-0.035, 0, 0]], hub * 1.6, darkm, ALU, 12); m.tube([[0.035, 0, 0], [0.055, 0, 0]], hub * 1.6, darkm, ALU, 12);
  for (let i = 0; i < spokes; i++) { const a = i / spokes * 6.2832, b = a + (i % 4 < 2 ? 0.34 : -0.34), s = i % 2 ? 1 : -1, r = R - tyre * 2.05; m.tube([[0.045 * s, Math.cos(a) * hub * 1.5, Math.sin(a) * hub * 1.5], [0, Math.cos(b) * r, Math.sin(b) * r]], 0.0026, grey, [1, 0.25, 0.2], 3); }
  m.disc(disc * 0.72, disc, 0.002, 0.075 * side, grey, [1, 0.22, 0.6], 28); return m;
}
const mirror = (m, fn) => { for (const s of [-1, 1]) fn(s); return m; };

export function enduroBike(spec) {
  const f = spec.wb * (1 - spec.front), r = -spec.wb * spec.front, R = spec.r, body = new Mesh(), fork = new Mesh(), arm = new Mesh(), low = new Mesh();
  const head = [0, 1.0, 0.46];
  // frame and engine
  body.tube([[0, 0.98, 0.42], [0, 0.90, 0.30], [0, 0.42, 0.30], [0, 0.29, 0.12]], 0.024, darkm, STEEL);
  mirror(body, (s) => { body.tube([[0, 0.95, 0.40], [0.09 * s, 0.86, 0.15], [0.10 * s, 0.62, -0.10], [0.09 * s, 0.34, -0.12], [0.07 * s, 0.28, 0.12]], 0.019, darkm, STEEL); body.tube([[0.08 * s, 0.80, -0.02], [0.07 * s, 0.86, -0.45]], 0.013, darkm, STEEL); body.tube([[0.09 * s, 0.50, -0.12], [0.07 * s, 0.84, -0.42]], 0.011, darkm, STEEL); body.tube([[0.09 * s, 0.38, -0.05], [0.24 * s, 0.375, -0.05]], 0.016, grey, ALU, 6);
    body.box([0.115 * s, 0.74, 0.30], [0.045, 0.14, 0.02], grey, [1, 0.6, 0.6]); body.box([0.1 * s, 0.47, 0.06], [0.03, 0.085, 0.09], darkm, ALU, 0.5); body.at(M.trans(0, 0.45, 0.02), () => body.disc(0, 0.075, 0.02, 0.12 * s, grey, ALU, 18));
    body.grid(8, 6, (u, v) => { const z = 0.50 - u * 0.62, top = 0.95 - 0.05 * u, bot = 0.62 + 0.26 * u * u, y = top + (bot - top) * v; return [s * (0.075 + 0.105 * Math.sin(Math.min(1, u * 1.5 + 0.1) * 2.6) * (1 - 0.35 * v) + 0.03 * v), y, z]; }, yellow, PLASTIC, s > 0);
    body.grid(8, 4, (u, v) => { const z = -0.14 - u * 0.62, y = 0.90 + 0.05 * u - v * (0.23 - 0.16 * u); return [s * (0.085 + 0.045 * Math.sin(u * 2.8) + 0.012 * v), y, z]; }, white, PLASTIC, s > 0); });
  body.loft([[-0.12, 0.42, 0.09, 0.10], [-0.06, 0.43, 0.10, 0.13], [0.1, 0.42, 0.10, 0.13], [0.22, 0.42, 0.085, 0.10]], darkm, ALU, 16);
  for (let i = 0; i < 6; i++) body.box([0, 0.565 + i * 0.024, 0.10 + i * 0.006], [0.072, 0.007, 0.075], grey, ALU, 0.2);
  body.box([0, 0.72, 0.13], [0.06, 0.035, 0.065], darkm, ALU, 0.3);
  // tank, seat, tail
  body.loft([[0.02, 0.88, 0.075, 0.045], [0.14, 0.90, 0.11, 0.07], [0.27, 0.92, 0.10, 0.065], [0.36, 0.93, 0.06, 0.04]], ink, [0, 0.5, 0.2]);
  body.loft([[-0.60, 0.955, 0.085, 0.022], [-0.45, 0.945, 0.095, 0.035], [-0.15, 0.925, 0.085, 0.045], [0.08, 0.945, 0.07, 0.04], [0.24, 0.985, 0.055, 0.02]], ink, SEAT);
  body.grid(8, 10, (u, v) => { const x = (u - 0.5) * 2, z = -0.42 - v * 0.55; return [x * (0.095 - 0.03 * v), 0.925 + 0.07 * v - 0.055 * v * v - 0.03 * x * x, z]; }, yellow, PLASTIC); body.box([0, 0.90, -0.88], [0.035, 0.012, 0.03], red, [0, 0.25, 0]);
  // exhaust: header sweeps round to a short can on the right
  body.tube([[-0.03, 0.66, 0.19], [-0.06, 0.58, 0.34], [-0.11, 0.40, 0.33], [-0.135, 0.46, 0.08], [-0.13, 0.68, -0.14], [-0.13, 0.77, -0.34]], (t) => 0.021 + 0.005 * t, [0.60, 0.47, 0.34], [1, 0.32, 0.9], 10);
  body.tube([[-0.135, 0.77, -0.33], [-0.135, 0.83, -0.66]], (t) => 0.048 + 0.006 * Math.sin(t * 3), grey, [1, 0.36, 0.7], 14); body.tube([[-0.135, 0.828, -0.65], [-0.135, 0.836, -0.70]], 0.022, ink, BLACK, 10);
  // front end, built around the steering head
  fork.tube([[0, 1.06, 0.415], [0, 0.86, 0.50]], 0.026, darkm, STEEL);
  mirror(fork, (s) => { fork.tube([[0.1 * s, 1.07, 0.445], [0.1 * s, 0.66, 0.615]], 0.029, gold, [1, 0.28, 0.35], 12); low.tube([[0.1 * s, 0.76, f - 0.17 + 0.0], [0.1 * s, R, f]], 0.021, grey, [1, 0.16, 0.2], 12); low.tube([[0.1 * s, R - 0.03, f + 0.005], [0.1 * s, R + 0.20, f - 0.07]], 0.031, darkm, ALU, 12); low.box([0.135 * s, R + 0.17, f - 0.05], [0.007, 0.13, 0.045], white, PLASTIC, 0.3); });
  fork.box([0, 1.05, 0.45], [0.13, 0.014, 0.035], darkm, ALU, 0.3); fork.box([0, 0.86, 0.53], [0.13, 0.018, 0.04], darkm, ALU, 0.3);
  fork.tube([[-0.40, 1.155, 0.33], [-0.20, 1.165, 0.41], [-0.08, 1.10, 0.445], [0.08, 1.10, 0.445], [0.20, 1.165, 0.41], [0.40, 1.155, 0.33]], 0.011, darkm, ALU, 8);
  mirror(fork, (s) => { fork.tube([[0.28 * s, 1.158, 0.378], [0.40 * s, 1.155, 0.33]], 0.017, gum, RUBBER); fork.tube([[0.25 * s, 1.165, 0.405], [0.38 * s, 1.15, 0.395]], 0.005, grey, ALU, 5); fork.grid(5, 4, (u, v) => { const a = (u - 0.5) * 2.0; return [s * (0.34 + 0.10 * Math.sin(a)), 1.13 + v * 0.085, 0.39 + 0.065 * Math.cos(a)]; }, white, PLASTIC); });
  fork.loft([[0.50, 0.97, 0.10, 0.13, 3], [0.545, 0.965, 0.095, 0.12, 3], [0.565, 0.96, 0.07, 0.085, 3]], white, PLASTIC); fork.loft([[0.562, 0.945, 0.055, 0.045, 3], [0.580, 0.943, 0.045, 0.036, 3]], [0.9, 0.88, 0.78], [0, 0.08, 0]);
  fork.grid(8, 14, (u, v) => { const x = (u - 0.5) * 2, z = 0.30 + v * 0.98; return [x * (0.075 - 0.02 * v), 0.80 + 0.10 * Math.sin(v * 2.5) - 0.035 * x * x, z + 0.0]; }, yellow, PLASTIC);
  // swingarm and chain, pivot at 0, 0.42, -0.10
  mirror(arm, (s) => arm.tube([[0.075 * s, 0.42, -0.10], [0.10 * s, 0.40, -0.35], [0.095 * s, R, r]], (t) => 0.030 - 0.008 * t, grey, ALU, 8)); arm.tube([[0.055, 0.45, 0.0], [0.055, R + 0.10, r]], 0.006, darkm, STEEL, 4); arm.tube([[0.055, 0.37, 0.0], [0.055, R - 0.10, r]], 0.006, darkm, STEEL, 4); arm.box([0, 0.50, -0.19], [0.02, 0.02, 0.02], darkm, ALU);
  body.tube([[0, 0.82, -0.12], [0, 0.44, -0.20]], (t) => (t > 0.25 && t < 0.8 ? 0.040 + 0.006 * Math.sin(t * 90) : 0.022), yellow, [0, 0.35, 0.3], 10, 24);
  const fw = wheel(R + 0.005, 0.042, ink, 32, 0.13, -1, 0.026), rw = wheel(R - 0.01, 0.062, ink, 32, 0.11, -1, 0.032); rw.disc(0.06, 0.105, 0.003, 0.055, gold, [1, 0.4, 0.6], 30);
  return { body, fork, low, arm, fw, rw, pose: { seat: [0, 1.02, -0.17], stand: [0, 1.24, -0.12], hand: [0.35, 1.18, 0.345], peg: [0.185, 0.41, -0.05], head, rake: 0.42 } };
}
export function adventureBike(spec) {
  const f = spec.wb * (1 - spec.front), r = -spec.wb * spec.front, R = spec.r, body = new Mesh(), fork = new Mesh(), arm = new Mesh(), low = new Mesh();
  mirror(body, (s) => {
    body.tube([[0.03 * s, 0.98, 0.44], [0.16 * s, 0.80, 0.25], [0.15 * s, 0.62, -0.08], [0.12 * s, 0.38, -0.16]], 0.022, darkm, STEEL); body.tube([[0.12 * s, 0.70, -0.05], [0.13 * s, 0.86, -0.62]], 0.017, darkm, STEEL); body.tube([[0.12 * s, 0.40, -0.06], [0.27 * s, 0.395, -0.06]], 0.018, grey, ALU, 6);
    body.tube([[0.14 * s, 0.84, 0.34], [0.27 * s, 0.76, 0.33], [0.29 * s, 0.52, 0.31], [0.14 * s, 0.34, 0.26]], 0.014, grey, STEEL, 8); body.tube([[0.29 * s, 0.56, 0.31], [0.25 * s, 0.55, 0.05], [0.13 * s, 0.50, -0.05]], 0.013, grey, STEEL, 8);
    body.grid(10, 8, (u, v) => { const z = 0.56 - u * 0.66, top = 1.0 - 0.09 * u, bot = 0.70 + 0.16 * u, y = top + (bot - top) * v; return [s * (0.09 + 0.145 * Math.sin(Math.min(1, u * 1.35 + 0.12) * 2.65) * (1 - 0.3 * v * v)), y, z]; }, green, PLASTIC, s > 0);
    body.grid(6, 3, (u, v) => { const z = 0.42 - u * 0.36, y = 0.90 - v * 0.09 - 0.02 * u; return [s * (0.10 + 0.145 * Math.sin(Math.min(1, u * 0.75 + 0.33) * 2.65) + 0.006), y, z]; }, sand, PLASTIC, s > 0);
    body.box([0.35 * s, 0.70, -0.60], [0.105, 0.17, 0.20], grey, [1, 0.42, 0.65], 0.08); body.box([0.35 * s, 0.875, -0.60], [0.109, 0.014, 0.205], darkm, BLACK, 0.08); body.tube([[0.12 * s, 0.80, -0.45], [0.25 * s, 0.80, -0.60], [0.12 * s, 0.82, -0.80]], 0.010, darkm, STEEL, 6);
    body.box([0.12 * s, 0.46, 0.04], [0.04, 0.10, 0.12], darkm, ALU, 0.5); body.at(M.trans(0, 0.45, 0.0), () => body.disc(0, 0.085, 0.02, 0.165 * s, grey, ALU, 18));
  });
  body.loft([[-0.18, 0.43, 0.10, 0.11], [-0.08, 0.44, 0.13, 0.15], [0.12, 0.43, 0.13, 0.15], [0.26, 0.45, 0.10, 0.11]], darkm, ALU, 16);
  for (let i = 0; i < 6; i++) body.box([0, 0.58 + i * 0.025, 0.12 + i * 0.014], [0.13, 0.008, 0.085], grey, ALU, 0.2);
  body.grid(8, 6, (u, v) => { const x = (u - 0.5) * 2; return [x * 0.13, 0.27 + 0.05 * x * x + 0.16 * Math.max(0, v - 0.7) * 3.3, -0.15 + v * 0.50]; }, grey, [1, 0.45, 0.95], true);
  body.loft([[-0.02, 0.93, 0.10, 0.05], [0.08, 0.96, 0.15, 0.09], [0.24, 1.0, 0.17, 0.115], [0.38, 1.01, 0.13, 0.09], [0.46, 1.0, 0.07, 0.05]], green, PLASTIC);
  body.loft([[-0.42, 0.985, 0.12, 0.03], [-0.36, 0.975, 0.13, 0.05], [-0.28, 0.93, 0.145, 0.045], [-0.05, 0.925, 0.125, 0.045], [0.08, 0.96, 0.08, 0.035]], ink, SEAT); body.loft([[-0.86, 1.0, 0.09, 0.025], [-0.70, 1.0, 0.13, 0.04], [-0.42, 1.0, 0.13, 0.045], [-0.36, 0.99, 0.11, 0.03]], ink, SEAT);
  body.loft([[-0.95, 0.95, 0.06, 0.03], [-0.85, 0.94, 0.10, 0.05], [-0.4, 0.90, 0.11, 0.05]], green, PLASTIC); body.box([0, 0.945, -0.955], [0.05, 0.016, 0.012], red, [0, 0.25, 0]); body.box([0, 1.05, -0.78], [0.14, 0.008, 0.12], darkm, BLACK, 0.2);
  body.tube([[-0.10, 0.60, 0.26], [-0.12, 0.38, 0.34], [-0.13, 0.30, 0.1], [-0.17, 0.42, -0.18], [-0.19, 0.55, -0.30]], 0.024, [0.60, 0.47, 0.34], [1, 0.32, 0.9], 10); body.tube([[-0.195, 0.54, -0.28], [-0.215, 0.66, -0.66]], (t) => 0.058 + 0.01 * Math.sin(t * 3), darkm, [1, 0.42, 0.6], 14);
  // nose, screen, beak
  body.loft([[0.42, 1.03, 0.10, 0.08, 3], [0.54, 1.03, 0.13, 0.10, 3], [0.63, 1.01, 0.115, 0.085, 3], [0.67, 1.0, 0.08, 0.055, 3]], green, PLASTIC); mirror(body, (s) => body.ball([0.052 * s, 1.005, 0.665], [0.038, 0.038, 0.02], [0.95, 0.92, 0.82], [0, 0.06, 0]));
  body.grid(8, 8, (u, v) => { const x = (u - 0.5) * 2, w = 0.13 + 0.03 * v; return [x * w, 1.09 + v * 0.27, 0.62 - v * 0.17 - 0.07 * x * x]; }, [0.10, 0.12, 0.13], [0, 0.05, 0]); body.loft([[0.56, 0.955, 0.10, 0.03, 3], [0.70, 0.945, 0.082, 0.022, 3], [0.85, 0.92, 0.055, 0.014, 3], [0.96, 0.89, 0.026, 0.008, 3]], sand, PLASTIC);
  mirror(fork, (s) => { fork.tube([[0.115 * s, 1.06, 0.455], [0.115 * s, 0.68, 0.625]], 0.032, gold, [1, 0.28, 0.3], 12); low.tube([[0.115 * s, 0.76, f - 0.18], [0.115 * s, R, f]], 0.024, grey, [1, 0.16, 0.2], 12); low.tube([[0.115 * s, R - 0.03, f + 0.005], [0.115 * s, R + 0.18, f - 0.075]], 0.036, darkm, ALU, 12); });
    low.grid(8, 14, (u, v) => { const x = (u - 0.5) * 2, a = -1.0 + v * 2.0, q = R + 0.045 - 0.02 * x * x; return [x * 0.082, R + Math.cos(a) * q, f + Math.sin(a) * q]; }, green, PLASTIC);
  fork.box([0, 1.05, 0.46], [0.15, 0.016, 0.04], darkm, ALU, 0.3); fork.box([0, 0.86, 0.545], [0.15, 0.02, 0.045], darkm, ALU, 0.3);
  fork.tube([[-0.45, 1.17, 0.27], [-0.24, 1.18, 0.38], [-0.09, 1.11, 0.42], [0.09, 1.11, 0.42], [0.24, 1.18, 0.38], [0.45, 1.17, 0.27]], 0.013, darkm, ALU, 8);
  mirror(fork, (s) => { fork.tube([[0.32 * s, 1.177, 0.34], [0.45 * s, 1.17, 0.27]], 0.018, gum, RUBBER); fork.tube([[0.28 * s, 1.18, 0.39], [0.42 * s, 1.165, 0.36]], 0.006, grey, ALU, 5); fork.grid(6, 5, (u, v) => { const a = (u - 0.5) * 2.2; return [s * (0.38 + 0.12 * Math.sin(a)), 1.12 + v * 0.14, 0.33 + 0.085 * Math.cos(a)]; }, ink, PLASTIC); fork.tube([[0.27 * s, 1.18, 0.36], [0.33 * s, 1.36, 0.36]], 0.005, ink, BLACK, 5); fork.ball([0.35 * s, 1.40, 0.36], [0.065, 0.045, 0.012], darkm, [1, 0.08, 0]); });
  mirror(arm, (s) => arm.tube([[0.09 * s, 0.41, -0.12], [0.115 * s, 0.38, -0.4], [0.11 * s, R, r]], (t) => 0.040 - 0.010 * t, darkm, ALU, 8)); arm.tube([[0.07, 0.45, 0.0], [0.07, R + 0.11, r]], 0.007, darkm, STEEL, 4); arm.tube([[0.07, 0.36, 0.0], [0.07, R - 0.11, r]], 0.007, darkm, STEEL, 4);
  body.tube([[0, 0.78, -0.10], [0, 0.42, -0.22]], (t) => (t > 0.25 && t < 0.8 ? 0.046 + 0.007 * Math.sin(t * 90) : 0.026), sand, [0, 0.35, 0.3], 10, 24);
  const fw = wheel(R + 0.005, 0.050, gold, 36, 0.155, -1, 0.032), rw = wheel(R - 0.012, 0.080, gold, 36, 0.13, -1, 0.04); rw.disc(0.07, 0.115, 0.003, 0.07, grey, [1, 0.4, 0.6], 30);
  return { body, fork, low, arm, fw, rw, pose: { seat: [0, 1.04, -0.19], stand: [0, 1.27, -0.13], hand: [0.40, 1.195, 0.30], peg: [0.21, 0.425, -0.06], head: [0, 1.0, 0.47], rake: 0.42 } };
}

// Rider parts are modelled along +y from joint to joint with unit length, then stretched into place
export function riderParts() {
  const jersey = [0.62, 0.035, 0.025], cream = [0.74, 0.72, 0.66], pants = [0.032, 0.036, 0.045], cloth = [0, 0.86, 0], P = {};
  const limb = (r0, r1, r2, col, mat = cloth, extra) => { const m = new Mesh(); m.grid(12, 10, (u, v) => { const a = u * 6.28318, e = Math.sin(Math.min(1, v * 6) * 1.5708) * Math.sin(Math.min(1, (1 - v) * 6) * 1.5708), r = (v < 0.5 ? r0 + (r1 - r0) * Math.sin(v * Math.PI) : r2 + (r1 - r2) * Math.sin(v * Math.PI)) * e; return [Math.cos(a) * r, v * 1.04 - 0.02, -Math.sin(a) * r]; }, col, mat); extra?.(m); return m; };
  P.upperArm = limb(0.060, 0.056, 0.048, jersey); P.foreArm = limb(0.048, 0.050, 0.036, cream); P.thigh = limb(0.088, 0.086, 0.068, pants);
  P.shin = limb(0.066, 0.068, 0.058, pants, cloth, (m) => { m.grid(8, 6, (u, v) => { const a = (u - 0.5) * 2.2; return [Math.sin(a) * 0.076, 0.02 + v * 0.42, Math.cos(a) * 0.082]; }, cream, PLASTIC); m.grid(12, 5, (u, v) => { const a = u * 6.28318; return [Math.cos(a) * 0.076, 0.44 + v * 0.60, -Math.sin(a) * 0.080]; }, cream, [0, 0.55, 0.15]); });
  P.boot = new Mesh().loft([[-0.09, 0.0, 0.035, 0.035], [-0.05, 0.01, 0.045, 0.05], [0.06, -0.005, 0.048, 0.042], [0.15, -0.012, 0.046, 0.032], [0.19, -0.014, 0.03, 0.022]], cream, [0, 0.55, 0.15]); P.boot.box([0, -0.046, 0.05], [0.047, 0.010, 0.135], ink, RUBBER, 0.3);
  P.glove = new Mesh().ball([0, 0, 0], [0.048, 0.042, 0.052], ink, cloth, 10, 8);
  const sec = (rows, col, mat, m) => m.grid(18, rows.length - 1, (u, v) => { const q = rows[Math.round(v * (rows.length - 1))], a = u * 6.28318, c = Math.cos(a), s = Math.sin(a); return [Math.sign(c) * Math.abs(c) ** 0.8 * q[1], q[0], -Math.sign(s) * Math.abs(s) ** 0.85 * q[2] + (q[3] || 0)]; }, col, mat);
  const t = P.torso = new Mesh();   // hips at 0, shoulders at 1
  sec([[-0.16, 0.001, 0.001], [-0.15, 0.12, 0.10], [0.0, 0.165, 0.135], [0.12, 0.158, 0.122], [0.16, 0.15, 0.115]], pants, cloth, t); sec([[0.14, 0.152, 0.118], [0.3, 0.150, 0.110], [0.6, 0.178, 0.125], [0.82, 0.195, 0.128], [0.97, 0.175, 0.105], [1.07, 0.085, 0.075], [1.13, 0.055, 0.058], [1.13, 0.001, 0.001]], jersey, cloth, t);
  sec([[0.50, 0.174, 0.1235], [0.62, 0.182, 0.129], [0.74, 0.192, 0.131]], cream, cloth, t); t.box([0, 0.64, -0.155], [0.105, 0.26, 0.05], ink, [0, 0.7, 0], 0.4);
  const h = P.head = new Mesh(), shell = [0.80, 0.79, 0.76];
  h.ball([0, 0.10, -0.01], [0.128, 0.142, 0.155], shell, [0, 0.16, 0.12], 22, 16); h.loft([[0.05, 0.02, 0.085, 0.055], [0.12, 0.005, 0.070, 0.048], [0.175, -0.005, 0.045, 0.034]], shell, [0, 0.16, 0.12]); h.loft([[0.112, 0.105, 0.098, 0.050, 3.4], [0.142, 0.103, 0.086, 0.043, 3.4], [0.152, 0.102, 0.06, 0.03, 3.4]], [0.25, 0.09, 0.02], [0.75, 0.07, 0]); h.loft([[0.10, 0.107, 0.105, 0.060, 3.4], [0.132, 0.106, 0.094, 0.052, 3.4]], ink, PLASTIC);
  h.grid(10, 6, (u, v) => { const x = (u - 0.5) * 2; return [x * (0.10 - 0.02 * v), 0.205 + 0.045 * v - 0.035 * x * x, 0.05 + v * 0.20]; }, yellow, PLASTIC); h.grid(6, 12, (u, v) => { const x = (u - 0.5) * 0.055, a = v * 2.7 + 0.25; return [x, 0.10 + 0.1435 * Math.sin(a), -0.01 + 0.1565 * Math.cos(a)]; }, red, [0, 0.16, 0.12]);
  return P;
}

// ---------- things beside the trail ----------
export function cone(m, x, y, z, col = [0.85, 0.17, 0.01]) { m.at(M.trans(x, y, z), () => { m.box([0, 0.015, 0], [0.17, 0.015, 0.17], ink, RUBBER, 0.1); m.tube([[0, 0.02, 0], [0, 0.25, 0]], (t) => 0.125 - 0.055 * t, col, [0, 0.5, 0], 14); m.tube([[0, 0.25, 0], [0, 0.35, 0]], (t) => 0.072 - 0.022 * t, white, [0, 0.4, 0], 14); m.tube([[0, 0.35, 0], [0, 0.48, 0]], (t) => 0.05 - 0.03 * t, col, [0, 0.5, 0], 14); }); }
export function log(m, l, y) { const wood = [0.20, 0.125, 0.07]; m.at(M.mul(M.trans(l.x, y + l.r * 0.7, l.z), M.rotY(l.yaw)), () => { m.tube([[-l.w, 0, 0], [0, 0.02, 0.01], [l.w, 0, 0]], (t) => l.r * (1 + 0.05 * Math.sin(t * 40)), wood, [0, 0.88, 0], 14, 14); for (const s of [-1, 1]) { m.disc(0, l.r * 0.93, 0.004, l.w * s * 1.004, [0.50, 0.36, 0.2], [0, 0.8, 0], 14); m.tube([[l.w * 0.75 * s, 0, 0], [l.w * 0.8 * s, -l.r * 1.2, 0.12]], 0.03, wood, [0, 0.9, 0], 6); } }); }
// Yellow Austrian trail sign: a plate with a pointed end on a wooden post
export function signpost(m, x, y, z, yaw, dir = 1, flag = false) {
  m.at(M.mul(M.trans(x, y, z), M.rotY(yaw)), () => {
    m.tube([[0, -0.2, 0], [0, 1.75, 0]], 0.045, [0.24, 0.17, 0.11], [0, 0.9, 0], 8); const pl = (yy, w) => { const o = [[-0.25, -0.11], [w, -0.11], [w + 0.14, 0], [w, 0.11], [-0.25, 0.11]]; for (const zz of [-0.055, 0.055]) { const b = m.p.length / 3; for (const [a, c] of o) m.v([a * dir, yy + c, zz], [0, 0, Math.sign(zz)], yellow, [0, 0.45, 0.3]); m.i.push(b, b + 1, b + 2, b, b + 2, b + 3, b, b + 3, b + 4); m.box([(w * 0.35) * dir, yy + 0.03, zz * 1.03], [w * 0.42, 0.012, 0.002], ink, [0, 0.6, 0]); m.box([(w * 0.15) * dir, yy - 0.04, zz * 1.03], [w * 0.28, 0.009, 0.002], ink, [0, 0.6, 0]); } };
    pl(1.55, 0.62); if (flag) pl(1.27, 0.5); for (const [k, c] of [[0.93, red], [0.88, white], [0.83, red]]) m.tube([[0, k - 0.025, 0], [0, k + 0.025, 0]], 0.048, c, [0, 0.7, 0], 8);
  });
}
export function gate(m, a, wd, y1, y2, finish) {   // two poles with a banner
  const cx = Math.cos(a.yaw), cz = -Math.sin(a.yaw), col = finish ? red : yellow;
  for (const [s, y] of [[-1, y1], [1, y2]]) { const x = a.x + cx * wd * s, z = a.z + cz * wd * s; m.tube([[x, y - 0.3, z], [x, y + (finish ? 3.4 : 1.5), z]], 0.035, white, [0, 0.4, 0.2], 8); if (!finish) m.at(M.mul(M.trans(x, y + 1.18, z), M.rotY(a.yaw)), () => m.box([0.2 * s, 0, 0], [0.18, 0.24, 0.006], col, [0, 0.6, 0], 0.05)); }
  if (finish) m.at(M.mul(M.trans(a.x, (y1 + y2) / 2 + 3.1, a.z), M.rotY(a.yaw)), () => { m.box([0, 0, 0], [wd, 0.32, 0.02], yellow, [0, 0.6, 0], 0.02); for (let i = 0; i < 14; i++) for (let j = 0; j < 2; j++) if ((i + j) % 2) m.box([-wd + (i + 0.5) * wd / 7, 0.2 - 0.4 * j + 0.0, -0.022], [wd / 14, 0.1, 0.004], ink, [0, 0.6, 0], 0.02); });
}
