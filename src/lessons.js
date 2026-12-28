// The riding school. A level has either steps (do this, then that) or zones along a route where
// one technique matters. Technique is the share of zone time ridden with the right technique.
import { clamp } from './math.js';
const kmh = (b) => b.speed * 3.6;
const S = (say, show, done, extra = {}) => ({ say, show, done, ...extra });
const Z = (from, to, say, show, want, fix) => ({ from, to, say, show, want, fix });
const school = { clutch: 1, shift: 1, traction: 1, abs: 1, balance: 1 };

const stop = (say, show, rule) => S(say, show, (c) => {   // brake test: 30 km/h to standstill, distance measured
  const { b, inp, mem } = c, br = inp.front > 0.05 || inp.rear > 0.05;
  if (!mem.go) { if (kmh(b) > 30) { mem.go = 1; c.say('Now stop.'); } return false; }
  if (!mem.at && br) { mem.at = [b.x, b.z]; mem.v = kmh(b); mem.ok = true; }
  if (mem.at) { if (!rule(inp)) mem.ok = false; if (b.speed < 0.3) { const d = Math.hypot(b.x - mem.at[0], b.z - mem.at[1]) * (30 / mem.v) ** 2; if (!mem.ok) { c.again('Wrong lever. Try once more.'); return false; } c.note(`Stopped in ${d.toFixed(1)} m from 30 km/h`); (c.data.stops ||= []).push(d); return true; } }
  if (c.s > 88) c.again('Out of tarmac. Brake a little earlier.');
  return false;
}, { reset: true });

export const LEVELS = [
  { id: 'roll', name: 'First roll', group: 'Yard', bike: 'enduro', route: 'yard', light: 'morning', assist: { ...school, clutch: 0, shift: 0 },
    goal: 'Pull away without stalling, then stop at the cones.', learn: ['Left thumb: clutch lever. Right thumb: throttle and gears', 'The bite point is where the clutch starts to pull', 'Slow hand on the clutch, steady hand on the throttle'],
    steps: [
      S('Neutral. Push the throttle up and let it spring back.', 'throttle', ({ b }) => b.rpm > b.spec.red * 0.42, { key: 'Neutral. Press W for a moment, then let go.' }),
      S('Touch and hold the clutch. The engine is now cut off from the wheel.', 'clutch', (c) => (c.mem.t = c.inp.clutch > 0.9 ? (c.mem.t || 0) + c.dt : 0) > 0.6, { key: 'Hold C, the clutch. The engine is now cut off from the wheel.' }),
      S('Keep holding it and tap gear up once for first.', 'up', ({ b }) => b.gear === 1, { key: 'Keep holding C and tap E once for first gear.' }),
      S('A little throttle, then slide your left thumb down slowly. Feel it bite.', 'clutch', ({ b }) => b.gear === 1 && b.running && b.v > 1.6, { key: 'Hold F for a little throttle, then let go of C. It eases out by itself. Feel it bite.' }),
      S('You are rolling. Let the clutch out fully and ride to the cones.', 'throttle', ({ b, s, inp }) => s > 48 && inp.clutch < 0.3 && b.running, { key: 'You are rolling. Keep F pressed and ride to the cones.' }),
      S('Clutch in, then squeeze both brakes to a stop.', 'front', ({ b, inp }) => b.speed < 0.25 && (inp.front > 0.05 || inp.rear > 0.05 || inp.clutch > 0.5), { key: 'Hold C, then S for both brakes, until you stop.' }),
    ], hint: 'Stalling is normal. Pull the clutch to restart and let it out slower.' },
  { id: 'stop', name: 'Stopping', group: 'Yard', bike: 'enduro', route: 'yard', light: 'morning', assist: { ...school, abs: 0.6 },
    goal: 'Compare rear, front and both brakes from 30 km/h.', learn: ['The front brake does most of the work on tarmac', 'Squeeze, never grab: the front tyre needs a moment to load up', 'Both brakes together stop shortest and keep the bike level'],
    steps: [stop('Ride to 30 km/h, then stop with the rear brake only.', 'rear', (i) => i.front < 0.05), stop('Again to 30. This time the front brake only. Squeeze it.', 'front', (i) => i.rear < 0.05), stop('Last one: 30 km/h, then both brakes together.', 'front', () => true)] },
  { id: 'gears', name: 'Gears', group: 'Yard', bike: 'adventure', route: 'adventure', from: 92, to: 420, light: 'golden', assist: { ...school, shift: 0 },
    goal: 'Shift up along the lake road and back down before you stop.', learn: ['Shift up before the engine screams, about halfway round the dial', 'Slow down first, then shift down', 'Higher gear on loose ground means calmer power'],
    steps: [
      S('Tap gear up for first, ease on the throttle and pull away.', 'up', ({ b }) => b.gear === 1 && b.v > 2.5), S('Revs are climbing. Close the throttle for a blink and tap up to second.', 'up', ({ b }) => b.gear >= 2 && b.v > 5),
      S('And third. Listen: the engine drops to a calm note.', 'up', ({ b }) => b.gear >= 3 && b.v > 8), S('Hold 28 to 45 km/h for four seconds.', 'throttle', (c) => (c.mem.t = kmh(c.b) > 28 && kmh(c.b) < 45 ? (c.mem.t || 0) + c.dt : 0) > 4),
      S('Brake below 25, then tap down to first.', 'down', ({ b }) => b.gear === 1 && kmh(b) < 25), S('Come to a stop with both brakes.', 'rear', ({ b }) => b.speed < 0.3)] },
  { id: 'slow', name: 'Slow turns', group: 'Yard', bike: 'enduro', route: 'slalom', light: 'morning', assist: school, tight: 2.4,
    goal: 'Ride the cone slalom without missing a gap.', learn: ['Look at the next gap, not at the cone', 'Walking pace needs a little throttle, never none', 'Drag the rear brake to steady the bike, leave the front alone'],
    zones: [Z(0, 60, 'Slowly. Look at the next pair of cones.', 'stick', ({ b }) => kmh(b) > 4 && kmh(b) < 21, 'Between 5 and 20 km/h is right.'), Z(60, 112, 'Steady throttle, touch the rear brake to slow.', 'rear', ({ b, inp }) => kmh(b) > 4 && kmh(b) < 21 && inp.front < 0.1, 'Leave the front brake alone when the bars are turned.'), Z(112, 150, 'Tight one. Turn your head all the way round.', 'stick', ({ b }) => kmh(b) > 3 && kmh(b) < 18, 'Slower. Let the bike turn under you.')] },
  { id: 'stand', name: 'Stand up', group: 'Off road', bike: 'enduro', route: 'whoops', light: 'golden', assist: { ...school, balance: 0.8 },
    goal: 'Cross the rollers on your feet.', learn: ['Balls of the feet on the pegs, knees lightly on the tank', 'Elbows up and out, back flat, eyes far ahead', 'Your legs are suspension: the bike moves, you do not'],
    zones: [Z(6, 32, 'Tap Stand now, before the bumps start.', 'stand', ({ b }) => b.standing > 0.6, 'Stand up before the bumps, not in them.'), Z(32, 112, 'Knees soft. Hold 15 to 35 km/h across the rollers.', 'throttle', ({ b }) => b.standing > 0.6 && kmh(b) > 12 && kmh(b) < 38, 'Standing, with an even throttle.')] },
  { id: 'climb', name: 'Climbing', group: 'Off road', bike: 'enduro', route: 'hill', from: 14, to: 80, light: 'day', assist: { ...school, balance: 0.7, traction: 0.7 },
    goal: 'Reach the top in one go.', learn: ['Build speed before the hill, not on it', 'Stand and move forward so the front wheel stays down', 'Hold the throttle steady. If the wheel spins, ease off a little'],
    zones: [Z(14, 38, 'Stand up and carry about 25 km/h into the hill.', 'stand', ({ b }) => b.standing > 0.6, 'Stand up first.'), Z(38, 68, 'Push your weight forward: chest over the bars. Steady throttle.', 'stick', ({ b, inp }) => b.lean > 0.2 && b.standing > 0.6 && inp.thr > 0.15, 'Weight forward, throttle steady.')] },
  { id: 'descend', name: 'Descending', group: 'Off road', bike: 'enduro', route: 'hill', from: 76, to: 146, light: 'day', assist: { ...school, abs: 0.6, balance: 0.7 },
    goal: 'Ride down slowly and under control.', learn: ['Weight back, arms almost straight, look past the bottom', 'First or second gear: the engine is your third brake', 'Mostly rear brake, a gentle squeeze of front, never locked'],
    zones: [Z(76, 86, 'Stand up and shift your weight back: hips over the rear fender.', 'stick', ({ b }) => b.lean < -0.2 && b.standing > 0.6, 'Hips back before the edge.'), Z(86, 134, 'Throttle closed, drag the rear brake. Stay under 25 km/h.', 'rear', ({ b, inp }) => b.lean < -0.2 && inp.thr < 0.1 && kmh(b) < 27, 'Weight back, throttle closed, under 25 km/h.')] },
  { id: 'adventure', name: 'Lake to lookout', group: 'Two styles', bike: 'adventure', route: 'adventure', from: 96, light: 'golden', assist: { ...school, balance: 0.85 },
    goal: 'Take the big bike along the lake, through the ford and up to the lookout.', learn: ['230 kg: plan early, brake early, keep it smooth', 'Steer from the pegs: press the inside one and let the bike lean below you', 'No jumping. Roll over obstacles and keep both wheels down'],
    zones: [Z(96, 200, 'Loose gravel. Stand up, light hands, let the bars move a little.', 'stand', ({ b }) => b.standing > 0.6 && kmh(b) < 62, 'Standing gives you more balance on gravel.'), Z(200, 400, 'Look 50 metres ahead. Be done braking before the bend.', 'stick', ({ b }) => Math.abs(b.steer) < 0.35 || (b.brakeF < 0.25 && kmh(b) < 50), 'Brake in a straight line, then turn.'),
      Z(400, 510, 'Water ahead. Stand, steady throttle all the way through.', 'throttle', ({ b, inp }) => b.standing > 0.6 && kmh(b) > 8 && kmh(b) < 34 && inp.front < 0.1, 'Walking to jogging pace, constant throttle, no front brake.'), Z(760, 1130, 'Hairpins. Slow in, look round the corner, gentle throttle out.', 'stick', ({ b }) => kmh(b) < 38, 'Slower in. This bike needs room.')] },
  { id: 'motocross', name: 'Motocross lap', group: 'Two styles', bike: 'enduro', route: 'motocross', light: 'day', assist: { ...school, shift: 1, balance: 0.75, traction: 0.5 },
    goal: 'One clean lap with three jumps and the whoops.', learn: ['Corners: sit far forward and rail the bank with the throttle on', 'Jumps: stand, steady throttle up the face, never chop it', 'In the air: throttle lifts the front, rear brake drops it'],
    zones: 'mx' },
  { id: 'enduro', name: 'The Endurowits', group: 'Enduro', bike: 'enduro', pick: true, route: 'enduro', light: 'golden', assist: { ...school, balance: 0.7, traction: 0.6, abs: 0.7 },
    goal: 'Over the pass: forest, logs, clouds, snow and a steep way home.', learn: ['Logs: front wheel light with a blip, then throttle off as the rear crosses', 'Use momentum where it is easy, balance where it is not', 'Tired riders crash. Smooth is faster than wild'],
    zones: [Z(20, 108, 'Forest trail. Stand, look between the trees, not at them.', 'stand', ({ b }) => b.standing > 0.6, 'Stand up on the trail.'), Z(108, 320, 'Logs ahead. Hit them straight, weight back, a short blip just before.', 'throttle', ({ b }) => b.standing > 0.6 && Math.abs(b.steer) < 0.6, 'Straight and standing over every log.'), Z(320, 625, 'The long climb. Weight forward, steady throttle.', 'stick', ({ b }) => b.standing > 0.6 && b.lean > 0.1, 'Chest over the bars.'),
      Z(640, 760, 'Snow. Gentle hands: no sudden throttle, no front brake.', 'throttle', ({ b, inp }) => inp.front < 0.15 && Math.abs(b.slipR) < 3.5, 'Softer. Snow has half the grip.'), Z(900, 1190, 'Down through the forest. Hips back, rear brake, eyes on the exit.', 'rear', ({ b }) => b.standing > 0.6 && b.lean < -0.1, 'Hips back on the descent.')] },
];
export function zonesFor(level, route) {
  if (level.zones !== 'mx') return level.zones || [];
  const z = [], air = 'Stand and keep the throttle steady up the face.';
  route.jumps.forEach((j, i) => z.push(Z(j.s - 16, j.end, ['Tabletop. Stand up, roll on steadily, land on the down slope.', 'Smaller one. Same recipe: stand, steady, look ahead.', 'The big one. Do not chop the throttle on the face.'][i], 'stand', ({ b }) => b.standing > 0.6, air)));
  z.push(Z(route.whoops[0] - 14, route.whoops[1], 'Whoops. Stand, hips back, keep the front light with throttle.', 'stick', ({ b, inp }) => b.standing > 0.6 && b.lean < 0.05 && inp.thr > 0.1, 'Hips back and throttle on.'));
  z.push(Z(route.jumps[0].end + 12, route.jumps[1].s - 18, 'Corner. Sit down, slide forward and lean on the bank.', 'stick', ({ b }) => Math.abs(b.steer) < 0.2 || (b.standing < 0.4 && b.lean > 0), 'Sit and move forward for the corner.'));
  return z.sort((a, b) => a.from - b.from);
}

export class Lesson {
  constructor(level, route, bike, ui) {
    Object.assign(this, { level, route, bike, ui, i: 0, mem: {}, data: {}, t: 0, s: level.from || 2, crashes: 0, stalls: 0, resets: 0, good: 0, total: 0, bad: 0, zone: null, done: false });
    this.end = level.to || route.length - (route.closed ? 3 : 6); this.zones = level.steps ? [] : zonesFor(level, route); this.sent = '';
  }
  begin() { if (this.level.steps) this.prompt(this.level.steps[0]); else this.ui.coach(this.level.goal); }
  text(s) { return document.body.classList.contains('keys') && s.key || s.say; }
  prompt(s) { this.ui.coach(this.text(s), s.show); }
  event(e) {
    if (e.type === 'stall') { this.stalls++; this.ui.coach(this.level.hint || 'Stalled. Pull the clutch, then let it out slower with a touch of throttle.', 'clutch', 'warn'); this.sent = ''; this.flash = 2.4; }
    if (e.type === 'grind') this.ui.coach('Clutch first, then the gear.', 'clutch', 'warn'); if (e.type === 'overrev') this.ui.coach('Too fast for that gear. Slow down first.', 'rear', 'warn');
    if (e.type === 'crash') { this.crashes++; this.ui.coach(e.v, null, 'warn'); this.sent = ''; }
  }
  update(dt, inp) {
    if (this.done) return; const b = this.bike, L = this.level, p = this.route.project(b.x, b.z, this.s, 26); this.d = p.d; this.side = p.side; this.t += dt; this.flash = Math.max(0, (this.flash || 0) - dt);
    if (p.d < 14 && p.s < this.s + 24) this.s = Math.max(p.s, this.s - (L.steps ? 99 : 0));
    if (b.state !== 'ride') return;
    if (L.steps) {
      const step = L.steps[this.i], c = { b, inp, mem: this.mem, data: this.data, s: p.s, dt, say: (x) => this.ui.coach(x, step.show), note: (x) => this.ui.note(x), again: (x) => { this.mem = {}; this.resets++; this.ui.respawn(true); this.ui.coach(`${x} ${this.text(step)}`, step.show, 'warn'); } };
      if (step.done(c)) { this.i++; this.mem = {}; this.ui.good(); if (this.i >= L.steps.length) this.finish(); else { if (L.steps[this.i].reset) this.ui.respawn(true); this.prompt(L.steps[this.i]); } }
      else if (!step.reset && this.i === L.steps.length - 1 && L.id === 'roll' && p.s > 90) { this.i = 2; this.mem = {}; this.resets++; this.ui.respawn(true); this.ui.coach(`Past the cones. ${this.text(L.steps[2])}`, L.steps[2].show, 'warn'); }
      else if (L.to && p.s > L.to) c.again('End of the practice road.');
      this.progress = this.i / L.steps.length; return;
    }
    const lo = L.from || 0; this.progress = clamp((this.s - lo) / (this.end - lo), 0, 1);
    if (L.tight && p.d > L.tight && !this.miss) { this.miss = true; this.resets++; this.ui.coach('Missed the gap. Look at the space between the cones.', 'stick', 'warn'); this.flash = 2; } else if (p.d < 1.4) this.miss = false;
    const z = this.zones.find((q) => this.s >= q.from && this.s < q.to);
    if (z !== this.zone) { this.zone = z; this.bad = 0; if (z) { this.prompt(z); this.sent = 'say'; } }
    if (z && b.speed > 0.8) { const ok = z.want({ b, inp }); this.total += dt; if (ok) this.good += dt; this.bad = ok ? Math.max(0, this.bad - dt * 2) : this.bad + dt; if (this.bad > 1.6 && this.sent !== 'fix' && !this.flash) { this.ui.coach(z.fix, z.show, 'warn'); this.sent = 'fix'; } else if (this.bad === 0 && this.sent === 'fix') { this.ui.coach(z.say, z.show); this.sent = 'say'; } }
    if (p.d > 7 && p.d < 60 && !this.lost) { this.lost = true; this.ui.coach('Off the trail. Turn back, or tap reset.', 'reset', 'warn'); } else if (p.d < 4 && this.lost) { this.lost = false; this.zone = null; }
    if (this.s >= this.end) this.finish();
  }
  finish() {
    this.done = true; this.progress = 1; const L = this.level, tech = this.zones.length ? clamp(this.good / Math.max(1, this.total), 0, 1) : clamp(1 - 0.2 * (this.stalls + this.resets + this.crashes), 0, 1);
    const stamps = [true, this.crashes === 0 && this.stalls === 0, tech >= 0.7]; let tip = 'Clean technique. Try it with fewer assists.';
    if (this.crashes) tip = 'Ride it again a little slower. Speed comes by itself once the line is clean.'; else if (this.stalls) tip = 'Let the clutch out slower and give it a touch more throttle.'; else if (tech < 0.7) tip = 'Follow the coach sign: get into position before the obstacle, not on it.';
    if (this.data.stops) { const [r, f, o] = this.data.stops; tip = `From 30 km/h: rear ${r.toFixed(1)} m, front ${f.toFixed(1)} m, both ${o.toFixed(1)} m.`; }
    this.ui.finish({ stamps, tech, time: this.t, crashes: this.crashes, tip });
  }
}
