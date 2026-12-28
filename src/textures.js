// Tileable noise baked on the CPU: one 2D detail texture for materials, one 3D volume for clouds.
import { hash2 } from './math.js';
const fade = (t) => t * t * (3 - 2 * t);

export function detailNoise(S = 512) {
  const f = new Float32Array(S * S), cell = new Float32Array(S * S), out = new Uint8Array(S * S * 4);
  for (let o = 0, P = 4, A = 0.5; o < 7; o++, P *= 2, A *= 0.56) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S * P, v = y / S * P, i = u | 0, j = v | 0, a = fade(u - i), b = fade(v - j), h = (p, q) => hash2(p % P, q % P, o + 50);
    f[y * S + x] += A * ((h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b);
  }
  let lo = 9, hi = -9; for (const v of f) { if (v < lo) lo = v; if (v > hi) hi = v; }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {   // distance to the nearest cell border: pebbles and cracks
    const P = 24, w = (f[y * S + x] - 0.55) * 1.2, u = x / S * P + w, v = y / S * P - w, i = Math.floor(u), j = Math.floor(v); let a = 9, b = 9;
    for (let p = -1; p < 2; p++) for (let q = -1; q < 2; q++) { const cx = (i + p + P) % P, cy = (j + q + P) % P, d = Math.hypot(i + p + hash2(cx, cy, 7) - u, j + q + hash2(cx, cy, 8) - v); if (d < a) { b = a; a = d; } else if (d < b) b = d; }
    cell[y * S + x] = Math.min(1, (b - a) * 1.25);
  }
  const H = (x, y) => { const k = ((y + S) % S) * S + (x + S) % S; return (f[k] - lo) / (hi - lo) * 1.1 + Math.min(cell[k], 0.3) * 0.10; };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const k = y * S + x, n = k * 4, c = (v) => Math.max(0, Math.min(255, v));
    out[n] = 255 * (f[k] - lo) / (hi - lo); out[n + 1] = 255 * cell[k]; out[n + 2] = c(128 + (H(x - 1, y) - H(x + 1, y)) * 900); out[n + 3] = c(128 + (H(x, y - 1) - H(x, y + 1)) * 900);
  }
  return out;
}
export function cloudVolume(S = 64) {
  const out = new Uint8Array(S * S * S), v = new Float32Array(S * S * S); let lo = 9, hi = -9;
  const pts = (P, s) => { const a = new Float32Array(P * P * P * 3); for (let i = 0; i < a.length; i++) a[i] = hash2(i, s, 9); return a; };
  const W = [4, 8, 16].map((P, s) => [P, pts(P, s), [0.62, 0.26, 0.12][s]]);
  for (let z = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let sum = 0;
    for (const [P, a, amp] of W) {
      const u = x / S * P, w = y / S * P, t = z / S * P, i = u | 0, j = w | 0, k = t | 0; let m = 9;
      for (let p = -1; p < 2; p++) for (let q = -1; q < 2; q++) for (let r = -1; r < 2; r++) {
        const n = (((k + r + P) % P) * P * P + ((j + q + P) % P) * P + (i + p + P) % P) * 3, dx = i + p + a[n] - u, dy = j + q + a[n + 1] - w, dz = k + r + a[n + 2] - t, d = dx * dx + dy * dy + dz * dz; if (d < m) m = d;
      }
      sum += amp * (1 - Math.sqrt(m));
    }
    v[z * S * S + y * S + x] = sum; if (sum < lo) lo = sum; if (sum > hi) hi = sum;
  }
  for (let i = 0; i < v.length; i++) out[i] = 255 * (v[i] - lo) / (hi - lo);
  return out;
}
