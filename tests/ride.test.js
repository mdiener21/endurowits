import { test } from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/world.js';
import { Bike, BIKES, ASSISTS } from '../src/physics.js';
import { clamp } from '../src/math.js';

const world = new World(); for (const _ of world.generate()) ;
const idle = { steer: 0, body: 0, stand: false, thr: 0, front: 0, rear: 0, clutch: 0 };
const mk = (id, mode, x = 424, z = 40, yaw = Math.PI / 2) => { const b = new Bike(world, BIKES[id]); b.assist = { ...ASSISTS[mode] }; b.place(x, z, yaw); return b; };
const run = (b, t, inp, each) => { for (let i = 0; i < t * 60; i++) { b.step({ ...idle, ...(typeof inp === 'function' ? inp(b, i / 60) : inp) }, 1 / 60); if (each?.(b, i / 60)) break; } };

// A simple rider that follows a route: looks ahead, picks speed from the bend, stands when it is rough
export function ride(b, route, { top = 12, max = 400, log } = {}) {
  let s = 2, t = 0, crashes = 0, off = 0, worst = ''; ride.s = 0; ride.t = 0;
  const a0 = route.at(2); b.place(a0.x, a0.z, a0.yaw);
  while (t < max && s < route.length - 8) {
    s = Math.max(s, route.project(b.x, b.z, s, 24).s);
    const L = clamp(b.speed * 0.75, 3.5, 11), p = route.at(s + L);
    const want = Math.atan2(p.x - b.x, p.z - b.z), e = Math.atan2(Math.sin(want - b.yaw), Math.cos(want - b.yaw));
    let bend = 0; for (let q = 4; q < 26; q += 4) { const d = route.at(s + q + 5).yaw - route.at(s + q).yaw; bend = Math.max(bend, Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) / 5); }
    const slope = (route.at(s + 6).h - route.at(s).h) / 6;
    const vt = clamp(Math.sqrt(3.2 / (bend + 0.012)), 3, top) * (slope < -0.15 ? 0.75 : 1);
    b.step({ ...idle, steer: clamp(e * 2.4, -1, 1), stand: true, body: clamp(slope * 2.2, -0.9, 0.9), thr: clamp((vt - b.v) * 0.3 + slope * 0.9, 0, 1), front: clamp((b.v - vt - 1) * 0.12, 0, 0.35), rear: clamp((b.v - vt - 0.7) * 0.2, 0, 0.6) }, 1 / 60);
    t += 1 / 60;
    if (route.project(b.x, b.z, s, 24).d > 9 || (t - ride.t > 4 && b.v < 1)) { off++; ride.t = t; const a = route.at(s + 3); b.place(a.x, a.z, a.yaw); }
    if (b.state === 'crash') { crashes++; worst += `\n  s=${s | 0} v=${b.v.toFixed(1)} ${b.why}`; const a = route.at(s + 3); b.place(a.x, a.z, a.yaw); if (crashes > 25) break; }
    if (t - (ride.t || 0) < 0) ride.t = 0; if (s > (ride.s || 0) + 0.5 || s < (ride.s || 0) - 30) { ride.s = s; ride.t = t; } else if (t - ride.t > 12) { worst += `\n  stuck s=${s | 0} v=${b.v.toFixed(2)} pitch=${b.pitch.toFixed(2)} e=${e.toFixed(2)} ${b.surf} thr=${b.thr.toFixed(2)} N=${b.Nf | 0},${b.Nr | 0} rpm=${b.rpm | 0} g=${b.gear} slip=${b.slipR.toFixed(1)} off=${route.project(b.x, b.z, s).d.toFixed(1)}`; break; }
    if (log && (t * 60 | 0) % (process.env.EV | 0 || 300) === 0) log(`${t.toFixed(0)}s s=${s | 0} v=${b.v.toFixed(1)} g${b.gear} rpm=${b.rpm | 0} pitch=${b.pitch.toFixed(2)} ${b.surf} st=${b.steer.toFixed(2)} yr=${b.yr.toFixed(2)} e=${e.toFixed(2)} vt=${vt.toFixed(1)} vs=${b.vs.toFixed(1)} N=${b.Nf | 0},${b.Nr | 0} slip=${b.slipR.toFixed(1)},${b.slipF.toFixed(1)} up=${b.upset.toFixed(2)} off=${route.project(b.x, b.z, s).d.toFixed(1)} air=${b.air.toFixed(1)}`);
  }
  return { t, s, crashes, off, worst };
}

for (const id of ['enduro', 'adventure']) {
  test(`${id}: stands still, pulls away, reaches road speed, stops`, () => {
    const b = mk(id, 'full'); run(b, 2, {}); assert.ok(b.speed < 0.1, `creeps ${b.speed}`); assert.ok(Math.abs(b.pitch) < 0.09, `pitch ${b.pitch}`);
    run(b, 3.6, { thr: 0.6 }); assert.ok(b.v > 8 && b.v < 25, `speed ${b.v}`); assert.equal(b.state, 'ride');
    const x = b.x, v = b.v; run(b, 5, { front: 0.5, rear: 0.5 }, (q) => q.v < 0.2);
    const d = b.x - x; assert.ok(d < v * v / 6 && d > v * v / 22, `stop ${d} from ${v}`);
  });
  test(`${id}: dumping the clutch stalls, slipping it does not`, () => {
    const b = mk(id, 'off'); b.shift(1, true); run(b, 0.3, { clutch: 1 }); run(b, 1, { clutch: 0 }); assert.equal(b.running, false);
    const c = mk(id, 'off'); c.shift(1, true); run(c, 0.4, { clutch: 1, thr: 0.25 }); run(c, 3, (_, t) => ({ thr: 0.28, clutch: clamp(0.62 - t * 0.14, 0, 1) }));
    assert.equal(c.running, true); assert.ok(c.v > 1.5, `v ${c.v}`);
  });
  test(`${id}: turns both ways without falling`, () => {
    for (const s of [-1, 1]) { const b = mk(id, 'full', 470, 40); run(b, 6, (q) => ({ steer: s * 0.8, thr: clamp((5 - q.v) * 0.3, 0, 1) })); assert.equal(b.state, 'ride', b.why); assert.ok(Math.abs(b.yaw - Math.PI / 2) > 3); }
  });
}
test('standing keeps the bike calmer than sitting over rollers', () => {
  const go = (stand) => { const b = mk('enduro', 'full', 440, 84); let m = 0; run(b, 9, (q) => ({ stand, thr: clamp((8 - q.v) * 0.3, 0, 1) }), (q) => { m = Math.max(m, q.upset); return q.x > 536; }); return m; };
  const sit = go(false), up = go(true); assert.ok(sit > up * 1.6, `sit ${sit} stand ${up}`);
});
test('uphill: weight forward keeps the front down, weight back lifts it', () => {
  const go = (body) => { const b = mk('enduro', 'off', 560, 40); b.assist.clutch = b.assist.shift = 1; let up = 0; run(b, 8, (q) => ({ stand: true, body, thr: q.v < 8 ? 0.75 : 0.45 }), (q) => { if (q.Nf <= 0 && q.Nr > 0) up += 1; return q.x > 600 || q.state !== 'ride'; }); return up; };
  const f = go(0.9), k = go(-0.9); assert.ok(k > f, `forward ${f} back ${k}`);
});
const log = process.env.LOG ? console.log : undefined;
for (const [id, r, top, lim] of [['adventure', 'adventure', 13, 2], ['enduro', 'motocross', 11, 2], ['enduro', 'enduro', 11, 6], ['adventure', 'enduro', 8, 10], ['enduro', 'hill', 9, 0], ['adventure', 'hill', 9, 0], ['enduro', 'slalom', 5, 0]]) {
  test(`${id} can be ridden along ${r}`, () => {
    const b = mk(id, 'full'), q = ride(b, world.routes[r], { top, max: 700, log }); console.log(`   ${id}/${r}: ${q.t.toFixed(0)}s of ${world.routes[r].length} m, crashes ${q.crashes}, left the trail ${q.off}x${q.worst}`);
    assert.ok(q.s > world.routes[r].length - 10, `stuck at ${q.s | 0}`); assert.ok(q.crashes <= lim && q.off <= 6, `off ${q.off} ${q.worst}`);
  });
}
