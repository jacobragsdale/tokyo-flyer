// Tokyo Flyer audio: everything you hear is synthesised here, with no files. This is the only module the game talks to; the
// rest lives in audio/: score.js (the music, as data), band.js (plays it, following the run), bank.js (the instruments),
// sfx.js (cues), foley.js (wind, rain, street, wing, fire) and mixer.js (the graph). docs/sound-direction.md explains it.
// Every call is a silent no-op until unlock(), and nothing in here ever throws into the game.
import { ctx, voices, B, TRIM, build, load, has, buf, clamp, glide } from './audio/mixer.js';
import { band, tick, balance, peek, lipIn } from './audio/band.js';
import { SFX } from './audio/sfx.js';
import { foley } from './audio/foley.js';

const quiet = p => p?.catch?.(() => {});
let fault = null; // the first thing that went wrong, for the tests: nobody else would ever know
const safe = fn => (...a) => { try { return fn(...a); } catch (e) { fault ??= e; /* audio must never break the game */ } };
// What the ears know about the run. v: speed 0..1; h: height 0..1; lip: s until the lip (or a dragon's head), 0 when there's none ahead
const g = { mode: 'title', musicOn: true, launched: false, landed: false, ground: true, air: false, ride: false, water: false, tuck: false, glide: false, stalled: false, boosting: false, crashed: false, won: false,
  v: 0, h: 0, lip: 0, swim: 0, pull: 0, fuel: 1, p: 0, rain: 0, storm: 0, sled: 0, booster: 0, glider: 0 };
let muted = false, seen = 0, burning = false, low = false; // seen: when the game last drew a frame

function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    build(AC);
    setMuted(muted);
    const s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, 22050); s.connect(ctx.destination); s.start(); // older iOS wants to hear something first
    setInterval(safe(beat), 25); // the clock: notes are booked 140 ms ahead or more, whatever the frame rate
    // out of sight: fade, then sleep. iOS also interrupts us for calls; the next touch or return wakes it
    document.addEventListener('visibilitychange', safe(() => {
      if (document.hidden) { master(0.02); setTimeout(safe(() => document.hidden && quiet(ctx.suspend())), 120); }
      else { quiet(ctx.resume()); master(0.15); }
    }));
  }
  if (ctx.state !== 'running') quiet(ctx.resume());
}

function beat() {
  if (!has('noise', 'room', 'kick', 'ep57')) return; // the band is still tuning up
  if (!B.room.buffer) B.room.buffer = buf('room');
  if (ctx.currentTime - seen > 0.3 && g.mode === 'run') foley(0, { ...g, mode: 'still' }); // the game stopped drawing: let the wind die down
  tick(g);
}

function frame(dt, s) {
  if (!ctx) return;
  Object.assign(g, s);
  g.v = clamp((+s.speed || 0) / 80); g.h = clamp((+s.alt || 0) / 160); seen = ctx.currentTime;
  lipIn(g.lip);
  const b = g.mode === 'run' && g.boosting && !g.crashed;
  if (b !== burning) { if (b) play('ignite'); else if (g.fuel <= 0) play('dry'); burning = b; }
  if (b && g.fuel < 0.2 && !low) play('low'); low = b ? g.fuel < 0.2 : low && g.fuel < 0.2;
  balance(g); foley(dt, g);
}

// k: how strongly, or which one (sfx.js says); delay: s from now
function play(name, k = 1, delay = 0) {
  if (!ctx || ctx.state !== 'running' || !Object.hasOwn(SFX, name)) return;
  if (muted && name !== 'win' && name !== 'awaken' && name !== 'crash') return; // (these move the band as well)
  SFX[name](ctx.currentTime + Math.max(0, +delay || 0), clamp(+k || 0, 0, 40), g);
}
band.count = (t, i) => muted || SFX.count(t, i);

const master = tc => glide(B.out.gain, document.hidden || (muted && !g.musicOn) ? 0 : 1, tc); // with both switches off not even an echo is left
function setMuted(b) { // effects and foley only: the music has its own switch
  muted = !!b;
  if (ctx) for (const n in TRIM) glide(B[n].gain, muted ? 0 : TRIM[n], 0.03);
  if (ctx) master(0.03);
}
function setMusic(b) { g.musicOn = !!b; if (ctx) { balance(g); master(0.1); } }

safe(load)();
export const audio = {
  unlock: safe(unlock), frame: safe(frame), play: safe(play), setMuted: safe(setMuted), setMusic: safe(setMusic),
  peek: () => ({ on: !!ctx, state: ctx?.state, voices, fault: fault && String(fault.stack ?? fault), ...peek() }), // for tests
};
