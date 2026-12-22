// The desk: the audio graph, and the few ways a sound gets onto it. Buses are in B; everything else in here plays one voice.
//
//   stems (drums perc bass keys gtr pad arp lead brass koto haze) → mix → tape → tone → carve → duck → music ┐
//   sfx, bell (the same with more room on it) ───────────────────────────────────────────────────────────────┤→ out → glue → clip
//   foley (wind, rain, the street; foley.js) ────────────────────────────────────────────────────────────────┘
//   + one echo and one room, shared
import { SR, mtof, near, ORDER, make } from './bank.js';
import { S16 } from './score.js';

export let ctx = null, voices = 0;
export const B = {};
const MAX = 240, MUSIC = 120; // voices at once, counting those booked but not yet sounding (the reveal books a hundred); music gives way first

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const rnd = (a, b) => a + Math.random() * (b - a);
export const pick = a => a[Math.floor(Math.random() * a.length)];
export { mtof };

// ---------- instruments: computed in a worker while the title screen is up (or, failing that, here in small slices)

const raw = {}, bufs = {};
export function load() {
  const slice = () => { const n = ORDER.find(k => !raw[k] && !bufs[k]); if (n) { raw[n] = make(n); setTimeout(slice, 4); } };
  try {
    const w = new Worker(new URL('./bank.js', import.meta.url), { type: 'module' });
    let left = ORDER.length;
    w.onmessage = ({ data: { name, data } }) => { raw[name] = data; if (!--left) w.terminate(); };
    w.onerror = () => { w.terminate(); slice(); };
  } catch { slice(); }
}
export const has = (...names) => names.every(n => raw[n] || bufs[n]);
export function buf(name) {
  if (bufs[name] || !raw[name]) return bufs[name];
  const ch = raw[name], sr = name === 'room' ? ctx.sampleRate : SR, k = SR / sr; // a convolver only takes a buffer at the context's own rate; everything else is resampled as it plays
  const b = ctx.createBuffer(ch.length, Math.floor(ch[0].length / k), sr);
  ch.forEach((d, i) => { if (k === 1) return b.getChannelData(i).set(d); const o = b.getChannelData(i); for (let j = 0; j < o.length; j++) { const x = j * k, a = Math.floor(x); o[j] = d[a] + ((d[a + 1] ?? 0) - d[a]) * (x - a); } });
  delete raw[name];
  return (bufs[name] = b);
}

// ---------- nodes

export function gain(v, dest) { const g = ctx.createGain(); g.gain.value = v; if (dest) g.connect(dest); return g; }
export function pan(p, dest) { const n = ctx.createStereoPanner(); n.pan.value = p; if (dest) n.connect(dest); return n; }
export function osc(type, f, dest) { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; if (dest) o.connect(dest); return o; }
// Q is resonance in dB for lowpass/highpass (0 = no peak), bandwidth for bandpass.
export function filt(type, f, q, dest) { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = Math.min(f, ctx.sampleRate / 2); b.Q.value = q; if (dest) b.connect(dest); return b; }
export function loopSrc(name, rate = 1) { const s = ctx.createBufferSource(); s.buffer = buf(name); s.loop = true; s.playbackRate.value = rate; return s; }
// Steer a param toward v without zipper noise. Skips no-ops, so automation timelines stay short.
export function glide(p, v, tc = 0.1) {
  v = Math.min(v, p.maxValue); // (a headset may run at 16 kHz)
  if (!Number.isFinite(v) || Math.abs((p._v ?? 1e9) - v) < 0.0005 + Math.abs(v) * 0.005) return;
  p.setTargetAtTime(p._v = v, ctx.currentTime, tc);
}

// ---------- the graph

const STEMS = { // [level, pan, room, echo, ducked by the kick]. Levels are set by measurement: each part to its own loudness, solo
  drums: [0.4, 0, 0.12, 0, 0], perc: [1.8, 0.16, 0.08, 0, 0], bass: [0.21, 0, 0, 0, 1], keys: [0.55, 0, 0.4, 0.1, 1], gtr: [1.4, -0.42, 0.25, 0.1, 1], pad: [0.9, 0, 0.7, 0, 1],
  arp: [0.7, 0.34, 0.6, 0.6, 1], lead: [1, 0, 0.5, 0.35, 0], brass: [1.6, 0.12, 0.5, 0, 0], koto: [0.7, -0.2, 0.6, 0.2, 0], haze: [0.5, 0, 0, 0, 0],
};
export const TRIM = { sfx: 0.55, foley: 0.62, sroom: 1 };
export function build(AC) {
  ctx = new AC({ latencyHint: 'interactive' });
  // out: glue, then a soft clip whose curve tops out at 0.95, so nothing in the game can ever clip the output
  const clip = ctx.createWaveShaper(), curve = new Float32Array(8193);
  for (let i = 0; i < curve.length; i++) { const x = (i / 4096 - 1) * 2.5, a = Math.abs(x); curve[i] = Math.sign(x) * (a < 0.72 ? a : 0.72 + 0.23 * Math.tanh((a - 0.72) / 0.23)); }
  clip.curve = curve; clip.connect(ctx.destination);
  const glue = ctx.createDynamicsCompressor();
  glue.threshold.value = -12; glue.knee.value = 12; glue.ratio.value = 3; glue.attack.value = 0.006; glue.release.value = 0.16;
  glue.connect(gain(0.4 * 0.72, clip)); // (0.72: the compressor adds make-up gain of its own)
  B.out = gain(1, glue);

  // music, from the back of the chain to the front
  B.music = gain(1, B.out);
  B.duck = gain(1, B.music);                      // steps back for the big moments
  const air = filt('highshelf', 4200, 0, B.duck); air.gain.value = 3;
  B.carve = filt('peaking', 2700, 0.7, air);      // makes a gap where chimes sit
  B.carve.gain.value = 0;
  B.tone = filt('lowpass', 18000, 0, B.carve);    // the door between you and the band: shut in a stall, open in flight
  B.tape = ctx.createDelay(1.2); B.tape.delayTime.value = 0.006; B.tape.connect(B.tone); // wobbles in a stall, stops dead in a wipeout
  B.wow = gain(0, B.tape.delayTime); osc('sine', 2.7, B.wow).start(); osc('sine', 4.3, B.wow).start();
  B.mix = gain(1, B.tape);
  B.pump = gain(1, B.mix);

  // room (its impulse response arrives with the bank) and a ping-pong echo, a dotted eighth each way
  B.room = ctx.createConvolver(); B.room.connect(gain(1, B.out));
  B.mroom = gain(1, B.room); B.sroom = gain(1, B.room); // the band's send, the effects' send
  const eL = ctx.createDelay(1), eR = ctx.createDelay(1), eF = filt('lowpass', 2600, 0, eL), cross = gain(0.42, eF);
  eL.delayTime.value = eR.delayTime.value = 3 * S16;
  eL.connect(eR); eR.connect(cross); eL.connect(pan(-0.7, B.mix)); eR.connect(gain(0.8, pan(0.7, B.mix)));
  B.echo = gain(1, eF);

  for (const [name, [level, p, room, echo, pumped]] of Object.entries(STEMS)) {
    const post = pan(p), g = gain(0), trim = gain(level, pumped ? B.pump : B.mix); post.connect(trim);
    if (room) trim.connect(gain(room, B.mroom));
    if (echo) trim.connect(gain(echo, B.echo));
    B[name] = g;
    if (name === 'keys') { osc('sine', 4.6, gain(0.3, post.pan)).start(); g.connect(post); } // a suitcase Rhodes rocks from side to side
    else if (name === 'gtr') { // chorus
      g.connect(post);
      for (const [d, s] of [[0.011, -0.9], [0.017, 0.9]]) { const c = ctx.createDelay(0.05); c.delayTime.value = d; osc('sine', 0.6 + d * 20, gain(0.0016 * s, c.delayTime)).start(); g.connect(c); c.connect(gain(0.6, pan(s, trim))); }
    } else if (name === 'pad') { // two hands of detuned saws, each through its own slowly breathing filter; they part as you climb
      const breath = osc('sine', 0.09); breath.start();
      const wide = [-1, 1].map(s => { const q = pan(0.4 * s, g), f = filt('lowpass', 1500, 0, q); breath.connect(gain(260 * s, f.frequency)); return { q, f }; });
      B.padL = wide[0].f; B.padR = wide[1].f; B.panL = wide[0].q.pan; B.panR = wide[1].q.pan; g.connect(trim);
    } else g.connect(post);
  }
  B.vib = osc('sine', 5.4); B.vib.start(); // the players' vibrato

  B.sfx = gain(TRIM.sfx, B.out); B.sfx.connect(gain(0.12, B.sroom));
  B.bell = gain(1, B.sfx); B.bell.connect(gain(0.3, B.sroom));
  B.world = gain(1, B.out); B.foley = gain(TRIM.foley, B.world);
}

// ---------- mixing gestures. Each replaces what was left of the one before it, from t on.

const dip = (p, t, to, a, hold, back, rest) => { p.cancelScheduledValues(t); p.setTargetAtTime(to, t, a); p.setTargetAtTime(rest, t + hold, back); };
export const duck = (to = 0.5, hold = 0.12, back = 0.25, t = ctx.currentTime) => dip(B.duck.gain, t, to, 0.008, hold, back, 1);
export const still = (to = 0.1, hold = 1, back = 0.6, t = ctx.currentTime) => dip(B.world.gain, t, to, 0.05, hold, back, 1); // the wind holds its breath
export const carve = (db = -7, hold = 0.1, back = 0.18, t = ctx.currentTime) => dip(B.carve.gain, t, db, 0.01, hold, back, 0);
export const pump = (t, to = 0.62) => { B.pump.gain.setTargetAtTime(to, t, 0.006); B.pump.gain.setTargetAtTime(1, t + 0.05, 0.09); };
// Someone puts a thumb on the reel: the band slides down in pitch and is gone.
export function tapeStop(t = ctx.currentTime, sec = 0.75) {
  const d = B.tape.delayTime, m = B.mix.gain, N = 24, down = new Float32Array(N + 1);
  for (let i = 0; i <= N; i++) { const k = i / N; down[i] = 0.006 + sec * 0.62 * k * k; } // delay growing ever faster = playback ever slower
  d.cancelScheduledValues(t); d.setValueCurveAtTime(down, t, sec);
  m.cancelScheduledValues(t); m.setTargetAtTime(0, t + sec * 0.55, sec * 0.1);
  d.setValueAtTime(0.006, t + sec + 0.35); m.setValueAtTime(0, t + sec + 0.36); m.setTargetAtTime(1, t + sec + 0.7, 0.02);
}

// ---------- voices

// Wire src → ...fx → dest, play it over [t, end), take the whole chain apart when it ends.
function fire(src, t, end, dest, ...fx) {
  voices++;
  const chain = [src, ...fx];
  chain.forEach((n, i) => n.connect(chain[i + 1] ?? dest));
  src.onended = () => { voices--; chain.forEach(n => n.disconnect()); };
  src.start(t, src.loop ? rnd(0, 2) : 0);
  src.stop(end);
}
const full = dest => voices >= (dest === B.sfx || dest === B.bell ? MAX : MUSIC);

// Gain envelope: 0 → v over a, then exponential decay (about −50 dB after d more seconds).
function env(t, v, a, d) { const g = gain(0), p = g.gain; p.setValueAtTime(0, t); p.linearRampToValueAtTime(v, t + a); p.setTargetAtTime(0, t + a, d / 6); return g; }

export function tone(t, f, v, d, { type = 'sine', a = 0.003, f1, gt = a + d, lp, q = 0, dest = B.sfx, p = 0 } = {}) {
  if (full(dest)) return;
  const o = osc(type, f);
  o.frequency.setValueAtTime(f, t);
  if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + gt);
  fire(o, t, t + a + d, dest, ...(lp ? [filt('lowpass', lp, q)] : []), env(t, v, a, d), ...(p ? [pan(p)] : []));
}

// Filtered noise burst; the filter sweeps f → f1 (at the peak) → f2 (at the end), and from pan p to p1.
export function hiss(t, v, a, d, { type = 'bandpass', f = 1000, f1 = f, f2 = f1, q = 1, dest = B.sfx, p = 0, p1 = p, name = 'noise' } = {}) {
  if (full(dest) || !has(name)) return;
  const fl = filt(type, f, q), w = fl.frequency, out = [fl, env(t, v, a, d)];
  w.setValueAtTime(f, t); w.exponentialRampToValueAtTime(f1, t + a); w.exponentialRampToValueAtTime(f2, t + a + d);
  if (p || p1) { const n = pan(p); n.pan.setValueAtTime(p, t); n.pan.linearRampToValueAtTime(p1, t + a + d * 0.6); out.push(n); }
  fire(loopSrc(name), t, t + a + d, dest, ...out);
}

// A recorded hit from the bank. hold: let go after this long; bend: starts sharp (or flat) by this much and settles.
export function hit(name, t, v, { dest = B.sfx, rate = 1, hold = 0, lp = 0, p = 0, bend = 0 } = {}) {
  if (v < 0.003 || full(dest) || !has(name)) return;
  const s = ctx.createBufferSource(), g = gain(v), fx = [g]; s.buffer = buf(name);
  s.playbackRate.setValueAtTime(rate * (1 + bend), t);
  if (bend) s.playbackRate.setTargetAtTime(rate, t, 0.03);
  let end = t + s.buffer.duration / rate + 0.02;
  if (hold && t + hold + 0.25 < end) { g.gain.setValueAtTime(v, t + hold); g.gain.setTargetAtTime(0, t + hold, 0.035); end = t + hold + 0.25; }
  if (lp) fx.unshift(filt('lowpass', lp, 0));
  if (p) fx.push(pan(p));
  fire(s, t, end, dest, ...fx);
}
export function note(inst, t, m, v, o = {}) { const [key, rate] = near(inst, m); hit(key, t, v, { ...o, rate }); }

// A synth: every note's oscillators into one filter and one amp, like the poly-synths of the day.
// patch: { osc: [[type, semitones, cents, level]…], a, r, f: [start, peak, rest] Hz, fa, fd (s), q, vib (cents) }; from: slide up or down from this note
export function synth(t, notes, v, hold, patch, dest, { from, open = 1 } = {}) {
  if (full(dest)) return;
  const { osc: os, a = 0.01, r = 0.1, f = [800, 3000, 1800], fa = 0.04, fd = 0.18, q = 1, vib = 0 } = patch, end = t + hold + r * 5;
  const fl = filt('lowpass', f[0], q), amp = gain(0, dest), w = fl.frequency, g = amp.gain, wob = vib ? gain(0) : null;
  fl.connect(amp);
  w.setValueAtTime(f[0] * open, t); w.linearRampToValueAtTime(Math.min(16000, f[1] * open), t + fa); w.setTargetAtTime(f[2] * open, t + fa, fd);
  g.setValueAtTime(0, t); g.linearRampToValueAtTime(v, t + a); g.setTargetAtTime(v * 0.82, t + a, 0.15); g.setTargetAtTime(0, t + Math.max(hold, a), r);
  if (wob) { B.vib.connect(wob); wob.gain.setValueAtTime(0, t + 0.16); wob.gain.linearRampToValueAtTime(vib, t + 0.5); }
  let left = notes.length * os.length;
  for (const m of notes) for (const [type, semi, cents, level] of os) {
    const o = osc(type, mtof(m + semi)), l = level === 1 ? null : gain(level, fl);
    o.detune.value = cents; o.connect(l ?? fl);
    if (from) { o.frequency.setValueAtTime(mtof(from + semi), t); o.frequency.exponentialRampToValueAtTime(mtof(m + semi), t + 0.05); }
    wob?.connect(o.detune);
    voices++;
    o.onended = () => { voices--; o.disconnect(); l?.disconnect(); if (!--left) { fl.disconnect(); amp.disconnect(); if (wob) { B.vib.disconnect(wob); wob.disconnect(); } } };
    o.start(t); o.stop(end);
  }
}
export const PATCH = {
  // brass section: a spit of brightness, then it settles. swell: the same players, breathing in first.
  brass: { osc: [['sawtooth', 0, -7, 1], ['sawtooth', 0, 7, 1]], a: 0.018, r: 0.07, f: [420, 3800, 1700], fa: 0.045, fd: 0.16, q: 2 },
  swell: { osc: [['sawtooth', 0, -9, 1], ['sawtooth', 0, 9, 1]], a: 0.9, r: 0.35, f: [350, 3400, 2400], fa: 1, fd: 0.5, q: 1 },
  pad: { osc: [['sawtooth', 0, 0, 1]], a: 0.45, r: 0.4, f: [9000, 9000, 9000], q: 0 }, // (its filters are on the bus)
  // who has the tune
  flute: { osc: [['triangle', 0, 0, 1], ['sine', 12, 3, 0.22]], a: 0.035, r: 0.09, f: [2200, 3600, 2600], vib: 20 },
  reed: { osc: [['sawtooth', 0, -4, 0.62], ['square', 0, 5, 0.4]], a: 0.022, r: 0.08, f: [900, 3600, 2100], fa: 0.05, fd: 0.2, q: 3, vib: 24 },
  horn: { osc: [['sawtooth', 0, -8, 0.6], ['sawtooth', 0, 8, 0.6], ['square', -12, 0, 0.22]], a: 0.03, r: 0.09, f: [700, 3000, 1700], fa: 0.07, q: 2, vib: 14 },
  wire: { osc: [['sawtooth', 0, -6, 0.7], ['sawtooth', 0, 7, 0.7], ['square', -12, 2, 0.35]], a: 0.008, r: 0.07, f: [1500, 5200, 3000], fa: 0.03, q: 5, vib: 30 },
  dragon: { osc: [['sawtooth', 0, -9, 0.6], ['sawtooth', 0, 9, 0.6], ['sawtooth', -12, 0, 0.4], ['triangle', 12, 4, 0.35]], a: 0.015, r: 0.12, f: [1300, 5600, 3400], fa: 0.05, q: 2, vib: 22 },
};
