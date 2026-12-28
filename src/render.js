import { M, clamp, norm, cross, sub, mul } from './math.js';
import { createGL, Program, texture, target, depthTexture, vao } from './gl.js';
import * as S from './shaders.js';
import { SIZE, N, HALF } from './world.js';
import { detailNoise, cloudVolume } from './textures.js';
import { spruce, boulder } from './meshes.js';

// Pixel budget and effect strength per quality level
export const TIERS = [
  { name: 'Battery', px: 0.40e6, cloud: 5, steps: 12, water: 0, shadow: 768, grass: 0, trees: 230, taps: 0, detail: 30 },
  { name: 'Light', px: 0.62e6, cloud: 4, steps: 16, water: 9, shadow: 1024, grass: 48, trees: 320, taps: 4, detail: 36 },
  { name: 'Balanced', px: 0.95e6, cloud: 4, steps: 22, water: 13, shadow: 1024, grass: 66, trees: 420, taps: 5, detail: 42 },
  { name: 'Rich', px: 1.45e6, cloud: 3, steps: 28, water: 18, shadow: 1536, grass: 84, trees: 560, taps: 7, detail: 46 },
  { name: 'Film', px: 2.4e6, cloud: 3, steps: 40, water: 26, shadow: 2048, grass: 100, trees: 760, taps: 9, detail: 52 },
];
// Sun height and direction in degrees, dust, haze, cloud base, top, cover, exposure
export const LIGHT = {
  morning: { el: 21, az: 118, mie: 7e-6, haze: 0.0008, cloud: [92, 190, 0.60], exp: 0.36, warm: 0.7, wind: 0.5 },
  day: { el: 47, az: 150, mie: 4e-6, haze: 0.0004, cloud: [180, 290, 0.56], exp: 0.27, warm: 0.4, wind: 0.8 },
  golden: { el: 13, az: 236, mie: 8e-6, haze: 0.00062, cloud: [112, 222, 0.62], exp: 0.46, warm: 1, wind: 0.7 },
  sunset: { el: 4.2, az: 262, mie: 10e-6, haze: 0.0008, cloud: [118, 230, 0.60], exp: 0.62, warm: 1, wind: 0.9 },
};

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas; const gl = this.gl = createGL(canvas); if (!gl) throw new Error('webgl2'); this.tier = 2; this.blur = 1;
    const q = S.quadVS, P = (n, v, f) => (this.pr[n] = new Program(gl, n, v, f)); this.pr = {};
    P('sky', q, S.skyFS); P('map', q, S.mapFS); P('far', q, S.farFS); P('terrain', S.terrainVS, S.terrainFS); P('water', S.waterVS, S.waterFS); P('tree', S.treeVS, S.treeFS); P('treeDepth', S.depthTreeVS, S.depthFS); P('grass', S.grassVS, S.grassFS);
    P('stone', S.stoneVS, S.stoneFS); P('part', S.partVS, S.partFS); P('partDepth', S.depthPartVS, S.depthFS); P('puff', S.puffVS, S.puffFS); P('skyDraw', q, S.skyDrawFS); P('cloud', q, S.cloudFS); P('soften', q, S.softenFS); P('compose', q, S.composeFS); P('down', q, S.downFS); P('up', q, S.upFS); P('grade', q, S.gradeFS); P('fxaa', q, S.fxaaFS);
    this.empty = gl.createVertexArray(); this.props = []; this.shadow = null; this.time = 0; this.prev = null;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; this.onlost?.(); });
  }
  part(mesh) { const a = mesh.attrs(), v = vao(this.gl, [{ loc: 0, size: 3, data: a.p }, { loc: 1, size: 3, data: a.n }, { loc: 2, size: 3, data: a.c }, { loc: 3, size: 3, data: a.m }], a.i); return v; }

  setWorld(w) {
    const gl = this.gl; this.world = w;
    this.height = texture(gl, { w: N, h: N, internal: gl.R32F, format: gl.RED, type: gl.FLOAT, filter: gl.NEAREST, data: w.h });
    this.splat = texture(gl, { w: N, h: N, data: w.splat, wrap: gl.MIRRORED_REPEAT, mip: true, aniso: 4 });
    this.noise = texture(gl, { w: 512, h: 512, data: detailNoise(512), wrap: gl.REPEAT, mip: true, aniso: 4 });
    this.vol = texture(gl, { w: 64, h: 64, d: 64, internal: gl.R8, format: gl.RED, data: cloudVolume(64), wrap: gl.REPEAT });
    this.mapT = target(gl, N, N, { hdr: false, wrap: gl.MIRRORED_REPEAT }); this.farT = target(gl, 512, 512, { wrap: gl.MIRRORED_REPEAT, mip: true }); this.skyT = target(gl, 256, 128, { wrap: gl.REPEAT, wrapT: gl.CLAMP_TO_EDGE, mip: true });
    // terrain patch: 16 x 16 cells
    const g = [], ix = []; for (let j = 0; j <= 16; j++) for (let i = 0; i <= 16; i++) g.push(i / 16, j / 16);
    for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) { const k = j * 17 + i; (i + j) & 1 ? ix.push(k, k + 17, k + 1, k + 1, k + 17, k + 18) : ix.push(k, k + 17, k + 18, k, k + 18, k + 1); }
    this.inst = gl.createBuffer(); this.patch = vao(gl, [{ loc: 0, size: 2, data: new Float32Array(g) }, { loc: 4, size: 4, buffer: this.inst, div: 1 }], new Uint32Array(ix)); this.nodes = new Float32Array(4 * 900);
    // water: rings that widen with distance
    const wp = [], wi = [], rings = [0]; let r = 1.2; while (r < 2600) { rings.push(r); r += Math.max(0.55, r * 0.034); } const A = 120;
    rings.forEach((R) => { for (let i = 0; i < A; i++) { const a = i / A * 6.28318; wp.push(Math.cos(a) * R, Math.sin(a) * R); } }); for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < A; i++) { const a = k * A + i, b = k * A + (i + 1) % A; wi.push(a, b, a + A, b, b + A, a + A); }
    this.lake = vao(gl, [{ loc: 0, size: 2, data: new Float32Array(wp) }], new Uint32Array(wi));
    const inst = (m, nor) => { const buf = gl.createBuffer(); return { buf, n: 0, ...vao(gl, [{ loc: 0, size: 3, data: m.p }, ...(nor ? [{ loc: 1, size: 3, data: m.n }] : []), { loc: 4, size: 4, buffer: buf, stride: 20, div: 1 }, { loc: 5, size: 1, buffer: buf, stride: 20, offset: 16, div: 1 }], m.i) }; };
    this.treeN = inst(spruce(15, 13), true); this.treeF = inst(spruce(4, 5), true); this.stones = inst(boulder(), true); this.treeS = inst(spruce(5, 6), false);
    this.scratch = new Float32Array(5 * 16000);
    this.puffBuf = gl.createBuffer(); this.puff = vao(gl, [{ loc: 4, size: 4, buffer: this.puffBuf, stride: 32, div: 1 }, { loc: 5, size: 4, buffer: this.puffBuf, stride: 32, offset: 16, div: 1 }]);
  }

  setLight(name) {
    if (this.lightName === name) return; this.lightName = name; const L = this.light = LIGHT[name], gl = this.gl, e = L.el * Math.PI / 180, a = L.az * Math.PI / 180;
    this.sun = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
    // colour of direct sunlight after its path through the air
    const R = 6371e3, path = (H) => { let od = 0; const s = 6000; for (let i = 0; i < 90; i++) { const t = (i + 0.5) * s, h = Math.sqrt(R * R + t * t + 2 * R * t * Math.sin(e)) - R; od += Math.exp(-h / H) * s; } return od; }, r = path(8000), m = path(1200);
    this.sunCol = [5.8e-6, 13.5e-6, 33.1e-6].map((b, i) => 20 * Math.exp(-b * r - L.mie * m - [0.65e-6, 1.88e-6, 0.085e-6][i] * 15000 / Math.max(0.12, Math.sin(e))));
    this.full(this.skyT, 'sky', { uSun: this.sun, uMie: L.mie }); gl.bindTexture(gl.TEXTURE_2D, this.skyT.tex.t); gl.generateMipmap(gl.TEXTURE_2D);
    this.full(this.mapT, 'map', { uHeight: this.height, uSun: this.sun });
    this.common = { uSky: this.skyT.tex, uSun: this.sun, uSunCol: this.sunCol, uHaze: L.haze, uNoise: this.noise, uHeight: this.height, uMap: this.mapT.tex, uSplat: this.splat, uFar: this.farT.tex };
    this.makeShadow(); this.full(this.farT, 'far', { ...this.common, uCam: [0, 900, 0], uTime: 0, uShadow: this.shadow.depth, uShadowVP: M.id() }); gl.bindTexture(gl.TEXTURE_2D, this.farT.tex.t); gl.generateMipmap(gl.TEXTURE_2D);
  }
  makeShadow() { const s = TIERS[this.tier].shadow, gl = this.gl; if (this.shadow?.w === s) return; this.shadow?.free(); this.shadow = target(gl, s, s, { color: false, depth: depthTexture(gl, s, s, true) }); gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadow.f); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); }
  full(t, prog, ...u) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.f : null); gl.viewport(0, 0, t ? t.w : this.canvas.width, t ? t.h : this.canvas.height); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); this.pr[prog].use(...u); gl.bindVertexArray(this.empty); gl.drawArrays(gl.TRIANGLES, 0, 3); }

  resize(force) {
    const c = this.canvas, cw = c.clientWidth || innerWidth, ch = c.clientHeight || innerHeight, T = TIERS[this.tier], dpr = Math.min(devicePixelRatio || 1, 2.5), s = Math.min(dpr, Math.sqrt(T.px / (cw * ch))), w = Math.max(64, Math.round(cw * s)), h = Math.max(64, Math.round(ch * s));
    if (!force && w === c.width && h === c.height && this.rt) return; c.width = w; c.height = h; const gl = this.gl;
    for (const t of [this.rt, this.comp, this.ldr, this.cl, this.cs, ...(this.bl || []), ...(this.bu || [])]) t?.free();
    this.rt = target(gl, w, h, { depth: depthTexture(gl, w, h) }); this.comp = target(gl, w, h); this.ldr = target(gl, w, h, { hdr: false }); this.cl = target(gl, Math.ceil(w / T.cloud), Math.ceil(h / T.cloud)); this.cs = target(gl, this.cl.w, this.cl.h);
    this.bl = [2, 4, 8, 16, 32].map((k) => target(gl, Math.max(2, w / k | 0), Math.max(2, h / k | 0))); this.prev = null;
  }
  setTier(t) { this.tier = clamp(t, 0, TIERS.length - 1); if (this.world) { this.makeShadow(); this.resize(true); } }

  frustum(vp) { const m = vp, r = []; for (let i = 0; i < 3; i++) for (const s of [1, -1]) { const p = [m[3] + s * m[i], m[7] + s * m[4 + i], m[11] + s * m[8 + i], m[15] + s * m[12 + i]], l = Math.hypot(p[0], p[1], p[2]); r.push(p.map((v) => v / l)); } return r; }
  sees(f, x0, y0, z0, x1, y1, z1) { for (const p of f) if (p[0] * (p[0] > 0 ? x1 : x0) + p[1] * (p[1] > 0 ? y1 : y0) + p[2] * (p[2] > 0 ? z1 : z0) + p[3] < 0) return false; return true; }

  pickNodes(cam, f) {   // quadtree: small patches near the camera, large ones far away
    let n = 0; const D = this.nodes, near = TIERS[this.tier].detail, lo = this.world.min, hi = this.world.max;
    const walk = (x, z, s, l) => {
      if (!this.sees(f, x, lo, z, x + s, hi, z + s)) return; const dx = Math.max(x - cam[0], 0, cam[0] - x - s), dz = Math.max(z - cam[2], 0, cam[2] - z - s), d = Math.hypot(dx, dz), dy = Math.max(0, cam[1] - hi);
      if (l > 0 && Math.hypot(d, dy) < near * 2 ** (l - 1)) { const h = s / 2; walk(x, z, h, l - 1); walk(x + h, z, h, l - 1); walk(x, z + h, h, l - 1); walk(x + h, z + h, h, l - 1); return; }
      if (n < 900) { D.set([x, z, s, near * 2 ** l], n * 4); n++; }
    };
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) walk(i * SIZE - HALF, j * SIZE - HALF, SIZE, 7);
    return n;
  }
  collect(list, cam, f, near, far, pad) { let n = 0; const s = this.scratch; for (const b of list) { const d = Math.max(0, Math.hypot(b.x - cam[0], b.z - cam[2]) - 46); if (d > far || d < near - 92 || !this.sees(f, b.x - 36, -5, b.z - 36, b.x + 36, 230 + pad, b.z + 36)) continue; if (near > 0 || far < 200) { for (let i = 0; i < b.data.length; i += 5) { const q = Math.hypot(b.data[i] - cam[0], b.data[i + 2] - cam[2]); if (q >= near && q < far && n < s.length - 5) { s[n] = b.data[i]; s[n + 1] = b.data[i + 1]; s[n + 2] = b.data[i + 2]; s[n + 3] = b.data[i + 3]; s[n + 4] = b.data[i + 4]; n += 5; } } } else if (n + b.data.length < s.length) { s.set(b.data, n); n += b.data.length; } } return n; }
  fill(o, n) { const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, o.buf); gl.bufferData(gl.ARRAY_BUFFER, this.scratch.subarray(0, n), gl.DYNAMIC_DRAW); o.count = n / 5; }
  drawI(o, count) { const gl = this.gl; if (!count) return; gl.bindVertexArray(o.v); gl.drawElementsInstanced(gl.TRIANGLES, o.n, o.type, 0, count); }

  // view: { eye, at, up, fov }, parts from the rig, puffs as a Float32Array of 8 values each
  draw(view, parts, puffs, nPuff, focus, dt) {
    if (this.lost) return; this.resize(); const gl = this.gl, T = TIERS[this.tier], P = this.pr, W = this.canvas.width, H = this.canvas.height; this.time += dt;
    const proj = M.perspective(view.fov, W / H, 0.15, 6000), vp = M.mul(proj, M.look(view.eye, view.at, view.up)), inv = M.inv(vp), f = this.frustum(vp), cam = view.eye;
    // shadow map around the rider
    const R = 34, up = Math.abs(this.sun[1]) > 0.95 ? [0, 0, 1] : [0, 1, 0]; let c = focus; const tex = 2 * R / T.shadow, z = this.sun, x = norm(cross(up, z)), y = cross(z, x), q = [c[0] * x[0] + c[1] * x[1] + c[2] * x[2], c[0] * y[0] + c[1] * y[1] + c[2] * y[2]].map((v) => Math.round(v / tex) * tex - v); c = [0, 1, 2].map((i) => c[i] + x[i] * q[0] + y[i] * q[1]);
    const svp = M.mul(M.ortho(R, 1, 180), M.look([0, 1, 2].map((i) => c[i] + z[i] * 90), c, up)), sf = this.frustum(svp), props = this.props;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadow.f); gl.viewport(0, 0, T.shadow, T.shadow); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LEQUAL); gl.disable(gl.BLEND); gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3); gl.disable(gl.CULL_FACE);
    P.partDepth.use({ uVP: svp }); for (const p of parts) { P.partDepth.set('uM', p.m); gl.bindVertexArray(p.part.v); gl.drawElements(gl.TRIANGLES, p.part.n, gl.UNSIGNED_INT, 0); } P.partDepth.set('uM', M.id()); for (const p of props) { gl.bindVertexArray(p.v); gl.drawElements(gl.TRIANGLES, p.n, gl.UNSIGNED_INT, 0); }
    this.fill(this.treeS, this.collect(this.world.trees, focus, sf, 0, 90, 0)); P.treeDepth.use({ uVP: svp }); this.drawI(this.treeS, this.treeS.count); gl.disable(gl.POLYGON_OFFSET_FILL);

    const U = { ...this.common, uVP: vp, uInv: inv, uCam: cam, uTime: this.time, uShadow: this.shadow.depth, uShadowVP: svp, uWind: this.light.wind, uSteps: T.water };
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.rt.f); gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
    // bike and props first, so they hide what is behind them
    P.part.use(U, { uMask: 1 }); for (const p of parts) { if (p.hide) continue; P.part.set('uM', p.m); P.part.set('uMud', p.mud); gl.bindVertexArray(p.part.v); gl.drawElements(gl.TRIANGLES, p.part.n, gl.UNSIGNED_INT, 0); }
    P.part.set('uM', M.id()); P.part.set('uMud', 0); P.part.set('uMask', 0); for (const p of props) { gl.bindVertexArray(p.v); gl.drawElements(gl.TRIANGLES, p.n, gl.UNSIGNED_INT, 0); }
    gl.enable(gl.CULL_FACE); const n = this.pickNodes(cam, f); gl.bindBuffer(gl.ARRAY_BUFFER, this.inst); gl.bufferData(gl.ARRAY_BUFFER, this.nodes.subarray(0, n * 4), gl.DYNAMIC_DRAW); P.terrain.use(U); this.drawI(this.patch, n);
    const st = this.scratch; this.fill(this.stones, this.collect(this.world.rocks, cam, f, 0, 260, 0)); P.stone.use(U); this.drawI(this.stones, this.stones.count);
    gl.disable(gl.CULL_FACE); P.tree.use(U); this.fill(this.treeN, this.collect(this.world.trees, cam, f, 0, 75, 0)); this.drawI(this.treeN, this.treeN.count); this.fill(this.treeF, this.collect(this.world.trees, cam, f, 75, T.trees, 0)); this.drawI(this.treeF, this.treeF.count);
    if (T.grass && cam[1] < 170) { P.grass.use(U, { uGrid: T.grass }); gl.bindVertexArray(this.empty); gl.drawArraysInstanced(gl.TRIANGLES, 0, 15, T.grass * T.grass); }
    gl.depthMask(false); P.skyDraw.use(U); gl.bindVertexArray(this.empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.depthMask(true); P.water.use(U); gl.bindVertexArray(this.lake.v); gl.drawElements(gl.TRIANGLES, this.lake.n, gl.UNSIGNED_INT, 0);
    gl.depthMask(false); if (nPuff) { const F = norm(sub(view.at, cam)), r = norm(cross(F, [0, 1, 0])); gl.bindBuffer(gl.ARRAY_BUFFER, this.puffBuf); gl.bufferData(gl.ARRAY_BUFFER, puffs.subarray(0, nPuff * 8), gl.DYNAMIC_DRAW); P.puff.use(U, { uR: r, uU: cross(r, F) }); gl.bindVertexArray(this.puff.v); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, nPuff); }
    gl.disable(gl.BLEND); gl.depthMask(true);

    const depth = this.rt.depth; this.full(this.cl, 'cloud', U, { uSteps: T.steps, uDepth: depth, uVol: this.vol, uCloud: this.light.cloud });
    this.full(this.cs, 'soften', { uSrc: this.cl.tex, uDepth: depth });
    this.full(this.comp, 'compose', { uSrc: this.rt.tex, uCloudTex: this.cs.tex, uDepth: depth, uLow: [this.cl.w, this.cl.h] });
    let src = this.comp.tex; this.bl.forEach((b, i) => { this.full(b, 'down', { uSrc: src, uFirst: i ? 0 : 1.1 / this.light.exp }); src = b.tex; });
    for (let i = this.bl.length - 1; i > 0; i--) { const b = this.bl[i - 1]; gl.bindFramebuffer(gl.FRAMEBUFFER, b.f); gl.viewport(0, 0, b.w, b.h); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); P.up.use({ uSrc: this.bl[i].tex }); gl.bindVertexArray(this.empty); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.BLEND); }
    const blur = this.prev && T.taps ? this.blur * clamp(0.0125 / Math.max(dt, 0.004), 0, 1.3) : 0;
    this.full(this.ldr, 'grade', { uSrc: this.comp.tex, uDepth: depth, uBloom: this.bl[0].tex, uInv: inv, uPrev: this.prev || vp, uBlur: blur, uTaps: T.taps || 1, uExposure: this.light.exp, uTime: this.time, uAspect: W / H, uWarm: this.light.warm });
    this.full(null, 'fxaa', { uSrc: this.ldr.tex }); this.prev = vp;
  }
}
