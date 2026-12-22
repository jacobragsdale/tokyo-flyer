// The colour script. The night changes with the story: a warm cherry-blossom dusk, then rain and neon indigo, then a
// cold electric storm, and, once the koi has leapt the gate, a black sky opening on gold. Every material that belongs to
// the world (sky, city, clouds, street, trees, the light on the rider, the final grade) reads its colours from here, so a
// new mood is one more row of KEYS. Colours are linear; setMood() aims, easeMood() moves there without allocating.
import * as THREE from 'three';

const U3 = hex => ({ value: new THREE.Color(hex) });
// top/mid/hor/glow: the sky from zenith to the light on the horizon. haze: what distance fades to. street: light pooling
// at the foot of the city. city: tint of unlit walls. cloudD/cloudG: clouds in shade / lit from below. road*: the wet
// street, near its surface and deep down. key: moonlight on the rider's edges. tree: blossom. lo/hi: split tone of the grade.
const KEYS = {
  dusk:   { top: '#14122b', mid: '#33244f', hor: '#7d4468', glow: '#c9665a', moon: '#ffe8d0', haze: '#4d3557', street: '#ff9d6b', city: '#ffe6ee', cloudD: '#3b2c50', cloudG: '#c76f7e', road: '#2b2438', roadD: '#100e19', key: '#ffd9c2', tree: '#ffb3cf', lo: '#fff2fb', hi: '#fff8f0' },
  indigo: { top: '#0a0c1c', mid: '#161b3e', hor: '#33418c', glow: '#7a3fc0', moon: '#dfe6ff', haze: '#2a3468', street: '#d06bff', city: '#e6ecff', cloudD: '#232849', cloudG: '#6f4fae', road: '#1c2138', roadD: '#0a0c15', key: '#c9dcff', tree: '#d99ad0', lo: '#f0f3ff', hi: '#fdfbff' },
  storm:  { top: '#05090f', mid: '#0d1c26', hor: '#1c4450', glow: '#1f7f86', moon: '#b5cfd6', haze: '#1a3a44', street: '#4fd0d8', city: '#d6f0f2', cloudD: '#16242d', cloudG: '#2f6670', road: '#14222a', roadD: '#070b10', key: '#bff4ff', tree: '#8fa6b8', lo: '#eafaff', hi: '#f8ffff' },
  kohaku: { top: '#050716', mid: '#1b1440', hor: '#8a2f3c', glow: '#ff9a34', moon: '#fff0cf', haze: '#3a2146', street: '#ffb45e', city: '#f2e6ff', cloudD: '#231a3d', cloudG: '#f0803e', road: '#1d1932', roadD: '#090914', key: '#ffe2a8', tree: '#ffd0dc', lo: '#f3f0ff', hi: '#fff7e4' },
};
const NAMES = Object.keys(KEYS.dusk);
const LIN = Object.fromEntries(Object.entries(KEYS).map(([k, v]) => [k, Object.fromEntries(NAMES.map(n => [n, new THREE.Color(v[n])]))]));

export const M = Object.fromEntries(NAMES.map(n => [n, U3(KEYS.dusk[n])])); // uniforms, shared by reference
export const MS = { wet: { value: 0.6 }, bloom: { value: 1 }, storm: { value: 0 }, flash: { value: 0 }, flashX: { value: 0.5 } }; // wet: how much the street mirrors; bloom: how much blossom is left on the trees
const aim = Object.fromEntries(NAMES.map(n => [n, new THREE.Color(KEYS.dusk[n])])), aimS = { wet: 0.6, bloom: 1, storm: 0 };
let started = false, rate = 1.6;

const smooth = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };

// p: how far the rider has turned (items.js progress()); won: already a dragon; slow: the reveal, where the sky takes its time
export function setMood({ p = 0, won = false, rain = 0, storm = 0 }, slow = false) {
  const a = p < 0.42 ? LIN.dusk : LIN.indigo, b = p < 0.42 ? LIN.indigo : LIN.storm, k = p < 0.42 ? smooth(0.03, 0.4, p) : smooth(0.45, 0.86, p);
  for (const n of NAMES) if (won) aim[n].copy(LIN.kohaku[n]); else aim[n].lerpColors(a[n], b[n], k);
  aimS.wet = 0.6 + 0.4 * rain; aimS.storm = won ? 0.35 * storm : storm;
  aimS.bloom = won ? 1 : 1 - 0.86 * smooth(0.25, 0.85, p); // the storm strips the trees; the gate brings them back into flower
  rate = slow ? 0.8 : 1.6;
  if (!started) { started = true; easeMood(99); }
}
export function easeMood(dt) {
  const k = 1 - Math.exp(-dt * rate);
  for (let i = 0; i < NAMES.length; i++) M[NAMES[i]].value.lerp(aim[NAMES[i]], k);
  MS.wet.value += (aimS.wet - MS.wet.value) * k; MS.bloom.value += (aimS.bloom - MS.bloom.value) * k; MS.storm.value += (aimS.storm - MS.storm.value) * k;
}
