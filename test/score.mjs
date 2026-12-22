// Proofreads the score and the instruments (src/audio/score.js, bank.js): both are plain JS, so no browser is needed.
// Run: node test/score.mjs
import assert from 'node:assert/strict';
import { CH, SONG, GROOVE, FILLS, RIFF, ARPS, LEAP, snap, sing, chordsOf, tuneOf } from '../src/audio/score.js';
import { BANK, LOOPS, near, mtof, SR } from '../src/audio/bank.js';

// --- chords: a voicing sits in the middle of the keyboard, over its bass, all of it in the chord's own scale
for (const [name, c] of Object.entries(CH)) {
  assert.ok(c.bass >= 28 && c.bass <= 41, `${name}: bass ${c.bass}`);
  assert.ok(c.v.length === 4 && c.v.every((m, i) => m >= 55 && m <= 69 && (!i || m > c.v[i - 1])), `${name}: voicing ${c.v}`);
  for (const m of [...c.v, c.bass, ...c.sing]) assert.ok(c.scale.includes(m % 12), `${name}: ${m} is outside its scale`);
  assert.equal(new Set(c.sing).size, 5, `${name} sings five different notes`);
}

// --- every block: chords for each mood, no big jumps between them, and a tune that never leans on a wrong note
const clash = [];
for (const [sec, blocks] of Object.entries(SONG)) for (const [i, b] of blocks.entries()) for (const mood of [0, 2, 3]) {
  const ch = chordsOf(b, mood), mel = tuneOf(b, mood), flat = ch.flat();
  assert.ok(ch.length === b.ch.length && [1, 2, 4, 8].includes(ch.length) && flat.every(Boolean), `${sec}[${i}]: a chord is missing`);
  flat.forEach((c, k) => { // voice leading: each hand moves a third at most, and the four voices together less than an octave
    const n = flat[(k + 1) % flat.length], d = c.v.map((m, j) => Math.abs(m - n.v[j]));
    assert.ok(Math.max(...d) <= 5 && d.reduce((a, x) => a + x) <= 13, `${sec}[${i}] mood ${mood}: chord ${k} leaps ${d}`);
  });
  if (!mel) continue;
  assert.equal(mel.length, ch.length);
  mel.forEach((bar, n) => bar.forEach(([s, m, l], j) => {
    const c = ch[n][s >= 8 && ch[n][1] ? 1 : 0], p = snap(m, c.scale);
    assert.ok(Math.abs(p - m) <= 1, `${sec}[${i}] bar ${n}: note ${m} is far from the scale`);
    if (bar[j + 1]) assert.ok(s + l <= bar[j + 1][0], `${sec}[${i}] bar ${n}: notes overlap at ${s}`);
    if (l >= 4) for (const v of c.v) if (p - v === 13) clash.push(`${sec}[${i}] mood ${mood} bar ${n + 1}: ${p} grinds on ${v}`); // a minor ninth above a chord tone
  }));
}
assert.deepEqual(clash, []);

// --- home is only on the ground: no F chord over an F bass in the air until he's a dragon
for (const b of SONG.air) for (const mood of [0, 2]) assert.ok(!chordsOf(b, mood).flat().some(c => c === CH.F69 || c === CH.FM9), 'the tonic in mid-air');
assert.ok(SONG.air.some(b => chordsOf(b, 3).flat().includes(CH.F69)));
assert.equal(SONG.lounge[0].ch[0][0], CH.F69);
// --- the count-in and the shop's unfinished tune are the same three notes, and the chorus starts on the fourth
assert.equal(SONG.air[0].mel[0][0][1], LEAP[3]);
assert.deepEqual(SONG.lounge[0].mel[0].map(n => n[1] + 12), LEAP.slice(0, 3));
const leaps = mood => SONG.lounge.some(b => { const m = tuneOf(b, mood).flat().map(n => n[1] % 12).join(); return m.includes(LEAP.map(n => n % 12).join()); });
assert.ok(!leaps(0) && !leaps(1) && !leaps(2) && leaps(3), 'the shop finishes the leap only once he is a dragon');
assert.deepEqual(SONG.air[0].mel[7].slice(-3).map(n => n[1]), LEAP.slice(0, 3));

// --- patterns are a bar long and spelled with known letters
for (const [n, g] of Object.entries(GROOVE)) for (const [part, ok] of Object.entries({ kick: 'k.', snare: 'srcg.', hat: 'xoX.', bass: 'rRfag.', keys: 'xp.', gtr: 'xm.', taiko: 'Tt.' }))
  for (const p of g[part] ?? []) assert.ok(p.length === 16 && [...p].every(ch => ok.includes(ch)), `${n}.${part}: ${p}`);
for (const p of [...FILLS, ...ARPS]) assert.equal(p.length, 16);
assert.equal(RIFF.length, 32);

// --- helpers: snap() moves to the nearest member, sing() always climbs
for (const c of Object.values(CH)) {
  for (let m = 60; m < 90; m++) assert.ok(c.scale.includes(snap(m, c.scale) % 12) && Math.abs(snap(m, c.scale) - m) <= 1);
  for (let k = 0; k < 20; k++) { const m = sing(c, k); assert.ok(c.sing.includes(m % 12) && sing(c, k + 1) > m && m >= 72); }
}

// --- instruments: finite, full scale, silent at the end, in tune
let size = 0;
for (const [name, make] of [...Object.entries(BANK), ...Object.entries(LOOPS)]) for (const d of [make()].flat()) {
  let peak = 0; for (const v of d) { assert.ok(Number.isFinite(v), `${name} is not finite`); peak = Math.max(peak, Math.abs(v)); }
  assert.ok(peak > 0.3 && peak <= 1.0001, `${name}: peak ${peak}`);
  if (BANK[name]) assert.ok(Math.abs(d[0]) < 0.2 && Math.abs(d.at(-1)) < 1e-3, `${name} starts or ends with a click`);
  size += d.length * 4;
}
assert.ok(size < 25e6, `the bank takes ${size} bytes`);
const cents = (d, f) => { // pitch by autocorrelation over about 400 samples' worth of periods
  const n = Math.max(1, Math.round((400 * f) / SR)), L0 = (n * SR) / f, a = 2205; let best = -Infinity, at = 0;
  for (let L = L0 * 0.98; L < L0 * 1.02; L += 0.1) { const i0 = Math.floor(L), k = L - i0; let s = 0; for (let i = a; i < a + 9000; i++) s += d[i] * (d[i + i0] * (1 - k) + d[i + i0 + 1] * k); if (s > best) { best = s; at = L; } }
  return 1200 * Math.log2((n * SR) / at / f);
};
for (const inst of ['ep', 'bass', 'pop', 'gtr', 'koto', 'chime']) for (const m of [40, 57, 71, 90]) {
  const [key, rate] = near(inst, m), k = +key.match(/\d+$/)[0];
  assert.ok(BANK[key], `${key} is missing`);
  assert.ok(Math.abs(k + 12 * Math.log2(rate) - m) < 1e-9);
  assert.ok(Math.abs(cents(BANK[key](), mtof(k))) < 8, `${key} is out of tune`);
}
console.log(`score OK: ${Object.keys(CH).length} chords, ${Object.values(SONG).flat().length} blocks, ${Object.keys(BANK).length} instruments (${(size / 1e6).toFixed(0)} MB)`);
