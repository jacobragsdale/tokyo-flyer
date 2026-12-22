// The instruments: every struck, plucked or beaten sound in the game, computed sample by sample in plain JS. No files, and
// no WebAudio either, so test/score.mjs can check them in Node. mixer.js wraps them in AudioBuffers.
// BANK[name]() → Float32Array at SR, peak 1, ending in silence. Pitched ones come every few semitones: near(name, midi).
export const SR = 44100;
const { sin, exp, tanh, PI, max, min, round } = Math, TAU = PI * 2;
export const mtof = m => 440 * 2 ** ((m - 69) / 12);

let seed = 20;
const noise = () => (seed = (seed * 48271) % 2147483647) / 1073741823.5 - 1; // the same drum kit every night

const draw = (sec, fn) => { const d = new Float32Array(round(sec * SR)); for (let i = 0; i < d.length; i++) d[i] = fn(i / SR, i); return d; };
const lp = (d, f, poles = 1) => { const k = 1 - exp(-TAU * f / SR); for (let p = 0; p < poles; p++) for (let i = 0, y = 0; i < d.length; i++) d[i] = y += k * (d[i] - y); return d; };
const hp = (d, f, poles = 1) => { const k = 1 - exp(-TAU * f / SR); for (let p = 0; p < poles; p++) for (let i = 0, y = 0; i < d.length; i++) { y += k * (d[i] - y); d[i] -= y; } return d; };
const mix = (...ds) => { const o = new Float32Array(max(...ds.map(d => d.length))); for (const d of ds) for (let i = 0; i < d.length; i++) o[i] += d[i]; return o; };
const vol = (d, v) => { for (let i = 0; i < d.length; i++) d[i] *= v; return d; };
const hiss = (sec, decay, a = 0.0005) => draw(sec, t => noise() * exp(-t * decay) * min(1, t / a));
// peak 1, with half a millisecond of fade in and a few out, so no sample starts or ends in a click
function finish(d) {
  let p = 1e-9; const n = min(d.length >> 1, 400);
  for (const v of d) p = max(p, Math.abs(v));
  for (let i = 0; i < d.length; i++) d[i] *= min(1, (d.length - 1 - i) / n, i / 20) / p;
  return d;
}
// a struck body: [ratio, level, decay 1/s] per mode
const struck = (sec, f, modes, a = 0.0006) => draw(sec, t => { let y = 0; for (const [r, v, k] of modes) y += v * sin(TAU * f * r * t) * exp(-t * k); return y * min(1, t / a); });

// ---------- pitched

// Rhodes, by way of the FM pianos on every record of the decade: a body that growls and mellows, a slow twin beating
// against it, and a tine (14 : 1) that rings for an instant.
const ep = (f, m) => {
  const k = 1 + max(0, m - 41) * 0.04, tine = 0.62 * min(1, max(0.08, (86 - m) / 30));
  return draw(min(3, 4.6 / k), t => {
    const p = TAU * f * t, q = p * 1.0011 + 0.4;
    return exp(-t * k) * min(1, t / 0.0015) * (0.55 * sin(p + (1.3 * exp(-t * 3.4) + 0.2) * sin(p)) + 0.27 * sin(q + 0.4 * exp(-t * 2) * sin(q)) + 0.36 * sin(p + tine * exp(-t * 12) * sin(14 * p)));
  });
};
// Finger bass: FM that closes like a filter, over a clean fundamental. pop: the slapped octave, brighter and with string noise.
const bass = f => draw(1.3, t => { const p = TAU * f * t; return tanh(1.4 * (0.7 * sin(p + (2.3 * exp(-t * 11) + 0.45) * sin(p)) + 0.4 * sin(p))) * exp(-t * 2.2) * min(1, t / 0.003); });
const pop = f => draw(0.7, t => { const p = TAU * f * t; return tanh(1.5 * (sin(p + (3.6 * exp(-t * 17) + 0.6) * sin(p) + 0.9 * exp(-t * 26) * sin(3 * p)) + 0.3 * noise() * exp(-t * 420))) * exp(-t * 4.2) * min(1, t / 0.001); });
// A plucked string (Karplus-Strong): a burst of noise going round a delay line. ring: seconds to −60 dB; dull: loss per
// trip of the highs; pick: where along the string.
function string(f, sec, { ring, dull = 0.5, bright = 6000, pick = 0.13 }) {
  const D = SR / f - dull, n = Math.ceil(D) + 2, line = new Float32Array(n), g = 10 ** (-3 / (f * ring)), out = new Float32Array(round(sec * SR));
  const N = Math.floor(D), ex = lp(draw((N + 1) / SR, () => noise()), bright), off = max(1, round(N * pick));
  let mean = 0; for (let i = 0; i < N; i++) mean += ex[i] / N;
  for (let i = 0, w = 0, last = 0; i < out.length; i++) {
    const x = i < N ? ex[i] - mean - (i >= off ? 0.9 * (ex[i - off] - mean) : 0) : 0;
    const r = w - D + n * 2, a = Math.floor(r), k = r - a, y = line[a % n] * (1 - k) + line[(a + 1) % n] * k;
    line[w] = x + g * ((1 - dull) * y + dull * last); last = y;
    out[i] = line[w]; w = (w + 1) % n;
  }
  return out;
}
const guitar = f => hp(string(f, 0.9, { ring: 1.3, dull: 0.32, bright: 7000, pick: 0.09 }), 160); // a clean Strat, for the sixteenths
const koto = f => mix(string(f, 1.9, { ring: 2.6, dull: 0.2, bright: 9000, pick: 0.06 }), vol(hp(hiss(0.012, 400), 2500), 0.35));
// Glass and brass: lantern chimes and the music box. Near-harmonic partials, so it can carry a tune.
const chime = f => struck(1.5, f, [[1, 1, 3.6], [2.002, 0.42, 5.5], [3.01, 0.22, 9], [4.17, 0.16, 17], [6.8, 0.1, 40]]);

// ---------- kit

const METAL = [205.3, 304.4, 369.6, 522.7, 540, 800].map(f => f * 1.72);
const metal = (sec, k, a = 0.0004) => hp(mix(draw(sec, t => { let y = 0; for (const f of METAL) y += (f * t) % 1 < 0.5 ? 0.16 : -0.16; return y * exp(-t * k) * min(1, t / a); }), vol(hiss(sec, k, a), 0.5)), 6500, 2);
const sweep = (sec, f0, f1, k, d, drive = 1) => { let p = 0; return draw(sec, t => { p += TAU * (f1 + (f0 - f1) * exp(-t * k)) / SR; return tanh(drive * sin(p)) * exp(-t * d) * min(1, t / 0.0008); }); };

export const BANK = {
  kick: () => mix(sweep(0.42, 170, 47, 34, 8, 1.5), vol(hp(hiss(0.02, 420), 900), 0.4)),
  // the big room snare of 1984: a crack, a body, and a tail of noise that is shut off mid-breath
  snare: () => mix(struck(0.2, 186, [[1, 0.8, 22], [1.78, 0.5, 30]]), vol(hp(hiss(0.24, 24), 1400), 0.9), vol(hp(lp(draw(0.27, t => noise() * min(1, t / 0.01) * (t < 0.17 ? 1 : exp(-(t - 0.17) * 60))), 6500), 500), 0.3)),
  rim: () => mix(struck(0.09, 1690, [[1, 0.8, 75], [0.49, 0.7, 60]], 0.0003), vol(hiss(0.004, 900), 0.4)),
  clap: () => hp(lp(draw(0.3, t => noise() * (t < 0.03 ? exp(-(t % 0.0105) * 260) : 0.8 * exp(-(t - 0.03) * 21))), 5200), 700, 2),
  hat0: () => metal(0.07, 62), hat1: () => metal(0.06, 78), hat2: () => metal(0.085, 52),
  open: () => metal(0.42, 9),
  shaker: () => hp(draw(0.085, t => noise() * min(1, t / 0.018) ** 2 * exp(-max(0, t - 0.018) * 60)), 4200, 2),
  crash: () => hp(mix(metal(2.4, 1.9, 0.002), vol(hiss(2.4, 2.4, 0.002), 0.35)), 3200),
  tom: () => mix(sweep(0.55, 175, 96, 16, 7), vol(hp(hiss(0.03, 160), 700), 0.18)),
  // ---- and the ones from the shrine
  taiko: () => mix(sweep(1.1, 98, 70, 20, 4.2, 1.7), vol(struck(0.5, 71, [[1.6, 0.5, 9], [2.3, 0.35, 13], [3.2, 0.2, 20]]), 0.7), vol(lp(hiss(0.05, 90), 1800), 0.8)),
  ki: () => mix(struck(0.16, 1180, [[1, 1, 48], [2.31, 0.6, 62], [3.7, 0.25, 90]], 0.0002), vol(hp(hiss(0.004, 700), 2000), 0.5)), // hyōshigi: the clappers that open a kabuki curtain
  suzu: () => { const hits = Array.from({ length: 26 }, (_, i) => [0.5 * (i / 26) ** 1.5, 3000 + 3600 * (noise() * 0.5 + 0.5), 0.4 + 0.6 * (1 - i / 26)]); return draw(0.95, t => { let y = 0; for (const [at, f, v] of hits) if (t > at) y += v * sin(TAU * f * (t - at)) * exp(-(t - at) * 26); return y; }); }, // a miko's cluster of bells
  gong: () => mix(struck(5, 87.31, [[1, 1, 0.75], [1.003, 0.6, 0.7], [1.5, 0.35, 1], [2, 0.5, 1.1], [2.67, 0.34, 1.5], [3.55, 0.26, 2], [4.4, 0.16, 3]], 0.006), vol(draw(5, t => (sin(TAU * 412 * t) + sin(TAU * 553 * t + 1) + sin(TAU * 731 * t + 2)) * min(1, t / 0.25) * exp(-t * 1.6)), 0.09)), // tuned to F
  clank: () => mix(struck(0.35, 520, [[1, 0.8, 20], [2.76, 0.6, 28], [4.1, 0.4, 36], [5.4, 0.3, 45]], 0.0003), vol(hiss(0.01, 400), 0.4)),
  drip: () => { let p = 0; return draw(0.09, t => { p += TAU * (900 + 1500 * (1 - exp(-t * 45))) / SR; return sin(p) * exp(-t * 48) * min(1, t / 0.002); }); },
  ghost: () => mix(vol(lp(hiss(0.05, 95), 700, 2), 2), struck(0.05, 92, [[1, 0.6, 60]])),
  mute: () => hp(lp(draw(0.045, t => noise() * exp(-t * 110) * min(1, t / 0.001)), 3800), 900), // a hand across all six strings
};
const STEPS = { ep: [ep, 41, 89, 4], bass: [bass, 27, 45, 3], pop: [pop, 38, 59, 3], gtr: [guitar, 54, 82, 4], koto: [koto, 55, 91, 4], chime: [chime, 67, 103, 4] };
for (const [name, [fn, lo, hi, by]] of Object.entries(STEPS)) for (let m = lo; m <= hi; m += by) BANK[name + m] = () => fn(mtof(m), m);
for (const [name, fn] of Object.entries(BANK)) BANK[name] = () => finish(fn());

// The recorded note nearest to midi m, and how fast to play it.
export function near(name, m) {
  const s = STEPS[name]; if (!s) return [name, 1];
  const k = min(s[2], max(s[1], s[1] + round((m - s[1]) / s[3]) * s[3]));
  return [name + k, 2 ** ((m - k) / 12)];
}

// ---------- loops and rooms (stereo pairs, or mono)

const loop = (sec, make) => { const d = make(sec); const n = round(0.05 * SR); for (let i = 0; i < n; i++) { const k = i / n; d[i] = d[i] * k + d[d.length - n + i] * (1 - k); } return finishLoop(d.subarray(0, d.length - n)); };
const finishLoop = d => { let p = 1e-9; for (const v of d) p = max(p, Math.abs(v)); return vol(d.slice(), 1 / p); };
export const LOOPS = {
  noise: () => [0, 1].map(() => draw(3, () => noise())),
  crackle: () => [loop(3, s => { let e = 0; return draw(s, () => (e = noise() > 0.9976 ? 0.65 + 0.35 * noise() : e * 0.992) * noise()); })], // fuses, cardboard, static
  vinyl: () => [loop(5, s => mix(vol(hp(draw(s, () => (noise() > 0.99985 ? noise() : 0)), 300), 1), vol(lp(draw(s, () => noise()), 900), 0.035)))],
  patter: () => [0, 1].map(() => loop(4, s => { // drops on tin, glass and paper
    const d = new Float32Array(round(s * SR));
    for (let k = 0; k < 420; k++) { const at = Math.floor((noise() * 0.5 + 0.5) * (d.length - 2600)), f = 1100 + 2600 * (noise() * 0.5 + 0.5) ** 2, v = 0.15 + 0.85 * (noise() * 0.5 + 0.5) ** 4; for (let i = 0; i < 2400; i++) d[at + i] += v * sin(TAU * f * (i / SR) * (1 + i / 9000)) * exp(-i / SR * (90 + f / 30)); }
    return d;
  })),
  // the city at night: a plate of noise that darkens as it dies, with a gap before the first echo
  room: () => [0, 1].map(() => { let y = 0; return vol(draw(2.3, t => { const at = t - 0.018; if (at < 0) return 0; y += (1 - exp(-TAU * (700 + 7500 * exp(-at * 2.6)) / SR)) * (noise() - y); return y * exp(-at * 2.9) * min(1, at / 0.004) * min(1, (2.3 - t) / 0.1); }), 1); }),
};

// Loaded as a worker (mixer.js), this file computes the lot off the main thread and posts it piece by piece, most needed first.
export const ORDER = [...Object.keys(LOOPS), ...Object.keys(BANK).sort((a, b) => /gong|suzu|taiko|koto/.test(a) - /gong|suzu|taiko|koto/.test(b))];
export const make = name => [(LOOPS[name] ?? BANK[name])()].flat();
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) for (const name of ORDER) { const data = make(name); postMessage({ name, data }, data.map(d => d.buffer)); }
