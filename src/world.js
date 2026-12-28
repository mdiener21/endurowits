// The world: a miniature Carinthia, 1.5 km across. A long lake in a valley, rounded hills
// to the north and a Karawanken-style wall to the south. Everything is generated from a seed.
import { clamp, lerp, smooth, rng, hash2, noised, nd } from './math.js';

export const SIZE = 1536, N = 1024, CELL = SIZE / N, HALF = SIZE / 2;
export const SNOW = 158;
const E = 512, ECELL = SIZE / E;

export const PLACES = {
  yard: { x: 470, z: 40 },          // paved training yard
  hill: { x: 604, z: 40 },          // practice hill, climb faces west
  mx: { x: -628, z: 40 },
};

const valley = (x) => 40 + 34 * Math.sin(x * Math.PI / HALF);   // valley axis, symmetric at the borders

function lakeDist(x, z) {   // metres from the shore, negative in the water
  const cx = clamp(x, -400, 250);
  noised(x / 95, z / 95, 5);
  const width = 88 + 24 * Math.sin(cx * 0.011) + 20 * nd[0];
  return Math.hypot(x - cx, z - valley(cx)) - width;
}

// Erosion noise: octaves fade where the slope is already steep, which leaves
// sharp ridges, smooth flanks and flat valley floors.
function erosionNoise(x, z, ridged) {
  let sum = 0, amp = 1, dx = 0, dz = 0, tot = 0, px = x, pz = z;
  for (let o = 0; o < 7; o++) {
    let n = noised(px, pz, 11 + o), gx = nd[1], gz = nd[2];
    if (ridged) { const s = n < 0 ? 1 : -1; n = 1 - 2 * Math.abs(n); gx *= 2 * s; gz *= 2 * s; }
    dx += gx * amp * 0.55; dz += gz * amp * 0.55;
    sum += amp * n / (1 + dx * dx + dz * dz); tot += amp; amp *= 0.5;
    const t = 1.6 * px - 1.2 * pz + 3.1; pz = 1.2 * px + 1.6 * pz - 7.7; px = t;
  }
  return sum / tot;
}

function baseHeight(x, z) {
  const dl = lakeDist(x, z);
  if (dl < 0) return -Math.min(24, -dl * 0.3) - 0.15;
  const dv = Math.abs(z - valley(x)) - 100, south = z > valley(x);
  const floor = 0.4 + 6.5 * smooth(0, 60, dl) + 2 * noised(x / 60, z / 60, 3) * smooth(30, 90, dl);
  const m = smooth(35, 430, dv), e = erosionNoise(x / 330 + 9.3, z / 330 + 2.1, south);
  const amp = south ? 420 : 210;
  const peaks = m * amp * clamp(0.52 + 0.75 * e, 0.12, 1.2);
  return Math.max(1.2 * smooth(0, 12, dl), floor + peaks);
}

// Rain. Each droplet follows the slope, picks up soil when fast and drops it when slow.
function* rain(h, count) {
  const r = rng(77), T = E - 2;
  for (let d = 0; d < count; d++) {
    let x = 1 + r() * (T - 1), y = 1 + r() * (T - 1), dx = 0, dy = 0, v = 1, w = 1, s = 0;
    for (let i = 0; i < 42; i++) {
      const ix = x | 0, iy = y | 0, k = iy * E + ix, u = x - ix, q = y - iy;
      const a = h[k], b = h[k + 1], c = h[k + E], e = h[k + E + 1];
      const gx = (b - a) * (1 - q) + (e - c) * q, gy = (c - a) * (1 - u) + (e - b) * u;
      const h0 = a * (1 - u) * (1 - q) + b * u * (1 - q) + c * (1 - u) * q + e * u * q;
      if (h0 < 0.5) break;
      dx = dx * 0.08 - gx * 0.92; dy = dy * 0.08 - gy * 0.92;
      const l = Math.hypot(dx, dy); if (l < 1e-6) break;
      dx /= l; dy /= l; x += dx; y += dy;
      if (x < 1 || y < 1 || x >= T || y >= T) break;
      const jx = x | 0, jy = y | 0, j = jy * E + jx, m = x - jx, n = y - jy;
      const h1 = (h[j] * (1 - m) + h[j + 1] * m) * (1 - n) + (h[j + E] * (1 - m) + h[j + E + 1] * m) * n;
      const dh = h1 - h0, cap = Math.max(-dh, 0.02) * v * w * 2.4;
      if (s > cap || dh > 0) {
        const p = dh > 0 ? Math.min(dh, s) : (s - cap) * 0.25; s -= p;
        h[k] += p * (1 - u) * (1 - q); h[k + 1] += p * u * (1 - q); h[k + E] += p * (1 - u) * q; h[k + E + 1] += p * u * q;
      } else {
        const p = Math.min((cap - s) * 0.3, -dh); s += p;   // spread over a 3x3 brush to avoid pits
        h[k] -= p * 0.25; h[k + 1] -= p * 0.125; h[k - 1] -= p * 0.125; h[k + E] -= p * 0.125; h[k - E] -= p * 0.125;
        h[k + E + 1] -= p * 0.0625; h[k + E - 1] -= p * 0.0625; h[k - E + 1] -= p * 0.0625; h[k - E - 1] -= p * 0.0625;
      }
      v = Math.sqrt(Math.max(0.01, v * v - dh * 0.5)); if (v > 6) v = 6; w *= 0.975;
    }
    if (d % 6000 === 5999) yield d / count;
  }
}

// ---------- routes ----------
export class Route {
  constructor(pts, closed = false) {   // pts: [x, z] pairs
    this.closed = closed;
    const src = closed ? [...pts, pts[0]] : pts, out = [src[0].slice()];
    let left = 2;
    for (let i = 1; i < src.length; i++) {
      let [ax, az] = src[i - 1]; const [bx, bz] = src[i]; let l = Math.hypot(bx - ax, bz - az);
      while (l >= left) { const t = left / l; ax += (bx - ax) * t; az += (bz - az) * t; l -= left; left = 2; out.push([ax, az]); }
      left -= l;
    }
    this.p = out; this.n = out.length; this.length = (this.n - 1) * 2; this.h = new Float64Array(this.n);
  }
  at(s) {
    const f = clamp(s / 2, 0, this.n - 1.001), i = f | 0, t = f - i, a = this.p[i], b = this.p[i + 1];
    return { x: lerp(a[0], b[0], t), z: lerp(a[1], b[1], t), yaw: Math.atan2(b[0] - a[0], b[1] - a[1]), h: lerp(this.h[i], this.h[i + 1], t) };
  }
  // Nearest distance along the route, searched near a hint so crossings do not confuse it
  project(x, z, hint = null, range = 40) {
    const lo = hint === null ? 0 : Math.max(0, ((hint - range) / 2) | 0), hi = hint === null ? this.n - 2 : Math.min(this.n - 2, ((hint + range) / 2) | 0);
    let best = 1e9, s = 0, side = 0;
    for (let i = lo; i <= hi; i++) {
      const a = this.p[i], b = this.p[i + 1], ex = b[0] - a[0], ez = b[1] - a[1];
      const t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1), 0, 1);
      const qx = x - a[0] - ex * t, qz = z - a[1] - ez * t, d = Math.hypot(qx, qz);
      if (d < best) { best = d; s = (i + t) * 2; side = ex * qz - ez * qx; }
    }
    return { s, d: best, side };
  }
}

function spline(pts, closed) {   // Catmull-Rom through the points
  const out = [], n = pts.length, g = (i) => closed ? pts[(i + n) % n] : pts[clamp(i, 0, n - 1)];
  for (let i = 0; i < (closed ? n : n - 1); i++) for (let k = 0; k < 16; k++) {
    const t = k / 16, a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2);
    out.push([0, 1].map((j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t)));
  }
  if (!closed) out.push(pts[n - 1].slice());
  return out;
}

// A* over the terrain that prefers gentle grades, so trails switch back like real ones
function findPath(h, from, to, grade) {
  const S = 128, C = SIZE / S, idx = (p) => clamp(((p[0] + HALF) / C) | 0, 2, S - 3) + clamp(((p[1] + HALF) / C) | 0, 2, S - 3) * S;
  const H = (k) => h[((k / S | 0) * 4 + 2) * E + (k % S) * 4 + 2];
  const g = new Float32Array(S * S).fill(1e9), from_ = new Int32Array(S * S).fill(-1), done = new Uint8Array(S * S);
  const heap = [], push = (f, k) => { let i = heap.length; heap.push([f, k]); while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= f) break; heap[i] = heap[p]; i = p; } heap[i] = [f, k]; };
  const pop = () => { const top = heap[0], l = heap.pop(); if (heap.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= l[0]) break; heap[i] = heap[c]; i = c; } heap[i] = l; } return top; };
  const a = idx(from), b = idx(to), bx = b % S, by = b / S | 0;
  const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 1], [1, 2], [-2, 1], [-1, 2], [2, -1], [1, -2], [-2, -1], [-1, -2]];
  g[a] = 0; push(0, a);
  while (heap.length) {
    const k = pop()[1]; if (done[k]) continue; done[k] = 1; if (k === b) break;
    const x = k % S, y = k / S | 0, hk = H(k);
    for (const [ox, oy] of dirs) {
      const nx = x + ox, ny = y + oy; if (nx < 4 || ny < 4 || nx > S - 5 || ny > S - 5) continue;
      const q = ny * S + nx; if (done[q]) continue;
      const hq = H(q), l = Math.hypot(ox, oy) * C, gr = Math.abs(hq - hk) / l / grade;
      const c = g[k] + l * (1 + gr * gr * 1.6 + (gr > 1 ? (gr - 1) * 9 : 0) + (hq < 1 ? 25 : 0));
      if (c < g[q]) { g[q] = c; from_[q] = k; push(c + Math.hypot(nx - bx, ny - by) * C, q); }
    }
  }
  const out = []; for (let k = b; k >= 0; k = from_[k]) out.push([(k % S + 0.5) * C - HALF, ((k / S | 0) + 0.5) * C - HALF]);
  return out.reverse();
}
const relax = (p, n) => { for (; n--;) p = p.map((q, i) => i && i < p.length - 1 ? [(p[i - 1][0] + 2 * q[0] + p[i + 1][0]) / 4, (p[i - 1][1] + 2 * q[1] + p[i + 1][1]) / 4] : q); return p; };

export class World {
  constructor() {
    this.h = new Float32Array(N * N);
    this.splat = new Uint8Array(N * N * 4);    // gravel, dirt, asphalt, forest
    this.routes = {}; this.trees = []; this.rocks = []; this.bumps = new Map(); this.logs = [];
  }

  *generate(quality = 1) {
    const e = new Float32Array(E * E);
    for (let j = 0; j < E; j++) {
      for (let i = 0; i < E; i++) e[j * E + i] = baseHeight(i * ECELL - HALF, j * ECELL - HALF);
      if (j % 64 === 63) yield [0.25 * j / E, 'Raising the mountains'];
    }
    for (const f of rain(e, 90000 * quality | 0)) yield [0.25 + 0.4 * f, 'Letting it rain for a few thousand years'];
    for (let k = 0; k < E * E; k++) if (e[k] > -0.3 && e[k] < 0.6 && lakeDist((k % E) * ECELL - HALF, (k / E | 0) * ECELL - HALF) > 3) e[k] = 0.6;
    this.upsample(e); yield [0.7, 'Smoothing the meadows'];
    this.pads(); yield [0.74, 'Building the training yard'];
    this.buildRoutes(e); yield [0.86, 'Cutting the trails'];
    this.plant(); yield [0.97, 'Planting spruce'];
    this.bounds();
  }

  upsample(e) {
    const g = (i, j) => e[clamp(j, 0, E - 1) * E + clamp(i, 0, E - 1)];
    const cub = (a, b, c, d) => b + 0.25 * (c - a) + 0.5 * (a - 2.5 * b + 2 * c - 0.5 * d) * 0.5 + 0.0625 * (3 * (b - c) + d - a);
    const mid = new Float32Array(N * E);
    for (let j = 0; j < E; j++) for (let i = 0; i < E; i++) {
      mid[j * N + 2 * i] = e[j * E + i];
      mid[j * N + 2 * i + 1] = cub(g(i - 1, j), g(i, j), g(i + 1, j), g(i + 2, j));
    }
    const h = this.h, m = (i, j) => mid[clamp(j, 0, E - 1) * N + i];
    for (let j = 0; j < E; j++) for (let i = 0; i < N; i++) {
      h[2 * j * N + i] = mid[j * N + i];
      h[(2 * j + 1) * N + i] = cub(m(i, j - 1), m(i, j), m(i, j + 1), m(i, j + 2));
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {   // small bumps, stronger on high ground
      const k = j * N + i, y = h[k]; if (y < 0.5) continue;
      h[k] += (noised(i / 7, j / 7, 21) * 0.22 + noised(i / 2.7, j / 2.7, 22) * 0.07) * (0.5 + 2.2 * smooth(40, 200, y));
    }
  }

  region(x0, z0, x1, z1, fn) {
    const i0 = clamp(Math.floor((x0 + HALF) / CELL), 0, N - 1), i1 = clamp(Math.ceil((x1 + HALF) / CELL), 0, N - 1);
    const j0 = clamp(Math.floor((z0 + HALF) / CELL), 0, N - 1), j1 = clamp(Math.ceil((z1 + HALF) / CELL), 0, N - 1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * N + i, i * CELL - HALF, j * CELL - HALF);
  }

  pads() {
    const flat = (cx, cz, hx, hz, y, soft) => this.region(cx - hx - soft, cz - hz - soft, cx + hx + soft, cz + hz + soft, (k, x, z) => {
      const d = Math.hypot(Math.max(0, Math.abs(x - cx) - hx), Math.max(0, Math.abs(z - cz) - hz));
      this.h[k] = lerp(this.h[k], y, 1 - smooth(0, soft, d));
    });
    flat(545, 40, 175, 62, 7, 40);
    flat(PLACES.mx.x, PLACES.mx.z, 96, 78, 8, 40);
    const { yard, hill } = PLACES;
    this.region(yard.x - 60, yard.z - 40, yard.x + 60, yard.z + 40, (k, x, z) => {
      const d = Math.max(Math.abs(x - yard.x) - 52, Math.abs(z - yard.z) - 15);
      this.splat[k * 4 + 2] = 255 * (1 - smooth(-0.5, 1.5, d));
      if (d < 0) this.h[k] = 7;
    });
    // Practice hill: 28 m climb at about 40 percent, flat top, 44 m descent
    this.region(hill.x - 60, hill.z - 40, hill.x + 90, hill.z + 40, (k, x, z) => {
      const u = x - hill.x, up = smooth(-34, -2, u) * 0.35 + clamp((u + 32) / 28, 0, 1) * 0.65, dn = clamp((58 - u) / 44, 0, 1);
      const w = 1 - smooth(11, 30, Math.abs(z - hill.z)), y = 11 * Math.min(up, dn) * w;
      this.h[k] += y; if (y > 0.05 && w > 0.9) this.splat[k * 4 + 1] = 200;
    });
  }

  buildRoutes(e) {
    const via = (pts, grade) => { let out = []; for (let i = 1; i < pts.length; i++) out = out.concat(findPath(e, pts[i - 1], pts[i], grade).slice(i > 1 ? 1 : 0)); return out; };
    const lead = [[528, 40], [500, 40]];
    // Adventure: lake road, shallow ford, then up to a viewpoint on the northern hills
    this.routes.adventure = new Route(relax(new Route([...lead, [418, 38], ...via([[395, 10], [270, -60], [60, -88], [-150, -78], [-340, -95], [-330, -250], [-180, -330]], 0.10)]).p, 34));
    // Enduro: forest climb to the pass, above the clouds, then down to the southern shore
    this.routes.enduro = new Route(relax(new Route(via([[436, 78], [410, 200], [230, 310], [-30, 474], [-250, 320], [-300, 190]], 0.34)).p, 30));
    this.carve(this.routes.adventure, { w: 3.6, soft: 9, grade: 0.13, sm: 14, ch: 0, ford: true });
    this.carve(this.routes.enduro, { w: 1.8, soft: 7, grade: 0.3, sm: 8, ch: 1, rough: 0.08 });

    const c = PLACES.mx;
    const mx = this.routes.motocross = new Route(spline([[-60, -52], [0, -52], [58, -50], [76, -28], [56, -8], [10, -8], [-14, 10], [6, 30], [50, 30], [72, 48], [48, 62], [-30, 60], [-72, 44], [-54, 18], [-78, -6], [-84, -36]].map(([x, z]) => [c.x + x, c.z + z]), true), true);
    this.carveTrack(mx);

    // Straight practice lanes
    this.routes.yard = new Route([[424, 40], [518, 40]]);
    this.routes.slalom = new Route(spline([[424, 34], [440, 34], [452, 46], [465, 33], [478, 47], [491, 33], [504, 44], [512, 34], [500, 27], [486, 29]], false));
    this.routes.hill = new Route([[532, 40], [690, 40]]);
    this.routes.whoops = new Route([[424, 84], [560, 84]]);
    this.region(440, 74, 552, 94, (k, x, z) => {   // rollers: 8 m apart, 45 cm high
      const w = 1 - smooth(4, 7, Math.abs(z - 84)), u = x - 456;
      this.h[k] = lerp(this.h[k], 7 + (u > 0 && u < 80 ? 0.225 * (1 - Math.cos(u * Math.PI / 4)) : 0), w);
      if (w > 0.4) this.splat[k * 4 + 1] = 255 * w;
    });
    for (const n of ['yard', 'slalom', 'hill', 'whoops']) this.level(this.routes[n]);

    // Logs across the enduro trail
    const r = this.routes.enduro;
    for (const f of [0.1, 0.17, 0.24, 0.74, 0.82, 0.9]) {
      const a = r.at(f * r.length), rad = 0.11 + 0.05 * hash2(f * 999, 1);
      this.logs.push({ x: a.x, z: a.z, yaw: a.yaw, r: rad, w: 2.3, y: this.raw(a.x, a.z) });
    }
    for (const l of this.logs) for (let q = -2; q <= 2; q++) this.addBump({ kind: 0, ...l }, l.x + Math.cos(l.yaw) * q * 1.2, l.z - Math.sin(l.yaw) * q * 1.2);
  }

  level(r) { for (let i = 0; i < r.n; i++) r.h[i] = this.raw(r.p[i][0], r.p[i][1]); }

  carve(r, o) {
    this.level(r);
    const n = r.n, h = r.h;
    for (let q = 0; q < o.sm; q++) { const c = h.slice(); for (let i = 1; i < n - 1; i++) h[i] = (c[i - 1] + 2 * c[i] + c[i + 1]) / 4; }
    for (let q = 0; q < 400; q++) for (let i = 1; i < n; i++) {   // limit the grade by sharing the excess
      const d = h[i] - h[i - 1], x = Math.abs(d) - o.grade * 2; if (x > 0) { const m = Math.sign(d) * x / 2; h[i] -= m; h[i - 1] += m; }
    }
    if (o.ford) {
      const c = (n * 0.34) | 0; r.ford = c * 2;
      for (let i = 0; i < n; i++) { const w = 1 - smooth(6, 22, Math.abs(i - c)); h[i] = lerp(Math.max(h[i], 1.3), -0.32, w); }
    }
    const D = new Map();
    for (let i = 0; i < n - 1; i++) {   // nearest point on the route for every cell beside it
      const [x, z] = r.p[i], [x1, z1] = r.p[i + 1], ex = x1 - x, ez = z1 - z, q = ex * ex + ez * ez || 1, R = o.w + o.soft * 3;
      this.region(Math.min(x, x1) - R, Math.min(z, z1) - R, Math.max(x, x1) + R, Math.max(z, z1) + R, (k, a, b) => {
        const t = clamp(((a - x) * ex + (b - z) * ez) / q, 0, 1), d = Math.hypot(a - x - ex * t, b - z - ez * t), c = D.get(k);
        if (d <= R && (!c || d < c[0])) D.set(k, [d, lerp(h[i], h[i + 1], t)]);
      });
    }
    for (const [k, [d, y]] of D) {
      if (this.splat[k * 4 + 2]) continue;
      const w = 1 - smooth(o.w, o.w + clamp(Math.abs(this.h[k] - y) * 1.3, o.soft, o.soft * 3), d); if (w <= 0) continue;   // deeper cuts get wider banks
      const rough = o.rough ? noised((k % N) / 1.7, (k / N | 0) / 1.7, 31) * o.rough : 0;
      this.h[k] = lerp(this.h[k], y + rough + 0.4 * smooth(o.w - 0.7, o.w + 1.1, d), w);   // raised edges, like a worn-in trail
      const s = 255 * (1 - smooth(o.w - 0.8, o.w + 1.4, d)); if (s > this.splat[k * 4 + o.ch]) this.splat[k * 4 + o.ch] = s;
      this.splat[k * 4 + 3] = Math.max(this.splat[k * 4 + 3], d < o.w + 2.6 ? 1 : 0);   // 1 marks "keep clear"
    }
    this.level(r);
  }

  carveTrack(r) {
    const n = r.n, prof = new Float64Array(n), L = r.length;
    const table = (s, up, flat, dn, y) => { for (let i = 0; i < n; i++) { const d = i * 2 - s; if (d > 0 && d < up + flat + dn) prof[i] += y * (d < up ? Math.pow(d / up, 1.35) : d < up + flat ? 1 : 1 - smooth(0, dn, d - up - flat)); } };
    r.jumps = [[0.05, 9, 7, 14, 1.7], [0.33, 8, 5, 12, 1.4], [0.60, 10, 9, 16, 2.1]].map(([f, a, b, c, y]) => { table(f * L, a, b, c, y); return { s: f * L, end: f * L + a + b + c }; });
    r.whoops = [0.475 * L, 0.475 * L + 36];
    for (let i = 0; i < n; i++) { const d = i * 2 - r.whoops[0]; if (d > 0 && d < 36) prof[i] += 0.24 * (1 - Math.cos(d * Math.PI / 3)); }
    this.region(PLACES.mx.x - 110, PLACES.mx.z - 90, PLACES.mx.x + 110, PLACES.mx.z + 90, (k, x, z) => {
      const p = r.project(x, z), w = 1 - smooth(4.6, 8.5, p.d); if (w <= 0) return;
      const f = clamp(p.s / 2, 0, n - 1.01), i = f | 0, a = r.at(p.s - 5).yaw, b = r.at(p.s + 5).yaw;
      const y = lerp(prof[i], prof[i + 1], f - i), turn = Math.atan2(Math.sin(b - a), Math.cos(b - a));
      const outer = p.side * turn > 0 ? 0 : 1;   // bank the outside of corners
      const berm = outer * clamp(Math.abs(turn) * 1.9 - 0.25, 0, 1.3) * smooth(1.6, 5, p.d);
      this.h[k] = 8 + (y + berm) * w; this.splat[k * 4 + 1] = Math.max(this.splat[k * 4 + 1], 255 * w); this.splat[k * 4 + 3] = 1;
    });
    this.level(r);
  }

  addBump(b, x, z) { const k = `${Math.floor(x / 4)},${Math.floor(z / 4)}`; const a = this.bumps.get(k); if (a) a.push(b); else this.bumps.set(k, [b]); }

  plant() {
    const r = rng(5), step = 6.5, n = SIZE / step | 0, T = [], R = [];
    const clear = (x, z) => { const i = (x + HALF) / CELL | 0, j = (z + HALF) / CELL | 0, k = (j * N + i) * 4, s = this.splat; return s[k] + s[k + 1] + s[k + 2] + s[k + 3] === 0; };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = (i + 0.15 + r() * 0.7) * step - HALF, z = (j + 0.15 + r() * 0.7) * step - HALF, q = r(), sc = r();
      if (!clear(x, z)) continue;
      const y = this.raw(x, z), sl = this.slope(x, z), wood = noised(x / 85, z / 85, 41) + 0.35 * noised(x / 25, z / 25, 42);
      const inPad = (x > 350 && Math.abs(z - 40) < 72) || (x < -515 && Math.abs(z - 40) < 95);
      if (y > 3 && y < 190 + 20 * sc && sl < 0.95 && !inPad && wood > (y < 14 ? 0.32 : -0.28) && q < 0.85 - smooth(120, 205, y) * 0.6)
        T.push([x, y - 0.25, z, (0.62 + 0.62 * sc) * (1 - 0.45 * smooth(90, 200, y)), r()]);
      else if (y > 1 && q < 0.012 + 0.11 * smooth(0.55, 1.1, sl) + 0.05 * smooth(120, 200, y) && !inPad) {
        const s = 0.35 + 1.5 * sc * sc; R.push([x, y - s * 0.3, z, s, r()]);
      }
    }
    // Stones in and beside the enduro trail
    const e = this.routes.enduro;
    for (let s = 30; s < e.length - 20; s += 5 + r() * 9) {
      const a = e.at(s), o = (r() - 0.5) * 8, x = a.x + Math.cos(a.yaw) * o, z = a.z - Math.sin(a.yaw) * o, on = Math.abs(o) < 1.9;
      const sz = on ? 0.12 + 0.16 * r() : 0.3 + 0.6 * r(), y = this.raw(x, z);
      R.push([x, y - sz * 0.45, z, sz, r()]);
      if (on) this.addBump({ kind: 1, x, z, r: sz, up: sz * 0.42 }, x, z);
    }
    const bucket = (list) => { const m = new Map(); for (const t of list) { const k = (Math.floor((t[0] + HALF) / 64)) + 24 * Math.floor((t[2] + HALF) / 64); (m.get(k) || m.set(k, []).get(k)).push(t); } return [...m].map(([k, l]) => ({ x: (k % 24) * 64 - HALF + 32, z: (k / 24 | 0) * 64 - HALF + 32, list: l, data: new Float32Array(l.flat()) })); };
    this.trees = bucket(T); this.rocks = bucket(R);
    this.solid = new Map();   // things you can hit
    const solid = (x, z, rad) => { const k = `${Math.floor(x / 8)},${Math.floor(z / 8)}`; (this.solid.get(k) || this.solid.set(k, []).get(k)).push([x, z, rad]); };
    for (const t of T) solid(t[0], t[2], 0.3 * t[3]);
    for (const t of R) if (t[3] > 0.45) solid(t[0], t[2], t[3] * 0.75);
    // Forest tint for the ground, and for woods too far away to draw
    for (const t of T) this.region(t[0] - 4, t[2] - 4, t[0] + 4, t[2] + 4, (k, x, z) => {
      const v = 230 * (1 - smooth(1, 5.2, Math.hypot(x - t[0], z - t[2]))); if (v > this.splat[k * 4 + 3]) this.splat[k * 4 + 3] = v;
    });
  }

  bounds() { let a = 1e9, b = -1e9; for (const y of this.h) { if (y < a) a = y; if (y > b) b = y; } this.min = a; this.max = b; }

  raw(x, z) {   // terrain only, bilinear, matching the renderer
    const fx = clamp((x + HALF) / CELL, 0, N - 1.001), fz = clamp((z + HALF) / CELL, 0, N - 1.001), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * N + i, h = this.h;
    return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + N] * (1 - u) + h[k + N + 1] * u) * v;
  }
  height(x, z) {   // terrain with logs and stones
    let y = this.raw(x, z), add = 0;
    const cx = Math.floor(x / 4), cz = Math.floor(z / 4);
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) {
      const l = this.bumps.get(`${cx + a},${cz + b}`); if (!l) continue;
      for (const o of l) {
        const dx = x - o.x, dz = z - o.z;
        if (o.kind) { const d = Math.hypot(dx, dz) / o.r; if (d < 1) add = Math.max(add, o.up * Math.sqrt(1 - d * d)); }
        else {
          const along = Math.abs(dx * Math.cos(o.yaw) - dz * Math.sin(o.yaw)), d = Math.abs(dx * Math.sin(o.yaw) + dz * Math.cos(o.yaw)) / o.r;
          if (along < o.w && d < 1) add = Math.max(add, o.r * (0.75 + Math.sqrt(1 - d * d)));
        }
      }
    }
    return y + add;
  }
  slope(x, z) { const e = 1.5; return Math.hypot(this.raw(x + e, z) - this.raw(x - e, z), this.raw(x, z + e) - this.raw(x, z - e)) / (2 * e); }

  surface(x, z) {
    const i = clamp(Math.round((x + HALF) / CELL), 0, N - 1), j = clamp(Math.round((z + HALF) / CELL), 0, N - 1), k = (j * N + i) * 4, s = this.splat, y = this.raw(x, z);
    if (y < -0.05) return 'water';
    if (s[k + 2] > 128) return 'asphalt';
    if (y > SNOW - 6) return 'snow';
    if (s[k] > 110) return 'gravel';
    if (s[k + 1] > 110) return 'dirt';
    if (this.slope(x, z) > 0.8) return 'rock';
    return y < 1 ? 'gravel' : 'grass';
  }
}
// Grip coefficient and rolling drag per surface
export const SURFACE = {
  asphalt: { mu: 1.0, drag: 0.015, name: 'Asphalt' }, gravel: { mu: 0.68, drag: 0.03, name: 'Gravel' }, dirt: { mu: 0.82, drag: 0.035, name: 'Dirt' },
  grass: { mu: 0.66, drag: 0.05, name: 'Grass' }, rock: { mu: 0.86, drag: 0.03, name: 'Rock' }, snow: { mu: 0.42, drag: 0.07, name: 'Snow' }, water: { mu: 0.6, drag: 0.16, name: 'Water' },
};
