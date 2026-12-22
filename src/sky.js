// The sky of one run: rising falls (columns of rain that fall upward), dragons that climb out of some of them, and the
// lanterns and rings that trace a line through it all. Pure and seeded: the same run number always builds the same sky,
// and test/sim.mjs flies it in Node.
//
// The falls are the engine of a flight, and they work like the one in the legend: the water carries whoever swims up it.
// Holding ↑ inside one is met by a push stronger than gravity (physics.js), paid out per metre climbed, once per fall.
// Cruising through earns nothing; coming in low and fast, with room to climb the whole of it, earns the most. The gaps
// between them widen with distance, so every glider runs out of sky somewhere, and a better pilot runs out later.

import { GOAL } from './items.js';

const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export const FIRST_FALL = 40; // m: past a beginner's reach but in plain sight; the first glider is what gets you in
const GAP = 100, GAP_GROW = 0.15;             // gap to the next fall: GAP + GAP_GROW · x
const THIN = 0.7;                             // past the tower the sky thins out faster: every flight ends
const PAYS = 6.5, PAYS_GROW = 0.0045;          // metres of climb a fall is good for: one good leap, not the whole column
const RIDES = [230, 1000, 2000], RIDE_EVERY = 1200; // a dragon climbs the first fall past each of these, then every so often

export const GATE_X = GOAL - 75; // the Dragon Gate: one great fall at the foot of Tokyo Tower. The last climb is the legend's

export function makeSky(seed, T) {
  let s = (seed * 9301 + 49297) % 2147483647;
  const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  for (let i = 0; i < 4; i++) rnd(); // neighbouring seeds start out correlated

  // ---- falls. x: centre, hw: half-width, y: the street, top: height above it, pays: metres of climb it is good for
  const falls = [], end = GOAL * 4;
  const gate = GATE_X;
  let x = FIRST_FALL, placed = false;
  while (x < end) {
    if (!placed && x > gate - 190) { x = gate; placed = true; falls.push({ x, hw: 50, top: 190, gate: true, big: false }); }
    else {
      const k = Math.min(1, x / 2500), big = falls.length > 1 && rnd() < 0.25;
      falls.push({ x, hw: (falls.length ? 15 : 13) + 30 * k + (big ? 4 : 0), top: 46 + 74 * k + (big ? 20 : 0) + 8 * rnd(), gate: false, big });
    }
    // water finds low ground: of three spots for the next one, take the lowest, so falls tend to stand at the foot of a hill
    const gap = GAP + GAP_GROW * x + THIN * Math.max(0, x - GOAL), spots = [0, 0, 0].map(() => x + gap * (0.84 + 0.32 * rnd()));
    x = spots.reduce((a, b) => (T.h(b) < T.h(a) ? b : a));
  }
  falls.forEach((f, i) => { f.i = i; f.y = T.h(f.x); f.pays = (PAYS + PAYS_GROW * Math.min(f.x, GOAL)) * (f.gate ? 2 : f.big ? 1.4 : 1); });

  // ---- dragons: rideable tracks y(x) over [x0, x1], leaving the top of a fall and climbing to a rearing head
  const rides = [];
  let want = RIDES[0], n = 0;
  for (const f of falls) {
    if (f.x < want || f.gate || Math.abs(f.x - gate) < 420) continue;
    const L = 170 + 20 * rnd(), x0 = f.x + f.hw + 6;
    rides.push(makeRide(T, x0, L, f.top * (n ? 0.75 : 0.5), 24 + 10 * rnd(), f));
    want = RIDES[++n] ?? f.x + RIDE_EVERY;
  }

  // ---- lanterns and rings
  const items = [];
  const put = (kind, x, alt) => items.push({ id: 0, kind, x, y: T.h(x) + alt });
  falls.forEach((f, i) => {
    const prev = falls[i - 1], foot = f.x - f.hw * 0.75; // lo: where the line bottoms out; faster gliders need more room
    const lo = 9 + 11 * Math.min(1, f.x / 2500);
    const line = i === 0 ? 1 : rnd();
    if (line > 0.3) { // the swoop: down to the foot of the fall, a ring at the bottom, up with the water
      const from = Math.max(f.x - f.hw - 62, prev ? prev.x + prev.hw + 20 : 1e9), hi = 26 + 14 * rnd();
      for (let x = from; x < foot - 5; x += 7) { const u = (foot - x) / (foot - from); put('lantern', x, lo + (hi + lo - 18) * u * u); }
      if (i) put('ring', foot, lo);
      for (let k = 0; k < 5; k++) { const u = (k + 1) / 5; put('lantern', foot + 4 + u * f.hw * 1.45, lo + (f.top * 0.62 - lo) * u * u); }
    }
    if (prev && line <= 0.62) { // greed: a long string skimming the street between two falls
      const a = prev.x + prev.hw + 24, b = f.x - f.hw - 40, c = a + (b - a) * (0.25 + 0.5 * rnd()), m = 6;
      if (b > a) for (let k = 0; k < m; k++) put('lantern', c + (k - m / 2) * 5, 4.5);
    }
  });
  for (const d of rides) for (let k = 0; k < 7; k++) { // a string along the dragon's back
    const x = d.x0 + (d.x1 - d.x0) * (0.3 + 0.09 * k); items.push({ id: 0, kind: 'lantern', x, y: d.at(x).h + 1.6 });
  }
  items.sort((a, b) => a.x - b.x).forEach((it, i) => { it.id = i; });

  // falls never overlap, so only the nearest one can hold the rider
  let near = 0;
  const fallAt = px => {
    while (near < falls.length - 1 && px > (falls[near].x + falls[near + 1].x) / 2) near++;
    while (near > 0 && px < (falls[near - 1].x + falls[near].x) / 2) near--;
    return falls[near];
  };
  return { falls, rides, items, fallAt };
}

// How much of a fall's water is at (x, y), 0..1: soft at the sides, thinning out over the last quarter of its height.
export const water = (f, px, py) => smooth(1, 0.7, Math.abs(px - f.x) / f.hw) * (1 - smooth(f.top * 0.75, f.top, py - f.y));

// A dragon's back as a height field, like the terrain: at(x) → { h, d1, d2 }. It dips away from the fall, undulates and
// climbs, and ends on a steep rise: its head is a second kicker.
function makeRide(T, x0, L, alt, climb, fall) {
  const y0 = T.h(x0) + alt, A = 4, k = (TAU * 2.5) / L, o = { h: 0, d1: 0, d2: 0 };
  const at = x => {
    const u = x - x0;
    o.h = y0 + (climb * u) / L - A * Math.sin(k * u);
    o.d1 = climb / L - A * k * Math.cos(k * u);
    o.d2 = A * k * k * Math.sin(k * u);
    return o;
  };
  const kick = Math.atan(at(x0 + L).d1);
  return { x0, x1: x0 + L, at, h: x => at(x).h, fall, speed: 33 + Math.min(14, x0 * 0.007), kick, lipX: x0 + L };
}
