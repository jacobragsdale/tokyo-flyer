// Edge cases: things that went wrong once, or could. Damaged saves, stuck keys, and a rider who does everything but fly.
// Run: node test/edge.mjs [riders]     (seeded: the same riders every time)
import assert from 'node:assert/strict';
import { makeTerrain, newRider, step, pickup, nearby, DT, G, wrap } from '../src/physics.js';
import { makeSky } from '../src/sky.js';
import { TRACKS, GOAL, MILESTONES, newSave, cleanSave, loadSave, storeSave, wallet, loadoutStats, progress, buy, nextTier, payout, isRecord } from '../src/items.js';
import { makeInput } from '../src/input.js';

const T = makeTerrain(), stock = loadoutStats(newSave().levels), withLevels = l => loadoutStats({ ...newSave().levels, ...l });
const top = Object.fromEntries(TRACKS.map(t => [t.id, t.tiers.length - 1]));
const key = (code, o = {}) => ({ code, key: code, repeat: false, ...o });

// ---------------------------------------------------------------- saves

// --- whatever is in storage, the game gets a save it can run on, and one that survives being written and read again
{
  const good = { yen: 1234, best: 812.4, runs: 9, won: false, legacy: 1, levels: { gate: 1, sled: 2, booster: 0, glider: 2, cat: 1, charm: 0 }, settings: { muted: true, music: false } };
  const { legacy, ...v1 } = good, junk = [null, undefined, NaN, Infinity, -Infinity, -1, 1.5, 99, 1e308, '2', 'far', '', true, [], [3], {}];
  assert.deepEqual(cleanSave(good), good, 'a healthy save must come through untouched');
  assert.deepEqual(cleanSave(v1), { ...good, legacy: 0 }, 'a save from before the dragons');
  assert.deepEqual(cleanSave({ yen: 5, levels: { gate: 1 } }), { ...newSave(), yen: 5, levels: { ...newSave().levels, gate: 1 } }, 'missing fields fill in');
  const saves = [undefined, null, 5, 'x', [], {}, { levels: null }, { levels: 'gate' }, { levels: [1, 2] }, { ...good, settings: null }, { ...good, settings: 'x' }];
  for (const j of junk) { for (const k of Object.keys(good)) saves.push({ ...good, [k]: j }); for (const t of TRACKS) saves.push({ ...good, levels: { ...good.levels, [t.id]: j } }); }
  for (const raw of saves) {
    const s = cleanSave(raw), what = JSON.stringify(raw);
    for (const k of ['yen', 'best', 'runs', 'legacy']) assert.ok(Number.isFinite(s[k]) && s[k] >= 0, `${k} = ${s[k]} from ${what}`);
    assert.ok(Number.isInteger(s.yen) && Number.isInteger(s.runs) && typeof s.won === 'boolean' && typeof s.settings.muted === 'boolean' && typeof s.settings.music === 'boolean', what);
    assert.deepEqual(Object.keys(s.levels), TRACKS.map(t => t.id));
    for (const t of TRACKS) assert.ok(t.tiers[s.levels[t.id]], `${t.id} level ${s.levels[t.id]} from ${what}`);
    assert.ok(Object.values(loadoutStats(s.levels)).every(v => v === null || typeof v === 'object' || Number.isFinite(v)) && progress(s.levels) >= 0 && progress(s.levels) <= 1);
    assert.deepEqual(cleanSave(JSON.parse(JSON.stringify(s))), s, `not stable: ${what}`);
  }
  let store = {}; globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
  assert.deepEqual(loadSave(), newSave()); storeSave(good); assert.deepEqual(loadSave(), good);
  store = Object.fromEntries(Object.keys(store).map(k => [k, '{"yen":5,'])); assert.deepEqual(loadSave(), newSave(), 'a truncated save');
  globalThis.localStorage = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.deepEqual(loadSave(), newSave()); storeSave(good); // (must not throw)
  delete globalThis.localStorage;
  for (const [q, y] of [['50000', 50000], ['0.5', 1], ['-5', 0], ['abc', 0], ['1e400', 0], ['Infinity', 0], ['', 0]]) assert.equal(wallet(q), y, `?yen=${q}`);
}

// ---------------------------------------------------------------- economy

// --- a price is a price: one yen short buys nothing, the exact sum buys it and leaves nothing, the top rung isn't for sale
for (const t of TRACKS) for (let lv = 0; lv < t.tiers.length; lv++) {
  const s = newSave(); s.levels[t.id] = lv; const next = nextTier(s, t.id);
  if (!next) { s.yen = 1e6; assert.ok(!buy(s, t.id) && s.yen === 1e6 && s.levels[t.id] === lv); continue; }
  s.yen = next.price - 1; assert.ok(!buy(s, t.id) && s.levels[t.id] === lv);
  s.yen = next.price; assert.ok(buy(s, t.id) && s.yen === 0 && s.levels[t.id] === lv + 1);
}

// --- the bill adds up, and each first is paid once: also when a best is beaten by less than a record
{
  const run = dist => ({ dist, airtime: 12.34, maxAlt: 45.6, flips: 2, landing: 'perfect', lanterns: 3, rings: 1 });
  for (const mult of [1, 1.25, 1.5, 2]) for (const d of [0, 0.04, 99.99, 100, 999.95, GOAL - 0.01, GOAL, 9999]) { const p = payout(run(d), mult, 0); assert.equal(p.lines.reduce((a, l) => a + l.yen, 0), p.total); assert.ok(Number.isInteger(p.total)); }
  for (const [m, yen] of MILESTONES) {
    let best = m - 0.02, paid = 0;
    for (const d of [m + 0.01, m + 0.02, m + 5]) { paid += payout(run(d), 1, best).total - payout(run(d), 1).total; best = Math.max(best, d); }
    assert.equal(paid, yen, `the first ${m} m was paid ${paid / yen} times`);
  }
  assert.ok(isRecord(100.05, 100) && !isRecord(100.04, 100) && !isRecord(100, 100));
}

// ---------------------------------------------------------------- input

{
  let i = makeInput(); const { inp } = i;
  i.keydown(key('ArrowUp')); assert.ok(inp.up && inp.jump); inp.jump = false;
  i.keydown(key('KeyW')); assert.ok(!inp.jump, 'a second key on a held control must not pop'); i.keyup(key('KeyW')); assert.ok(inp.up, 'W let go, but ↑ is still down');
  i.keyup(key('ArrowUp')); assert.ok(!inp.up);
  i.keydown(key('Space')); i.press('boost', true); i.keyup(key('Space')); assert.ok(inp.boost, 'the thumb is still on the pad'); i.press('boost', false); assert.ok(!inp.boost);
  i.keydown(key('ArrowUp', { repeat: true })); i.keydown(key('Space', { repeat: true })); assert.ok(!inp.up && !inp.jump && !inp.boost, 'a key held since the menu must not pop or fire');
  i.keydown(key('ArrowDown', { repeat: true })); assert.ok(inp.down, '…but it does tuck');
  i.keydown(key('ArrowUp')); i.letGo(); assert.deepEqual(inp, { up: false, down: false, boost: false, jump: false }, 'letting go forgets a queued pop too');
  assert.ok(!i.keydown(key('KeyS', { metaKey: true })) && !i.keydown(key('KeyW', { ctrlKey: true })) && !inp.down && !inp.up, 'browser shortcuts are not steering');
  i.keydown(key('ArrowDown')); i.keydown(key('MetaLeft', { key: 'Meta', metaKey: true })); assert.ok(!inp.down, 'macOS never sends the key-up of a key released under ⌘');
}

// ---------------------------------------------------------------- physics

// --- a wiped-out rider on the crests is never pushed along by his own friction
for (const s0 of [30, 50, 70]) for (let x = 200; x < 1400; x += 7) {
  const r = newRider(T, stock); Object.assign(r, { x, y: T.h(x), s: s0, launched: true, crashed: true, maxX: x, jump: x });
  for (let i = 0; i < 240; i++) { const sn = Math.sin(Math.atan(T.slope(r.x))), s = r.s; step(r, {}, stock, T, []); assert.ok(r.s - s <= -G * sn * DT + 1e-9, `friction sped him up at ${r.x.toFixed(0)} m, ${s.toFixed(0)} m/s`); if (r.done) break; }
}

// --- boarding a dragon behind your furthest point is a ride, not a standstill
{
  const S = makeSky(3, T), D = S.rides[0], st = withLevels({ glider: 3 }), r = newRider(T, st), ev = [];
  Object.assign(r, { x: D.x0 + 20, y: D.h(D.x0 + 20) + 1, vx: 25, vy: -3, a: 0, ground: false, launched: true, maxX: D.x1 + 200 });
  for (let i = 0; i < 240 * 20 && !r.done && !ev.some(e => e.type === 'leave'); i++) step(r, {}, st, T, ev, S);
  assert.ok(ev.some(e => e.type === 'leave') && !r.done, `looped back onto a dragon: ${ev.map(e => e.type)}`);
}

// --- a pop on the street under a dragon's head is just a pop: only the lip you're riding towards can make it perfect
{
  const S = makeSky(3, T), D = S.rides[0], x = D.x1 - 1, r = newRider(T, stock), ev = [];
  Object.assign(r, { x, y: T.h(x), s: 20, launched: true, maxX: x, jump: 50, lip: D }); step(r, { jump: true }, stock, T, ev, S);
  assert.ok(ev[0].type === 'pop' && !ev[0].perfect && !ev[0].early, `popped on the street: ${JSON.stringify(ev[0])}`);
}

// --- loop back and touch down short of where you'd got to: the score is what the HUD had already counted
{
  const r = newRider(T, stock), ev = []; Object.assign(r, { x: 600, y: T.h(600) + 3, vx: -8, vy: -4, a: Math.atan(T.slope(599)), ground: false, launched: true, maxX: 640 });
  while (r.jump == null) step(r, {}, stock, T, ev);
  assert.ok(r.x < 600 && r.jump === 640 && isRecord(r.jump, 639), `touched down at ${r.x.toFixed(1)}, scored ${r.jump.toFixed(1)}`);
}

// --- one flip, one flourish: rocking back and forth across the full turn doesn't make more
{
  const st = withLevels({ glider: 0 }), r = newRider(T, st), ev = []; Object.assign(r, { x: 400, y: 900, vx: 20, vy: 0, a: 0, ground: false, launched: true });
  for (let i = 0; i < 240 * 9; i++) { const k = 2 * Math.PI + 0.3 * Math.sin(r.t * 5) - r.rot; step(r, { up: k > 0.05, down: k < -0.05 }, st, T, ev); }
  assert.deepEqual(ev.filter(e => e.type === 'flip').map(e => e.n), [1]);
}

// --- hopping down the in-run earns no landing bonus, and with a good ride tucking beats it (a soggy box still gains a little by skipping its own friction)
{
  const lipSpeed = (lv, hop) => { const st = withLevels(lv), r = newRider(T, st), ev = []; while (!r.launched && r.t < 60) { ev.length = 0; const h = r.ground, v = Math.hypot(r.vx, r.vy); step(r, { down: true, jump: hop && h && r.x < -14 }, st, T, ev); if (ev.some(e => e.type === 'land')) assert.ok(r.s <= v + 0.1, `a landing on the in-run paid ${(r.s - v).toFixed(1)} m/s`); } return Math.hypot(r.vx, r.vy); };
  for (const lv of [{}, { gate: 3, sled: 2 }]) lipSpeed(lv, true);
  assert.ok(lipSpeed({ gate: 5, sled: 5 }, true) < lipSpeed({ gate: 5, sled: 5 }, false));
}

// --- nothing in the sky is out of reach because you've already been past it
{
  const items = [10, 20, 30, 40, 50, 60].map(x => ({ x }));
  assert.equal(nearby(items, 0, 45), 3); assert.equal(nearby(items, 5, 15), 0); assert.equal(nearby(items, 6, 500), 6); assert.equal(nearby(items, 6, 45), 3); assert.equal(nearby([], 0, 5), 0);
}

// --- riders who mash, hop, loop, dive, fly backwards or do nothing, with every kind of loadout: always finite numbers, never
// underground, never thrown, a score that never drops below what the HUD promised, and an end to every run
let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const skies = Array.from({ length: 12 }, (_, i) => makeSky(i + 1, T)), N = +(process.argv[2] ?? 420), ends = {};
const NUM = Object.entries(newRider(T, stock)).filter(([, v]) => typeof v === 'number').map(([k]) => k);
for (let n = 0; n < N; n++) {
  const lv = Object.fromEntries(TRACKS.map(t => [t.id, n % 9 === 0 ? 0 : n % 9 === 1 ? top[t.id] : Math.floor(rnd() * t.tiers.length)])), st = loadoutStats(lv), S = skies[n % 12], r = newRider(T, st);
  const inp = {}, how = ['mash', 'hop', 'loop', 'dive', 'back', 'up', 'down', 'idle'][n % 8], per = 2 + Math.floor(rnd() * 90), popAt = -1 - 4 * rnd(), ev = [], got = new Set();
  const who = () => `${how}, loadout ${Object.values(lv).join('')}, sky ${n % 12 + 1}, at ${r.t.toFixed(2)} s, x ${r.x.toFixed(1)}`;
  let i0 = 0, turns = 0;
  while (!r.done && !(r.jump != null && r.t - r.landT > 3)) {
    const k = Math.round(r.t / DT);
    if (k % per === 0) {
      if (how === 'mash') Object.assign(inp, { up: rnd() < 0.5, down: rnd() < 0.5, boost: rnd() < 0.5, jump: rnd() < 0.3 });
      if (how === 'hop') Object.assign(inp, { jump: true, down: true });
      if (how === 'loop') Object.assign(inp, { up: true, boost: true });
      if (how === 'dive') { inp.down = (k / per) % 4 < 2; inp.up = !inp.down; inp.boost = rnd() < 0.2; }
      if (how === 'back') { const w = wrap(Math.PI - 0.3 - r.a); Object.assign(inp, { up: w > 0.1, down: w < -0.1, boost: true }); }
      if (how === 'up') inp.up = inp.boost = true;
      if (how === 'down') inp.down = true;
    }
    if (how !== 'hop' && how !== 'mash' && r.ground && !r.launched && r.x > popAt) inp.jump = true;
    const { x, y, jump, maxX } = r; ev.length = 0;
    step(r, inp, st, T, ev, S);
    for (const q of NUM) if (!Number.isFinite(r[q])) assert.fail(`${q} = ${r[q]}: ${who()}`);
    if (r.y < (r.ride ?? T).h(r.x) - 0.02 && !(r.x > 0 && r.x < 0.02)) assert.fail(`underground: ${who()}`);
    if (Math.hypot(r.x - x, r.y - y) > 2) assert.fail(`thrown: ${who()}`);
    if (r.fuel < 0 || r.fuel > st.fuel) assert.fail(`fuel ${r.fuel}: ${who()}`);
    if (jump == null && r.jump != null && r.jump < maxX) assert.fail(`the HUD said ${maxX}, the score says ${r.jump}: ${who()}`);
    if (r.done && r.ride) assert.fail(`the run ended on a dragon's back: ${who()}`);
    for (const e of ev) { if (['pop', 'launch', 'leave', 'board', 'land', 'crash'].includes(e.type)) turns = 0; if (e.type === 'flip') { if (e.n <= turns) assert.fail(`flip ${e.n} announced twice: ${who()}`); turns = e.n; } }
    i0 = nearby(S.items, i0, r.x);
    for (let i = i0; i < S.items.length && S.items[i].x < r.x + 12; i++) if (!got.has(i) && pickup(r, S.items[i], st)) got.add(i);
    if (r.t > 400) assert.fail(`a run that wouldn't end: ${who()}`);
  }
  ends[r.landing ?? 'never landed'] = (ends[r.landing ?? 'never landed'] ?? 0) + 1;
}
console.log(`edge OK: ${N} riders (${Object.entries(ends).map(([k, n]) => `${n} ${k}`).join(', ')})`);
