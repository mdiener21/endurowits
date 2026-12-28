// Engine note built from the firing frequency, plus tyre, wind and impact noise. No samples.
import { clamp } from './math.js';
export class Sound {
  constructor() { this.on = true; }
  unlock() {
    if (this.c) { this.c.resume?.(); return; } const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    try {
      const c = this.c = new C(), out = this.out = c.createGain(); out.gain.value = 0; const lim = c.createDynamicsCompressor(); out.connect(lim); lim.connect(c.destination);
      const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = buf.getChannelData(0); let l = 0; for (let i = 0; i < d.length; i++) { l = l * 0.6 + (Math.random() * 2 - 1) * 0.4; d[i] = l; } this.buf = buf;
      const noise = (type, f, q) => { const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = buf; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = 0; s.connect(b); b.connect(g); g.connect(out); s.start(); return { g: g.gain, f: b.frequency }; };
      // one pulse per firing stroke, rich in harmonics
      const N = 24, re = new Float32Array(N), im = new Float32Array(N); for (let i = 1; i < N; i++) { re[i] = Math.cos(i * 1.7) / Math.pow(i, 0.75); im[i] = Math.sin(i * 2.3) / Math.pow(i, 0.75); } const wave = c.createPeriodicWave(re, im);
      const mix = c.createGain(), sh = c.createWaveShaper(), curve = new Float32Array(256); for (let i = 0; i < 256; i++) curve[i] = Math.tanh((i / 127.5 - 1) * 2.6); sh.curve = curve; this.low = c.createBiquadFilter(); this.low.type = 'lowpass'; this.low.Q.value = 1.1; this.eng = c.createGain(); this.eng.gain.value = 0; mix.connect(sh); sh.connect(this.low); this.low.connect(this.eng); this.eng.connect(out);
      this.osc = [1, 0.5, 2.01].map((k, i) => { const o = c.createOscillator(), g = c.createGain(); o.setPeriodicWave(wave); g.gain.value = [0.5, 0.42, 0.13][i]; o.connect(g); g.connect(mix); o.start(); return { o, k }; });
      this.intake = noise('bandpass', 700, 0.8); this.wind = noise('lowpass', 500, 0.3); this.tyre = noise('bandpass', 260, 0.7); this.skid = noise('bandpass', 1500, 2.2); this.water = noise('highpass', 1200, 0.4);
    } catch { this.c = null; }
  }
  set(p, v, t = 0.04) { p.setTargetAtTime(v, this.c.currentTime, t); }
  update(b, active) {
    if (!this.c) return; this.set(this.out.gain, this.on && active ? 0.55 : 0, 0.08); if (!active) return;
    const cyl = b.spec.cyl, f = Math.max(9, b.rpm / 120 * cyl), run = b.running ? 1 : clamp(b.rpm / 900, 0, 1) * 0.5, x = b.rpm / b.spec.red, wob = b.rpm < b.spec.idle * 1.3 ? 1 + Math.random() * 0.05 : 1;
    for (const o of this.osc) this.set(o.o.frequency, f * o.k * wob, 0.015); this.set(this.low.frequency, 220 + 2400 * x + 2600 * b.thr * x, 0.03); this.set(this.eng.gain, run * (0.16 + 0.24 * b.thr + 0.1 * x), 0.03); this.set(this.intake.g, run * b.thr * x * 0.28); this.set(this.intake.f, 400 + 1500 * x);
    const v = b.speed, g = b.Nf + b.Nr > 0 ? 1 : 0, w = b.depth > 0 ? 1 : 0; this.set(this.wind.g, clamp(v / 32, 0, 1) ** 2 * 0.5); this.set(this.wind.f, 300 + v * 35); this.set(this.tyre.g, g * clamp(v / 16, 0, 1) * (b.surf === 'asphalt' ? 0.05 : 0.26)); this.set(this.skid.g, g * clamp((Math.abs(b.slipR) + Math.abs(b.slipF) + Math.abs(b.vs) - 1) / 8, 0, 1) * (b.surf === 'asphalt' ? 0.4 : 0.2)); this.set(this.water.g, w * clamp(v / 6, 0, 1) * 0.35);
  }
  hit(vol, f = 180, len = 0.18, type = 'lowpass') { if (!this.c || !this.on) return; const c = this.c, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime; s.buffer = this.buf; b.type = type; b.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); s.connect(b); b.connect(g); g.connect(this.out); s.start(t, Math.random()); s.stop(t + len); }
  chime(good = true) { if (!this.c || !this.on) return; (good ? [523, 784] : [330, 247]).forEach((f, i) => { const c = this.c, o = c.createOscillator(), g = c.createGain(), t = c.currentTime + i * 0.11; o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.28, t + 0.015); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5); o.connect(g); g.connect(this.out); o.start(t); o.stop(t + 0.55); }); }
}
