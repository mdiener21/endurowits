import { World, SURFACE } from './world.js';
import { Bike, BIKES, ASSISTS } from './physics.js';
import { Renderer, TIERS } from './render.js';
import { Rig } from './rig.js';
import { Mesh, cone, log, signpost, gate } from './meshes.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { LEVELS, Lesson } from './lessons.js';
import { clamp, damp, lerp, add, norm, sub } from './math.js';

const $ = (s) => document.querySelector(s), esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const KEY = 'endurowits.v1', store = { stamps: {}, best: {}, tier: 'auto', blur: true, sound: true, assist: 'level', cam: 0 };
try { Object.assign(store, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* private mode: play without saving */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* same */ } };

const world = new World(), sound = new Sound(), input = new Input($('#hud'));
let R, rig, bike, mode = 'load', lesson = null, level = null, free = null, last = 0, clock = 0, safe = [], respawnT = 0, orbit = 0;
const cam = { eye: [0, 40, 0], at: [0, 0, 0], yaw: 0, fov: 1, roll: 0, fresh: true, shake: 0 };
const PUFFS = 170, puff = Array.from({ length: PUFFS }, () => ({ t: 0 })), puffData = new Float32Array(PUFFS * 8); let puffI = 0;

// ---------- menus ----------
const show = (id) => { for (const e of ['load', 'menu', 'sheet', 'hud']) $('#' + e).hidden = e !== id && !(e === 'hud' && id === 'sheet' && (mode === 'pause' || mode === 'result' || (mode === 'help' && helpFrom !== 'menu'))); };
function drawMenu() {
  const next = LEVELS.find((l) => !store.stamps[l.id]); let g = '', h = '';
  LEVELS.forEach((l, i) => { if (l.group !== g) { g = l.group; h += `<h2>${g}</h2>`; } const s = store.stamps[l.id] || []; h += `<button class="sign${l === next ? ' next' : ''}" data-l="${l.id}"><span>${i + 1}</span><span>${l.name}<small>${l.pick ? 'Either bike' : BIKES[l.bike].kind === 'Adventure' ? 'Adventure bike' : 'Enduro bike'}</small></span><span class="dots" aria-label="${s.filter(Boolean).length} of 3 stamps">${[0, 1, 2].map((k) => `<i class="${s[k] ? 'on' : ''}"></i>`).join('')}</span></button>`; });
  $('#signs').innerHTML = `<div>${h}</div>`;
}
function toMenu() { mode = 'menu'; lesson = level = free = null; input.active = false; input.clear(); drawMenu(); show('menu'); R.props = [R.logs]; bike.spec = BIKES.adventure; bike.place(232, -62, -1.95); R.setLight('golden'); cam.fresh = true; }
const opts = (name, list, cur) => `<fieldset><legend>${name}</legend><div class="opts">${list.map(([v, t]) => `<button data-o="${name}" data-v="${v}" aria-pressed="${String(v) === String(cur)}">${t}</button>`).join('')}</div></fieldset>`;
const sheet = (h) => { const s = $('#sheet'); s.innerHTML = h; s.scrollTop = 0; show('sheet'); };

function openLevel(l) {
  level = l; mode = 'brief'; const pick = l.bikeNow ||= l.bike;
  sheet(`<h2 id="sheetName">${l.name}</h2><p>${l.goal}</p><ul>${l.learn.map((t) => `<li>${t}</li>`).join('')}</ul>${l.pick ? opts('Bike', [['enduro', 'Enduro, 108 kg'], ['adventure', 'Adventure, 228 kg']], pick) : ''}${l === LEVELS[0] ? '<p class="fine">A game trains your head, not your body. Before riding for real, take lessons with a certified instructor and wear full gear.</p>' : ''}<div class="row"><button data-a="menu">Back</button><button class="go" data-a="start">Start riding</button></div>`);
}
const PLACES = { yard: ['Training yard', 'yard', 6], lake: ['Lake road', 'adventure', 110], cross: ['Motocross track', 'motocross', 2], pass: ['Mountain pass', 'enduro', 560] };
const roam = { bike: 'enduro', place: 'lake', light: 'sunset', assist: 'full' };
function openFree() { mode = 'free'; sheet(`<h2 id="sheetName">Free ride</h2>${opts('Bike', [['enduro', 'Enduro, 108 kg'], ['adventure', 'Adventure, 228 kg']], roam.bike)}${opts('Start', Object.entries(PLACES).map(([k, v]) => [k, v[0]]), roam.place)}${opts('Light', [['morning', 'Morning'], ['day', 'Midday'], ['golden', 'Golden hour'], ['sunset', 'Sunset']], roam.light)}${opts('Assists', [['full', 'Full'], ['some', 'Shift yourself'], ['off', 'Off']], roam.assist)}<div class="row"><button data-a="menu">Back</button><button class="go" data-a="roam">Start riding</button></div>`); }
const KEYS = [['W or ↑', 'Throttle'], ['F', 'Gentle throttle, about a third'], ['A D or ← →', 'Steer left, right'], ['S or ↓', 'Both brakes'], ['L', 'Front brake only'], ['J', 'Rear brake only'], ['I', 'Weight forward'], ['K', 'Weight back'], ['Space', 'Stand up, sit down'], ['C or Shift', 'Clutch: hold to pull, let go and it eases out'], ['E', 'Gear up'], ['Q', 'Gear down'], ['R', 'Back to the trail'], ['V', 'Change camera'], ['T', 'Restart the level'], ['P or Esc', 'Pause, keep riding'], ['M', 'Sound on, off'], ['H', 'This list'], ['Enter', 'Press the yellow button']];
let helpFrom = null;
function help() {   // opens over the menu or a ride and returns to where it came from
  if (mode === 'help') return closeHelp(); if (!['menu', 'ride', 'pause'].includes(mode)) return; helpFrom = mode; if (mode === 'ride') input.clear(); mode = 'help';
  sheet(`<h2 id="sheetName">Keyboard</h2><dl class="keys">${KEYS.map(([k, t]) => `<div><dt>${k}</dt><dd>${t}</dd></div>`).join('')}</dl><p class="fine">With the mouse you can click every button, and drag the stick, gas and clutch on screen.</p><div class="row"><button class="go" data-a="helpdone">${helpFrom === 'menu' ? 'Back' : 'Keep riding'}</button></div>`);
}
function closeHelp() { if (helpFrom === 'menu') { mode = 'menu'; show('menu'); } else { mode = 'ride'; show('hud'); } }
function pause() {
  if (mode !== 'ride') return; mode = 'pause'; input.clear();
  sheet(`<h2 id="sheetName">Paused</h2>${opts('Assists', [['level', 'As planned'], ['full', 'Full'], ['some', 'Shift yourself'], ['off', 'Off']], store.assist)}${opts('Graphics', [['auto', 'Automatic'], ...TIERS.map((t, i) => [i, t.name])], store.tier)}${opts('Motion blur', [[true, 'On'], [false, 'Off']], store.blur)}${opts('Sound', [[true, 'On'], [false, 'Off']], store.sound)}<div class="row"><button data-a="menu">Leave</button><button id="keys" class="kb">Keyboard</button><button data-a="again">Restart</button><button class="go" data-a="resume">Keep riding</button></div>`);
}
function result(r) {
  mode = 'result'; input.clear(); sound.chime(true); const had = store.stamps[level.id] || [], n = LEVELS.indexOf(level) + 1; store.stamps[level.id] = r.stamps.map((v, i) => v || !!had[i]); const b = store.best[level.id]; if (!b || r.time < b) store.best[level.id] = Math.round(r.time * 10) / 10; save();
  const t = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  setTimeout(() => { if (mode !== 'result') return; sheet(`<h2 id="sheetName">${level.name}: done</h2><p>Technique ${Math.round(r.tech * 100)}%, time ${t(r.time)}${r.crashes ? `, ${r.crashes} ${r.crashes === 1 ? 'crash' : 'crashes'}` : ''}. Best time ${t(store.best[level.id])}.</p><div class="stamps">${['Finished', 'No falls or stalls', 'Technique 70%'].map((s, i) => `<div class="${r.stamps[i] ? 'on' : ''}" style="--a:${[-9, 6, -4][i]}deg;--d:${i * 0.16}s">${s}</div>`).join('')}</div><p>${esc(r.tip)}</p><div class="row"><button data-a="menu">Signs</button><button data-a="again">Ride again</button>${n < LEVELS.length ? '<button class="go" data-a="next">Next level</button>' : '<button class="go" data-a="free">Free ride</button>'}</div>`); }, 1100);
}
const applyAssist = () => { const base = lesson ? level.assist : ASSISTS[roam.assist]; bike.assist = { ...(store.assist === 'level' || (lesson && level.id === 'roll') ? base : ASSISTS[store.assist]) }; };

addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return; sound.unlock(); const { l, a, o, v } = b.dataset;
  if (l) return openLevel(LEVELS.find((q) => q.id === l)); if (b.id === 'free') return openFree(); if (b.id === 'keys') return help(); if (a === 'helpdone') return closeHelp(); if (b.id === 'pause') return pause(); if (b.id === 'reset') return ui.respawn(false, true); if (b.id === 'cam') { store.cam = (store.cam + 1) % 3; cam.fresh = true; ui.note(['Chase camera', 'Helmet camera', 'Side camera'][store.cam]); return save(); }
  if (a === 'menu') toMenu(); if (a === 'start') startLevel(); if (a === 'roam') startFree(); if (a === 'resume') { mode = 'ride'; show('hud'); } if (a === 'again') level ? startLevel() : startFree(); if (a === 'next') openLevel(LEVELS[LEVELS.indexOf(level) + 1]); if (a === 'free') openFree();
  if (o) {
    for (const s of b.parentNode.children) s.setAttribute('aria-pressed', s === b); const val = v === 'true' ? true : v === 'false' ? false : v;
    if (mode === 'brief') level.bikeNow = v; else if (mode === 'free') { roam[{ Bike: 'bike', Start: 'place', Light: 'light', Assists: 'assist' }[o]] = v; store.assist = 'level'; }
    else { store[{ Assists: 'assist', Graphics: 'tier', 'Motion blur': 'blur', Sound: 'sound' }[o]] = val; save(); sound.on = store.sound; R.blur = store.blur ? 1 : 0; if (o === 'Graphics') { auto.on = v === 'auto'; if (!auto.on) R.setTier(+v); } applyAssist(); }
  }
});

// ---------- riding ----------
const ui = {
  coach(t, cue, kind) { const c = $('#coach'); c.className = t ? kind || '' : 'off'; c.firstChild.textContent = t || ''; document.querySelectorAll('.cue').forEach((e) => e.classList.remove('cue')); if (cue) $('#' + cue)?.classList.add('cue'); },
  note(t) { const n = $('#note'); n.textContent = t; n.classList.add('on'); clearTimeout(this.nt); this.nt = setTimeout(() => n.classList.remove('on'), 1700); },
  good() { sound.chime(true); buzz(20); },
  finish: result,
  respawn(start, byHand) {
    let p; if (lesson) { const r = lesson.route, s = clamp(start ? level.from || 2 : lesson.s - (byHand ? 1 : 4), level.from || 2, r.length - 12); p = r.at(s); lesson.s = s; if (byHand) lesson.resets++; lesson.zone = null; lesson.lost = false; if (level.steps && !start) lesson.prompt(level.steps[lesson.i]); } else p = safe[0] || { x: bike.x, z: bike.z, yaw: bike.yaw };
    const g = bike.gear, st = bike.standing; bike.place(p.x, p.z, p.yaw); bike.standing = st; if (lesson && level.steps && !level.assist.shift && lesson.i > 2 && g) bike.gear = 0; cam.fresh = true; respawnT = 0; safe = [p];
  },
};
const buzz = (n) => { try { navigator.vibrate?.(n); } catch { /* not supported */ } };

function props(route) {   // cones, signs and gates for the chosen level
  const m = new Mesh(), y = (x, z) => world.raw(x, z);
  if (level?.id === 'roll') for (const s of [-1, 1]) cone(m, 474 + 6, 7, 40 + s * 2); if (level?.id === 'stop') for (const x of [452, 462, 472]) for (const s of [-1, 1]) cone(m, x, 7, 40 + s * 2.4);
  if (level?.id === 'slow') for (let s = 10; s < route.length - 4; s += 9) { const a = route.at(s); for (const k of [-1, 1]) cone(m, a.x + Math.cos(a.yaw) * 1.7 * k, 7, a.z - Math.sin(a.yaw) * 1.7 * k); }
  if (route && ['adventure', 'enduro'].includes(level?.route) && !level.steps) for (let s = (level.from || 20) + 40; s < route.length - 30; s += 95) { const a = route.at(s), b = route.at(s + 14), t = Math.sin(b.yaw - a.yaw), w = level.route === 'enduro' ? 3 : 4.8, k = t > 0 ? -1 : 1, x = a.x + Math.cos(a.yaw) * w * k, z = a.z - Math.sin(a.yaw) * w * k; signpost(m, x, y(x, z), z, a.yaw, t > 0 ? 1 : -1, s % 2); }
  if (route && !level.steps) { const a = route.at((level.to || route.length - (route.closed ? 3 : 6))), w = level.route === 'motocross' ? 5.4 : level.route === 'slalom' ? 2.2 : 4, c = Math.cos(a.yaw), n = -Math.sin(a.yaw); gate(m, a, w, y(a.x - c * w, a.z - n * w), y(a.x + c * w, a.z + n * w), true); }
  return m.p.length ? [R.logs, R.part(m)] : [R.logs];
}
function begin(spec, light, p) { document.activeElement?.blur(); bike.spec = BIKES[spec]; bike.place(p.x, p.z, p.yaw); bike.mud = 0; R.setLight(light); applyAssist(); safe = [p]; cam.fresh = true; respawnT = 0; input.clear(); input.stand = false; input.active = true; mode = 'ride'; show('hud'); setPads(); }
function startLevel() { free = null; const r = world.routes[level.route]; R.props = props(r); lesson = new Lesson(level, r, bike, ui); const p = r.at(level.from || 2); if (level.id === 'descend') p.yaw = Math.PI / 2; begin(level.pick ? level.bikeNow : level.bike, level.light, p); lesson.begin(); }
function startFree() { level = lesson = null; free = true; R.props = [R.logs]; const [, r, s] = PLACES[roam.place]; store.assist = 'level'; begin(roam.bike, roam.light, world.routes[r].at(s)); ui.coach(''); ui.note(PLACES[roam.place][0]); }
function setPads() { const a = bike.assist, want = { clutch: !a.clutch, up: !a.shift, down: !a.shift }; for (const k in want) $('#' + k).classList.toggle('gone', !want[k]); $('#track').hidden = !lesson; }

function emitPuff(x, y, z, vx, vy, vz, size, life, col, alpha) { Object.assign(puff[puffI = (puffI + 1) % PUFFS], { x, y, z, vx, vy, vz, s: size, t: life, l: life, c: col, a: alpha }); }
const DUST = { gravel: [0.40, 0.35, 0.28], dirt: [0.27, 0.18, 0.11], grass: [0.17, 0.15, 0.06], snow: [0.85, 0.9, 0.96], water: [0.62, 0.72, 0.76], rock: [0.42, 0.40, 0.37], asphalt: [0.3, 0.3, 0.3] };
function dust(b, dt) {
  const sy = Math.sin(b.yaw), cy = Math.cos(b.yaw), rx = b.x - sy * 0.75, rz = b.z - cy * 0.75, gy = world.raw(rx, rz), col = DUST[b.surf], spin = clamp((Math.abs(b.slipR) - 0.8) / 6, 0, 1), roll = clamp((b.speed - 3) / 14, 0, 1), wet = b.depth > 0;
  let n = b.Nr > 0 || wet ? (spin * 46 + roll * (wet ? 60 : b.surf === 'asphalt' ? 0 : b.surf === 'grass' ? 5 : 20)) * dt : 0; if (b.surf === 'asphalt') n = spin * 10 * dt;
  while (n > Math.random()) { n--; const j = () => Math.random() - 0.5, k = spin * 3.2; wet ? emitPuff(b.x + sy * (Math.random() * 1.4 - 0.6) + j() * 0.4, 0.02, b.z + cy * (Math.random() * 1.4 - 0.6) + j() * 0.4, j() * 3 + b.vx * 0.4, 1.2 + Math.random() * b.speed * 0.32, j() * 3 + b.vz * 0.4, 0.09 + Math.random() * 0.2, 0.7, col, 0.65) : emitPuff(rx + j() * 0.2, gy + 0.08, rz + j() * 0.2, b.vx * 0.2 - sy * k + j() * 0.8, 0.5 + Math.random() * (0.6 + 2.4 * spin), b.vz * 0.2 - cy * k + j() * 0.8, 0.16 + Math.random() * 0.22 + spin * 0.1, 0.8 + Math.random() * 0.9, col, 0.22 + 0.3 * spin); }
  let c = 0; for (const p of puff) { if (p.t <= 0) continue; p.t -= dt; p.vy -= (p.c === DUST.water ? 9 : 0.9) * dt; const f = Math.exp(-(p.c === DUST.water ? 0.4 : 1.7) * dt); p.vx *= f; p.vz *= f; p.vy *= f; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; const q = 1 - p.t / p.l; puffData.set([p.x, p.y, p.z, p.s * (1 + q * (p.c === DUST.water ? 0.8 : 4.2)), ...p.c, Math.max(0, p.a * (1 - q) * Math.min(1, q * 9))], c * 8); c++; } return c;
}

function updateCamera(b, dt, ratio) {
  const tall = ratio < 1; let want;
  if (mode === 'menu' || mode === 'brief' || mode === 'free' || mode === 'help') { orbit += dt * 0.05; const a = -2.0 + Math.sin(orbit) * 0.35, d = tall ? 7.4 : 5.2, c = Math.cos(a), s = Math.sin(a); const sh = tall ? 0 : -1.0; cam.eye = [b.x + s * d, 0, b.z + c * d]; cam.eye[1] = Math.max(world.raw(cam.eye[0], cam.eye[2]) + 0.5, b.y + 0.35); cam.at = [b.x + c * sh, b.y + (tall ? 0.0 : 0.6), b.z - s * sh]; cam.fov = tall ? 1.1 : 0.85; cam.fresh = true; return; }
  const sp = b.speed, mv = sp > 2 ? Math.atan2(b.vx, b.vz) : b.yaw, dy = Math.atan2(Math.sin(mv - b.yaw), Math.cos(mv - b.yaw)), ty = b.yaw + clamp(dy, -0.7, 0.7) * 0.6, k = b.state === 'crash' ? 1.5 : 1;
  if (cam.fresh) cam.yaw = ty; cam.yaw += Math.atan2(Math.sin(ty - cam.yaw), Math.cos(ty - cam.yaw)) * (1 - Math.exp(-(3.2 + sp * 0.12) * dt)); const s = Math.sin(cam.yaw), c = Math.cos(cam.yaw), base = tall ? 1.28 : 0.98; let fov = base + clamp(sp / 28, 0, 1) * 0.24, up = [0, 1, 0]; const rough = b.state === 'ride' && b.Nf + b.Nr > 0 ? clamp(sp / 24, 0, 1) * 0.02 : 0;
  if (store.cam === 1 && b.state === 'ride') { const e = rig.eye || [b.x, b.y + 0.8, b.z], h = b.yaw + b.yr * 0.22, q = Math.sin(h), w = Math.cos(h); cam.smooth = cam.fresh || !cam.smooth ? e[1] - b.y : damp(cam.smooth, e[1] - b.y, 14, dt); cam.eye = [e[0] + q * 0.1, b.y + cam.smooth, e[2] + w * 0.1]; cam.at = add(cam.eye, [q, b.pitch * 0.5 - (tall ? 0.52 : 0.36), w]); up = norm([-w * -b.roll * 0.45, 1, q * -b.roll * 0.45]); up = norm([Math.cos(h) * b.roll * 0.45, 1, -Math.sin(h) * b.roll * 0.45]); cam.fov = fov + 0.14; cam.up = up; cam.fresh = false; return; }
  if (store.cam === 2) { const d = tall ? 6.4 : 4.6; want = { e: [b.x - Math.cos(b.yaw) * d + Math.sin(b.yaw) * 0.7, b.y + 0.7, b.z + Math.sin(b.yaw) * d + Math.cos(b.yaw) * 0.7], a: [b.x + Math.sin(b.yaw) * 0.7, b.y + (tall ? -0.4 : 0.12), b.z + Math.cos(b.yaw) * 0.7] }; }
  else { const d = ((tall ? 4.7 : 3.9) + sp * 0.035) * k; want = { e: [b.x - s * d, b.y + (tall ? 1.55 : 1.18) * k, b.z - c * d], a: [b.x + s * 3, b.y + (tall ? -0.05 : 0.42) + b.pitch * 1.1, b.z + c * 3] }; }
  const g = world.raw(want.e[0], want.e[2]) + 0.55; if (want.e[1] < g) want.e[1] = g; const r = cam.fresh ? 1 : 1 - Math.exp(-13 * dt), rx = cam.fresh ? 1 : store.cam === 2 ? 1 - Math.exp(-16 * dt) : 1;
  cam.eye = [lerp(cam.eye[0], want.e[0], rx), lerp(cam.eye[1], want.e[1], r), lerp(cam.eye[2], want.e[2], rx)]; cam.at = [lerp(cam.at[0], want.a[0], rx), lerp(cam.at[1], want.a[1], r), lerp(cam.at[2], want.a[2], rx)];
  cam.shake *= Math.exp(-6 * dt); const j = cam.shake * 0.09 + rough * 0.5; cam.eye[1] += Math.sin(clock * 47) * j; cam.eye[0] += Math.sin(clock * 39) * j * 0.6; cam.fov = cam.fresh ? fov : damp(cam.fov, fov, 4, dt); cam.roll = damp(cam.roll, b.roll * 0.12, 5, dt); cam.up = norm([Math.cos(cam.yaw) * cam.roll, 1, -Math.sin(cam.yaw) * cam.roll]); cam.fresh = false;
}

const E = { speed: $('#speed'), gear: $('#gear'), rpm: $('#rpm i'), ground: $('#ground'), track: $('#track i'), stand: $('#stand'), standText: $('#stand span') }; const text = (e, t) => { if (e._t !== t) e.textContent = e._t = t; };
function hud(b) { text(E.speed, String(Math.round(b.speed * 3.6))); text(E.gear, b.gear ? String(b.gear) : 'N'); E.rpm.style.transform = `scaleX(${clamp(b.rpm / b.spec.red, 0, 1) * 0.86 + 0.001})`; text(E.ground, b.running ? SURFACE[b.surf].name : 'Engine off'); text(E.standText, input.stand ? 'Sit' : 'Stand'); E.stand.setAttribute('aria-pressed', input.stand); if (lesson) E.track.style.transform = `scaleX(${lesson.progress || 0})`; }

function tick(dt) {
  clock += dt; const b = bike; let inp = input.read(dt);
  if (mode === 'ride' || mode === 'result') {
    if (mode === 'result') inp = { ...inp, thr: 0, front: 0.25, rear: 0.4, steer: 0, clutch: 1 };
    // gentle line help for touch riders while assists are full
    if (lesson && !level.steps && b.assist.balance >= 0.7 && store.assist !== 'off' && b.speed > 1.5) { const p = lesson.route.at(lesson.s + clamp(b.speed * 0.8, 3.5, 11)), e = Math.atan2(Math.sin(Math.atan2(p.x - b.x, p.z - b.z) - b.yaw), Math.cos(Math.atan2(p.x - b.x, p.z - b.z) - b.yaw)); if (Math.abs(e) < 1.2) inp.steer = clamp(inp.steer + clamp(e * 1.2, -0.45, 0.45) * (1 - Math.abs(inp.steer)) * b.assist.balance, -1, 1); }
    b.step(inp, dt); if (!b.running && b.state === 'ride' && !b.assist.clutch && inp.clutch > 0.85 && b.stallT > 0.7) b.start();
    b.mud = clamp((b.mud || 0) + ({ dirt: 0.010, grass: 0.004, gravel: 0.003, water: -0.05 }[b.surf] || 0) * Math.min(1, b.speed / 8) * dt, 0, 0.8);
    for (const e of b.events.splice(0)) { if (e.type === 'land') { const h = clamp(e.v / 8, 0, 1); if (h > 0.12) { sound.hit(h * 0.9, 150); cam.shake = h; buzz(h * 45); if (h > 0.3) for (let i = 0; i < 8 * h; i++) emitPuff(b.x + Math.random() - 0.5, world.raw(b.x, b.z) + 0.1, b.z + Math.random() - 0.5, (Math.random() - 0.5) * 3, 0.8, (Math.random() - 0.5) * 3, 0.3, 1.2, DUST[b.surf], 0.35); } } if (e.type === 'shift') { sound.hit(0.25, 900, 0.05, 'bandpass'); buzz(8); } if (e.type === 'grind') sound.hit(0.35, 2400, 0.25, 'bandpass'); if (e.type === 'start') sound.hit(0.4, 400, 0.4); if (e.type === 'crash') { sound.hit(1, 320, 0.5); cam.shake = 1; buzz([60, 40, 90]); } if (lesson) lesson.event(e); else if (e.type === 'crash') ui.note(e.v); else if (e.type === 'stall') ui.note(b.assist.clutch ? 'Stalled' : 'Stalled. Pull the clutch to restart.'); }
    if (b.state === 'crash') { respawnT += dt; if (respawnT > 2.7 && mode === 'ride') ui.respawn(level?.steps ? true : false); }
    else { if (lesson && mode === 'ride') lesson.update(dt, inp); if (free && clock - (safe.t || 0) > 1 && b.Nf > 0 && b.Nr > 0 && Math.abs(b.pitch) < 0.4 && b.depth < 0.3) { safe.push({ x: b.x, z: b.z, yaw: b.yaw }); if (safe.length > 4) safe.shift(); safe.t = clock; } }
    hud(b);
  }
}
// ---------- quality follows the frame rate ----------
const auto = { on: true, t: 0, n: 0, sum: 0, tried: -1, cool: 3 };
function adapt(ms) { if (!auto.on || document.hidden) return; auto.cool -= ms / 1000; if (auto.cool > 0) return; auto.sum += Math.min(ms, 100); if (++auto.n < 70) return; const a = auto.sum / auto.n; auto.n = auto.sum = 0; if (a > 23 && R.tier > 0) { auto.tried = R.tier; R.setTier(R.tier - (a > 42 && R.tier > 1 ? 2 : 1)); auto.cool = 1.5; } else if (a < 17.6 && R.tier < 3 && R.tier + 1 !== auto.tried) { R.setTier(R.tier + 1); auto.cool = 1.5; } }

function frame(now) {
  requestAnimationFrame(frame); if (R.lost || self.__hold) return; const ms = now - last; last = now; if (ms > 0 && ms < 400) adapt(ms); step(clamp(ms / 1000, 0.001, 0.05));
}
function step(dt) {
  const still = mode === 'pause' || (mode === 'help' && helpFrom !== 'menu'); if (!still) tick(dt); const c = R.canvas, ratio = c.clientWidth / c.clientHeight; if (cam.fresh) R.prev = null; if (!still) updateCamera(bike, dt, ratio);
  const parts = still && rig.out ? rig.out : rig.update(bike, dt), n = still ? 0 : dust(bike, dt), helmet = store.cam === 1 && mode === 'ride' && bike.state === 'ride'; for (const p of parts) p.hide = helmet && (p.part === rig.rider.head || p.part === rig.rider.torso);
  R.draw({ eye: cam.eye, at: cam.at, up: cam.up || [0, 1, 0], fov: cam.fov }, parts, puffData, n, [bike.x, bike.y, bike.z], still ? 0.0001 : dt); sound.update(bike, mode === 'ride' || mode === 'result');
}
input.onshift = (d) => { if (mode === 'ride') bike.shift(d, input.v.clutch > 0.5 || input.kc > 0.5); };
input.riding = () => mode === 'ride'; input.onkeys = () => { document.body.classList.add('keys'); };
input.oncommand = (c, e) => {
  if (c === 'KeyH') return help();
  if (c === 'Escape' || c === 'KeyP') { if (mode === 'ride') return pause(); if (mode === 'pause') { mode = 'ride'; return show('hud'); } if (mode === 'help') return closeHelp(); if (mode === 'brief' || mode === 'free') return toMenu(); }
  if (c === 'Enter' && !$('#sheet').hidden && document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); return $('#sheet .go')?.click(); }
  if (c === 'KeyM') { store.sound = sound.on = !store.sound; save(); return mode === 'ride' && ui.note(store.sound ? 'Sound on' : 'Sound off'); }
  if (mode !== 'ride') return; sound.unlock();
  if (c === 'KeyR') ui.respawn(false, true); if (c === 'KeyV') $('#cam').click(); if (c === 'KeyT') level ? startLevel() : startFree();
}; document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

async function boot() {
  const bar = $('#loadBar'), t = $('#loadText'), wait = () => new Promise((r) => setTimeout(r, 0)); let mark = performance.now();
  try { R = new Renderer($('#view')); } catch (e) { t.textContent = e.message === 'webgl2' ? 'This browser has no WebGL 2. Update it, or open Endurowits in Chrome or Safari.' : 'The graphics driver refused a shader. Try another browser on this device.'; console.error(e); return; }
  await wait(); for (const [f, s] of world.generate()) { if (performance.now() - mark > 40) { bar.style.width = f * 90 + '%'; t.textContent = s; await wait(); mark = performance.now(); } }
  t.textContent = 'Filling the lake'; await wait(); R.tier = store.tier === 'auto' ? 2 : +store.tier; auto.on = store.tier === 'auto'; R.blur = store.blur && !matchMedia('(prefers-reduced-motion:reduce)').matches ? 1 : 0; sound.on = store.sound; R.setWorld(world); bar.style.width = '96%'; await wait();
  rig = new Rig(R); const m = new Mesh(); for (const l of world.logs) log(m, l, l.y); R.logs = R.part(m); bike = new Bike(world, BIKES.adventure); R.onlost = () => { show('load'); t.textContent = 'The graphics were interrupted. Reload the page to continue.'; };
  if (matchMedia('(hover:hover) and (pointer:fine)').matches) document.body.classList.add('keys');
  toMenu(); last = performance.now(); self.game = { step, tick, world, input, LEVELS, get bike() { return bike; }, get lesson() { return lesson; }, get mode() { return mode; }, open: openLevel, start: startLevel, R, store, auto }; requestAnimationFrame(frame);
}
boot();
