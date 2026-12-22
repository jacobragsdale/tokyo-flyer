// Game glue: fixed-step loop, input, camera, run lifecycle and scoring.
import { makeTerrain, newRider, step, pickup, nearby, DT } from './physics.js';
import { makeInput } from './input.js';
import { makeSky } from './sky.js';
import { TRACKS, GOAL, loadSave, storeSave, newSave, loadoutStats, buy, payout, isRecord, wallet, progress, weather } from './items.js';
import { createView } from './view.js';
import { initUI, showScreen, updateHUD, toast, hush, releasePad } from './ui.js';
import { audio } from './audio.js';

const T = makeTerrain();
let save = loadSave();
const demo = new URLSearchParams(location.search).get('yen'); // ?yen=50000: pocket money for a demo (once; the URL is cleaned)
if (demo) { save.yen = wallet(save.yen + wallet(demo)); storeSave(save); history.replaceState(null, '', location.pathname); }
const view = createView(document.getElementById('game'), T, { thunder: (delay, k) => audio.play('thunder', k, delay) });
// what the world reads from the save: how far the rider has turned, whether they're a dragon yet, and the weather
const look = () => { const p = progress(save.levels); return (lk = { p, dragon: save.won, won: save.won, legacy: save.legacy, ...weather(p, save.won) }); };
let lk;
view.setLoadout(save.levels, look());
audio.setMuted(save.settings.muted);
audio.setMusic(save.settings.music);

let mode = 'title', title = true; // title: that screen is up (mode is already 'shop' behind it); only the audio asks
let st = loadoutStats(save.levels);
let r = newRider(T, st);
const prev = { x: r.x, y: r.y, a: r.a };
const input = makeInput(), { inp } = input;
const cam = { x: r.x + 8, y: r.y, h: 16, roll: 0, mirror: false }; // mirror: framed in the shop's mirror
const eye = { x: cam.x, y: cam.y, h: cam.h, lead: 0, trauma: 0, punch: 0 }; // smoothed camera before shake
const TIME_SCALE = 1.2; // research: same trajectories, ~20% snappier
let freeze = 0, slowT = 0, slowK = 1, cineT = 0, line = 0; // cineT: the reveal's close-up, s left; line: its next caption
let fanfare = 0; // s until the results play the record's fanfare (after the tally); gone if you've left by then
let cut = false; // the rider jumped across the city between screens: the camera cuts instead of flying after him
let sky = makeSky(1, T), climbed = 0, note = 0, tick = 0; // falls: metres of climb given this run, notes sung in this one; ticks to a dragon's lip
let jumpShown = false, wasStalled = false, stallT = -9, acc = 0, next = 0, got = { lanterns: 0, rings: 0, yen: 0 }, milestone = 0, recordShown = false, endTimer = -1, awoke = false;
const events = [];

const shopData = () => ({ save, tracks: TRACKS, goal: GOAL });
const runDist = () => r.jump ?? Math.max(0, r.maxX); // ski-jump scoring: where you first touch down past the lip

initUI({
  onLaunch: startRun,
  onBuy(id) {
    if (buy(save, id)) {
      audio.play('buy', Math.min(1, save.levels[id] / 5)); storeSave(save);
      st = loadoutStats(save.levels); view.setLoadout(save.levels, look()); resetRider();
      view.fx('look', { x: r.x, y: r.y });
    } else audio.play('deny');
    showScreen('shop', shopData());
  },
  onEndRun: () => mode === 'run' && finish(),
  onReset() { // erases progress only: the sound settings stay, and a dragon you became stays up in the sky
    save = { ...newSave(), settings: save.settings, legacy: (save.legacy | 0) + (save.won ? 1 : 0) }; storeSave(save);
    st = loadoutStats(save.levels); view.setLoadout(save.levels, look()); resetRider(); showScreen('shop', shopData());
  },
  onSetting(key, value) {
    save.settings[key] = value; storeSave(save);
    if (key === 'muted') { audio.setMuted(value); if (!value) audio.play('tap'); }
    if (key === 'music') audio.setMusic(value);
  },
  onInput(name, down) { input.press(name, down); },
  onTap(ok) { audio.play(ok ? 'tap' : 'deny'); },
  onScreen(name) { // ui.js moves title→shop and results→shop on its own
    title = name === 'title';
    if (name === 'shop' && mode !== 'shop') { mode = 'shop'; resetRider(); audio.play('tap'); }
  },
});
showScreen('shop', shopData());
showScreen('title', shopData());

// ------------------------------------------------------------------ input

addEventListener('keydown', e => {
  audio.unlock();
  if (mode !== 'run') return;
  if (e.code === 'Escape') return finish();
  if (input.keydown(e)) e.preventDefault();
});
addEventListener('keyup', input.keyup);
addEventListener('pointerdown', () => audio.unlock());
addEventListener('touchend', () => audio.unlock());
const letGo = () => { releasePad(); input.letGo(); };
addEventListener('blur', letGo);
document.addEventListener('visibilitychange', () => document.hidden && letGo()); // (phones switch away without a blur)

// ------------------------------------------------------------------ run lifecycle

function resetRider() {
  r = newRider(T, st);
  Object.assign(prev, { x: r.x, y: r.y, a: r.a });
  if (Math.abs(r.x - eye.x) > 160) cut = true;
}

function startRun() {
  audio.unlock();
  st = loadoutStats(save.levels);
  resetRider();
  letGo();
  sky = makeSky(save.runs + 1, T); climbed = note = tick = 0;
  next = 0; got = { lanterns: 0, rings: 0, yen: 0 }; milestone = 0; recordShown = save.best < 20; // (everything is a record at first: no fuss)
  endTimer = -1; jumpShown = false; awoke = false;
  acc = 0; freeze = slowT = cineT = 0;
  view.startRun({ sky, best: save.best });
  mode = 'run';
  showScreen('run', { save });
  audio.play('go');
}

// what the run would pay if it ended now: the HUD counts up to exactly what the results then hand over
const earned = dist => payout({ dist, airtime: r.airtime, maxAlt: r.maxAlt, flips: r.flips, landing: r.landing, lanterns: got.lanterns, rings: got.rings }, st.mult, save.best);

function finish() {
  if (mode !== 'run') return;
  letGo();
  const dist = runDist(), pay = earned(dist), newRecord = isRecord(dist, save.best);
  const won = awoke || (dist >= GOAL && !save.won);
  const short = save.best >= 20 && isRecord(save.best, dist) && save.best - dist < 6 + 0.05 * save.best ? save.best - dist : 0; // so close
  save.yen += pay.total; save.runs++;
  save.best = Math.max(save.best, dist);
  if (won) save.won = true;
  storeSave(save);
  mode = 'results';
  audio.play(won ? 'win' : 'tally', won ? 1 : pay.lines.length);
  fanfare = !won && newRecord && save.best >= 20 ? 0.35 + 0.16 * pay.lines.length + 0.8 : 0;
  showScreen('results', {
    save,
    summary: { dist, best: save.best, newRecord, won, airtime: r.airtime, maxAlt: r.maxAlt, maxSpeed: r.maxSpeed,
      flips: r.flips, landing: r.landing, lanterns: got.lanterns, rings: got.rings, climbed, rides: r.rides, short, lines: pay.lines, total: pay.total },
  });
}

function pickups() {
  const items = sky.items;
  next = nearby(items, next, r.x);
  for (let i = next; i < items.length && items[i].x < r.x + 12; i++) {
    const it = items[i];
    if (it.taken || !pickup(r, it, st)) continue;
    it.taken = true;
    view.collect(it.id);
    if (it.kind === 'ring') { got.rings++; audio.play('ring'); eye.trauma += 0.15; }
    else { got.lanterns++; audio.play('coin'); }
  }
}

const MARKS = [50, 100, 200, 300, 500, 750, 1000, 1500, 2000, 2500, 3000, GOAL, 4000, 5000, 7500, 10000];
const flipName = (n, back) => `${['', '', 'DOUBLE ', 'TRIPLE ', 'QUAD '][n] ?? n + '× '}${back ? 'BACKFLIP' : 'FRONTFLIP'}`;

const hitStop = (f, t = 0, k = 1) => { freeze = Math.max(freeze, f); if (t) { slowT = t; slowK = k; } };

function handle(e) {
  switch (e.type) {
    case 'pop':
      audio.play('pop', e.perfect ? 2 : e.early || e.late ? 0 : 1);
      eye.trauma += 0.15;
      if (e.perfect) { toast('PERFECT POP!', 'great'); hitStop(0.05, 0.22, 0.5); }
      else if (e.early) toast('EARLY POP', 'bad');
      else if (e.late) toast('LATE POP', 'bad');
      view.fx('pop', e);
      break;
    case 'launch':
      audio.play('launch', Math.min(1, e.speed / 30));
      view.fx('launch', e);
      break;
    case 'flip': audio.play('flip', e.n); break;
    case 'enter': note = 0; audio.play('splash', e.gate ? 1.6 : 0.8); view.fx('enter', e); break;
    case 'fall': // out of the water: say how much of the climb you got
      climbed += e.gain;
      if (e.gain < 3) break;
      audio.play('surface');
      if (!e.full) toast(`CLIMB  +${e.gain.toFixed(0)} m`, 'good'); // (a full one was announced as it happened)
      view.fx('surface', e);
      break;
    case 'full': // the fall has given all it had: time to level off
      audio.play('full'); eye.trauma += 0.12;
      toast(`FULL CLIMB  +${e.gain.toFixed(0)} m`, 'great');
      break;
    case 'board':
      tick = 0; audio.play('board', e.smooth ? 2 : 1);
      toast(e.smooth ? 'SMOOTH!' : 'HOLD ON!', e.smooth ? 'great' : 'good');
      eye.trauma += 0.35; hitStop(0.06, 0.35, 0.5);
      view.fx('board', e);
      break;
    case 'leave': audio.play('launch', 1); view.fx('launch', e); break;
    case 'land': {
      const hard = e.quality === 'hard';
      audio.play({ perfect: 'butter', good: 'clean', sketchy: 'sketchy', hard: 'hard' }[e.quality], Math.max(0.2, Math.min(1.5, e.vn / 10)));
      eye.trauma += hard ? 0.5 : 0.2;
      eye.punch = Math.min(0.04, 0.004 * e.vn);
      view.fx('land', e);
      if (!r.launched || e.x < 1 || e.airT < 0.25) break;
      if (e.quality === 'perfect') hitStop(0.04);
      if (hard) hitStop(0.07);
      if (r.landing && !jumpShown) { jumpShown = true; toast(`JUMP ${r.jump.toFixed(1)} m`, 'info'); }
      if (e.flips) toast(flipName(e.flips, e.back), 'great');
      toast({ perfect: 'BUTTER LANDING!', good: 'CLEAN LANDING', hard: 'HARD LANDING', sketchy: 'SKETCHY…' }[e.quality], e.quality === 'perfect' ? 'great' : e.quality === 'good' ? 'good' : 'bad');
      break;
    }
    case 'crash':
      audio.play('crash'); toast('WIPEOUT!', 'bad');
      eye.trauma += 0.9; eye.punch = 0.06;
      hitStop(0.12, 0.6, 0.35);
      if (!jumpShown && r.jump != null) { jumpShown = true; toast(`JUMP ${r.jump.toFixed(1)} m`, 'info'); }
      view.fx('crash', e);
      break;
  }
}

// The first time the rider flies past Tokyo Tower: the koi has leapt the Dragon Gate. Saved on the spot, so the
// next run starts as a dragon even if this one ends in a wipeout.
const CINE = 4.2, LINES = [[0.9, '登竜門', 'gate'], [1.7, 'THE KOI BECAME A DRAGON', 'caption']]; // s; s into it, words, kind
function awaken() {
  awoke = true; save.won = true; storeSave(save);
  hitStop(0.15, 1.6, 0.35); cineT = CINE; line = 0; hush(CINE * 1000); // nothing else gets to talk over this
  view.fx('awaken', { look: look() });
  audio.play('awaken');
  eye.trauma += 0.6;
}

// ------------------------------------------------------------------ camera

const damp = (k, dt) => 1 - Math.exp(-k * dt);
const noise = (t, s) => Math.sin(t * 2.1 + s) * 0.6 + Math.sin(t * 5.3 + s * 3.1) * 0.3 + Math.sin(t * 11.7 + s * 7.7) * 0.1;
let camT = 0;
function updateCamera(dt, v) {
  const speed = Math.hypot(v.vx, v.vy);
  const alt = Math.max(0, v.y - T.h(v.x));
  let h, lead, ty, m; cam.mirror = false;
  if (mode === 'run' || mode === 'results') {
    // zoom with speed, and far enough out that the ground below stays in frame (up to the 160 m cap);
    // narrow (portrait) screens zoom out further, or the lip and the landing ahead only show up ~0.4 s before you reach them
    const tall = Math.max(1, 0.8 / aspect());
    h = Math.min(160 * Math.min(1.5, tall), Math.max(12 + 0.5 * speed + 0.3 * alt, alt / 0.57 + 4) * tall);
    if (r.ride) h = 52 * tall; // on a dragon: closer in, its whole back in frame
    const L = 0.23 * h * aspect(); // look-ahead: the rider sits up to 23% left of centre, so the next fall shows early
    lead = Math.max(-L, Math.min(L, v.vx * 0.5));
    // rider ~37% up from the bottom near the ground; higher up, keep the ground ≥10% above the bottom edge
    // but never let the rider climb past ~67% (the HUD and the toasts live above that)
    ty = Math.max(v.y - 0.17 * h, Math.min(v.y + 0.125 * h, v.y - alt + 0.4 * h));
    if (cineT > 0) { h = (cineT > 2.7 ? 17 : 36) * Math.sqrt(tall); lead = 0; ty = v.y + 0.05 * h; } // the reveal: close in on him, then draw back until the whole dragon is in the frame
  } else if (mode === 'title') {
    h = 70; lead = 0; ty = 10;
  } else if ((m = mirror())) { // the shop: frame him in its mirror, so every purchase shows on him
    const big = save.won; cam.mirror = true; // ~1.6 m tall and ~2.3 m wide with his ride and tie; a dragon takes more room
    h = Math.max((big ? 4.3 : 1.6) / ((big ? 0.86 : 0.6) * m.h), (big ? 3.5 : 2.3) / (0.8 * m.w * aspect()));
    lead = -(m.cx - 0.5) * h * aspect() + (big ? 0.2 : 0); ty = v.y + (big ? 1.35 : 0.75) - (0.5 - m.cy) * h;
  } else {
    h = 20; lead = Math.min(11, 0.3 * h * aspect()); ty = v.y + (title && aspect() < 1 ? 0.34 : 0.025) * h; // parked at the gate, looking down the in-run (on a phone's title, below the words)
  }
  eye.h += (h - eye.h) * damp(h > eye.h ? (cineT > 0 ? 1.6 : 3) : cineT > 0 ? 5 : r.ride ? 2.5 : 1.2, dt);
  eye.lead += (lead - eye.lead) * damp(3, dt);
  if (cut) { cut = false; Object.assign(eye, { h, lead, x: v.x + lead, y: ty, trauma: 0, punch: 0 }); }
  const tx = mode === 'title' ? 25 : v.x + eye.lead;
  eye.x += (tx - eye.x) * damp(8, dt);
  eye.y += (ty - eye.y) * damp(5, dt);
  // trauma shake: offset ∝ trauma², decays; small floor while boosting / very fast
  const floor = mode === 'run' ? Math.max(v.boosting ? 0.25 : 0, Math.min(0.25, (speed - 30) / 60)) : 0;
  eye.trauma = Math.max(floor, Math.min(1, eye.trauma) - 1.8 * dt);
  eye.punch *= Math.exp(-6 * dt);
  camT += dt * 20;
  const sh = eye.trauma * eye.trauma, amp = 0.025 * eye.h * sh;
  cam.h = eye.h * (1 - eye.punch);
  cam.x = eye.x + amp * noise(camT, 1);
  cam.y = eye.y + amp * noise(camT, 2);
  cam.roll = 0.0436 * sh * noise(camT, 3); // ≤ 2.5°
}
const aspect = () => innerWidth / Math.max(1, innerHeight);
const mirrorEl = document.querySelector('.shop .mirror');
function mirror() { // the shop's clear window, in screen fractions (null when hidden or too small to show him)
  const b = mirrorEl?.getBoundingClientRect();
  return b && b.width > 60 && b.height > 60
    ? { cx: (b.left + b.width / 2) / innerWidth, cy: (b.top + b.height / 2) / innerHeight, w: b.width / innerWidth, h: b.height / innerHeight } : null;
}

// Seconds until the lip (the kicker's, or a dragon's head), or 0 when there's none ahead: the same physics run on ahead on a
// copy of the rider, a few times a second, with the keys as they are. The band uses it to land its downbeat on the leap.
let lipIn = 0, lipT = 0;
function untilLip(dt) {
  if (r.crashed || !(r.ride || !r.launched)) return (lipIn = lipT = 0);
  lipIn = Math.max(0, lipIn - dt);
  if ((lipT -= dt) > 0) return lipIn;
  lipT = 0.15;
  const c = { ...r, rode: {}, spent: {} }, keys = { down: inp.down, boost: inp.boost }, off = [], ride = r.ride, max = 8 * 240;
  let n = 0; while (n < max && !c.done && (ride ? c.ride : !c.launched)) { step(c, keys, st, T, off); n++; }
  return (lipIn = n < max && !c.done ? n * DT / TIME_SCALE : 0);
}

// ------------------------------------------------------------------ main loop

const view_r = { x: 0, y: 0, a: 0, vx: 0, vy: 0, speed: 0, ground: true, ride: false, swim: 0, fall: -1, water: 1, stalled: false, tuck: false, boosting: false, glide: false, crashed: false, fuel: 0, t: 0 };
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.max(0, Math.min((now - last) / 1000, 0.1)); // (the first frame's timestamp can lie before `last`)
  last = now;
  cineT = mode === 'run' ? Math.max(0, cineT - dt) : 0;
  if (cineT > 0 && line < LINES.length && CINE - cineT >= LINES[line][0]) { toast(LINES[line][1], LINES[line][2]); line++; }

  if (mode === 'results' && fanfare > 0 && (fanfare -= dt) <= 0) audio.play('best');

  if (mode === 'run' || mode === 'results') { // after the results come up the rider keeps skidding behind them
    let scale = TIME_SCALE;
    if (freeze > 0) { freeze -= dt; scale = 0; }
    else if (slowT > 0) { slowT -= dt; scale *= slowK; }
    acc += dt * scale;
    while (acc >= DT && !r.done) {
      prev.x = r.x; prev.y = r.y; prev.a = r.a;
      step(r, inp, st, T, events, sky);
      if (mode === 'run') { pickups(); for (const e of events) handle(e); }
      events.length = 0;
      acc -= DT;
    }
  }
  if (mode === 'run') {
    // the jump is scored at touchdown; give the landing a moment to breathe, then show the results
    if (endTimer < 0 && (r.done || (r.jump != null && r.t - r.landT > 2.2))) endTimer = r.done ? 0.9 : 0.2;
    if (endTimer >= 0 && (endTimer -= dt) < 0) finish();
    if (r.fall) while (r.gain > 3 * (note + 1)) audio.play('climb', note++); // the fall sings up the scale as you climb it
    if (r.ride) for (const tLip = (r.ride.x1 - r.x) / Math.max(1, r.s); tick < 3 && tLip < 0.95 - 0.3 * tick; tick++) { // 3, 2, 1, pop (the band counts it in too: audio/band.js)
      view.fx('tick', { x: r.ride.x1, y: r.ride.h(r.ride.x1), n: tick });
    }
    if (r.stalled && !r.fall && !wasStalled && cineT <= 0 && r.t - stallT > 2) { toast('STALL', 'bad'); audio.play('stall'); stallT = r.t; }
    wasStalled = r.stalled;

    const dist = runDist();
    while (milestone < MARKS.length && dist >= MARKS[milestone]) {
      const m = MARKS[milestone++];
      toast(m === GOAL ? 'TOKYO TOWER!' : `${m} m`, m === GOAL ? 'great' : 'info');
      view.fx('milestone', { x: r.x, y: r.y, dist: m });
      if (m === GOAL && !save.won) awaken();
      else audio.play('milestone', milestone);
    }
    if (!recordShown && isRecord(dist, save.best)) { recordShown = true; toast('NEW RECORD!', 'great'); audio.play('record'); }
    updateHUD({ dist, best: save.best, speed: Math.hypot(r.vx, r.vy), alt: Math.max(0, r.y - T.h(r.x)),
      fuel: st.fuel > 0 ? r.fuel / st.fuel : null, goal: GOAL,
      yen: earned(dist).total });
  }

  // interpolate between the last two physics states for smooth rendering at any refresh rate
  const k = mode === 'run' || mode === 'results' ? Math.min(1, acc / DT) : 1;
  let da = r.a - prev.a;
  da -= Math.PI * 2 * Math.round(da / (Math.PI * 2));
  Object.assign(view_r, {
    x: prev.x + (r.x - prev.x) * k, y: prev.y + (r.y - prev.y) * k, a: prev.a + da * k,
    vx: r.vx, vy: r.vy, speed: Math.hypot(r.vx, r.vy), ground: r.ground, tuck: r.tuck, ride: !!r.ride, swim: mode === 'run' ? r.swim : 0, fall: r.fall ? r.fall.i : -1, water: r.fall ? Math.max(0, r.left / r.fall.pays) : 1,
    boosting: r.boosting && mode === 'run', stalled: r.stalled && !r.fall, glide: r.glide, crashed: r.crashed, fuel: st.fuel ? r.fuel / st.fuel : 0, t: r.t,
  });
  updateCamera(dt, view_r);
  view.frame(dt, view_r, cam);
  audio.frame(dt, { mode: title ? 'title' : mode, launched: r.launched, landed: r.jump != null, ground: r.ground && !r.ride, air: !r.ground || !!r.ride, ride: !!r.ride, water: !!r.fall, swim: view_r.swim, tuck: r.tuck, glide: r.glide,
    stalled: mode === 'run' && view_r.stalled, boosting: view_r.boosting, crashed: r.crashed, speed: view_r.speed, alt: Math.max(0, r.y - T.h(r.x)), pull: Math.abs(r.gd) * view_r.speed, fuel: view_r.fuel,
    lip: mode === 'run' ? untilLip(dt) : 0, p: lk.p, won: lk.won, rain: lk.rain, storm: lk.storm, sled: save.levels.sled, booster: save.levels.booster, glider: save.levels.glider });
}
requestAnimationFrame(frame);
addEventListener('resize', () => view.resize());

// test hook (read-only use from automated playtests)
window.__game = { get r() { return r; }, get mode() { return mode; }, get save() { return save; }, get sky() { return sky; }, T, inp, cam };
