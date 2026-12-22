// The sound effects: SFX[name](t, k). Whatever has a pitch takes it from the chord the band is on (harmony()), and whatever
// can wait a few hundredths of a second waits for the next thirty-second note (grid()), so playing the game plays along.
// Blows never wait: a pop, a landing or a crash sounds at once, and only its musical tail falls in with the beat.
import { ctx, B, rnd, pick, tone, hiss, hit, note, synth, duck, still, carve, mtof, PATCH } from './mixer.js';
import { S16, LEAP, CH, snap, sing } from './score.js';
import { harmony, grid, jump, wipeout, lift, peek } from './band.js';

let H = null; // the chord in force for the cue being played
const at = t => (H = harmony(t));
const n = (k, from = 72) => sing(H.c, k, from) + H.key;       // k-th step up the chord's five notes
const leap = i => snap(LEAP[i], H.c.scale) + H.key;           // the theme's notes, bent to fit the chord
const chimes = (t, m, v, o) => note('chime', t, m, v, { dest: B.bell, ...o });
const brass = (t, ms, v, hold, p = PATCH.brass) => synth(t, ms, v, hold, p, B.bell);
const thud = (t, f, v, d) => tone(t, f, v, d, { f1: f * 0.42, gt: d * 0.55 });
const spread = () => rnd(-0.6, 0.6);

// off a wet street: a slap of water, then drops
function splash(t, v, drops, f = 1800) {
  hiss(t, v, 0.004, 0.24, { f: f * 1.5, f1: f, f2: f * 0.35, q: 0.7 });
  for (let j = 0; j < drops; j++) hit('drip', t + 0.03 + rnd(0, 0.3), v * rnd(0.2, 0.5), { rate: rnd(0.8, 2.2), p: spread() });
}

let lit = 0, litT = -9;                    // lanterns taken in a row, and when
const FANFARE = [[0, 0], [2, 1], [3, 2], [4, 3]]; // [sixteenth, step]: da, da-da-daaa

export const SFX = {
  // ---------- menus: wood, paper and the piano in the corner
  tap: t => { at(t); hit('ki', t, 0.1, { rate: 1.7 * rnd(0.97, 1.03) }); note('ep', t, n(pick([1, 2, 3])), 0.13, { dest: B.bell, hold: 0.12 }); },
  deny: t => { at(t); hit('ghost', t, 0.5); note('gtr', t, H.c.bass + H.key + 24, 0.3, { hold: 0.06 }); note('gtr', t + 0.1, H.c.bass + H.key + 23, 0.3, { hold: 0.09 }); },
  buy: (t, k) => { // ka-ching, then the chord rolled out like a banknote; dearer things roll further
    at(t); duck(0.6, 0.25, 0.4);
    hit('ki', t, 0.3, { rate: 1.2 }); hit('suzu', t + 0.05, 0.16);
    const N = 5 + Math.round(5 * k), b = grid(1, t + 0.07);
    for (let j = 0; j < N; j++) { note('koto', b + j * S16 / 2, n(j, 67), 0.3 - 0.012 * j); chimes(b + j * S16 / 2, n(j, 79), 0.1 + 0.05 * (j / N), { p: j / N - 0.4 }); }
    H.c.v.forEach(m => note('ep', b + N * S16 / 2, m + 12 + H.key, 0.16, { dest: B.bell }));
    for (let j = 0; j < 4 + 8 * k; j++) chimes(b + N * S16 / 2 + 0.05 + rnd(0, 0.5), n(Math.floor(rnd(5, 11))), 0.035, { p: spread() }); // small change
  },
  tally: (t, k) => { // the results: a note for every line of the bill, on the beat of its appearing (ui.js: 350 ms, then every 160)
    at(t);
    for (let j = 0; j < k; j++) { const x = t + 0.35 + 0.16 * j; at(x); hit('ki', x, 0.09, { rate: 1.5 }); chimes(x, n(j, 67), 0.13); }
    const x = grid(2, t + 0.35 + 0.16 * k + 0.55); at(x); H.c.v.forEach(m => note('ep', x, m + 12 + H.key, 0.15, { dest: B.bell })); chimes(x, n(3, 79), 0.15); hit('suzu', x, 0.1);
  },

  // ---------- the launch
  go: t => { hit('ki', t, 0.5); hit('ki', t + 0.11, 0.3, { rate: 1.03 }); hiss(t, 0.3, 0.16, 0.5, { f: 300, f1: 1500, f2: 500, p: -0.5, p1: 0.3 }); thud(t, 90, 0.4, 0.3); },
  count: (t, i) => { // three, two, one: the first three notes of the theme. The fourth is the player's
    at(t); hit('ki', t, 0.34 + 0.13 * i, { dest: B.bell, rate: 1 + 0.06 * i });
    chimes(t, LEAP[i] + H.key, 0.2 + 0.05 * i); note('koto', t, LEAP[i] + H.key - 12, 0.32 + 0.06 * i, { dest: B.bell });
  },
  pop: (t, k) => { // k: 0 mistimed, 1 clean, 2 perfect
    hit('kick', t, k ? 0.75 : 0.45, { rate: k ? 1.12 : 0.8, lp: k ? 0 : 500 });
    if (!k) { hiss(t, 0.3, 0.003, 0.12, { f: 700, f2: 250, q: 1 }); return tone(t, 190, 0.2, 0.16, { f1: 120 }); }
    tone(t, 210, 0.42, 0.11, { f1: 680, gt: 0.06 }); hiss(t, 0.26, 0.001, 0.05, { type: 'highpass', f: 2800, q: 0 });
    if (k < 2) return;
    let d = grid(2, t); if (d - t > 0.15) d = t;            // the downbeat it was aimed at is a few hundredths away
    H = harmony(d); lift(); duck(0.45, 0.16, 0.35);
    tone(t, 62, 0.6, 0.5, { f1: 38, gt: 0.4 }); hit('crash', d, 0.24, { p: -0.3 }); hit('suzu', d, 0.22, { dest: B.bell });
    brass(d, H.c.v.map(m => m + 12 + H.key), 0.07, 0.32); chimes(d, leap(3), 0.3); chimes(d, leap(3) + 12, 0.16);
    for (let j = 0; j < 6; j++) chimes(d + (j + 1) * S16 / 2, n(j, 84), 0.13 - 0.012 * j, { p: j % 2 ? 0.6 : -0.6 });
  },
  launch: (t, k) => { // the ground drops away
    hiss(t, 0.42 * k, 0.16, 0.9, { f: 260, f1: 2600, f2: 500, q: 0.9, p: -0.4, p1: 0.4 });
    tone(t, 55, 0.4 * k, 0.6, { a: 0.02, f1: 34, gt: 0.5 });
  },
  flip: (t, k) => { // each turn of the same jump a step higher
    at(t); hiss(t, 0.5, 0.09, 0.2, { f: 450, f1: 2300 + 350 * k, f2: 700, q: 1.8, p: -0.7, p1: 0.7 });
    const b = grid(0.5, t); note('koto', b, n(2 * k, 67), 0.55, { dest: B.bell, bend: -0.03 }); note('koto', b + S16 / 2, n(2 * k + 1, 67), 0.48, { dest: B.bell });
  },

  // ---------- things in the sky
  coin: t => { // lanterns in a row climb the chord, one thirty-second at a time; every fifth opens into a third
    lit = t - litT < 1.1 ? lit + 1 : 0; const b = Math.max(grid(0.5, t), litT + S16 / 2); litT = b;
    if (b - t > 0.4) return; // a burst is already queued: drop extras
    H = harmony(b);
    const k = lit < 12 ? lit : 7 + (lit % 5), v = 0.34 * rnd(0.88, 1.08), p = 0.35 * Math.sin(lit * 1.3);
    chimes(b, n(k, 72), v, { p, bend: rnd(-0.002, 0.002) }); if (k < 8) chimes(b + 0.004, n(k, 72) + 12, v * 0.3, { p: -p });
    if (lit % 5 === 4) { chimes(b, n(k + 2, 72), v * 0.7, { p: -p }); hit('suzu', b, 0.09); }
    carve(-8, 0.08, 0.2);
  },
  ring: t => { // a kick of speed: the whole chord goes by at once
    at(t); duck(0.62, 0.1, 0.3); thud(t, 120, 0.55, 0.3);
    hiss(t, 0.4, 0.07, 0.5, { f: 600, f1: 5000, f2: 900, q: 1.2, p: -0.6, p1: 0.6 });
    const b = grid(0.5, t); for (let j = 0; j < 6; j++) chimes(b + j * S16 / 4, n(j, 79), 0.17 - 0.01 * j, { p: -0.6 + 0.24 * j });
    brass(b, [H.c.v[1], H.c.v[3]].map(m => m + 12 + H.key), 0.05, 0.12);
  },
  splash: (t, k) => { splash(t, 0.32 * k, 7, 1500); hiss(t, 0.3 * k, 0.05, 0.6, { f: 400, f1: 2400, f2: 900, q: 0.6 }); thud(t, 85, 0.35 * k, 0.35); }, // into a rising fall
  climb: (t, k) => { // a note every few metres. The first four are the theme's: he's a carp in a waterfall, after all
    const b = grid(0.5, t); H = harmony(b); const m = k < 4 ? leap(k) : n(k < 11 ? k - 4 : 5 + (k % 3), 82), v = Math.min(0.6, 0.44 + 0.02 * k);
    note('koto', b, m, v, { dest: B.bell, bend: -0.02 }); chimes(b, k < 5 ? m + 12 : m, v * 0.35, { p: spread() }); hit('drip', b, 0.14, { rate: 1 + 0.08 * Math.min(k, 6), p: spread() });
  },
  surface: t => { splash(t, 0.26, 9, 2600); hiss(t, 0.24, 0.05, 0.5, { type: 'highpass', f: 1500, f1: 4200, q: 0 }); }, // out of the top of it
  full: t => { // all the water had to give
    const b = grid(1, t); H = harmony(b); duck(0.6, 0.15, 0.3); lift();
    brass(b, H.c.v.map(m => m + 12 + H.key), 0.055, 0.28); hit('suzu', b, 0.24, { dest: B.bell });
    for (let j = 0; j < 5; j++) chimes(b + j * S16 / 2, n(j + 3, 79), 0.16, { p: 0.5 - 0.25 * j });
  },
  board: (t, k) => { // a dragon takes your weight
    at(t); duck(0.35, 0.2, 0.4); hit('taiko', t, 0.95); hit('taiko', t + S16, 0.4, { rate: 1.3, p: 0.4 }); thud(t, 70, 0.6, 0.6);
    hit('gong', t, 0.3, { dest: B.bell, rate: 2 ** (H.key / 12), hold: 1.6 }); hiss(t, 0.32, 0.12, 0.9, { f: 250, f1: 1500, f2: 400, q: 0.9 });
    const b = grid(2, t); if (k > 1) { H = harmony(b); for (let j = 0; j < 5; j++) note('koto', b + j * S16 / 2, n(j, 65), 0.36, { dest: B.bell }); hit('suzu', b, 0.2, { dest: B.bell }); }
  },

  // ---------- coming down: butter melts, clean thumps, sketchy scrapes, hard clanks
  butter: (t, k) => {
    const b = grid(2, t); duck(0.55, 0.2, 0.5);
    tone(t, 74, 0.55, 0.42, { a: 0.008, f1: 41, gt: 0.3 }); hiss(t, 0.26, 0.03, 0.7, { f: 3600, f1: 1900, f2: 700, q: 0.5 }); splash(t, 0.1 + 0.1 * k, 5, 2600);
    H = { ...harmony(b), c: CH.F69 }; // home
    H.c.v.forEach((m, i) => note('ep', b + i * 0.012, m + 12 + H.key, 0.24, { dest: B.bell })); for (let j = 0; j < 8; j++) chimes(b + j * S16 / 2, n(j, 77), 0.15 - 0.012 * j, { p: -0.7 + 0.2 * j });
  },
  clean: (t, k) => {
    hit('kick', t, 0.45 + 0.4 * k, { rate: 0.85 }); thud(t, 110, 0.35 + 0.35 * k, 0.22); splash(t, 0.2 + 0.2 * k, 4 + Math.round(4 * k));
    const b = grid(2, t); H = { ...harmony(b), c: CH.F69 }; note('ep', b, n(1, 65), 0.26, { dest: B.bell }); note('ep', b, n(3, 65), 0.26, { dest: B.bell });
  },
  sketchy: (t, k) => { // edge first: it judders, and the note goes sour
    thud(t, 130, 0.45, 0.16); for (let j = 0; j < 7; j++) hiss(t + j * rnd(0.035, 0.05), 0.6 * (1 - j / 9), 0.004, 0.05, { f: rnd(1300, 2300), f2: 700, q: 3.5, p: spread() * 0.5 });
    splash(t + 0.05, 0.22 + 0.1 * k, 4, 1300); note('gtr', t + 0.05, 65, 0.4, { bend: -0.06, hold: 0.3 }); note('gtr', t + 0.05, 66, 0.26, { bend: 0.04, hold: 0.3 });
  },
  hard: (t, k) => {
    duck(0.3, 0.18, 0.5); hit('taiko', t, 0.9, { rate: 0.8 }); thud(t, 82, 0.75, 0.42); hit('clank', t + 0.012, 0.34, { rate: rnd(0.9, 1.05) }); hit('clank', t + 0.13, 0.14, { rate: 1.3, p: 0.4 });
    hiss(t, 0.4, 0.002, 0.35, { type: 'lowpass', f: 1100, f2: 180, q: 0 }); splash(t, 0.3 + 0.1 * k, 9, 1200);
  },
  crash: t => { // the band stops like a record with a hand on it, and only the street is left
    wipeout(); still(0.35, 1.2, 0.8); hit('snare', t, 0.5, { rate: 0.7 }); hiss(t, 0.3, 0.05, 1.4, { f: 2200, f1: 1300, f2: 350, q: 0.5 });
    [0, 0.2, 0.37, 0.6, 0.78].forEach((dt, j) => { const v = 1 - j * 0.17, p = 0.5 * (j % 2 ? 1 : -1) * (j / 4); thud(t + dt, rnd(75, 120), 0.75 * v, 0.28); splash(t + dt, 0.3 * v, 3, rnd(900, 1700)); if (j % 2) hit('clank', t + dt, 0.24 * v, { rate: rnd(0.8, 1.5), p }); else hit('tom', t + dt, 0.35 * v, { rate: rnd(0.7, 1.1), p }); });
    hit('clank', t + 1.12, 0.1, { rate: 1.9, p: 0.5 }); [1.45, 1.72, 2.05].forEach((dt, j) => hit('drip', t + dt, 0.22, { rate: 1.1 - 0.12 * j, dest: B.bell })); // ...drip
  },
  stall: t => { at(t); duck(0.7, 0.3, 0.4); [6, 5, 3].forEach((k, j) => note('ep', t + j * 0.11, H.c.bass + H.key + 24 + k, 0.3, { bend: -0.03, hold: 0.12 })); hiss(t, 0.34, 0.02, 0.45, { f: 520, f2: 140, q: 1.5 }); },
  low: t => { at(t); const m = n(0, 84); [0, 0.13].forEach(dt => tone(t + dt, mtof(m), 0.26, 0.08, { type: 'square', lp: 3200 })); }, // booster nearly out
  dry: t => { hiss(t, 0.8, 0.004, 0.3, { f: 900, f2: 200, q: 1.5 }); [0.06, 0.15, 0.27].forEach((dt, j) => hiss(t + dt, 0.6 - 0.14 * j, 0.004, 0.06, { f: 500 - 90 * j, q: 2 })); },
  ignite: t => { duck(0.6, 0.08, 0.25); hiss(t, 0.5, 0.008, 0.45, { type: 'lowpass', f: 260, f1: 3200, f2: 350, q: 1 }); thud(t, 105, 0.7, 0.35); hiss(t, 0.2, 0.001, 0.06, { type: 'highpass', f: 3500, q: 0 }); },

  // ---------- stingers, in the chord and on the beat of whatever is playing
  milestone: (t, k) => { // k: how many so far. Further out they grow: more notes, then a drum, then brass
    const b = grid(2, t); H = harmony(b); carve(-6, 0.3, 0.3); const N = Math.min(6, 3 + (k >> 2));
    for (let j = 0; j < N; j++) chimes(b + j * S16, n(j + 1, 77), 0.2, { p: j % 2 ? 0.4 : -0.4 }); chimes(b + N * S16, n(N + 1, 77), 0.26);
    if (k > 5) { hit('taiko', b, 0.5); hit('taiko', b + N * S16, 0.6); } if (k > 7) brass(b + N * S16, H.c.v.map(m => m + 12 + H.key), 0.05, 0.4);
  },
  record: t => {
    const b = grid(4, t); H = harmony(b); duck(0.6, 0.5, 0.4, Math.max(t, b - 0.02));
    for (const [s, k] of FANFARE) brass(b + s * S16, [n(k, 72), n(k, 72) - 12, n(k + 2, 72)], 0.062, k < 3 ? 0.08 : 0.6);
    hit('crash', b + 4 * S16, 0.26); hit('kick', b + 4 * S16, 0.6); hit('suzu', b + 4 * S16, 0.22, { dest: B.bell }); for (let j = 0; j < 7; j++) chimes(b + (4 + j / 2) * S16, n(j + 2, 84), 0.1, { p: spread() });
  },
  best: t => { const b = grid(4, t); H = harmony(b); LEAP.forEach((m, i) => { const x = b + 2 * i * S16; H = harmony(x); brass(x, [leap(i), leap(i) - 12], 0.06, i < 3 ? 0.16 : 0.8); chimes(x, leap(i) + 12, 0.14); }); hit('suzu', b + 6 * S16, 0.24, { dest: B.bell }); }, // the results of a record: the theme, finished for once
  win: (t, k, g) => { // ♭VI, ♭VII, home
    const T = jump('finale', g), key = peek().key; duck(0.8, 1.6, 0.6);
    [[0, CH.DbM9], [8, CH.EbM9], [16, CH.F69]].forEach(([s, c], i) => { const x = T + s * S16; brass(x, c.v.map(m => m + key + (i === 2 ? 12 : 0)), 0.075, i < 2 ? 0.75 : 1.7); hit('taiko', x, 0.9, { rate: 0.85 }); if (i < 2) hit('taiko', x + 6 * S16, 0.5); });
    H = { c: CH.F69, key }; hit('crash', T + 16 * S16, 0.4); hit('gong', T + 16 * S16, 0.35, { dest: B.bell, rate: 2 ** (key / 12) }); for (let j = 0; j < 14; j++) chimes(T + (16 + j / 2) * S16, n(j, 72), 0.14, { p: spread() });
  },
  awaken: (t, k, g) => { // the reveal. A strike and a gong, and the band is gone; one flute has the theme, and stops short of
    // the last note, as ever. Then the sky changes key under it, and the note comes.
    const T = jump('gate', g), key = peek().key, bar = 16 * S16, big = T + 2 * bar; duck(0.02, 0.35, 0.8); still(0.12, bar * 1.6, 0.5);
    SFX.thunder(t, 2); hit('gong', t, 0.75, { dest: B.bell, rate: 2 ** ((key - 5) / 12) }); hit('suzu', t + 0.1, 0.3, { dest: B.bell }); tone(t, 49, 0.4, 1.6, { a: 0.02, f1: 36.7, gt: 0.6 });
    [[5, 0, 3], [8, 1, 3], [11, 2, 18]].forEach(([s, i, l], j) => synth(T + s * S16, [LEAP[i] + key], 0.17, l * S16, PATCH.flute, B.bell, { from: j ? LEAP[i - 1] + key : 0 }));
    [[bar, CH.DbM9], [bar * 1.5, CH.EbM9]].forEach(([d, c], i) => { synth(T + d, [c.bass + 12, ...c.v].map(m => m + key), 0.045 + 0.02 * i, bar / 2, { ...PATCH.swell, a: 0.5, fa: 0.8 }, B.bell); hit('taiko', T + d, 0.8, { rate: 0.8 }); });
    for (let j = 0; j < 16; j++) { const s = 31.4 - 13 * (1 - j / 16) ** 1.6; hit('taiko', T + s * S16, 0.12 + 0.035 * j, { rate: 1.2, p: j % 2 ? 0.5 : -0.5 }); } // a roll that gathers itself
    hiss(T + bar, 0.34, bar - 0.05, 0.12, { f: 260, f1: 6500, f2: 900, q: 0.8 });
    hit('gong', big, 0.6, { dest: B.bell, rate: 2 ** (key / 12) }); hit('crash', big, 0.5); hit('kick', big, 0.9); tone(big, mtof(29 + key), 0.5, 1.8, { a: 0.01 });
    brass(big, [CH.F69.bass + 24, ...CH.F69.v.map(m => m + 12)].map(m => m + key), 0.085, 2.4); H = { c: CH.F69, key };
    for (let j = 0; j < 24; j++) chimes(big + j * S16 / 2, n(j % 13, 72), 0.16 * (1 - j / 30), { p: Math.sin(j) * 0.8 });
  },

  // ---------- weather. k > 1.5: right on top of you, so a crack first; otherwise it rolls in from somewhere over the bay
  thunder: (t, k) => {
    const near = k > 1.5, v = near ? 1 : 0.7 + 0.6 * k, side = spread();
    if (near) { duck(0.4, 0.3, 0.8); for (let j = 0; j < 6; j++) hiss(t + j * rnd(0.012, 0.04), 0.6 * (1 - j / 8), 0.001, rnd(0.04, 0.16), { type: 'highpass', f: rnd(1200, 3200), q: 0, p: spread() * 0.6 }); thud(t, 74, 0.85, 0.7); }
    let d = near ? 0.05 : 0; // the roll: overlapping swells, each further off, darker and lower than the last
    for (let j = 0; j < (near ? 7 : 5); j++) { hiss(t + d, 0.62 * v * (1 - j * 0.12) * rnd(0.7, 1), rnd(0.05, 0.22), rnd(0.9, 1.9), { type: 'lowpass', f: 420 - 40 * j, f1: 260 - 25 * j, f2: 55, q: 0, p: side, p1: -side * 0.6 }); d += rnd(0.16, 0.5); }
    hiss(t, 0.45 * v, 0.3, 3.2, { type: 'lowpass', f: 90, f1: 80, f2: 40, q: 2 });
  },
};
// ---------- small change of the street, set off by foley.js
export const squeak = (t, v) => tone(t, rnd(620, 900), 0.09 * v, rnd(0.06, 0.12), { type: 'triangle', f1: rnd(1000, 1500), gt: 0.07, p: rnd(-0.3, 0.3) }); // a rubber koi
export const seam = (t, v) => { hit('rim', t, 0.16 * v, { rate: rnd(0.55, 0.62) }); hit('rim', t + 0.035, 0.1 * v, { rate: rnd(0.62, 0.7) }); }; // wheels over a join
export const flap = (t, v) => hiss(t, 0.2 * v, 0.004, rnd(0.04, 0.09), { f: rnd(280, 520), q: 1.4, p: rnd(-0.3, 0.3) }); // wet cardboard; canvas in the wind
export const crossing = (t, v) => { for (let j = 0; j < 14; j++) { const x = t + j * 0.42; for (const f of [610, 742]) tone(x, f, 0.02 * v * Math.sin(Math.PI * (j + 1) / 15), 0.36, { type: 'triangle', lp: 1500, dest: B.bell, p: 0.6 }); } hiss(t + 1.5, 0.05 * v, 2, 2.6, { type: 'lowpass', f: 200, f1: 700, f2: 160, q: 0, p: 0.9, p1: -0.4 }); }; // kan, kan, kan: a level crossing, and the last train
