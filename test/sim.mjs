// Headless physics checks + a bot pilot for tuning distances and the economy.
// Run: node test/sim.mjs            (asserts + loadout table)
//      node test/sim.mjs progress   (also simulates whole playthroughs, by two kinds of player)
import assert from 'node:assert/strict';
import { makeTerrain, newRider, step, pickup, DT, G, SWIM, wrap } from '../src/physics.js';
import { makeSky, water, FIRST_FALL, GATE_X } from '../src/sky.js';
import { TRACKS, loadoutStats, newSave, nextTier, buy, payout, GOAL, progress, stage, weather, DRIFT } from '../src/items.js';

const T = makeTerrain();

// --- terrain sanity: derivatives agree with finite differences, surface continuous except at the lip
for (let x = -130; x < 3000; x += 0.37) {
  if (Math.abs(x) < 0.02) continue;
  const e = 1e-4, a = T.at(x), h = a.h, d1 = a.d1, d2 = a.d2;
  const fd1 = (T.h(x + e) - T.h(x - e)) / (2 * e), fd2 = (T.h(x + e) - 2 * h + T.h(x - e)) / (e * e);
  assert.ok(Math.abs(fd1 - d1) < 1e-3, `slope mismatch at ${x}: ${fd1} vs ${d1}`);
  assert.ok(Math.abs(fd2 - d2) < 0.05, `curvature mismatch at ${x}: ${fd2} vs ${d2}`);
  assert.ok(Math.abs(T.h(x + 0.01) - h) < 0.02 || (x < 0 && x + 0.01 >= 0), `terrain jump at ${x}`);
  assert.ok(Math.abs(Math.atan(d1)) < 40 * Math.PI / 180, `too steep at ${x}`);
}

// --- energy: frictionless, dragless slide from gate h must reach the lip at sqrt(2gh)
{
  const st = { ...loadoutStats(newSave().levels), mu: 0, cda: 0 };
  const flat = { ...T, powder: () => 0 };
  const r = newRider(flat, st); r.s = 0;
  const ev = [];
  while (!r.launched && r.t < 30) step(r, {}, st, flat, ev);
  const ideal = Math.sqrt(2 * G * st.gateH);
  assert.ok(Math.abs(Math.hypot(r.vx, r.vy) - ideal) / ideal < 0.01, `energy drift: ${Math.hypot(r.vx, r.vy)} vs ${ideal}`);
}

// --- unpowered flight can never gain energy, whatever the pilot does (lift is applied as a pure rotation)
for (const gl of [1, 2, 3, 4, 5]) {
  const st = loadoutStats({ ...newSave().levels, glider: gl });
  const r = newRider(T, st);
  Object.assign(r, { x: 100, y: 400, vx: 30, vy: 0, a: 0, ground: false, launched: true });
  let seed = gl, inp = { up: false, down: false };
  const E = () => 0.5 * (r.vx ** 2 + r.vy ** 2) + G * r.y;
  for (let i = 0; i < 240 * 20; i++) {
    if (i % 30 === 0) { seed = (seed * 16807) % 2147483647; inp = { up: seed % 3 === 0, down: seed % 3 === 1 }; }
    const e0 = E();
    step(r, inp, st, T, []);
    if (r.ground) break;
    assert.ok(E() <= e0 + 1e-6, `glider ${gl} gained energy at step ${i}: ${E() - e0}`);
  }
}

// --- the sky: same run number, same sky; falls in order and apart; dragon tracks smooth, clear of the street, and kicking up
for (const seed of [1, 2, 7, 40, 1000]) {
  const S = makeSky(seed, T), again = makeSky(seed, T), bare = s => JSON.stringify([s.falls, s.items, s.rides.map(d => [d.x0, d.x1, d.h(d.x1)])]);
  assert.equal(bare(S), bare(again), `sky ${seed} is not deterministic`);
  assert.equal(S.falls[0].x, FIRST_FALL);
  assert.equal(S.falls.filter(f => f.gate).length, 1, 'exactly one Dragon Gate');
  assert.equal(S.falls.find(f => f.gate).x, GATE_X);
  S.falls.forEach((f, i) => i && assert.ok(f.x - f.hw > S.falls[i - 1].x + S.falls[i - 1].hw + 20, `falls ${i - 1} and ${i} of sky ${seed} crowd each other`));
  assert.ok(S.items.every((it, i) => it.id === i && (!i || it.x >= S.items[i - 1].x) && it.y > T.h(it.x) + 1), 'pickups must be sorted and above the street');
  for (const D of S.rides) {
    for (let x = D.x0 + 0.1; x < D.x1 - 0.1; x += 0.7) {
      const e = 1e-3, { h, d1, d2 } = D.at(x); // (at() reuses its object)
      assert.ok(Math.abs((D.h(x + e) - D.h(x - e)) / (2 * e) - d1) < 1e-3, `dragon slope mismatch at ${x}`);
      assert.ok(Math.abs((D.h(x + e) - 2 * h + D.h(x - e)) / (e * e) - d2) < 0.05, `dragon curvature mismatch at ${x}`);
      assert.ok(h > T.h(x) + 8, `the dragon at ${D.x0.toFixed(0)} scrapes the street at ${x.toFixed(0)}`);
    }
    assert.ok(D.kick > 0.25, 'a dragon must end looking up');
  }
}

// --- a rising fall pays once, and never more than SWIM · pays, however it's flown: wild inputs, bobbing in and out,
// and coming back around for more. (Drag and lift can only take energy away, so any gain at all is the water's; a butter landing's
// speed bonus is the ground's, so the touchdown step doesn't count.)
for (const gl of [0, 1, 2, 3, 4, 5]) for (const wild of [false, true]) {
  const S = makeSky(3, T), f = S.falls[4], st = loadoutStats({ ...newSave().levels, glider: gl }), r = newRider(T, st), empty = { ...S, rides: [], fallAt: () => f };
  Object.assign(r, { ground: false, launched: true });
  let seed = 11 + gl, inp = { up: true }, gained = 0;
  for (let visit = 0; visit < 6; visit++) {
    Object.assign(r, { x: f.x - f.hw - 5, y: f.y + 12, vx: 24, vy: 4, a: 0.2, w: 0 });
    for (let i = 0; i < 240 * 8 && !r.ground; i++) {
      if (wild && i % 20 === 0) { seed = (seed * 16807) % 2147483647; inp = { up: seed % 3 > 0, down: seed % 5 === 0 }; }
      const e0 = 0.5 * (r.vx ** 2 + r.vy ** 2) + G * r.y;
      step(r, inp, st, T, [], empty);
      if (!r.ground) gained += Math.max(0, 0.5 * (r.vx ** 2 + r.vy ** 2) + G * r.y - e0);
    }
    Object.assign(r, { ground: false, crashed: false, done: false });
  }
  assert.ok(gained <= SWIM * f.pays * 1.02, `glider ${gl} got ${(gained / G).toFixed(1)} m out of a fall good for ${(SWIM * f.pays / G).toFixed(1)}`);
  if (gl && !wild) assert.ok(gained > SWIM * f.pays * 0.4, `glider ${gl} only got ${(gained / G).toFixed(1)} m by holding ↑ in a fall`);
}

// --- touching down in the water ends the swim: no push, sound or spray left running along the street
{
  const S = makeSky(3, T), f = S.falls[1], st = loadoutStats({ ...newSave().levels, glider: 2 }), r = newRider(T, st), ev = [];
  Object.assign(r, { x: f.x, y: T.h(f.x) + 6, vx: 14, vy: -6, a: 0, ground: false, launched: true });
  for (let i = 0; i < 240 * 3 && r.jump == null; i++) step(r, { up: i < 12 }, st, T, ev, S);
  assert.ok(r.jump != null && r.ground && !r.fall && r.swim === 0 && ev.filter(e => e.type === 'fall').length === 1, `landing in a fall left it running: ${ev.map(e => e.type)}`);
}

// --- dragons: come down on one, get carried to its head, pop off it like the lip; each carries you once
{
  const S = makeSky(3, T), D = S.rides[0], st = loadoutStats({ ...newSave().levels, glider: 2 });
  for (const v of [9, 20, 45]) {
    const r = newRider(T, st), ev = [], x = D.x0 + 25, inp = {};
    Object.assign(r, { x, y: D.h(x) + 2, vx: v, vy: -3, a: 0, ground: false, launched: true });
    let ticks = 0;
    for (; ticks < 240 * 12 && !ev.some(e => e.type === 'pop'); ticks++) { if (r.ride && r.x > D.x1 - 0.06 * r.s) inp.jump = true; step(r, inp, st, T, ev, S); }
    const pop = ev.find(e => e.type === 'pop');
    assert.ok(ev.some(e => e.type === 'board') && pop?.ride && pop.perfect && !r.crashed, `riding a dragon from ${v} m/s went wrong: ${ev.map(e => e.type)}`);
    assert.ok(r.vy > 6 && r.jump == null, 'a dragon must throw you up, and must not count as touching down');
    Object.assign(r, { x, y: D.h(x) + 2, vx: v, vy: -3, a: 0 }); ev.length = 0;
    for (let i = 0; i < 240; i++) step(r, {}, st, T, ev, S);
    assert.ok(!ev.some(e => e.type === 'board'), 'a dragon carried the same rider twice');
  }
}

// --- a late (coyote) pop latches ↑ like a pop on the snow: holding that tap must not pitch the nose up
{
  const st = loadoutStats(newSave().levels);
  const r = newRider(T, st), inp = { up: false, down: false, boost: false, jump: false }, ev = [];
  while (!r.launched) step(r, inp, st, T, ev);
  const a0 = r.a;
  inp.up = inp.jump = true; // ↑ pressed just after the lip and held for a 0.15 s tap
  for (let i = 0; i < 36; i++) step(r, inp, st, T, ev);
  assert.ok(ev.some(e => e.type === 'pop' && e.late), 'late pop did not fire');
  assert.ok(Math.abs(r.a - a0) < 1e-3, `late-pop tap pitched the nose by ${((r.a - a0) * 180 / Math.PI).toFixed(1)}°`);
}

// --- economy: a first run with no input at all pays for the cheapest first item within 2 runs
{
  const st = loadoutStats(newSave().levels), r = newRider(T, st);
  while (!r.done && !(r.jump != null && r.t - r.landT > 2.2)) step(r, {}, st, T, []);
  const pay = payout({ ...r, dist: r.jump ?? 0, lanterns: 0, rings: 0 }, 1, 0).total;
  const cheapest = Math.min(...TRACKS.map(t => t.tiers[1].price));
  assert.ok(2 * pay >= cheapest, `a no-input first run pays ¥${pay}: the first item (¥${cheapest}) takes more than 2 runs`);
}

// --- the koi → dragon drift: 0 at the start, 1 fully upgraded, every purchase moves it on, stages and weather follow
{
  const s = newSave();
  assert.equal(progress(s.levels), 0);
  assert.equal(stage(0), 0);
  assert.ok(DRIFT.every(([at], i) => i === 0 || at > DRIFT[i - 1][0]) && DRIFT.at(-1)[0] < 1, 'drift thresholds must ascend below 1');
  assert.ok(DRIFT.length <= 15, 'group 0 of the rider mesh has 16 tiers: the base look plus 15 stages');
  let p = 0, st0 = 0;
  for (const t of TRACKS) for (let i = 1; i < t.tiers.length; i++) {
    s.levels[t.id] = i;
    const q = progress(s.levels);
    assert.ok(q > p, `buying ${t.tiers[i].name} did not move the drift on`);
    p = q;
  }
  assert.ok(Math.abs(p - 1) < 1e-9, `fully upgraded drift is ${p}, not 1`);
  for (let q = 0; q <= 1; q += 0.05) {
    const w = weather(q), k = stage(q);
    assert.ok(k >= st0 && [w.petals, w.rain, w.storm].every(v => v >= 0 && v <= 1), `stage/weather out of range at ${q}`);
    st0 = k;
  }
  assert.deepEqual(weather(0.1, true), weather(1), 'a dragon always flies in the full storm');
}

// --- bot pilot -----------------------------------------------------------------------------
// Tucks, pops at the lip, then flies one simple strategy: hands-off (the landing assist lines it up), or
// hold a fixed attitude; boosters burn at a fixed climb angle. 'best' tries them all and keeps the longest
// clean-ish jump (memoized per loadout), which approximates a player who has learned the loadout.
function flyOnce(levels, att, boostAtt, trace) {
  const st = loadoutStats(levels);
  const r = newRider(T, st);
  const inp = { up: false, down: false, boost: false, jump: false };
  const ev = [], log = [];
  while (!r.done && !(r.jump != null && r.t - r.landT > 2.5)) { // a run ends 2.5 s after the jump lands
    inp.up = inp.down = inp.boost = false;
    if (r.ground) {
      inp.down = !r.launched;
      if (!r.launched && r.x > -1.2 && r.x < 0) inp.jump = true;
    } else if (r.launched) {
      let target = att;
      if (r.fuel > 0 && st.thrust) { target = boostAtt; inp.boost = true; }
      const alt = r.y - T.h(r.x), tImp = alt / Math.max(0.5, -r.vy);
      if (target != null && tImp > 0.6) { const err = wrap(target - r.a); inp.up = err > 0.02; inp.down = err < -0.02; }
    }
    step(r, inp, st, T, ev);
    if (trace && Math.round(r.t / DT) % 6 === 0) log.push([r.t.toFixed(2), r.x.toFixed(1), r.y.toFixed(1), Math.hypot(r.vx, r.vy).toFixed(1), r.ground ? 'G' : 'A'].join('\t'));
  }
  return { dist: r.jump ?? 0, landX: r.jump ?? 0, airtime: r.airtime, maxAlt: r.maxAlt, maxSpeed: r.maxSpeed,
    flips: r.flips, landing: r.landing, lanterns: 0, rings: 0, t: r.t, lip: ev.find(e => e.type === 'launch')?.speed ?? 0, log, st };
}
const memo = new Map();
export function fly(levels, skill = 'best', trace = false) {
  if (skill === 'none') return flyOnce(levels, null, 0.35, trace);
  const key = JSON.stringify(loadoutStats(levels));
  if (!trace && memo.has(key)) return memo.get(key);
  let best = null;
  for (const att of [null, -0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3]) for (const ba of [0.2, 0.35, 0.5]) {
    const r = flyOnce(levels, att, ba, trace);
    const score = r.dist * (r.landing === 'crash' ? 0.7 : 1);
    if (!best || score > best.score) best = { ...r, score };
    if (!loadoutStats(levels).thrust) break;
  }
  memo.set(key, best);
  return best;
}

const lv = o => ({ ...newSave().levels, ...o });
const fmt = r => `${r.dist.toFixed(0).padStart(6)} m  lip ${(r.lip * 3.6).toFixed(0).padStart(3)} km/h  air ${r.airtime.toFixed(1).padStart(5)} s  alt ${r.maxAlt.toFixed(0).padStart(4)}  vmax ${(r.maxSpeed * 3.6).toFixed(0).padStart(4)}  ${r.landing}  t=${r.t.toFixed(0)}s`;

// --- pilots in the real sky: what a player actually flies. Decisions at 20 Hz, with a seeded human wobble.
//   off:    boosts off the lip, then hands off
//   novice: also holds ↑ in the falls, with sloppy timing, and misses some altogether
//   decent: also comes in low to the foot of a fall, and levels off when it's spent
const PILOT = { off: null, novice: { jit: 0.35, miss: 0.3, up: 1.4 }, decent: { jit: 0.22, miss: 0.1, up: 0.95, dives: true } };
const TRIM = [0, 11, 14, 17, 26, 26]; // m/s: a comfortable glide per glider
const skies = new Map();
export function cruise(levels, seed, kind) {
  if (!skies.has(seed)) skies.set(seed, makeSky(seed, T));
  const S = skies.get(seed), P = PILOT[kind], st = loadoutStats(levels), r = newRider(T, st), inp = {}, ev = [], taken = new Set();
  let s = seed * 7919 + 1, n = 0, i0 = 0, cmd = {}, f = null, jit = 0, miss = false, out = 0, climbed = 0, lanterns = 0, rings = 0;
  const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  const decide = () => {
    const alt = r.y - T.h(r.x), v = Math.hypot(r.vx, r.vy), nf = S.falls.find(q => q.x + q.hw > r.x);
    if (!P) return { t: r.airT < 8 && r.fuel > 0 ? 0.4 : null, boost: r.airT < 8 };
    if (nf !== f) { f = nf; jit = (rnd() * 2 - 1) * P.jit; miss = rnd() < P.miss; out = r.t; }
    const foot = f.x - f.hw * 0.85, d = foot - r.x - r.vx * jit, slope = (r.y - f.y - f.top * 0.35) / Math.max(5, d - v * 0.5);
    if (d < 0 && !miss && !(r.fall && r.left <= 0) && alt < f.top && r.a < P.up) return { up: true, boost: !!P.dives && r.airtime > 6 && r.fuel > 0.1 };
    if (r.airtime < 6 && r.fuel > 0.02) return { t: 0.4, boost: true };
    if (P.dives && r.t - out < 0.9 && r.a > 0 && v < 1.2 * TRIM[levels.glider]) return { t: -0.15 };
    if (P.dives && !miss && d > 0 && d < v * 3.5 && slope > 0.18 && slope < 0.7) return { t: -Math.min(0.5, slope) };
    if (alt < 12 && r.fuel > 0.15 && r.vy < -1) return { t: 0.3, boost: true };
    return { t: alt < 10 ? 0.16 : 0.08 };
  };
  while (!r.done && !(r.jump != null && r.t - r.landT > 2.5) && r.t < 900) {
    inp.up = inp.down = inp.boost = false;
    if (r.ground) {
      inp.down = !r.launched;
      if (r.ride ? r.ride.x1 - r.x < r.s * 0.08 : !r.launched && r.x > -1.2 && r.x < 0) inp.jump = true;
    } else if (r.jump == null) {
      if (n++ % 12 === 0) cmd = decide();
      const near = (r.y - T.h(r.x)) / Math.max(0.5, -r.vy) < 0.35;
      inp.boost = !!cmd.boost;
      if (cmd.up) inp.up = true;
      else if (cmd.t != null && !near) { const e = wrap(cmd.t - r.a); inp.up = e > 0.03; inp.down = e < -0.03; }
    }
    ev.length = 0;
    step(r, inp, st, T, ev, S);
    for (const e of ev) if (e.type === 'fall') climbed += e.gain;
    while (i0 < S.items.length && S.items[i0].x < r.x - 12) i0++;
    for (let i = i0; i < S.items.length && S.items[i].x < r.x + 12; i++) {
      if (taken.has(i) || !pickup(r, S.items[i], st)) continue;
      taken.add(i); if (S.items[i].kind === 'ring') rings++; else lanterns++;
    }
  }
  return { dist: r.jump ?? 0, airtime: r.airtime, maxAlt: r.maxAlt, flips: r.flips, landing: r.landing, lanterns, rings, climbed, rides: r.rides, t: r.t };
}

const rows = [
  ['start, no input', lv({}), 'none'],
  ['start', lv({})],
  ['gate2', lv({ gate: 1 })],
  ['sled1', lv({ sled: 1 })],
  ['glider1', lv({ glider: 1 })],
  ['glider2', lv({ glider: 2 })],
  ['booster1', lv({ booster: 1 })],
  ['g3 s2 gl2 b1', lv({ gate: 2, sled: 2, glider: 2, booster: 1 })],
  ['g4 s3 gl3 b2', lv({ gate: 3, sled: 3, glider: 3, booster: 2 })],
  ['g5 s4 gl4 b3', lv({ gate: 4, sled: 4, glider: 4, booster: 3 })],
  ['max', lv({ gate: 5, sled: 5, glider: 5, booster: 4 })],
  ['max, no booster', lv({ gate: 5, sled: 5, glider: 5 })],
  ['max, no glider', lv({ gate: 5, sled: 5, booster: 4 })],
];
for (const [name, l, skill] of rows) console.log(name.padEnd(18), fmt(fly(l, skill)));

// --- the falls must reward whoever swims up them, at every rung of the ladder, and every flight must still end
console.log('\nin the sky, mean of 16 (m)   hands off    novice    decent   falls climbed  dragons  lanterns  longest');
const mean = (a, k) => a.reduce((s, r) => s + r[k], 0) / a.length, SEEDS = Array.from({ length: 16 }, (_, i) => i + 1);
for (const [name, l] of [
  ['glider1', lv({ glider: 1 })], // the first umbrella alone must reach the first fall: that's where the game starts
  ['gate2 glider1', lv({ gate: 1, glider: 1 })],
  ['g2 s1 gl1', lv({ gate: 1, sled: 1, glider: 1 })],
  ['glider2', lv({ glider: 2 })],
  ['g3 s2 gl2 b1', lv({ gate: 2, sled: 2, glider: 2, booster: 1, charm: 1 })],
  ['g4 s3 gl3 b2', lv({ gate: 3, sled: 3, glider: 3, booster: 2, charm: 2 })],
  ['g5 s4 gl4 b3', lv({ gate: 4, sled: 4, glider: 4, booster: 3, charm: 2 })],
  ['max', lv({ gate: 5, sled: 5, glider: 5, booster: 4, charm: 2 })],
]) {
  const [off, nov, dec] = ['off', 'novice', 'decent'].map(k => SEEDS.map(s => cruise(l, s, k))), m = a => mean(a, 'dist');
  const long = Math.max(...dec.map(r => r.t));
  console.log(name.padEnd(26), ...[off, nov, dec].map(a => m(a).toFixed(0).padStart(9)), (mean(dec, 'climbed').toFixed(0) + ' m').padStart(14), mean(dec, 'rides').toFixed(1).padStart(9), mean(dec, 'lanterns').toFixed(0).padStart(9), (long / 1.2).toFixed(0).padStart(7) + ' s');
  assert.ok(m(dec) > 1.1 * m(off), `${name}: flying the falls (${m(dec).toFixed(0)} m) barely beats doing nothing (${m(off).toFixed(0)} m)`);
  assert.ok(m(nov) > 0.97 * m(off), `${name}: a clumsy try at the falls (${m(nov).toFixed(0)} m) is worse than doing nothing (${m(off).toFixed(0)} m)`);
  assert.ok(long < 420 && [...nov, ...dec].every(r => r.dist < 3.6 * GOAL), `${name}: a flight never came down`);
}

if (process.argv[2] === 'trace') console.log(fly(lv({}), 'good', true).log.join('\n'));

// --- playthroughs: a greedy buyer, flown by each kind of pilot --------------------------------
if (process.argv[2] === 'progress') for (const kind of ['novice', 'decent']) {
  const save = newSave();
  let time = 0, slump = 0, drought = 0;
  console.log(`\n${kind}`);
  while (save.runs < 120 && save.best < GOAL) {
    const r = cruise(save.levels, ++save.runs, kind);
    time += r.t / 1.2 + 12; // the game runs at 1.2×; + time spent in menus
    const pay = payout(r, loadoutStats(save.levels).mult, save.best);
    save.yen += pay.total; save.best = Math.max(save.best, r.dist);
    const bought = [];
    for (;;) { // the cheapest upgrade, for as long as there's money
      const [t] = TRACKS.map(t => [t.id, nextTier(save, t.id)]).filter(([, t]) => t && t.price <= save.yen).sort((a, b) => a[1].price - b[1].price);
      if (!t) break;
      buy(save, t[0]); bought.push(t[1].name);
    }
    drought = bought.length ? 0 : drought + 1; slump = Math.max(slump, drought);
    console.log(`run ${String(save.runs).padStart(3)} ${(time / 60).toFixed(1).padStart(5)} min ${r.dist.toFixed(0).padStart(5)} m  +¥${String(pay.total).padEnd(6)} ${bought.join(', ')}`);
  }
  console.log(`${kind}: ${save.best >= GOAL ? 'GOAL' : 'NO GOAL'} after ${save.runs} runs, ${(time / 60).toFixed(1)} min; longest wait for something to buy: ${slump} runs`);
  assert.ok(save.best >= GOAL && save.runs >= 12 && save.runs <= 45, `${kind}: the tower took ${save.runs} runs`);
}
