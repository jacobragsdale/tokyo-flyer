// The physical world, sounding all the time: wind, rain, the city, the street under each ride, the wing, the water, the
// booster. A handful of looping sources whose gains and filters follow the run every frame; nothing here is triggered.
import { ctx, B, has, gain, osc, filt, loopSrc, glide, clamp, rnd, mtof } from './mixer.js';
import { sing } from './score.js';
import { harmony } from './band.js';
import { squeak, seam, flap, crossing } from './sfx.js';

let L = null, sx = 0, nextSeam = 0, nextBit = 0, train = 25; // sx: metres slid; train: s until the next one passes

// What each ride sounds like on a wet street: [hiss level, its band low–high Hz, grit, rumble, crackle]
const RIDES = [
  [0.85, 500, 2600, 0.9, 0.3, 0.5],   // copy paper box: scuffs and soaks
  [0.55, 700, 3400, 0.3, 0.15, 0],    // koi floatie: rubber on water, and it squeaks
  [0.4, 900, 4200, 0.35, 0.75, 0.12], // tattoo deck: urethane rumble, and the joins in the road
  [0.6, 1800, 9000, 0.12, 0.2, 0],    // lacquer luge: a clean, dry hiss
  [0.35, 1500, 7000, 0.08, 0.5, 0],   // shinkansen nose: motors that climb a scale, like the Keikyū trains used to
  [0.12, 2500, 9000, 0.1, 0.55, 0.3], // thundercloud: doesn't touch; hums and spits
];
// Boosters: [hiss, its ceiling Hz, crackle, tone, tone ceiling Hz, level]
const BOOST = [[0, 800, 0, 0, 300, 0], [0.5, 1500, 0.9, 0.1, 400, 0.3], [0.55, 900, 0.25, 0.75, 700, 0.21], [0.34, 3800, 0, 0.6, 900, 0.17], [0.5, 1100, 0.15, 0.55, 1600, 0.26]];
// Gliders: [flutter rate Hz, band Hz, level]: umbrella, carp streamer, neon wing, wingsuit, just you
const WINGS = [[0, 300, 0], [11, 520, 1], [8, 380, 0.9], [15, 300, 0.7], [21, 240, 0.85], [4, 190, 0.6]];

function plumb() {
  L = {};
  // slow noise makes a good random hand: gust, grit and flutter all come from the same buffer, played thousands of times slower
  const src = loopSrc('noise'), crack = loopSrc('crackle'), slow = r => { const s = loopSrc('noise', r); s.start(); return s; };
  const gust = slow(0.00005), grit = slow(0.0016), f = B.foley;
  const band = (name, type, hz, q, from = src) => { L[name] = gain(0, f); L[name + 'F'] = filt(type, hz, q, L[name]); from.connect(L[name + 'F']); };
  band('roar', 'lowpass', 300, 0); band('wind', 'bandpass', 500, 0.7); band('whistle', 'bandpass', 1200, 14); band('thin', 'highpass', 5200, 0); // wind, low to high
  const g1 = gain(420); gust.connect(g1); g1.connect(L.windF.detune); g1.connect(L.whistleF.detune); g1.connect(L.roarF.detune);
  L.hiss = gain(0, f); L.hissLo = filt('lowpass', 3000, 0, L.hiss); L.hissHi = filt('highpass', 600, 0, L.hissLo); src.connect(L.hissHi);
  L.grit = gain(0, L.hiss.gain); grit.connect(L.grit); L.gritS = grit;
  band('rumble', 'lowpass', 160, 3);
  band('scuff', 'highpass', 900, 0, crack);
  L.motor = gain(0, f); L.motorF = filt('lowpass', 1400, 2, L.motor); L.m1 = osc('sawtooth', 110, L.motorF); L.m2 = osc('square', 220, gain(0.25, L.motorF)); L.m1.start(); L.m2.start();
  // the wing: a band of air that beats at the canopy's own rate, and the reed of a stall horn
  L.wing = gain(0, f); L.beat = gain(1, L.wing); L.wingF = filt('bandpass', 300, 1, L.beat); src.connect(L.wingF); L.flap = osc('triangle', 10, L.flapAmt = gain(0, L.beat.gain)); L.flap.start();
  L.horn = gain(0, f); L.hornF = filt('bandpass', 900, 3, L.horn); L.reed = osc('sawtooth', 440, L.hornF); L.reed.start(); osc('sine', 13, gain(9, L.reed.frequency)).start();
  // rain: a sheet of it, and single drops on tin and paper. indoors, only the roof
  L.rainF = filt('lowpass', 9000, 0, f); L.rain = gain(0, L.rainF); src.connect(filt('highpass', 1700, 0, L.rain));
  const drops = loopSrc('patter'); L.drops = gain(0, L.rainF); drops.connect(L.drops); drops.start();
  band('city', 'lowpass', 170, 0); band('fall', 'lowpass', 2200, 0); // traffic far below; a wall of water
  L.breath = gain(0, f); L.breathA = gain(0.6, L.breath); osc('sine', 0.8, gain(0.4, L.breathA.gain)).start(); src.connect(filt('bandpass', 210, 1.4, L.breathA)); // a dragon's
  // booster: fire, sparks, and a tone (the satellite thruster's is B-flat, as advertised)
  L.fire = gain(0, f); L.stut = gain(1, L.fire); L.fireF = filt('lowpass', 900, 1, L.stut); src.connect(L.fireF); L.spark = gain(0, L.stut); crack.connect(filt('highpass', 1500, 0, L.spark));
  L.hum = gain(0, L.stut); L.humF = filt('lowpass', 400, 2, L.hum); L.h1 = osc('sawtooth', 58, L.humF); L.h2 = osc('sawtooth', 87, gain(0.6, L.humF)); L.h1.start(); L.h2.start(); L.stutAmt = gain(0, L.stut.gain); osc('square', 15, L.stutAmt).start();
  L.rise = gain(0, f); L.riseF = filt('bandpass', 800, 1.5, L.rise); src.connect(L.riseF); // the last second and a half before the lip
  const v = loopSrc('vinyl'); v.connect(B.haze); v.start(); B.haze.connect(B.mix); // a worn record, under the shop
  src.start(); crack.start();
}

export function foley(dt, g) {
  if (!L) { if (has('noise', 'crackle', 'patter', 'vinyl')) plumb(); return; }
  const t = ctx.currentTime, run = g.mode === 'run', v = run ? g.v : 0, h = g.h, dry = run && !g.crashed;
  const s = RIDES[g.sled] ?? RIDES[0], slide = run && g.ground ? Math.min(1, 2.2 * v) ** 0.7 : 0, wet = 1 + 0.5 * g.rain;
  // ---- the street
  const hv = 0.27 * slide * s[0] * wet;
  glide(L.hiss.gain, hv, 0.04); glide(L.grit.gain, hv * s[3], 0.04); glide(L.gritS.playbackRate, 0.0008 + 0.005 * v, 0.1);
  glide(L.hissLo.frequency, s[2] * (0.45 + 0.8 * v) * (g.tuck ? 1.25 : 1)); glide(L.hissHi.frequency, s[1]);
  glide(L.rumble.gain, 0.75 * slide * s[4], 0.05); glide(L.rumbleF.frequency, 90 + 190 * v);
  glide(L.scuff.gain, 0.45 * slide * s[5], 0.05);
  const motor = run && !g.crashed && (g.sled === 4 && g.ground ? 1 : g.sled === 5 ? 0.6 : 0);
  if (motor) { // the bullet train takes its scale from the chord; the cloud just hums on its root
    const { c, key } = harmony(t), m = g.sled === 4 ? sing(c, Math.floor(clamp(v * 1.6) * 11), 48) + key : c.bass + 12 + key;
    glide(L.m1.frequency, mtof(m), 0.012); glide(L.m2.frequency, mtof(m) * (g.sled === 4 ? 2 : 1.004), 0.012); glide(L.motorF.frequency, g.sled === 4 ? 700 + 1800 * v : 260);
  }
  glide(L.motor.gain, motor ? (g.sled === 4 ? 0.05 * slide : 0.09 * (g.ground ? 0.5 + slide : 0.35)) : 0, 0.08);
  if (slide && dry) {
    sx += v * 80 * dt;
    if (g.sled === 2 && sx > nextSeam) { nextSeam = sx + 7; seam(t, 0.4 + v); }
    if (g.sled < 2 && t > nextBit) { nextBit = t + rnd(0.12, 0.5) / (0.5 + 2 * v); (g.sled ? squeak : flap)(t, 0.4 + v); }
  }
  // ---- the air: louder with the square of speed, thinner with height
  const w = g.air ? 1 : 0.42, tk = g.tuck ? 0.75 : 1;
  glide(L.roar.gain, 0.6 * v * v * w * tk, 0.15); glide(L.roarF.frequency, 160 + 420 * v, 0.2);
  glide(L.wind.gain, 0.34 * v ** 1.5 * w * tk, 0.15); glide(L.windF.frequency, 300 + 1500 * v + 250 * h, 0.2);
  glide(L.whistle.gain, 0.2 * clamp((v - 0.5) / 0.5) * w, 0.3); glide(L.whistleF.frequency, 700 + 1500 * v + 500 * h, 0.3);
  glide(L.thin.gain, run && g.air ? 0.022 * h + 0.02 * v : 0, 0.5);
  const [rate, hz, lv] = WINGS[g.glider] ?? WINGS[0], load = run && g.glide ? clamp(g.pull / 30) : 0; // the harder it pulls, the harder it beats
  glide(L.wing.gain, g.stalled ? 0.75 * lv : lv * (0.1 * v + 0.62 * load), 0.05); glide(L.wingF.frequency, hz * (0.8 + 0.9 * v + 0.5 * load), 0.1);
  glide(L.flap.frequency, g.stalled ? 9 : Math.max(1, rate * (0.7 + 0.8 * v)), 0.1); glide(L.flapAmt.gain, g.stalled ? 0.95 : 0.25 + 0.45 * load, 0.06);
  if (g.stalled) { const { c, key } = harmony(t); glide(L.reed.frequency, mtof(c.bass + key + 30), 0.1); glide(L.hornF.frequency, 950, 0.1); } // a tritone off the bass
  glide(L.horn.gain, g.stalled ? 0.085 : 0, g.stalled ? 0.07 : 0.05);
  // ---- weather, city, water
  const inside = !run, r = g.rain * (g.won && run ? 0.55 : 1);
  glide(L.rain.gain, (inside ? 0.05 : 0.085) * r, 0.5); glide(L.drops.gain, (inside ? 0.12 : 0.1) * r, 0.5); glide(L.rainF.frequency, inside ? 1700 : 10000, 0.4);
  glide(L.city.gain, (inside ? 0.16 : 0.2) * (1 - 0.8 * h), 0.6);
  glide(L.fall.gain, run ? (g.water ? 0.06 : 0) + 0.15 * g.swim : 0, 0.07); glide(L.fallF.frequency, 1300 + 2600 * g.swim, 0.1);
  glide(L.breath.gain, run && g.ride ? 0.55 : 0, 0.3);
  // ---- booster
  const b = run && g.boosting && !g.crashed, F = BOOST[g.booster] ?? BOOST[0], a = b ? 0.025 : 0.09;
  glide(L.fire.gain, b ? F[5] : 0, a);
  if (b) {
    const { c, key } = harmony(t), root = g.booster === 3 ? 34 : c.bass + key + (g.booster === 1 ? 24 : 0);
    glide(L.fireF.frequency, F[1], 0.05); glide(L.spark.gain, F[2], 0.03); glide(L.hum.gain, F[3], 0.03); glide(L.humF.frequency, F[4] * (0.7 + 0.6 * v), 0.1);
    glide(L.h1.frequency, mtof(root), 0.02); glide(L.h2.frequency, mtof(root + (g.booster === 4 ? 19 : 12)) * 1.004, 0.02);
  }
  glide(L.stutAmt.gain, b && g.fuel < 0.2 ? 0.42 : 0, 0.05); // running on fumes
  // ---- the run-up to a lip
  const near = run && !g.crashed && g.lip > 0 ? clamp(1 - g.lip / 1.6) : 0;
  glide(L.rise.gain, 0.13 * near * near, 0.05); glide(L.riseF.frequency, 500 + 5200 * near ** 2, 0.05);
  // ---- between runs, now and then, the last train
  if (inside && (train -= dt) < 0) { train = rnd(35, 70); crossing(t + 0.05, 1 - 0.4 * g.rain); }
}
