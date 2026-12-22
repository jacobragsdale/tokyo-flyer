// The band: a clock that plays score.js a sixteenth at a time, and listens to the game.
//
// Sections change with what you do (horizontal): lounge (title, shop, results) → slope (the in-run) → air → ride (a dragon's
// back) → air → lounge. Players come and go inside a section with speed, height and progress (vertical); see balance().
// The band also knows when you'll reach the lip (g.lip, from a dry run of the physics) and stretches time by a few per cent
// so that the count-in ends, and the chorus starts, exactly as you leave it.
import { ctx, B, clamp, rnd, glide, hit, note, synth, pump, tapeStop, PATCH } from './mixer.js';
import { S16, CH, SONG, TURN, GOLD, GROOVE, FILLS, RIFF, ARPS, LEAP, snap, sing, chordsOf, tuneOf } from './score.js';

const SWING = 0.13 * S16; // s: how late the off-sixteenths fall
let ahead = 0.14, woke = 0; // s: how far ahead notes are booked. Grows when the machine is slow to come back to us (woke: when it last did)
let sec = 'lounge', blk = 0, step = 0, T = 0, mood = 0, key = 0, take = 0; // T: when the next sixteenth is due
let aim = 0, togo = 99, counted = -1, grace = 0, rest = 0, hype = 0, last = 0; // aim: when the lip comes; togo: sixteenths until then
const marks = [], line = []; // sixteenths booked lately {t, i}; chords {t, c, key}
export const band = { count: null }; // count(t, i): the count-in is a sound effect, so it plays with the music off too

const moodOf = g => (g.won ? 3 : g.storm > 0.12 ? 2 : g.p > 0.2 ? 1 : 0);
export const peek = () => ({ sec, blk, bar: step >> 4, step: step & 15, mood, key, T, aim, togo });

// ---------- for the sound effects: what chord is sounding, and when the next beat falls

export function harmony(t = ctx.currentTime) {
  let h = line[0]; for (const x of line) if (x.t <= t + 0.02) h = x;
  return h ?? { c: CH.F69, key };
}
// The first moment from t on that falls on an n-sixteenths grid (0.5: thirty-seconds).
export function grid(n, t = ctx.currentTime) {
  if (n < 1) { const b = grid(1, t), a = b - S16 / 2; return a >= t ? a : b; }
  for (const m of marks) if (m.t >= t && m.i % n === 0) return m.t;
  if (T < t) return t; // the clock isn't running yet
  return T + ((n - (step % n)) % n) * S16;
}

function go(name, g, at = T) {
  sec = name; blk = 0; step = 0; T = at; togo = 99; counted = -1; last = 0;
  mood = name === 'gate' ? 3 : moodOf(g); key = mood === 3 ? GOLD : 0;
  if (name === 'air') { take++; grace = at + 0.9; aim = 0; }
}
// Cut to a section now (the reveal, the finale) and say when it starts.
export function jump(name, g) { go(name, g, ctx.currentTime + 0.03); marks.length = 0; return T; }
export function wipeout() { tapeStop(); rest = ctx.currentTime + 1.7; aim = 0; }
export const lift = () => { hype = ctx.currentTime + 5; }; // a perfect pop: the whole band leans in for a couple of bars
export const lipIn = s => { aim = s > 0 ? ctx.currentTime + s : 0; };

// Where the music should be, given what the player is doing. Changes land on a beat, or on the lip.
function route(g) {
  if (rest) { if (T < rest) T = rest; rest = 0; return go('lounge', g); }
  if (SONG[sec].length <= blk) return go(sec === 'gate' ? 'air' : 'lounge', g); // the reveal and the finale play out, then hand over
  if (sec === 'gate' || sec === 'finale') return;
  const want = g.mode !== 'run' ? 'lounge' : g.ride ? 'ride' : g.landed ? 'lounge' : g.launched ? 'air' : 'slope';
  if (aim && (sec === 'slope' || sec === 'ride') && aim - T < 0.4 * S16) return go('air', g, Math.max(T, aim));
  if (want === sec) {
    if (sec !== 'lounge' || step % 16) return;
    if ((moodOf(g) === 3) !== (mood === 3)) go('lounge', g); else mood = moodOf(g); // (a reset takes the song back to F)
    return;
  }
  if (want === 'air' ? step % 2 === 0 : step % 4 === 0 && (want === 'lounge' || T > grace)) go(want, g);
}

export function tick(g) {
  const now = ctx.currentTime;
  ahead = Math.max(0.14, ahead - 0.0005, woke ? Math.min(0.6, 0.06 + 1.25 * (now - woke)) : 0); woke = now;
  if (T < now - 2) T = now + 0.06; // just started, or been asleep
  while (T < now + ahead) {
    route(g);
    let len = S16;
    if (aim > T && (sec === 'slope' || sec === 'ride')) { // how many sixteenths to the lip, ending on an eighth
      const left = (aim - T) / S16; togo = Math.round(left);
      if ((togo + step) % 2) togo += left > togo ? 1 : -1;
      len = (aim - T) / (togo = Math.max(1, togo));
      const i = 3 - togo / 2;
      if (i >= 0 && i % 1 === 0 && i > counted) band.count?.(T, counted = i);
    } else togo = 99;
    marks.push({ t: T, i: step }); if (marks.length > 24) marks.shift();
    if (T > now - 0.01) play(g, T); // (missed it: count the beat and say nothing)
    T += clamp(len, 0.7 * S16, 1.4 * S16);
    if (++step % 16 === 0 && step >= 16 * SONG[sec][blk].ch.length) { // next block
      step = 0; blk++;
      if (sec === 'air' && blk >= SONG.air.length) blk = TURN;
      else if (sec !== 'gate' && sec !== 'finale') { blk %= SONG[sec].length; mood = moodOf(g); }
    }
  }
}

// ---------- one sixteenth

const LEADS = [['flute', 'reed'], ['reed', 'horn'], ['wire', 'reed'], ['dragon', 'wire']];
const LEVEL = { flute: 0.23, reed: 0.15, horn: 0.15, wire: 0.105, dragon: 0.12 };
const at = (ps, bar) => ps[bar % ps.length];

function play(g, t) {
  const b = SONG[sec][blk], G = GROOVE[b.groove], ch = chordsOf(b, mood), bar = step >> 4, s = step & 15, n = ch.length;
  const cs = ch[bar], c = sec === 'slope' && togo <= 8 ? ch[mood === 2 ? 1 : 0][0] : cs[s >= 8 && cs[1] ? 1 : 0], hot = t < hype, air = sec === 'air' || (sec === 'gate' && blk) || (sec === 'finale' && blk);
  const after = bar + 1 < n ? ch[bar + 1][0] : sec === 'air' ? chordsOf(SONG.air[(blk + 1) % SONG.air.length], mood)[0][0] : ch[0][0]; // the next bar's chord
  const next = s < 8 && cs[1] ? cs[1] : sec === 'slope' && togo <= 16 - s ? chordsOf(SONG.air[0], mood)[0][0] : after;
  if (s === 0 || line.at(-1)?.c !== c) { line.push({ t, c, key }); if (line.length > 8) line.shift(); }
  if (!g.musicOn) return;
  const off = t + (s % 2 ? SWING : 0), late = () => off + rnd(0, 0.006), vel = v => v * rnd(0.88, 1.08);
  const up = x => x + key;

  // ---- drums
  const roll = sec === 'slope' && togo <= 8, fill = air && bar === n - 1 && n > 2 && b.groove !== 'falls';
  const kit = fill && s >= 4 ? FILLS[(take + blk) % FILLS.length] : null, k = kit ? kit[s] : at(G.kick, bar)[s], sn = kit ? kit[s] : at(G.snare, bar)[s];
  if (g.mode !== 'title') {
    if (k === 'k') { hit('kick', t, sec === 'lounge' ? 0.5 : vel(0.92), { dest: B.drums, lp: sec === 'lounge' ? 1200 : 0 }); if (sec !== 'lounge') pump(t); }
    if (roll) hit('snare', off, 0.16 + 0.06 * (8 - togo), { dest: B.drums, rate: 1 + 0.02 * (8 - togo) });
    else if (sn === 's') hit('snare', t, vel(kit && s > 12 ? 0.45 + 0.1 * (s - 12) : 0.72), { dest: B.drums, rate: mood === 2 ? 0.92 : 1 });
    else if (sn === 'g') hit('snare', late(), vel(0.13), { dest: B.drums, rate: 1.06, lp: 3500 });
    else if (sn === 'r') hit('rim', late(), vel(0.4), { dest: B.drums });
    else if (sn === 'c') { hit('clap', t, vel(0.6), { dest: B.drums }); hit('snare', t, vel(0.34), { dest: B.drums }); }
    else if ('hml'.includes(sn) && sn !== '.') hit('tom', t, vel(0.8), { dest: B.drums, rate: { h: 1.5, m: 1.15, l: 0.85 }[sn], p: { h: -0.4, m: 0, l: 0.4 }[sn] });
    const h = at(G.hat, bar)[s], acc = s % 4 === 0 ? 1 : s % 2 ? 0.55 : 0.78;
    if (h === 'x') hit('hat' + ((s * 5 + bar) % 3), late(), vel(0.34 * acc), { dest: B.perc, rate: rnd(0.97, 1.03) });
    else if (h === 'X') hit('shaker', late(), vel(0.4 * acc), { dest: B.perc, p: -0.4, rate: rnd(0.95, 1.05) });
    else if (h === 'o') hit('open', off, vel(0.26), { dest: B.perc, hold: 0.13 });
    if (s === 0 && air && (bar === 0 || (bar === 4 && b.groove === 'falls'))) hit('crash', t, bar ? 0.2 : 0.36, { dest: B.drums, p: 0.3 });
    if (mood >= 2 && air && (s === 0 || s === 10)) hit('taiko', t, s ? 0.2 : 0.34, { dest: B.drums, rate: 1.05 });
  }
  const tk = G.taiko && at(G.taiko, bar)[s];
  if (tk && tk !== '.') hit('taiko', t, tk === 'T' ? 0.4 : vel(0.2), { dest: B.koto, rate: tk === 'T' ? 0.9 : 1.35, p: tk === 'T' ? 0 : 0.5 });

  // ---- bass: leads into every chord change by a semitone, from whichever side it's coming
  const two = cs[1] ? 8 : 16, end = s < two ? two : 16; // where this chord gives way; whatever the pattern says, the second one is struck
  const bp = at(G.bass, bar), bs = s === two ? 'r' : bp[s], root = c.bass;
  if (g.mode !== 'title' && bs !== '.') {
    let len = 1; while (s + len < end && bp[s + len] === '.') len++;
    const hold = len * S16 * 0.92, m = bs === 'f' ? root + (c.scale.includes((root + 7) % 12) ? 7 : 6) : bs === 'a' ? next.bass + (root > next.bass ? 1 : -1) : root;
    if (bs === 'g') hit('ghost', late(), vel(0.5), { dest: B.bass });
    else if (bs === 'R' && sec !== 'lounge') note('pop', off, up(root + 12), vel(0.52), { dest: B.bass, hold: Math.min(hold, 0.16) });
    else note('bass', off, up(m), vel(s === 0 ? 0.95 : 0.78), { dest: B.bass, hold });
  }

  // ---- keys: rolled a little, low note first; 'p' plays the next chord early and ties it over the bar line
  const kp = at(G.keys, bar), ks = s === two ? 'x' : kp[s];
  if (ks !== '.') {
    const v = ks === 'p' ? after.v : c.v, soft = sec === 'lounge';
    let len = 1; while (s + len < end && kp[s + len] === '.') len++;
    v.forEach((m, i) => note('ep', late() + i * (soft ? 0.016 : 0.004), up(m), vel(soft ? 0.23 : 0.2) * (i === 3 ? 1.15 : 1), { dest: B.keys, hold: len * S16 * (soft ? 1.02 : 0.7), lp: soft ? 1900 + 2200 * Math.random() : 6500 }));
    if (soft && s === 0 && bar % 4 === 3) note('ep', t + 0.05, up(c.v[1] + 12), 0.12, { dest: B.keys, lp: 2400 });
  }

  // ---- guitar: sixteenths, two or three strings at a time, up and down
  const gs = G.gtr && at(G.gtr, bar)[s];
  if (gs === 'x') { const v = c.v.slice(1).map(m => m + 12); (s % 2 ? v.reverse() : v).forEach((m, i) => note('gtr', late() + i * 0.007, up(m), vel(0.3), { dest: B.gtr, hold: 0.09 })); }
  else if (gs === 'm') hit('mute', late(), vel(0.3), { dest: B.gtr, rate: rnd(0.9, 1.15) });

  // ---- pads, and strings an octave up that only come in with height
  if (s === 0 || (s === 8 && cs[1])) {
    const hold = (cs[1] ? 8 : 16) * S16 * (togo < 16 ? 0.9 : 1), v = sec === 'lounge' ? 0.05 : 0.062;
    synth(t, c.v.map(up), v, hold, { ...PATCH.pad, osc: [['sawtooth', 0, -8, 1]] }, B.padL);
    synth(t, c.v.map(up), v, hold, { ...PATCH.pad, osc: [['sawtooth', 0, 8, 1]] }, B.padR);
    if (air && (g.h > 0.25 || mood === 3)) synth(t, [up(c.v[1] + 12), up(c.v[3] + 12)], 0.03 + 0.03 * clamp(g.h), hold, { ...PATCH.pad, vib: 9 }, bar % 2 ? B.padL : B.padR);
  }

  // ---- brass: answers the tune at the ends of its phrases
  const br = G.brass?.[bar];
  if (br && br[s] === 'x' && (mood || hot || sec === 'ride')) {
    let len = 1; while (s + len < 16 && br[s + len] === '.' && len < 5) len++;
    synth(off, c.v.slice(1).map(m => up(m + (sec === 'ride' ? 0 : 12))), sec === 'ride' ? 0.055 : 0.06, len < 4 ? 0.09 : len * S16 * 0.8, PATCH.brass, B.brass);
  }

  // ---- arpeggio: glass, up in the air
  const a = air && ARPS[(take + blk) % 3][s];
  if (a && a !== '.' && g.h > 0.08) note('chime', late(), up(c.v[a % 4] + 12 * (1 + (a >> 2)) + (b.groove === 'falls' ? 12 : 0)), vel(0.2), { dest: B.arp, hold: 0.3 });

  // ---- the koto: a riff on a dragon's back, and rain-like doubling of the tune once he is one
  if (sec === 'ride') { const r = RIFF[(bar % 2) * 16 + s]; if (r !== '.') note('koto', late(), up(sing(c, +r, 60)), vel(s % 4 ? 0.34 : 0.46), { dest: B.koto, bend: s % 8 ? 0.004 : 0.025 }); }

  // ---- the tune
  const mel = tuneOf(b, mood)?.[bar]?.find(x => x[0] === s);
  if (!mel) return;
  const m = up(snap(mel[1], c.scale)), hold = mel[2] * S16;
  if (sec === 'lounge') { // someone at the piano, thinking of it; a music box remembers it better as the nights go on
    note('ep', off + 0.01, m + (mood === 3 ? 12 : 0), 0.4, { dest: B.keys, hold: hold * 1.1, lp: 2600 });
    if (mood) note('chime', off + 0.02, m + 24, 0.06 + 0.03 * mood, { dest: B.arp });
    return;
  }
  const who = LEADS[mood][take % 2], cl = hold * 0.94, v = LEVEL[who] * vel(1);
  synth(off, [m], v, cl, PATCH[who], B.lead, { from: last && Math.abs(last - m) <= 7 && mel[0] ? last : 0, open: 0.8 + 0.4 * g.v });
  last = m;
  if (hot || (blk === 3 && mood)) synth(off, [up(snap(m - key - 3, c.sing))], v * 0.5, cl, PATCH.horn, B.lead); // harmony underneath
  if (mood === 3) note('koto', off, m, 0.24, { dest: B.koto, bend: 0.02 });
  else if (!mood) note('ep', off, m, 0.16, { dest: B.keys, hold: cl });
}

// ---------- the mix, from how the run is going (every frame)

const STILL = { drums: 0, perc: 0, bass: 0, keys: 0, gtr: 0, pad: 0, arp: 0, lead: 0, brass: 0, koto: 0, haze: 0 }, L = { ...STILL };
let sag = 0, mixed = 0; // sag: how far the music has slumped in a stall; mixed: when balance() last ran
export function balance(g) {
  Object.assign(L, STILL);
  const v = g.v, h = g.h, title = g.mode === 'title'; let tone = 18000, tc = 0.25;
  if (sec === 'lounge') {
    Object.assign(L, { drums: 1.1, perc: 0.6, bass: 1, keys: 1, pad: 0.5, arp: 0.6, haze: 0.4 });
    if (title) Object.assign(L, { pad: 0.5, haze: 0.6 });
    tone = title ? 7000 : 11000; tc = 0.5;
  } else if (sec === 'slope') { // the band behind a door that opens as you pick up speed; by the lip it's wide open
    const near = clamp(1.2 - togo / 26);
    Object.assign(L, { drums: 0.6 + 0.3 * v, perc: 0.25 + 1.1 * v, bass: 0.9, keys: 0.5, gtr: 0.3 + 0.9 * v, pad: 0.35 + 0.5 * near });
    tone = 700 + 9000 * clamp(1.6 * v) ** 1.6 + 8000 * near ** 3;
  } else if (sec === 'ride') Object.assign(L, { drums: 0.8, perc: 0.7, bass: 0.95, keys: 0.35, pad: 0.6, brass: 0.9, koto: 1 });
  else if (sec === 'gate' && !blk) { Object.assign(L, { bass: 0.8, keys: 0.6, pad: 1.1 }); tc = 0.05; }
  else Object.assign(L, { drums: 0.95, perc: 0.6 + 0.35 * v, bass: 0.95, keys: 0.62, gtr: 0.45 + 0.5 * v, pad: 0.5 + 0.5 * h, arp: 0.25 + 0.75 * h, lead: 1, brass: 0.95, koto: 0.8 });
  if (g.swim > 0.05) { tone = 1500; tc = 0.08; }                    // under the falling water, and out again
  const now = ctx.currentTime, dt = Math.min(0.1, now - mixed); mixed = now;
  sag = clamp(sag + (g.stalled ? dt / 1.1 : -dt / 0.35)); // the wing lets go, and so, over a second or so, does the band. A moment's mush is only felt in the foley
  if (sag > 0.25) { tone = Math.min(tone, 14000 * 0.1 ** sag); tc = 0.1; }
  glide(B.wow.gain, 0.0009 * clamp(sag * 1.4 - 0.4), 0.08);
  glide(B.tone.frequency, tone, tc);
  for (const n in L) glide(B[n].gain, L[n], tc);
  glide(B.panL, -0.35 - 0.6 * h, 0.5); glide(B.panR, 0.35 + 0.6 * h, 0.5); // the higher, the wider
  const open = 900 + 1500 * v + 1700 * h; glide(B.padL.frequency, open, 0.4); glide(B.padR.frequency, open * 1.12, 0.4);
  glide(B.mroom.gain, g.musicOn ? 0.8 + 0.6 * h : 0, 0.3);
  glide(B.music.gain, g.musicOn ? 1 : 0, 0.12);
}
