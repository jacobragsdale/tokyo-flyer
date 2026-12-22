// Tokyo Flyer renderer: bloom pipeline, camera, streamed terrain, in-run / kicker / start torii / lamps,
// distance boards, BEST / milestone beams, GOAL board, Tokyo Tower and the Dragon Gate, rising falls, the dragons that can
// be ridden, lanterns + boost rings, GPU particles, trail, speed lines, and the rider's dragon form once they've earned it. Rider art lives in rider.js; sky, city, dragons, lightning and
// weather come from backdrop.js.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { createBackdrop, Dragon, dragonMesh, PLAYER_DRAGON } from './backdrop.js';
import { M, MS } from './mood.js';
import { GradePass } from './grade.js';
import { createTower } from './tower.js';
import { createSakura } from './sakura.js';
import { GOAL } from './items.js';
import { GATE_X } from './sky.js';
import { TN, C, neon, U, PREMUL, TUBE, Art, vecMaterial, ribbonMaterial, Ribbon, arc, rrect, createRider } from './rider.js';

const smooth = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const K = 2 * Math.tan(THREE.MathUtils.degToRad(20)); // visible height at z = 0 per metre of camera distance
const BLOOM = 0.55;
const GATES = [20, 24, 33, 43, 54, 66];
const TOWER_X = GOAL + 30;
const RIDE_LEN = 78, RIDE_LEAD = 0.6; // the rideable dragon: body length, m, and how far down its back you land

export function createView(canvas, T, hooks = {}) {
  const phone = matchMedia('(pointer: coarse)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.info.autoReset = false;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(TN.bg_dark); // (setClearColor would bake sRGB into the linear buffer)
  const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 30000);
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: phone ? 0 : 4 }));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), BLOOM, 0.32, 1);
  const bloomSize = bloom.setSize.bind(bloom), BS = phone ? 0.5 : 1; // pass halves internally: ½ res desktop, ¼ phone
  bloom.setSize = (w, h) => bloomSize(w * BS, h * BS);
  // one NaN/Inf pixel from any shader would be smeared over the whole frame by the blur: drop it at the input
  bloom.materialHighPassFilter.fragmentShader = bloom.materialHighPassFilter.fragmentShader.replace(
    'vec4 texel = texture2D( tDiffuse, vUv );', 'vec4 texel = texture2D( tDiffuse, vUv ); if (any(isnan(texel)) || any(isinf(texel))) texel = vec4(0.);');
  composer.addPass(bloom);
  // The rider is drawn after bloom: bloom turned a figure 20–50 px tall into a ball of light. Its neon strokes keep
  // their in-shader halo; its booster flame stays in the bloomed scene (it's a light).
  const riderScene = new THREE.Scene(), riderPass = new RenderPass(riderScene, camera);
  riderPass.clear = false;
  composer.addPass(riderPass);
  const grade = new GradePass(U.uTime);
  composer.addPass(grade);

  const uH = { value: 20 }, uPtScale = { value: 500 }, uAspect = { value: 1 };
  const backdrop = createBackdrop(scene, camera, { bolt: (delay, k) => { flashCol.copy(FLASH_BOLT).multiplyScalar(Math.min(2, k)); F.flash = Math.max(F.flash, 0.8); hooks.thunder?.(delay, k); } });
  const add = (o, order, cull = false) => { o.renderOrder = order; o.frustumCulled = cull; scene.add(o); return o; };

  // ================================================================ terrain (streamed chunks, one ring buffer)
  const KX = T.kicker.x0, GX = KX - 5, KNOLL = T.h(1e-6);
  const gy0 = T.h(GX), gm0 = T.slope(GX) * -GX;
  const ground = x => { // ground line under the kicker: cubic from the in-run down to the knoll top
    if (x < GX || x >= 0) return T.h(x);
    const t = (x - GX) / -GX, t2 = t * t, t3 = t2 * t;
    return Math.min(T.h(x), (2 * t3 - 3 * t2 + 1) * gy0 + (t3 - 2 * t2 + t) * gm0 + (3 * t2 - 2 * t3) * KNOLL);
  };
  // The same line as a table, for whoever needs hundreds of heights a frame (the reflection, the landing cue): a lookup
  // makes no garbage. Doubled in length whenever a flight nears its end.
  const GT = { x0: -400, step: 0.5, n: 0, h: new Float32Array(0) };
  const pave = to => { const n = Math.ceil((to - GT.x0) / GT.step), h = new Float32Array(n); h.set(GT.h); for (let i = GT.n; i < n; i++) h[i] = ground(GT.x0 + i * GT.step); GT.h = h; GT.n = n; };
  pave(9000);
  const CW = 64, SPC = 0.5, NCOL = CW / SPC + 1, SLOTS = 24, BOT = -900;
  const fillPos = new THREE.BufferAttribute(new Float32Array(SLOTS * NCOL * 6), 3).setUsage(THREE.DynamicDrawUsage);
  const fillTop = new THREE.BufferAttribute(new Float32Array(SLOTS * NCOL * 2), 1).setUsage(THREE.DynamicDrawUsage);
  const rimPos = new THREE.BufferAttribute(new Float32Array(SLOTS * NCOL * 6), 3).setUsage(THREE.DynamicDrawUsage);
  const rimNrm = new THREE.BufferAttribute(new Float32Array(SLOTS * NCOL * 6), 3).setUsage(THREE.DynamicDrawUsage);
  const tidx = [];
  for (let s = 0; s < SLOTS; s++) for (let i = 0; i < NCOL - 1; i++) {
    const v = (s * NCOL + i) * 2;
    tidx.push(v, v + 1, v + 2, v + 2, v + 1, v + 3);
  }
  const fillGeo = new THREE.BufferGeometry().setAttribute('position', fillPos).setAttribute('top', fillTop).setIndex(tidx);
  const rimGeo = new THREE.BufferGeometry().setAttribute('position', rimPos).setAttribute('nrm', rimNrm).setIndex(tidx);
  const uRider = { value: new THREE.Vector3(0, 0, 0) };
  const fill = add(new THREE.Mesh(fillGeo, new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uPx: { value: 0.03 }, uH, uCam: { value: new THREE.Vector2() }, uRider, uPool: { value: new THREE.Color() }, uGX: { value: new THREE.Vector2(GX, GOAL) },
      uRoad: M.road, uDeep: M.roadD, uHaze: M.haze, uStreet: M.street, uPaint: { value: C('#cfd6ee', 0.5) }, uLamp: { value: C('#ffd9a8', 0.5) }, uSpark: { value: neon(TN.blue6, 1.2) } },
    vertexShader: `attribute float top; varying vec3 vW; varying float vTop;
      void main() { vW = position; vTop = top; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `uniform float uTime, uPx, uH; uniform vec2 uCam, uGX; uniform vec3 uRoad, uDeep, uHaze, uStreet, uPaint, uLamp, uPool, uSpark, uRider; varying vec3 vW; varying float vTop;
      float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y); }
      float band(float x, float w, float px) { return 1. - smoothstep(w - px, w + px, abs(x)); }
      void main() { // the street, seen from the kerb across it: it comes towards you as it drops, so paint nearer the camera is wider and faster
        float d = max(vTop - vW.y, 0.), t = d / uH, k = 1. - min(.9 * t, .8), X = uCam.x + (vW.x - uCam.x) * k, px = uPx * k, near = smoothstep(.2, .06, uPx), zs = max(1., uPx * 10.);
        vec3 c = mix(uRoad, uDeep, smoothstep(0., 1., d / (5. + 7. * zs)));
        c *= .86 + .28 * vn(vec2(X * .22, d * 1.1)) * near;
        c += uHaze * .30 * exp(-t * 26.) + uStreet * .035 * exp(-t * 40.); // the far kerb catches the city's light
        float wear = .55 + .45 * vn(vec2(X * 1.7, d * 5.)), paint = 0.;
        if (vW.x > 0.) {
          float dash = band(mod(X, 9.) - 4.5, 2.1, px), at = X < 1000. ? 50. : 100., m = mod(X + at * .5, at) - at * .5, hund = mod(X + 50., 100.) - 50.;
          paint = .5 * band(d - .5, .045, uPx) + dash * band(d - 2.4 , .1, uPx) + .8 * band(d - 6.2, .17, uPx) + band(m, .16, px) * step(.5, d) * step(d, 6.2) * step(40., X);
          paint += band(hund, 2.2, px) * step(40., X) * band(mod(d, 1.1) - .55, .27, uPx) * step(.6, d) * step(d, 6.) * .8; // a zebra crossing every hundred metres
          float fin = X - uGX.y; // the finish: a chequered band across the road
          paint = mix(paint, 1.5 * step(.5, fract(fin * .5)) * step(.5, fract(d * .5)) + 1.5 * step(fract(fin * .5), .5) * step(fract(d * .5), .5), band(fin, 2., px) * step(d, 6.2));
        } else if (vW.x < uGX.x) { // the in-run: a jointed deck under lamplight, one warm pool per lamp post
          paint = .35 * band(mod(X, 4.) - 2., .02, px) * step(d, 5.) + .55 * band(d - .42, .035, uPx);
          float l = mod(vW.x + 113. - 1.4, 15.) - 1.; l = l > 7.5 ? l - 15. : l;
          c += uLamp * .62 * exp(-l * l * .16 - d * .5) * (.7 + .3 * wear);
        }
        c += uPaint * min(paint, 1.5) * wear * near * exp(-t * 3.2) * .3;
        vec2 g = vec2(X * 1.2, d * 5.), f = fract(g) - .5; float h = hash(floor(g)); // drops catching the neon
        c += uSpark * .16 * step(.92, h) * smoothstep(.5, .1, abs(f.x)) * smoothstep(.16, 0., abs(f.y)) * pow(max(0., sin(uTime * (.8 + 2. * h) + h * 40.)), 4.) * exp(-d * .5) * smoothstep(.07, .025, uPx);
        vec2 q = (vW.xy - uRider.xy) / vec2(1.6, 1.) / zs;
        c += uPool * uRider.z * exp(-dot(q, q) * .35);
        gl_FragColor = vec4(c, 1.);
      }`,
  })), 0);

  const rimU = { uTime: U.uTime, uPxK: U.uPxK, uGoal: { value: GOAL },
    uRim: { value: neon(TN.cyan, 1.15) }, uIn: { value: neon(TN.blue, 1.0) }, uStud: { value: neon(TN.blue6, 1.8) }, uDrop: { value: new THREE.Vector4(0, 1, 0, 0) }, uDropC: { value: new THREE.Color() },
    uPop: { value: neon(TN.magenta2, 2.2) }, uHot: { value: neon(TN.blue6, 1.6) } };
  add(new THREE.Mesh(rimGeo, new THREE.ShaderMaterial({
    ...PREMUL, depthTest: false, uniforms: rimU,
    vertexShader: `attribute vec3 nrm; uniform float uPxK; varying float vS; varying vec2 vW;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.);
        float w = max(.026, .7 * -mv.z * uPxK);
        vS = nrm.z; vW = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy + nrm.xy * nrm.z * 3.3 * w, 0., 1.);
      }`,
    fragmentShader: `uniform float uTime, uGoal; uniform vec3 uRim, uIn, uStud, uPop, uHot, uDropC; uniform vec4 uDrop; varying float vS; varying vec2 vW;
      ${TUBE}
      void main() {
        float d = abs(vS), aa = fwidth(d) * .75, x = vW.x;
        vec3 c = uRim * (.88 + .12 * sin(x * .06 - uTime * 1.3));
        if (x < 0.) {
          float stud = smoothstep(.06, .0, abs(fract(x * .5) - .5) - .44);
          float run = pow(max(.5 + .5 * sin(x * .35 - uTime * 5.), 0.), 12.);
          c = uIn * (1. + .6 * run) + uStud * stud;
          if (x > -2.2) c = uPop * (.85 + .3 * sin(uTime * 9.));
        }
        if (abs(x - uGoal) < 1.2) c = uHot * (step(.5, fract(x * 2.)) + .4);
        float q = (x - uDrop.x) / uDrop.y; // where the flight path meets the street: the line itself says if you're lined up with it
        c = mix(c, uDropC, uDrop.z * smoothstep(1., .55, abs(q))) + uDropC * uDrop.z * .8 * smoothstep(.1, 0., abs(abs(q) - .92));
        gl_FragColor = vec4(tube(c, d, aa, .3), 0.);
      }`,
  })), 13);

  const slotChunk = new Int32Array(SLOTS).fill(-1e9);
  const FP = fillPos.array, FT = fillTop.array, RP = rimPos.array, RN = rimNrm.array;
  function buildChunk(slot, c) {
    const base = slot * NCOL * 2;
    for (let i = 0; i < NCOL; i++) {
      const x = c * CW + i * SPC, xe = i === NCOL - 1 ? x - 1e-6 : x; // right edge: left-side limit (the lip)
      const e = T.at(xe), h = e.h, d1 = e.d1, top = xe >= GX && xe < 0 ? ground(xe) : h;
      const v = base + i * 2, o = v * 3, l = Math.hypot(1, d1);
      FP[o] = FP[o + 3] = RP[o] = RP[o + 3] = x; FP[o + 1] = top; FP[o + 4] = BOT; FP[o + 2] = FP[o + 5] = RP[o + 2] = RP[o + 5] = 0;
      FT[v] = FT[v + 1] = top; RP[o + 1] = RP[o + 4] = h;
      RN[o] = RN[o + 3] = -d1 / l; RN[o + 1] = RN[o + 4] = 1 / l; RN[o + 2] = -1; RN[o + 5] = 1;
    }
    fillPos.addUpdateRange(base * 3, NCOL * 6); rimPos.addUpdateRange(base * 3, NCOL * 6); rimNrm.addUpdateRange(base * 3, NCOL * 6);
    fillPos.needsUpdate = rimPos.needsUpdate = rimNrm.needsUpdate = true;
    fillTop.addUpdateRange(base, NCOL * 2); fillTop.needsUpdate = true;
    slotChunk[slot] = c;
  }
  function stream(x0, x1) {
    const c1 = Math.min(Math.floor(x1 / CW), Math.floor(x0 / CW) + SLOTS - 1);
    for (let c = Math.floor(x0 / CW); c <= c1; c++) {
      const s = ((c % SLOTS) + SLOTS) % SLOTS;
      if (slotChunk[s] !== c) buildChunk(s, c);
    }
  }

  // ================================================================ static world: one vector-art draw
  const W = new Art();
  const surfN = x => { const d = T.slope(x), l = Math.hypot(1, d); return [-d / l, 1 / l]; };
  // in-run railing with post lights
  {
    W.z = -0.7;
    const rail = [], x0 = T.inrunTop.x - 6, x1 = KX - 0.5;
    for (let x = x0; x <= x1; x += 1) { const [nx, ny] = surfN(x); rail.push(x + nx * 1.0, T.h(x) + ny * 1.0); }
    W.line(rail, neon(TN.blue0, 0.75), 0.018);
    let k = 0;
    for (let x = x0 + 1; x <= x1; x += 3, k++) {
      const [nx, ny] = surfN(x), y = T.h(x);
      W.line([x - nx * 0.4, y - ny * 0.4, x + nx, y + ny], neon(TN.blue7, 0.55), 0.012);
      W.dot(x + nx * 1.02, y + ny * 1.02, 0.1, k % 2 ? neon(TN.cyan, 1.6) : neon(TN.magenta, 1.5));
    }
  }
  // lamp posts along the in-run: pole, arm, lamp and a soft light cone onto the track
  for (let x = -113; x < KX - 6; x += 15) {
    W.z = -2.2;
    const y = T.h(x), top = y + 5.6, lx = x + 1.1, ly = top + 0.15, cone = neon(TN.blue5, 0.03), z0 = C(0);
    W.glow([lx, ly, lx - 2.6, y - 1.5, lx + 3.2, y - 3.2], [cone, z0, z0]);
    W.line([x, y - 2, x, top, ...arc(x + 0.55, top, 0.55, 0.3, Math.PI, 0.25, 5)], neon(TN.comment, 0.55), 0.03);
    W.shape(rrect(lx - 0.38, ly - 0.08, lx + 0.34, ly + 0.1, 0.05), C(TN.bg_highlight), neon(TN.fg, 1.1), 0.012);
    W.line([lx - 0.3, ly - 0.09, lx + 0.28, ly - 0.09], neon(TN.blue6, 3.5), 0.02).dot(lx, ly - 0.12, 0.35, neon(TN.blue5, 0.5));
  }
  // torii: k scales the 3.4 m start-gate design; foot(x) is the ground under each pillar; w = line half-width
  const torii = (gx, gy, k, foot, R, F, w = 0.014) => {
    for (const sx of [-1, 1]) {
      const by = foot(gx + sx * 1.05 * k) - 0.6 * k;
      W.shape([gx + sx * 1.15 * k, by, gx + sx * 0.95 * k, by, gx + sx * 0.9 * k, gy + 3.0 * k, gx + sx * 1.1 * k, gy + 3.0 * k], F, R, w);
    }
    const bar = (b, y0, y1) => W.shape([gx - b * k, gy + y0 * k, gx + b * k, gy + y0 * k, gx + b * k, gy + y1 * k, gx - b * k, gy + y1 * k], F, R, w);
    bar(1.45, 2.35, 2.5); bar(1.62, 2.9, 3.03);
    W.shape([-1.72, 3.03, 1.72, 3.03, 1.95, 3.28, 1.95, 3.37, 0, 3.25, -1.95, 3.37, -1.95, 3.28].map((v, i) => v * k + (i % 2 ? gy : gx)), F, R, w * 1.15);
    W.shape(rrect(gx - 0.26 * k, gy + 2.5 * k, gx + 0.26 * k, gy + 2.9 * k, 0.04 * k), C(TN.bg_dark), neon(TN.yellow, 0.8), w * 0.7);
  };
  // start gates, with numbered plaques (vertex ranges kept so setLoadout can light the current one)
  const toriiRange = [];
  for (const h of GATES) {
    const gx = T.gateX(h), v0 = W.count;
    W.z = -0.45;
    torii(gx, T.h(gx), 1, x => T.h(x), neon(TN.red1, 0.85), C(TN.red1, 0.16));
    toriiRange.push([v0, W.count]);
  }
  // the Dragon Gate: a colossal torii astride the last fall, at the foot of Tokyo Tower. Lower than the water: you go over it
  const DG = { x: GATE_X, y: T.h(GATE_X), k: 42 };
  W.z = -14;
  torii(DG.x, DG.y, DG.k, x => Math.min(T.h(x), DG.y) - 6, neon(TN.red1, 0.8), C(TN.red1, 0.13), 0.2);
  // the lip sign's pole, behind the kicker (the board itself is its own mesh, below: its light is animated)
  const SIGN = { x: -4.4, y: T.h(-4.4) + 3.3, z: -1.4, w: 1.1, h: 2.75 };
  W.z = SIGN.z;
  W.line([SIGN.x, ground(SIGN.x) - 0.5, SIGN.x, SIGN.y - SIGN.h / 2], neon(TN.comment, 0.55), 0.04);
  for (const dy of [0.25, 0.7]) W.line([SIGN.x, SIGN.y - SIGN.h / 2 + dy, SIGN.x + 0.35, SIGN.y - SIGN.h / 2 + dy], neon(TN.comment, 0.45), 0.02);
  // kicker: steel ramp body between the deck and the ground, panel seams, trusses, chase lights, lip beacon
  {
    W.z = 0.1;
    const top = [], bot = [];
    for (let x = KX; x < 0; x += 0.25) { if (T.h(x) - ground(x) > 0.02) { top.push(x, T.h(x)); bot.unshift(x, ground(x)); } }
    top.push(0, T.h(-1e-6)); bot.unshift(0, KNOLL);
    W.fill([...top, ...bot], C(TN.storm, 1.1));
    for (let x = -1.2; x > KX + 2; x -= 1.6) {
      const g = ground(x), h = T.h(x), xn = x - 1.6, gn = ground(xn), hn = T.h(xn);
      if (h - g < 0.25) break;
      W.line([x, g + 0.03, x, h - 0.12], neon(TN.blue0, 0.5), 0.012);
      if (hn - gn > 0.45) W.line([x, g + 0.08, xn, hn - 0.16], neon(TN.blue7, 0.4), 0.008).line([x, h - 0.16, xn, gn + 0.08], neon(TN.blue7, 0.4), 0.008);
    }
    const fas = [];
    for (let x = KX + 1.5; x <= -0.05; x += 0.5) fas.push(x, T.h(x) - 0.2);
    W.line(fas, neon(TN.fg, 0.55), 0.01);
    for (let x = -14; x <= -0.4; x += 0.8) {
      const k = (x + 14) / 14;
      W.dot(x, T.h(x) - 0.34, 0.12, new THREE.Color().lerpColors(neon(TN.cyan, 2.4), neon(TN.magenta2, 2.8), k), 1, 2);
    }
    W.line([0, T.h(-1e-6), 0, KNOLL + 0.05], neon(TN.magenta2, 2), 0.028);
    for (let y = -0.6; y > KNOLL + 0.3; y -= 0.55) W.line([-0.03, y, -0.45, y - 0.3], neon(TN.magenta2, 0.9), 0.012);
    W.dot(0, -0.05, 0.4, neon(TN.magenta2, 1.4), 1, 3).dot(0, -0.05, 0.1, neon(TN.fg, 2.6));
  }
  // distance ticks where the snow crosses each board
  const MARKS = [];
  for (let d = 10; d <= 100; d += 10) MARKS.push(d);
  for (let d = 150; d <= 1000; d += 50) MARKS.push(d);
  for (let d = 1100; d <= 5000; d += 100) MARKS.push(d);
  for (let d = 5500; d <= 20000; d += 500) MARKS.push(d);
  W.z = 0.1;
  for (const d of MARKS) if (d <= 1000) { const y = T.h(d), big = d % 50 === 0; W.line([d, y - (big ? 0.45 : 0.3), d, y + (big ? 0.35 : 0.2)], neon(TN.fg, big ? 1.8 : 1.2), big ? 0.02 : 0.014); }
  const worldGeo = W.geometry(), worldCol = worldGeo.attributes.col, baseCol = worldCol.array.slice();
  add(new THREE.Mesh(worldGeo, vecMaterial()), 10);

  // ================================================================ labels: glyph atlas + instanced quads (one draw)
  const atlas = document.createElement('canvas');
  atlas.width = 1024; atlas.height = 512;
  const atlasTex = new THREE.CanvasTexture(atlas);
  atlasTex.minFilter = THREE.LinearMipmapLinearFilter;
  const glyph = {}, EM = 80, ROW = 110, PAD = 16;
  const JPF = '"M PLUS Rounded 1c", "Hiragino Maru Gothic ProN", "Hiragino Sans", "Noto Sans JP", sans-serif';
  const FONT = `700 ${EM}px Oxanium, "Avenir Next", system-ui, sans-serif`, JP = `500 ${EM}px ${JPF}`;
  function drawAtlas() {
    const g = atlas.getContext('2d');
    g.clearRect(0, 0, 1024, 512); g.fillStyle = '#fff'; g.textBaseline = 'middle';
    let x = 0, y = 0;
    const put = (key, font) => {
      g.font = font;
      const w = Math.ceil(g.measureText(key).width);
      if (x + w + PAD * 2 > 1024) { x = 0; y += ROW; }
      g.fillText(key, x + PAD, y + ROW / 2 + 4);
      glyph[key] = { u0: x / 1024, u1: (x + w + PAD * 2) / 1024, v0: 1 - (y + ROW) / 512, v1: 1 - y / 512, adv: w / EM, w: (w + PAD * 2) / EM };
      x += w + PAD * 2;
    };
    for (const ch of '0123456789.m') put(ch, FONT);
    for (const wd of ['BEST', 'GOAL', 'TOKYO TOWER']) put(wd, FONT);
    put('東京タワー', JP); put('龍門', JP);
    atlasTex.needsUpdate = true;
  }
  const LMAX = 1400;
  const lA = new THREE.InstancedBufferAttribute(new Float32Array(LMAX * 4), 4), lB = new THREE.InstancedBufferAttribute(new Float32Array(LMAX * 4), 4);
  const lC = new THREE.InstancedBufferAttribute(new Float32Array(LMAX * 4), 4), lD = new THREE.InstancedBufferAttribute(new Float32Array(LMAX * 4), 4);
  const labelGeo = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1));
  labelGeo.setAttribute('lA', lA).setAttribute('lB', lB).setAttribute('lC', lC).setAttribute('lD', lD);
  const uFlare = { value: new THREE.Vector2(-1e9, -99) };
  add(new THREE.Mesh(labelGeo, new THREE.ShaderMaterial({
    ...PREMUL, uniforms: { uAtlas: { value: atlasTex }, uH, uTime: U.uTime, uFlare, uInk: { value: C(TN.bg_dark) } },
    vertexShader: `attribute vec4 lA, lB, lC, lD; uniform float uH, uTime; uniform vec2 uFlare;
      varying vec2 vUv, vQ, vHalf; varying vec4 vD; varying float vVis;
      void main() {
        float lvl = lA.w, s = lvl > 2.5 ? 1. : clamp(uH / 26., 1., 6.);
        float vis = lvl < .5 ? 1. - smoothstep(40., 58., uH) : lvl < 1.5 ? 1. - smoothstep(105., 150., uH) : 1.;
        float fl = abs(lA.x - uFlare.x) < .5 ? exp(-(uTime - uFlare.y) * 1.6) : 0.;
        s *= 1. + .45 * fl;
        vD = vec4(lD.rgb * (1. + 2.5 * fl), lD.a); vUv = mix(lC.xy, lC.zw, uv); vQ = position.xy * lB.zw; vHalf = lB.zw * .5;
        vec2 p = lA.xy + (lB.xy + vQ) * s * step(.01, vis);
        vVis = vis;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, lA.z, 1.);
      }`,
    fragmentShader: `uniform sampler2D uAtlas; uniform vec3 uInk; varying vec2 vUv, vQ, vHalf; varying vec4 vD; varying float vVis;
      void main() {
        if (vD.a < .5) {
          float a = texture2D(uAtlas, vUv).a, g = textureLod(uAtlas, vUv, 3.2).a;
          gl_FragColor = vec4(vD.rgb * (a + .38 * g * (1. - a)), a);
        } else if (vD.a < 1.5) {
          vec2 q = abs(vQ) - vHalf + .1; float sd = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .1, aa = fwidth(sd);
          float body = 1. - smoothstep(-aa, aa, sd), ring = 1. - smoothstep(.03 - aa, .03 + aa, abs(sd + .06));
          gl_FragColor = vec4(uInk * body * .96 + vD.rgb * (ring + .1 * exp(-abs(sd) * 12.)), body * .96);
        } else gl_FragColor = vec4(vD.rgb, 1.);
        gl_FragColor *= vVis; // the whole board goes as the camera pulls out: numbers, plate and pole
      }`,
  })), 12);
  let nLab = 0;
  const lab = (x, y, z, lvl, ox, oy, w, h, u, col, kind) => {
    if (nLab >= LMAX) return;
    const i = nLab++ * 4;
    lA.array.set([x, y, z, lvl], i); lB.array.set([ox, oy, w, h], i);
    lC.array.set(u ? [u.u0, u.v0, u.u1, u.v1] : [0, 0, 0, 0], i); lD.array.set([col.r, col.g, col.b, kind], i);
  };
  const text = (str, x, y, z, lvl, ox, oy, S, col) => { // centred on (ox, oy)
    const toks = glyph[str] ? [str] : [...str];
    let wsum = 0;
    for (const t of toks) wsum += glyph[t] ? glyph[t].adv + 0.06 : 0.3;
    let cx = ox - (wsum * S) / 2;
    for (const t of toks) {
      const gph = glyph[t];
      if (!gph) { cx += 0.3 * S; continue; }
      lab(x, y, z, lvl, cx + (gph.adv * S) / 2, oy, gph.w * S, (ROW / EM) * S, gph, col, 0);
      cx += (gph.adv + 0.06) * S;
    }
  };
  let bestX = 0, gateSel = 0;
  function layoutLabels() {
    nLab = 0;
    for (const d of MARKS) {
      const y = T.h(d), lvl = d % 100 === 0 ? 2 : d % 50 === 0 ? 1 : 0, n = String(d).length, w = 0.5 + 0.36 * n;
      const edge = lvl === 2 ? C(TN.magenta2, 1.3) : lvl === 1 ? C(TN.cyan, 1.15) : C(TN.blue, 0.95);
      lab(d, y, -1.4, lvl, 0, 0.3, 0.09, 2.6, null, C(TN.comment, 0.9), 2);
      lab(d, y, -1.4, lvl, 0, 1.75, w, 0.78, null, edge, 1);
      text(String(d), d, y, -1.4, lvl, 0, 1.75, 0.5, C('#f2f5ff', 0.98));
    }
    GATES.forEach((h, i) => { const gx = T.gateX(h); text(String(i + 1), gx, T.h(gx), -0.44, 3, 0, 2.71, 0.3, i === gateSel ? neon(TN.yellow, 1.5) : neon(TN.yellow, 0.7)); });
    const gy = T.h(GOAL), GO = C(TN.orange, 1.35);  // finish board (scales with zoom like the distance boards)
    for (const px of [-3.4, 3.4]) lab(GOAL, gy, -1.2, 2, px, 1.6, 0.16, 5, null, C(TN.comment, 0.9), 2);
    lab(GOAL, gy, -1.2, 2, 0, 4.6, 8.2, 2.9, null, GO, 1);
    text('GOAL', GOAL, gy, -1.2, 2, 0, 5.05, 1.25, C('#ffd2a6', 1));
    text('東京タワー', GOAL, gy, -1.2, 2, 0, 3.8, 0.62, C('#f2f5ff', 0.92));
    text('龍門', DG.x, DG.y, -13.9, 3, 0, 2.7 * DG.k, 0.17 * DG.k, C('#ffd58a', 0.95));
    if (bestX >= 5) {
      const by = T.h(bestX);
      text('BEST', bestX, by, -0.8, 2, 1.25, 3.3, 0.5, C('#ffd58a', 1.0));
      text(`${bestX.toFixed(bestX < 100 ? 1 : 0)}m`, bestX, by, -0.8, 2, 1.25, 2.7, 0.42, C('#f2f5ff', 0.95));
    }
    for (const a of [lA, lB, lC, lD]) a.needsUpdate = true;
    labelGeo.instanceCount = nLab;
  }
  // ================================================================ the lip sign: a vertical neon kanban, 跳 ("leap") over three
  // chevrons. It powers on as you come down the kicker, the chevrons fill as the lip nears, and the whole sign flashes
  // about a reaction time before the perfect-pop window, so a player who looks up learns when to press ↑.
  const signCv = document.createElement('canvas'); signCv.width = 192; signCv.height = 480;
  const signTex = new THREE.CanvasTexture(signCv);
  signTex.colorSpace = THREE.SRGBColorSpace; signTex.minFilter = THREE.LinearMipmapLinearFilter;
  function drawSign() {
    const g = signCv.getContext('2d'), w = 192, h = 480;
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#07080d'; g.beginPath(); g.roundRect(8, 8, w - 16, h - 16, 18); g.fill();
    g.strokeStyle = '#ff007c'; g.lineWidth = 7; g.beginPath(); g.roundRect(20, 20, w - 40, h - 40, 12); g.stroke();
    g.fillStyle = '#ff5fae'; g.font = `500 124px ${JPF}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('跳', w / 2, 128);
    g.strokeStyle = '#7dcfff'; g.lineWidth = 14; g.lineCap = g.lineJoin = 'round';
    for (let k = 0; k < 3; k++) { const y = 400 - k * 62; g.beginPath(); g.moveTo(w / 2 - 44, y); g.lineTo(w / 2, y - 40); g.lineTo(w / 2 + 44, y); g.stroke(); }
    signTex.needsUpdate = true;
  }
  const signU = { uMap: { value: signTex }, uOn: { value: 0.12 }, uFill: { value: 0 }, uFlash: { value: 0 } };
  const sign = add(new THREE.Mesh(new THREE.PlaneGeometry(SIGN.w, SIGN.h), new THREE.ShaderMaterial({
    ...PREMUL, uniforms: signU,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform sampler2D uMap; uniform float uOn, uFill, uFlash; varying vec2 vUv;
      void main() {
        vec4 t = texture2D(uMap, vUv);
        float ch = vUv.y < .54 ? floor((vUv.y - .14) / .129) : -1.; // which chevron, 0 = lowest; -1 = frame and glyph
        float on = ch < -.5 ? uOn : uOn * (.04 + .96 * step(ch + 1., uFill * 3. + .001));
        float n = smoothstep(.15, .5, max(t.r, max(t.g, t.b)));      // neon tubes vs the dark board
        vec3 c = t.rgb * mix(1., .25 + 3. * on + 2.2 * uFlash, n), halo = textureLod(uMap, vUv, 3.5).rgb * (1.2 * on + 1.4 * uFlash);
        gl_FragColor = vec4(c * t.a + halo * .35, t.a * .92);
      }`,
  })), 12);
  sign.position.set(SIGN.x, SIGN.y, SIGN.z);
  drawAtlas(); layoutLabels(); drawSign();
  document.fonts?.load(FONT, '0123456789GOALBEST').then(() => document.fonts.load(JP, '東京タワー跳')).then(() => { drawAtlas(); layoutLabels(); drawSign(); }).catch(() => {});

  // ================================================================ beams: BEST (gold), milestone flash
  const bA = new THREE.InstancedBufferAttribute(new Float32Array(8), 4), bB = new THREE.InstancedBufferAttribute(new Float32Array(8), 4);
  const beamGeo = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0));
  beamGeo.setAttribute('bA', bA).setAttribute('bB', bB); beamGeo.instanceCount = 2;
  add(new THREE.Mesh(beamGeo, new THREE.ShaderMaterial({
    ...PREMUL, uniforms: { uH, uPxK: U.uPxK, uTime: U.uTime },
    vertexShader: `attribute vec4 bA, bB; uniform float uH, uPxK; varying vec2 vP; varying vec4 vC;
      void main() {
        vec4 mv = modelViewMatrix * vec4(bA.xy, -.8, 1.);
        float w = max(bA.w, 1.1 * -mv.z * uPxK) * 5., h = max(bA.z, uH * .8);
        vP = vec2(position.x * 5., position.y); vC = bB;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(bA.x + position.x * w, bA.y - 1. + position.y * h * step(.001, bB.a), -.8, 1.);
      }`,
    fragmentShader: `uniform float uTime; varying vec2 vP; varying vec4 vC;
      void main() {
        float u = abs(vP.x), v = vP.y;
        float core = 1. - smoothstep(.6, 1.1, u), glow = .35 * exp(-u * .9);
        float f = pow(clamp(1. - v, 0., 1.), 1.8) * smoothstep(0., .015, v) * (.8 + .2 * sin(v * 60. - uTime * 6.));
        gl_FragColor = vec4(vC.rgb * vC.a * (core + glow) * f, 0.);
      }`,
  })), 11);
  const setBeam = (i, x, h, w, col, k) => {
    const A = bA.array, B = bB.array, o = i * 4;
    A[o] = x; A[o + 1] = T.h(x); A[o + 2] = h; A[o + 3] = w; B[o] = col.r; B[o + 1] = col.g; B[o + 2] = col.b; B[o + 3] = k;
    bA.needsUpdate = bB.needsUpdate = true;
  };
  const GOLD = neon(TN.yellow, 1.1), MILE = neon(TN.blue6, 1.6);

  // ================================================================ collectibles: paper lanterns + boost rings
  const MAXL = 1024, MAXR = 128, m4 = new THREE.Matrix4(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  const lanterns = add(new THREE.InstancedMesh(new THREE.PlaneGeometry(1.5, 1.9), new THREE.ShaderMaterial({
    ...PREMUL, uniforms: { uTime: U.uTime, uH, uWarm: { value: neon(TN.orange, 0.95) }, uHot: { value: neon(TN.yellow, 1.55) }, uInk: { value: C(TN.bg_dark1) }, uRed: { value: C(TN.red1, 0.9) } },
    vertexShader: `uniform float uTime, uH; varying vec2 vP; varying float vPh;
      void main() {
        float ph = float(gl_InstanceID) * 1.7, s = instanceMatrix[0][0] * clamp(uH / 55., 1., 2.2);
        float sw = .1 * sin(uTime * 1.7 + ph), bob = .14 * sin(uTime * 1.15 + ph * 1.3);
        vec2 p = (position.xy - vec2(0., .62)) * s;
        p = mat2(cos(sw), sin(sw), -sin(sw), cos(sw)) * p + vec2(0., .62 * s + bob);
        vP = position.xy; vPh = ph;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(instanceMatrix[3].xy + p, -.3, 1.);
      }`,
    fragmentShader: `uniform float uTime; uniform vec3 uWarm, uHot, uInk, uRed; varying vec2 vP; varying float vPh;
      void main() {
        vec2 p = vP; float e = length(p / vec2(.36, .43)), aa = fwidth(e);
        float body = 1. - smoothstep(1. - aa, 1. + aa, e);
        float flick = .9 + .1 * sin(uTime * 11. + vPh * 7.) * sin(uTime * 6.3 + vPh);
        vec3 c = mix(uHot, uWarm, smoothstep(.1, .9, e)) * (.72 + .28 * cos(p.y * 52.)) * flick;
        c = mix(c, uRed, step(.25, abs(p.y)) * step(abs(p.y), .31));
        float cap = step(abs(p.x), .21) * step(.4, abs(p.y)) * step(abs(p.y), .5);
        float str = step(abs(p.x), .012) * step(.5, p.y) + step(abs(p.x), .01) * step(p.y, -.5) * step(-.75, p.y);
        float glow = .3 * exp(-e * e * 1.6) * (1. - body) * flick;
        vec3 col = c * body + uWarm * glow;
        float a = body;
        if (cap + str > .5) { col = cap > .5 ? uInk + uWarm * .15 : uWarm * .6; a = cap; }
        gl_FragColor = vec4(col, a);
      }`,
  }), MAXL), 14);
  lanterns.count = 0;
  const ringMat = half => new THREE.ShaderMaterial({
    ...PREMUL, uniforms: { uTime: U.uTime, uH, uHalf: { value: half }, uA: { value: neon(TN.magenta2, 1.5) }, uB: { value: neon(TN.cyan, 2.2) } },
    vertexShader: `uniform float uTime, uH, uHalf; varying vec2 vP; varying float vPh;
      void main() {
        vPh = float(gl_InstanceID) * 2.3;
        float s = instanceMatrix[0][0] * clamp(uH / 70., 1., 1.7) * (1. + .03 * sin(uTime * 2.5 + vPh));
        vP = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(instanceMatrix[3].xy + position.xy * s, .05 * uHalf, 1.);
      }`,
    fragmentShader: `uniform float uTime, uHalf; uniform vec3 uA, uB; varying vec2 vP; varying float vPh;
      void main() {
        if (vP.x * uHalf < 0.) discard;
        vec2 q = vP / vec2(.42, 1.); float r = length(q), aa = fwidth(r) * .8;
        float d1 = abs(r - 3.), d2 = abs(r - 2.62);
        float outer = 1. - smoothstep(.08 - aa, .08 + aa, d1), inner = 1. - smoothstep(.035 - aa, .035 + aa, d2);
        float pulse = .8 + .2 * sin(uTime * 2.5 + vPh), dash = .55 + .45 * sin(atan(q.y, q.x + 1e-5) * 10. - uTime * 3.);
        vec3 c = uA * (outer + .25 * exp(-d1 * 4.)) * pulse + uB * inner * dash;
        gl_FragColor = vec4(c * (uHalf < 0. ? .5 : 1.), 0.);
      }`,
  });
  const ringGeo = new THREE.PlaneGeometry(3.2, 7);
  const ringsBack = add(new THREE.InstancedMesh(ringGeo, ringMat(-1), MAXR), 14);
  const ringsFront = add(new THREE.InstancedMesh(ringGeo, ringMat(1), MAXR), 19);
  ringsFront.instanceMatrix = ringsBack.instanceMatrix;
  ringsBack.count = ringsFront.count = 0;
  let itemMap = new Map();

  // ================================================================ rising falls: columns of rain falling upward (sky.js). The
  // water thins as the rider uses it up, so the column itself shows how much climb is left.
  const MAXF = 48, flA = new THREE.InstancedBufferAttribute(new Float32Array(MAXF * 4), 4), flB = new THREE.InstancedBufferAttribute(new Float32Array(MAXF * 4), 4);
  const fallGeo = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0));
  fallGeo.setAttribute('flA', flA).setAttribute('flB', flB); fallGeo.instanceCount = 0;
  add(new THREE.Mesh(fallGeo, new THREE.ShaderMaterial({
    ...PREMUL, uniforms: { uTime: U.uTime, uH, uA: { value: neon(TN.blue1, 0.42) }, uB: { value: neon(TN.blue6, 1.15) }, uG: { value: neon(TN.yellow, 0.5) }, uGB: { value: neon(TN.yellow, 1.3) }, uInk: { value: C(TN.bg_dark1) } },
    vertexShader: `attribute vec4 flA, flB; varying vec2 vP; varying vec4 vF, vK;
      void main() {
        vP = vec2(position.x * 2.6 * flA.z, position.y * (flA.w * 1.1 + 40.) - 40.); vF = flA; vK = flB;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(flA.x + vP.x, flA.y + vP.y, -2.5, 1.);
      }`,
    fragmentShader: `uniform float uTime, uH; uniform vec3 uA, uB, uG, uGB, uInk; varying vec2 vP; varying vec4 vF, vK;
      float h11(float p) { p = fract(p * .1031); p *= p + 33.33; return fract(p * (p + p)); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); float n = i.x + i.y * 57.;
        return mix(mix(h11(n), h11(n + 1.), f.x), mix(h11(n + 57.), h11(n + 58.), f.x), f.y); }
      void main() {
        float hw = vF.z, top = vF.w, y = vP.y, g = y - vK.w * vP.x, zs = max(.6, uH / 45.), full = .22 + .78 * vK.z; // g: height above the sloping street
        // zs: the grain of the water coarsens as the camera pulls out
        float x = vP.x + (.7 * sin(y * .05 - uTime * 2.1 + vK.x + vP.x * .21) + .35 * sin(y * .13 - uTime * 3.7 - vP.x * .4)) * smoothstep(0., 30., y);
        float X = x / zs, Y = y / zs, d = abs(x) / hw;
        // a long exposure of a waterfall, running backwards: soft sheets of light, finer threads inside them
        float sheet = vn(vec2(X * .55 + vK.x, Y * .030 - uTime * .95)) * .6 + vn(vec2(X * 1.35 + 9., Y * .055 - uTime * 1.5)) * .4;
        float thread = vn(vec2(X * 3.4 + vK.x * 3., Y * .085 - uTime * 2.6)), fine = vn(vec2(X * 8.5, Y * .14 - uTime * 4.4));
        float side = smoothstep(1.08, .62 + .3 * thread, d), head = y / top + .22 * (sheet - .5), fade = 1. - smoothstep(.62, 1.04, head); // it breaks into threads at the sides and the crown
        float silk = smoothstep(.34, .86, sheet), hair = pow(thread, 2.4) * (.35 + .65 * silk) + .8 * pow(fine, 5.) * silk;
        float rise = pow(.5 + .5 * sin((y - abs(x) * .55) * .15 / sqrt(zs) - uTime * 7.), 10.) * smoothstep(1., .3, d); // arrowheads of light climbing it: this way is up
        vec3 a = mix(uA, uG, vK.y), b = mix(uB, uGB, vK.y), c = a * (.10 + .75 * silk) + b * hair * .62 + b * rise * .16 * (.4 + silk);
        for (int i = 0; i < 2; i++) { // single drops, racing ahead of the rest
          float k = float(i), w = (.55 + .4 * k) * zs, l = floor(x / w + k * 7.3), r = h11(l + k * 131. + vK.x * 17.), len = (26. + 22. * r) * sqrt(zs);
          float p = (y - uTime * (30. + 24. * r + 9. * k)) / len + r * 9., f = fract(p), e = 1. - pow(abs(fract(x / w + k * 7.3) * 2. - 1.), 2.);
          c += b * pow(f, 22.) * smoothstep(1., .985, f) * e * e * step(.6, h11(l * 3.7 + k + floor(p)));
        }
        float mist = vn(vec2(x * .16 / zs + uTime * .2, g * .22 / zs - uTime * .9)), foam = exp(-max(g, 0.) / (4.2 * zs)) * (.35 + .9 * mist) + .30 * exp(-max(g, 0.) / (13. * zs)) * mist;
        foam /= 1. + .7 * foam; c = c * full * side * fade * mix(.62, 1., smoothstep(.05, .75, d)) + (a * foam * 1.1 + b * foam * foam * .12) * smoothstep(1.26, .5, abs(vP.x) / hw); // clearer in the middle, where he swims
        float al = (.30 + .16 * silk) * side * fade; // a dark bed under the water keeps it, and him, legible over the bright city
        c *= mix(.62, 1., smoothstep(16., 50., uH)); // close up there's plenty of it
        gl_FragColor = vec4(c + uInk * al, al);
      }`,
  })), 11);
  let fallN = 0;
  function layFalls(falls) {
    fallN = Math.min(MAXF, falls.length);
    for (let i = 0; i < fallN; i++) { const f = falls[i]; flA.array.set([f.x, f.y, f.hw, f.top], i * 4); flB.array.set([(i * 7.7) % 31, f.gate ? 1 : 0, 1, T.slope(f.x)], i * 4); }
    fallGeo.instanceCount = fallN; flA.needsUpdate = flB.needsUpdate = true;
  }

  // ================================================================ the dragon you can ride. It climbs out of the street up its fall as
  // the rider nears, bends over along the track sky.js laid (its back is the surface the rider slides on), rears its head
  // at the end of it, then swims off into the sky. Everything follows the rider's x, so it is always there on time.
  const rdMesh = add(dragonMesh([PLAYER_DRAGON]), 13), rd = new Dragon(PLAYER_DRAGON, 0, rdMesh.geometry.attributes.position.array, null);
  rdMesh.visible = false; rd.L = RIDE_LEN; rd.z = -0.6;
  const RD = { ride: null, n: 0, X: new Float32Array(1200), Y: new Float32Array(1200), S: new Float32Array(1200), head: 0, s0: 0, s1: 0 };
  function layRide(D) {
    const { X, Y, S } = RD, f = D.fall, e0 = D.at(D.x0), y0 = e0.h, m0 = e0.d1, y1 = y0 - 16;
    let n = 0;
    const put = (x, y) => { if (n) S[n] = S[n - 1] + Math.hypot(x - X[n - 1], y - Y[n - 1]); else S[0] = 0; X[n] = x; Y[n++] = y; };
    for (let y = f.y - RIDE_LEN; y < y1; y += 1) put(f.x + 3 * Math.sin((y - f.y) * 0.09) * Math.min(1, Math.max(0, (y1 - y) / 12)), y);
    for (let i = 0; i < 48; i++) { // over the crest and onto the track
      const t = i / 48, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t, q = (D.x0 - f.x) * 0.6;
      put(a * f.x + b * f.x + c * (D.x0 - q) + d * D.x0, a * y1 + b * (y0 + 12) + c * (y0 - m0 * q) + d * y0);
    }
    RD.s0 = S[n - 1];
    for (let x = D.x0 + 0.01; x < D.x1; x += 0.8) put(x, D.h(x));
    put(D.x1, D.h(D.x1)); RD.s1 = S[n - 1];
    for (let i = 0, x = D.x1, y = D.h(D.x1); i < 420; i++) { // away, climbing in slow waves
      const a = D.kick * Math.exp(-i / 60) + (0.42 + 0.35 * Math.sin(i / 38)) * (1 - Math.exp(-i / 60)); x += Math.cos(a) * 1.2; y += Math.sin(a) * 1.2; put(x, y);
    }
    RD.n = n; RD.ride = D;
  }
  const arcAt = x => { const { X, S } = RD; let a = 0, b = RD.n - 1; while (b - a > 1) { const m = (a + b) >> 1; if (X[m] <= x) a = m; else b = m; } return S[a] + (S[b] - S[a]) * Math.min(1, Math.max(0, (x - X[a]) / Math.max(1e-6, X[b] - X[a]))); };
  rd.sample = function (a) { // the body lies along the laid path, hung so its back (not its spine) is on it
    const { X, Y, S } = RD, s = Math.min(S[RD.n - 1], Math.max(0, RD.head - a)), u = a / RIDE_LEN;
    let i = 0, b = RD.n - 1; while (b - i > 1) { const m = (i + b) >> 1; if (S[m] <= s) i = m; else b = m; }
    const k = (s - S[i]) / Math.max(1e-6, S[b] - S[i]), hang = 0.92 * 0.028 * RIDE_LEN * (0.55 + 0.45 * smooth(0.07, 0.25, u)) * (1 - 0.88 * smooth(0.3, 1, u));
    this.sx = X[i] + (X[b] - X[i]) * k; this.sy = Y[i] + (Y[b] - Y[i]) * k - hang;
  };
  function updateRide(dt, r, cam) {
    const D = rides.find(d => r.x < d.x1 + 420);
    rdMesh.visible = !!D && r.x > D.fall.x - 170;
    backdrop.away(rdMesh.visible);
    if (!rdMesh.visible) return;
    if (RD.ride !== D) layRide(D);
    const rise = D.fall.x - 170, x = r.x; // head position along the path, from the rider's x alone
    RD.head = x < D.x0 ? (RD.s0 + RIDE_LEAD * RIDE_LEN) * (1 - (1 - Math.max(0, x - rise) / (D.x0 - rise)) ** 1.3)
      : x <= D.x1 ? Math.min(RD.s1 + 1.5, arcAt(x) + RIDE_LEAD * RIDE_LEN)
      : RD.s1 + 1.5 + (x - D.x1) * 1.35;
    rd.age += dt * (r.ride ? 1.6 : 1);
    rdMesh.material.uniforms.uT.value += dt * (r.ride ? 2.4 : 1);
    rdMesh.material.uniforms.uAlpha.value = 1 - smooth(D.x1 + 260, D.x1 + 400, x);
    rd.build(rd.age, 0.6 * cam.h / PD.bufH, 0.1);
    rdMesh.geometry.attributes.position.needsUpdate = true;
  }
  let rides = [];

  // ================================================================ GPU particles (one ring-buffer Points draw)
  const PN = phone ? 768 : 1536;
  const pa = new THREE.BufferAttribute(new Float32Array(PN * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const pb = new THREE.BufferAttribute(new Float32Array(PN * 4).fill(-99), 4).setUsage(THREE.DynamicDrawUsage);
  const pc = new THREE.BufferAttribute(new Float32Array(PN * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const pGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(PN * 3), 3))
    .setAttribute('pa', pa).setAttribute('pb', pb).setAttribute('pc', pc);
  // kinds: gravity, drag, size growth, additivity
  const KINDS = [new THREE.Vector4(7, 2.2, 1.6, 0.25), new THREE.Vector4(5, 1.3, 0.15, 1), new THREE.Vector4(-0.8, 2.4, 0.3, 1),
    new THREE.Vector4(9.8, 0.8, 1, 0.3), new THREE.Vector4(1.4, 2.8, 3.2, 0.1)];
  const SPRAY = 0, SPARK = 1, GLITTER = 2, DEBRIS = 3, PUFF = 4; // spray: water thrown up off the wet ground
  add(new THREE.Points(pGeo, new THREE.ShaderMaterial({
    ...PREMUL, depthTest: false, uniforms: { uTime: U.uTime, uScale: uPtScale, uKinds: { value: KINDS } },
    vertexShader: `attribute vec4 pa, pb, pc; uniform float uTime, uScale; uniform vec4 uKinds[5];
      varying vec4 vC; varying float vAdd, vStar;
      void main() {
        float age = uTime - pb.x;
        if (age < 0. || age > pb.y) { gl_Position = vec4(0., 0., -2., 1.); gl_PointSize = 0.; return; }
        vec4 k = uKinds[int(pb.w + .5)];
        float e = (1. - exp(-k.y * age)) / k.y, u = age / pb.y;
        vec2 vt = vec2(0., -k.x / k.y), p = pa.xy + (pa.zw - vt) * e + vt * age;
        vec4 mv = modelViewMatrix * vec4(p, .3, 1.);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = min(256., pb.z * mix(1., k.z, u) * uScale / -mv.z);
        vC = vec4(pc.rgb, pc.a * (1. - u * u)); vAdd = k.w; vStar = step(1.5, pb.w) * step(pb.w, 2.5);
      }`,
    fragmentShader: `varying vec4 vC; varying float vAdd, vStar;
      void main() {
        vec2 p = gl_PointCoord * 2. - 1.; float r = length(p); if (r > 1.) discard;
        float a = pow(1. - r, 1.6) + vStar * .8 * max(0., 1. - abs(p.x * p.y) * 30.) * (1. - r);
        a *= vC.a;
        gl_FragColor = vec4(vC.rgb * a, a * (1. - vAdd));
      }`,
  })), 20);
  let pHead = 0, pLo = PN, pHi = -1;
  const emit = (kind, x, y, vx, vy, size, life, col, alpha = 1) => {
    const i = pHead; pHead = (pHead + 1) % PN;
    const A = pa.array, B = pb.array, Cc = pc.array, o = i * 4;
    A[o] = x; A[o + 1] = y; A[o + 2] = vx; A[o + 3] = vy;
    B[o] = U.uTime.value; B[o + 1] = life; B[o + 2] = size; B[o + 3] = kind;
    Cc[o] = col.r; Cc[o + 1] = col.g; Cc[o + 2] = col.b; Cc[o + 3] = alpha;
    if (i < pLo) pLo = i; if (i > pHi) pHi = i;
  };
  const burst = (n, kind, x, y, vx, vy, speed, size, life, col, alpha = 1) => { // spawn over a small disc: no additive hot spot
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, k = 0.3 + 0.7 * Math.random(), s = speed * k, r = size * 3 * Math.random();
      emit(kind, x + Math.cos(a) * r, y + Math.sin(a) * r, vx + Math.cos(a) * s, vy + Math.sin(a) * s, size * (0.6 + 0.8 * Math.random()), life * (0.6 + 0.6 * Math.random()), col, alpha);
    }
  };
  const flushParticles = () => {
    if (pHi < pLo) return;
    const o = pLo * 4, n = (pHi - pLo + 1) * 4;
    pa.addUpdateRange(o, n); pb.addUpdateRange(o, n); pc.addUpdateRange(o, n);
    pa.needsUpdate = pb.needsUpdate = pc.needsUpdate = true;
    pLo = PN; pHi = -1;
  };

  // ================================================================ FX rings (expanding shockwaves)
  const RN_ = 10, fA = new THREE.InstancedBufferAttribute(new Float32Array(RN_ * 4), 4), fB = new THREE.InstancedBufferAttribute(new Float32Array(RN_ * 4).fill(-99), 4);
  const fC = new THREE.InstancedBufferAttribute(new Float32Array(RN_ * 4), 4);
  const fxGeo = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(2, 2));
  fxGeo.setAttribute('fA', fA).setAttribute('fB', fB).setAttribute('fC', fC); fxGeo.instanceCount = RN_;
  add(new THREE.Mesh(fxGeo, new THREE.ShaderMaterial({
    ...PREMUL, depthTest: false, uniforms: { uTime: U.uTime, uPxK: U.uPxK },
    vertexShader: `attribute vec4 fA, fB, fC; uniform float uTime, uPxK; varying vec2 vL, vRW; varying vec3 vC;
      void main() {
        float u = (uTime - fB.x) / fB.y;
        if (u < 0. || u > 1.) { gl_Position = vec4(0., 0., -2., 1.); return; }
        float R = fB.z * (1. - pow(1. - u, 3.)), w = fB.w * (1. - .5 * u), ext = R + w * 4.;
        vL = position.xy * ext; vRW = vec2(R, w); vC = fC.rgb * .5 * (1. - u) * (1. - u); // thin + dim: a hot ring would bloom into a disc
        vec2 q = vec2(vL.x, vL.y * fA.w), cs = vec2(cos(fA.z), sin(fA.z));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(fA.xy + vec2(q.x * cs.x - q.y * cs.y, q.x * cs.y + q.y * cs.x), .25, 1.);
      }`,
    fragmentShader: `varying vec2 vL, vRW; varying vec3 vC;
      void main() {
        float d = abs(length(vL) - vRW.x) / max(vRW.y, 1e-3), aa = fwidth(d);
        float core = 1. - smoothstep(1. - aa, 1. + aa, d), halo = .3 * exp(-d * 1.2);
        gl_FragColor = vec4(vC * (core + halo), 0.);
      }`,
  })), 21);
  let fxHead = 0;
  const ring = (x, y, R, w, dur, col, ang = 0, aspect = 1) => {
    const o = fxHead * 4, A = fA.array, B = fB.array, Cc = fC.array; fxHead = (fxHead + 1) % RN_;
    A[o] = x; A[o + 1] = y; A[o + 2] = ang; A[o + 3] = aspect; B[o] = U.uTime.value; B[o + 1] = dur; B[o + 2] = R; B[o + 3] = w;
    Cc[o] = col.r; Cc[o + 1] = col.g; Cc[o + 2] = col.b;
    fA.needsUpdate = fB.needsUpdate = fC.needsUpdate = true;
  };

  // ================================================================ air trail, speed lines, flash
  // the main ribbon takes the colour of what he's doing; two finer ones peel off the wingtips when the air is working hard
  const TN_ = 72, trail = new Ribbon(TN_, ribbonMaterial(neon(TN.cyan, 0.9), neon(TN.magenta2, 0.7), 0.28), 0.02);
  add(trail.mesh, 15);
  const TRAIL = { cruise: [neon(TN.cyan, 0.8), neon(TN.magenta2, 0.42)], burn: [neon(TN.yellow, 1.25), neon(TN.magenta2, 0.6)], swim: [neon(TN.blue6, 1.1), neon(TN.blue1, 0.5)], gold: [neon(TN.yellow, 1.1), neon(TN.red1, 0.5)] };
  const VN = 40, vapour = [0, 1].map(() => { const v = new Ribbon(VN, ribbonMaterial(C('#dfeaff', 0.42), C('#8fb0ff', 0.12), 0.5), 0.01); add(v.mesh, 15); v.ring = new Float32Array(VN * 4); return v; }); // ring: x, y, t, strength
  let vHead = 0, vN = 0;
  const trailRing = new Float32Array(TN_ * 3); // x, y, t
  let trailHead = 0, trailN = 0, trailLive = false;

  const SLN = 40, slPos = new Float32Array(SLN * 12), slSeed = new Float32Array(SLN * 12), slIdx = [];
  for (let i = 0; i < SLN; i++) {
    const a = Math.random(), b = Math.random(), c = Math.random();
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([u, v], k) => { slPos.set([u, v, 0], (i * 4 + k) * 3); slSeed.set([a, b, c], (i * 4 + k) * 3); });
    slIdx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  }
  const slU = { uTime: U.uTime, uDir: { value: new THREE.Vector2(1, 0) }, uAlpha: { value: 0 }, uAspect, uRider: { value: new THREE.Vector2() }, uCol: { value: neon(TN.blue6, 0.75) } };
  const speedLines = add(new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(slPos, 3)).setAttribute('seed', new THREE.BufferAttribute(slSeed, 3)).setIndex(slIdx),
    new THREE.ShaderMaterial({
      ...PREMUL, depthTest: false, uniforms: slU,
      vertexShader: `attribute vec3 seed; uniform float uTime, uAlpha, uAspect; uniform vec2 uDir, uRider; varying float vA, vU;
        void main() {
          vec2 d = uDir, n = vec2(-d.y, d.x);
          float lane = seed.x * 2. - 1., len = .08 + .18 * seed.z;
          float along = fract(seed.y - uTime * (1.4 + seed.z)) * 3.2 - 1.6;
          vec2 c = n * lane * 1.25 + d * along;
          vec2 p = c + d * position.x * len + n * position.y * .0025;
          vec2 s = vec2(p.x / uAspect, p.y);
          vec2 rc = vec2(c.x / uAspect, c.y) - uRider;
          vA = uAlpha * smoothstep(.18, .5, length(rc * vec2(uAspect, 1.))) * (.4 + .6 * seed.z); vU = position.x;
          gl_Position = vec4(s, 0., 1.);
        }`,
      fragmentShader: `uniform vec3 uCol; varying float vA, vU; void main() { gl_FragColor = vec4(uCol * vA * (.5 - .5 * vU), 0.); }`,
    })), 22);
  speedLines.visible = false;
  const flashU = { uCol: { value: new THREE.Color() } };
  const flash = add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    ...PREMUL, depthTest: false, uniforms: flashU,
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: 'uniform vec3 uCol; void main() { gl_FragColor = vec4(uCol, 0.); }',
  })), 23);
  flash.visible = false;
  const flashCol = new THREE.Color();

  // ================================================================ Tokyo Tower, and cherry trees along the way down
  const tower = createTower(TOWER_X, T.h(TOWER_X) - 25);
  scene.add(tower.group);
  {
    let q = 7; const rnd = () => ((q = (q * 48271) % 2147483647) / 2147483647), spots = [];
    for (let x = -124; x < KX - 1; x += 7 + 9 * rnd()) spots.push({ x, y: T.h(x) - 1.6, z: -3.4 - 8 * rnd(), h: 5.6 + 3.6 * rnd(), k: 1 });
    for (let x = 34; x < 1100; x += (14 + 26 * rnd()) * (1 + x / 500)) for (let i = 0, n = 1 + Math.floor(3 * rnd()); i < n; i++) { const px = x + i * 6; spots.push({ x: px, y: T.h(px) - 1.2, z: -7 - 12 * rnd(), h: 5 + 3 * rnd(), k: 0.5 }); }
    add(createSakura(spots), 9);
  }

  // ================================================================ rider
  const rider = createRider();
  riderScene.add(rider.group, rider.streamers); // (a Group's renderOrder would re-sort all its children: keep them at 0)
  scene.add(rider.flame);
  const specsArt = new Art(), GOLDC = C(TN.yellow), ring0 = x => arc(x, 0, 0.05, 0.05, 0, Math.PI * 1.9, 18);
  for (const x of [-0.065, 0.065]) specsArt.fill(ring0(x), C('#f6ead2'), 0.55).ink(ring0(x), GOLDC, 0.009, true);
  specsArt.ink([-0.02, 0.012, 0.02, 0.012], GOLDC, 0.007).ink([-0.114, 0.012, -0.16, 0.035], GOLDC, 0.007).ink([0.114, 0.012, 0.16, 0.035], GOLDC, 0.007);
  const specs = add(new THREE.Mesh(specsArt.geometry(), vecMaterial({ depthTest: false })), 16);
  specs.matrixAutoUpdate = false; specs.visible = false;
  const SPX = { t: -1, x: 0, y: 0, vx: 0, vy: 0, a: 0, w: 0, k: 1 };

  // ================================================================ the rider's dragon form: a sky dragon (backdrop.js) whose
  // head is the rider and whose body follows the path the head has flown or slid. Fed every frame, shown once earned.
  const pdMesh = add(dragonMesh([PLAYER_DRAGON]), 16);
  pdMesh.material.depthTest = false; pdMesh.visible = false;
  const pd = new Dragon(PLAYER_DRAGON, 0, pdMesh.geometry.attributes.position.array, null);
  pd.step = 0.15; // trail spacing, m: 256 points hold ~38 m of path, more than the longest body
  const PD = { init: false, posed: false, x: 0, y: 0, grow: 1, wave: 1, bufH: 1000 };
  // In the shop's mirror he lies in loops, all of him in the frame (a meander, laid back from the head: [dx, dy] per 15 cm).
  // Launching doesn't undo it: the loops just run out behind him as he slides off.
  const COIL = new Float32Array(512);
  for (let i = 0, x = 0, y = 0; i < 256; i++) {
    COIL[i * 2] = x; COIL[i * 2 + 1] = y;
    const d = i * 0.15, a = d < 8.6 ? 1.72 + 1.78 * Math.sin((d * Math.PI * 2) / 5.9 + 0.9) : 2.5; x += Math.cos(a) * 0.15; y += Math.sin(a) * 0.15;
  }
  function feedDragon(dt, r, s, cam) {
    const hx = rider.world.hx, hy = rider.world.hy;
    if (pdMesh.visible && cam.mirror && !PD.posed) { pd.settle(hx, hy, (d, out) => { const i = Math.min(255, Math.round(d / 0.15)) * 2; out[0] = hx + COIL[i]; out[1] = hy + COIL[i + 1]; }); PD.init = PD.posed = true; }
    else if (!PD.init || Math.hypot(hx - PD.x, hy - PD.y) > 25) { // first frame or a teleport (back to the gate): lay the body up the slope
      const off = hy - T.h(hx), c = 1 / Math.hypot(1, T.slope(hx));
      pd.settle(hx, hy, (d, out) => { out[0] = hx - d * c; out[1] = T.h(out[0]) + off; });
      PD.init = true;
    } else { pd.hx = hx; pd.hy = hy; pd.advance(); }
    PD.x = hx; PD.y = hy; if (!cam.mirror) PD.posed = false;
    if (!pdMesh.visible) return;
    PD.wave += ((r.ground ? 0.3 : 1) - PD.wave) * (1 - Math.exp(-dt * 3)); // lies low on the ground, swims in the air
    pd.L = Math.min(34, 8 * s) * PD.grow;
    pd.age += dt * (r.boosting ? 2.2 : 1);
    pdMesh.material.uniforms.uT.value += dt * (r.boosting ? 3 : 1); // pulses race down the body while boosting
    pd.build(pd.age, 0.6 * cam.h / PD.bufH, PD.wave, 0.042);
    pdMesh.geometry.attributes.position.needsUpdate = true;
  }

  // ================================================================ API
  // per-frame scalars: object fields are updated in place by V8, closure `let` doubles get re-boxed on every write
  const F = { t: 0.5, lastA: 0.5, spray: 0.5, spark: 0.5, light: 0.5, flash: 0.5, kick: 0.5, mile: 0.5, mileX: 0.5, trailLast: 0.5, drops: 0.5, wake: 0.5,
    swim: 0.5, rib: 0.5, pull: 0.5, vapLast: 0.5, vapOff: 0.5, signT: 0.5, signNear: 0.5, signFlash: 0.5, vx: 0.5 };
  for (const k in F) F[k] = 0;
  const QCOL = { perfect: neon(TN.green1, 2.2), good: neon(TN.blue, 2), sketchy: neon(TN.orange, 2), crash: neon(TN.red, 2.2) };
  const WATER = C(TN.blue5, 0.85), MIST = C(TN.blue, 0.5), CLOUD = C(TN.magenta, 0.45), WARM = neon(TN.yellow, 2.2), PINK = neon(TN.magenta2, 1.6), CYAN = neon(TN.cyan, 2.2), WHITE = neon(TN.fg, 2.2);
  const scale = h => Math.max(1, h / 28); // the ~1.1 m rider never drops below ~4 % of the view height
  const SPARK_RATE = [0, 110, 45, 35, 80], FLASH_POP = neon(TN.fg, 0.045), FLASH_CRASH = neon(TN.red, 0.1), RED = neon(TN.red, 1.8);
  const FLASH_BOLT = neon('#b8c6ff', 0.05), FLASH_WAKE = neon(TN.yellow, 0.16), GOLD2 = neon(TN.yellow, 2), KOI_RED = neon(TN.red1, 1.8);
  let rain = 0;

  // look = { p, dragon, won, legacy, petals, rain, storm }: how far the rider has turned, and the weather that follows
  function setLook(look) {
    rider.setLook(look); backdrop.setLook(look);
    if (look.dragon) rider.shed(0); // (whatever the reveal was still in the middle of)
    pdMesh.visible = !!look.dragon; pdMesh.material.uniforms.uAlpha.value = 1; PD.grow = 1; F.wake = 0; rider.fade(1);
    rain = look.rain ?? rain;
    // until the reveal the dragon you ride wears your colours; after it, that one is you, and the others carry you
    const [c1, c2, koi] = look.dragon ? [TN.blue1, TN.green1, 0] : [PLAYER_DRAGON.c1, PLAYER_DRAGON.c2, 1], u = rdMesh.material.uniforms;
    u.uC1.value[0] = neon(c1, 1); u.uC2.value[0] = neon(c2, 1); u.uKoi.value[0] = koi; u.uGlow.value[0] = koi ? 0.68 : 0.85;
  }

  function setLoadout(levels, look) {
    rider.setLoadout(levels);
    if (look) setLook(look);
    gateSel = levels.gate | 0;
    const A = worldCol.array;
    toriiRange.forEach(([a, b], i) => { const k = i === gateSel ? 2.4 : 1; for (let v = a * 4; v < b * 4; v += 4) { A[v] = baseCol[v] * k; A[v + 1] = baseCol[v + 1] * k; A[v + 2] = baseCol[v + 2] * k; } });
    worldCol.needsUpdate = true;
    layoutLabels();
  }

  function startRun({ sky, best = 0 }) {
    const { items } = sky;
    rides = sky.rides; RD.ride = null; layFalls(sky.falls);
    itemMap = new Map();
    let nl = 0, nr = 0;
    for (const it of items) {
      if (it.kind === 'ring' && nr < MAXR) { ringsBack.setMatrixAt(nr, m4.makeTranslation(it.x, it.y, 0)); itemMap.set(it.id, { ring: true, i: nr++, x: it.x, y: it.y }); }
      else if (it.kind !== 'ring' && nl < MAXL) { lanterns.setMatrixAt(nl, m4.makeTranslation(it.x, it.y, 0)); itemMap.set(it.id, { ring: false, i: nl++, x: it.x, y: it.y }); }
    }
    lanterns.count = nl; ringsBack.count = ringsFront.count = nr;
    lanterns.instanceMatrix.needsUpdate = ringsBack.instanceMatrix.needsUpdate = true;
    bestX = best; layoutLabels();
    setBeam(0, best, 34, 0.06, GOLD, best >= 5 ? 1 : 0);
    trailN = 0; trailLive = false; trail.commit(0); vN = 0; for (const v of vapour) v.commit(0);
    rider.reset();
  }

  function collect(id) {
    const e = itemMap.get(id);
    if (!e) return;
    const im = e.ring ? ringsBack : lanterns;
    im.setMatrixAt(e.i, ZERO); im.instanceMatrix.addUpdateRange(e.i * 16, 16); im.instanceMatrix.needsUpdate = true;
    if (e.ring) {
      burst(20, SPARK, e.x, e.y, 0, 0, 11, 0.16, 0.5, PINK); burst(14, GLITTER, e.x, e.y, 0, 0, 6, 0.16, 0.7, CYAN);
      ring(e.x, e.y, 5, 0.08, 0.45, PINK, 0, 1); F.kick = Math.max(F.kick, 0.25);
    } else {
      burst(16, GLITTER, e.x, e.y, 0, 0, 4, 0.18, 0.6, WARM); ring(e.x, e.y, 1.6, 0.05, 0.3, WARM);
    }
  }

  function fx(type, d = {}) {
    const x = d.x ?? 0, y = d.y ?? 0, s = scale(uH.value);
    switch (type) {
      case 'pop':
        rider.kick(0.22);
        burst(10, GLITTER, x, y + 0.3, 0, 1, 6, 0.12 * s, 0.5, CYAN, 0.8);
        ring(x, y + 0.4, 2.2 * s, 0.04 * s, 0.3, CYAN);
        if (d.perfect) {
          burst(18, GLITTER, x, y + 0.5, 3, 2, 10, 0.13 * s, 0.7, CYAN, 0.7); burst(10, SPARK, x, y + 0.3, 2, 1, 12, 0.1 * s, 0.4, CYAN);
          ring(x, y + 0.5, 4.5 * s, 0.05 * s, 0.4, WHITE); flashCol.copy(FLASH_POP); F.flash = 1; F.kick = Math.max(F.kick, 0.35);
        }
        break;
      case 'launch':
        burst(16, SPRAY, x - 0.3, y, 2, 3, 4, 0.22 * s, 0.7, WATER, 0.7);
        ring(x, y, 1.8 * s, 0.05 * s, 0.3, CYAN, 0, 0.35);
        break;
      case 'land': {
        const vn = d.vn ?? 4, sl = d.slope ?? 0, cs = Math.cos(sl), sn = Math.sin(sl), col = QCOL[d.quality] ?? QCOL.good;
        const n = Math.min(120, 24 + vn * 7), sp = Math.min(3, 0.6 + vn * 0.12), v = d.speed ?? 10;
        for (let i = 0; i < n; i++) {
          const f = (Math.random() * 2 - 1), up = 1.5 + Math.random() * 4 * sp;
          emit(i % 3 ? SPRAY : PUFF, x + f * 0.6 * s, y + 0.1, cs * (f * 5 * sp + v * 0.35) - sn * up, sn * (f * 5 * sp + v * 0.35) + cs * up,
            (i % 3 ? 0.2 : 0.7) * s * (0.6 + Math.random() * 0.8), 0.5 + Math.random() * 0.7, i % 3 ? WATER : MIST, 0.85);
        }
        burst(d.quality === 'perfect' ? 30 : 12, GLITTER, x, y + 0.3, cs * v * 0.3, sn * v * 0.3, 5, 0.18 * s, 0.7, col);
        ring(x, y, (1.4 + vn * 0.3) * s, 0.045 * s, 0.35, col, sl, 0.12);
        rider.kick(-Math.min(0.32, 0.08 + vn * 0.02));
        F.kick = Math.max(F.kick, 0.2 + Math.min(0.5, vn * 0.04) + (d.quality === 'perfect' ? 0.35 : 0));
        break;
      }
      case 'crash': {
        const v = d.speed ?? 10;
        rider.crash(v);
        burst(70, DEBRIS, x, y + 0.3, v * 0.3, 3, 7, 0.24 * s, 1.1, WATER, 0.9);
        burst(16, SPARK, x, y + 0.4, v * 0.2, 2, 9, 0.14 * s, 0.5, PINK);
        ring(x, y + 0.3, 3.2 * s, 0.06 * s, 0.45, RED);
        F.kick = Math.max(F.kick, 0.4); flashCol.copy(FLASH_CRASH); F.flash = 0.7;
        break;
      }
      case 'look': // a purchase: a sparkle on him, so the change gets noticed
        burst(18, GLITTER, x, y + 0.9 * s, 0, 1, 3, 0.1 * s, 0.8, WARM, 0.8);
        ring(x, y + 0.8 * s, 1.4 * s, 0.035 * s, 0.45, WARM);
        rider.kick(0.18);
        break;
      case 'enter': // into a rising fall
        burst(26, SPRAY, x, y, 2, 9, 6, 0.24 * s, 0.7, WATER, 0.8); ring(x, y + 0.5, 2.6 * s, 0.045 * s, 0.35, CYAN);
        break;
      case 'surface': // out of it, with the climb it gave
        burst(d.full ? 34 : 14, GLITTER, x, y + 0.5, F.vx * 0.5, 6, 8, 0.16 * s, 0.9, d.full ? WARM : CYAN, 0.8);
        ring(x, y + 0.5, (d.full ? 5 : 3) * s, 0.05 * s, 0.45, d.full ? GOLD2 : CYAN); if (d.full) F.kick = Math.max(F.kick, 0.3);
        break;
      case 'board': // onto a dragon's back
        burst(50, GLITTER, x, y, (d.speed ?? 20) * 0.5, 4, 9, 0.18 * s, 1, GOLD2, 0.9); burst(20, SPARK, x, y, (d.speed ?? 20) * 0.4, 3, 9, 0.12 * s, 0.6, KOI_RED);
        ring(x, y, 4 * s, 0.05 * s, 0.5, GOLD2, d.slope ?? 0, 0.3); rider.kick(-0.25); F.kick = Math.max(F.kick, 0.5);
        break;
      case 'tick': // three rings close on the dragon's head, then pop
        ring(x, y + 1, (6 - 1.4 * d.n) * s, 0.05 * s, 0.32, d.n === 2 ? WHITE : GOLD2);
        break;
      case 'milestone':
        burst(16, GLITTER, x, y + 0.5, 0, 0, 9, 0.13 * s, 0.9, MILE, 0.7);
        ring(x, y + 0.5, 4 * s, 0.05 * s, 0.5, MILE);
        F.mileX = d.dist ?? x; F.mile = 1; uFlare.value.set(F.mileX, U.uTime.value); F.kick = Math.max(F.kick, 0.35);
        break;
      case 'awaken': { // the reveal: lightning finds him, his glasses fly off, and a dragon unfurls along the path his tie traced
        const bx = rider.world.hx, by = rider.world.hy, top = camera.position.y + (camera.position.z + 60) * Math.tan(THREE.MathUtils.degToRad(20));
        burst(70, SPARK, bx, by, 0, 0, 17, 0.12 * s, 0.9, GOLD2); burst(26, GLITTER, bx, by, 0, 0, 12, 0.08 * s, 1.5, KOI_RED); burst(30, GLITTER, bx, by, 0, 0, 7, 0.06 * s, 1.8, GOLD2);
        for (const [R, dur, col] of [[6, 0.5, WHITE], [10, 0.8, GOLD2], [15, 1.2, KOI_RED]]) ring(bx, by, R * s, 0.08 * s, dur, col);
        Object.assign(SPX, { t: 0, x: bx - 0.5 * s, y: by + 0.2 * s, vx: F.vx * 0.35, vy: 3.5, a: 0, w: 7, k: 0.8 * s });
        rider.shed(1);
        flashCol.copy(FLASH_WAKE); F.flash = 1; F.kick = Math.max(F.kick, 0.8);
        if (d.look) backdrop.setLook({ ...d.look, slow: true }); // the sky takes its time to open
        backdrop.strike(bx - 4 * s, top, by, -60, 2); backdrop.escort();
        rain = d.look?.rain ?? rain; F.wake = F.t;
        break;
      }
    }
  }

  // The landing cue: follow the flight path down to the street and light the stretch where it meets, green when the
  // rider's angle suits the slope there, amber when it's off, red when it would end badly. It tightens as he drops.
  const OK = neon(TN.green1, 1.3), OFF = neon(TN.orange, 1.25), BAD = neon(TN.red1, 1.1), POOL = C(TN.blue1, 0.1), POOL_HOT = C(TN.orange, 0.3);
  function aimDrop(dt, r, s) {
    const u = rimU.uDrop.value; let k = 0;
    if (!r.ground && !r.crashed && r.x > 0 && r.swim < 0.1) {
      let x = r.x, y = r.y, vy = r.vy, t = 0, slope = 0; const H = GT.h, last = GT.n - 2;
      for (; t < 1.5; t += 0.05) {
        const q = Math.min(Math.max((x - GT.x0) / GT.step, 0), last), j = Math.floor(q); slope = (H[j + 1] - H[j]) / GT.step;
        if (y <= H[j] + (H[j + 1] - H[j]) * (q - j)) break;
        x += r.vx * 0.05; y += vy * 0.05; vy -= r.glide ? 0 : 0.49;
      }
      if (t < 1.5 && t > 0) {
        const da = r.a - Math.atan(slope), off = Math.abs(Math.atan2(Math.sin(da), Math.cos(da))) * 57.3;
        k = smooth(1.5, 0.9, t); u.x = x; u.y = (1.6 + 5 * t) * Math.max(1, s * 0.8);
        rimU.uDropC.value.lerp(off < 14 ? OK : off < 34 ? OFF : BAD, u.z < 0.05 ? 1 : 1 - Math.exp(-dt * 14));
      }
    }
    u.z += (k - u.z) * (1 - Math.exp(-dt * (k > u.z ? 16 : 7)));
  }

  let dprSeen = 0;
  function resize() {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    dprSeen = devicePixelRatio;
    const dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(3.5e6 / (w * h)));
    renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); PD.bufH = h * dpr;
    composer.setPixelRatio(dpr); composer.setSize(w, h);
    camera.aspect = uAspect.value = w / h; camera.updateProjectionMatrix();
    U.uPxK.value = K / h; uPtScale.value = (h * dpr) / K;
  }

  function frame(dt, r, cam) {
    if (devicePixelRatio !== dprSeen) resize(); // moved to another display: no resize event guaranteed
    renderer.info.reset();
    dt = Math.min(Math.max(dt, 0), 0.1); F.t += dt; U.uTime.value = F.t;
    const roll = cam.roll || 0, D = cam.h / K, s = scale(cam.h);
    camera.position.set(cam.x, cam.y, D); camera.rotation.z = roll;
    camera.near = Math.min(6, Math.max(0.5, D * 0.05)); camera.far = D + 30000; camera.updateProjectionMatrix(); // backdrop snow lives ≥ 7 m from the eye
    uH.value = cam.h; fill.material.uniforms.uPx.value = D * U.uPxK.value; fill.material.uniforms.uCam.value.set(cam.x, cam.y);
    const hw = cam.h * 0.5 * (camera.aspect * Math.abs(Math.cos(roll)) + Math.abs(Math.sin(roll)));
    stream(cam.x - hw - 8, cam.x + hw + 8);
    backdrop.update(dt, F.t);
    if (cam.x + hw + 200 > GT.x0 + GT.n * GT.step) pave(2 * cam.x);
    grade.aim(cam, camera.aspect, hw, rain, GT);
    tower.update(F.t, camera.position, K / 2, camera.aspect);

    // rider (+ the reveal's hand-over to the dragon form) + light pool on the ground
    if (F.wake > 0) {
      const m = (F.t - F.wake) / 1.3;
      if (m >= 0.2 && !rider.dragon) { rider.setLook({ dragon: true }); pdMesh.visible = true; }
      rider.fade(m < 0.2 ? 1 - m / 0.2 : Math.min(1, (m - 0.2) / 0.3));
      rider.shed(m < 0.2 ? 1 : Math.max(0, 1 - (m - 0.2) / 0.6)); // the tie lingers while the dragon grows along its path
      PD.grow = 0.06 + 0.94 * (1 - (1 - Math.min(1, Math.max(0, m - 0.2) / 0.8)) ** 3);
      pdMesh.material.uniforms.uAlpha.value = Math.min(1, Math.max(0, m - 0.2) / 0.25);
      if (m >= 1.2) { F.wake = 0; rider.fade(1); rider.shed(0); PD.grow = 1; }
    }
    rider.update(dt, r, s, F.t);
    F.vx = r.vx;
    if (SPX.t >= 0) { // his glasses, tumbling away at the reveal
      SPX.t += dt; SPX.vx *= Math.exp(-1.5 * dt); SPX.vy -= 9.8 * dt; SPX.x += SPX.vx * dt; SPX.y += SPX.vy * dt; SPX.a += SPX.w * dt;
      const c = Math.cos(SPX.a) * SPX.k, sn = Math.sin(SPX.a) * SPX.k;
      specs.matrix.set(c, -sn, 0, SPX.x, sn, c, 0, SPX.y, 0, 0, 1, 0.2, 0, 0, 0, 1); specs.matrixWorldNeedsUpdate = true;
      specs.visible = SPX.t < 2.5;
      if (!specs.visible) SPX.t = -1;
    }
    updateRide(dt, r, cam);
    feedDragon(dt, r, s, cam);
    if (r.fall >= 0 && r.fall < fallN && flB.array[r.fall * 4 + 2] !== r.water) { flB.array[r.fall * 4 + 2] = r.water; flB.needsUpdate = true; }
    F.light += ((r.ground && !r.ride && !r.crashed ? 0.35 + Math.min(0.65, r.speed / 25) : 0) - F.light) * (1 - Math.exp(-dt * 8));
    uRider.value.set(r.x, r.y + 0.3, F.light);
    fill.material.uniforms.uPool.value.copy(r.boosting ? POOL_HOT : POOL);
    aimDrop(dt, r, s);

    // water spray off the wet ground while grounded (the storm cloud hovers: it sheds puffs of mist instead), heavier in a tuck or a carve
    const ca = Math.cos(r.a), sa = Math.sin(r.a), turn = Math.abs(r.a - F.lastA) / Math.max(dt, 1e-3); F.lastA = r.a;
    if (r.ride) { // scales of light off the dragon's back
      F.spray += dt * r.speed * 1.6;
      for (; F.spray >= 1; F.spray--) emit(GLITTER, r.x - ca * 0.4 * s, r.y - sa * 0.4 * s, r.vx * 0.55 - sa * 2, r.vy * 0.55 + ca * (2 + 3 * Math.random()), 0.12 * s * (0.6 + Math.random()), 0.5 + 0.5 * Math.random(), Math.random() < 0.3 ? KOI_RED : WARM, 0.8);
    } else if (r.ground && r.speed > 2) {
      F.spray += dt * r.speed * (r.crashed ? 10 : r.tuck ? 7 : 4.5) * (1 + Math.min(2, turn * 0.8));
      const cloud = rider.sled === 5 && !r.crashed && !rider.dragon;
      for (; F.spray >= 1; F.spray--) {
        const bx = r.x - ca * 0.45 * s, by = r.y - sa * 0.45 * s, k = 0.25 + Math.random() * 0.4, up = 0.8 + Math.random() * (r.tuck ? 3.2 : 2.2);
        if (cloud) emit(PUFF, bx, by + 0.15 * s, -ca * r.speed * 0.15, 0.3, 0.4 * s, 0.6, CLOUD, 0.35);
        else emit(r.crashed ? DEBRIS : SPRAY, bx, by + 0.05, -ca * r.speed * k - sa * up, -sa * r.speed * k + ca * up, (r.tuck ? 0.24 : 0.18) * s * (0.6 + Math.random()), 0.45 + Math.random() * 0.45, WATER, 0.75);
      }
    } else F.spray = 0;
    if (r.swim > 0.05) { // water streaming past a rider swimming up
      F.swim += dt * 90 * r.swim;
      for (; F.swim >= 1; F.swim--) emit(SPRAY, r.x + (Math.random() - 0.5) * 2.2 * s, r.y - (0.2 + Math.random()) * s, r.vx * 0.7, r.vy + 6 + 10 * Math.random(), 0.16 * s * (0.6 + Math.random()), 0.5, WATER, 0.8);
    }
    // rain splashing on the ground in view
    const hw2 = cam.h * 0.5 * camera.aspect;
    F.drops += dt * 70 * rain * (phone ? 0.5 : 1);
    for (; F.drops >= 1; F.drops--) {
      const x = cam.x + (Math.random() * 2 - 1) * hw2, y = T.h(x);
      if (y > cam.y - cam.h * 0.55) emit(SPRAY, x, y, (Math.random() - 0.5) * 1.5, 1 + Math.random() * 1.5, 0.05 * s + 0.004 * cam.h, 0.25, WATER, 0.6);
    }
    // lip sign: stutters on as you come down the kicker, chevrons fill over the last second, and it flashes from 0.3 s
    // before the lip, so pressing ↑ on the flash lands in the perfect-pop window (≤ 0.12 s) after a reaction time
    const near = r.ground && !r.ride && r.x < 0 && r.x > -40, tLip = -r.x / Math.max(1, r.speed);
    if (near && !F.signNear) F.signT = F.t;
    F.signNear = near ? 1 : 0;
    const stutter = F.t - F.signT < 0.45 && Math.floor((F.t - F.signT) * 22) % 3 === 0 ? 0.2 : 1;
    signU.uOn.value += ((near ? stutter : 0.12) - signU.uOn.value) * (1 - Math.exp(-dt * (near ? 30 : 3)));
    signU.uFill.value = near ? Math.min(1, Math.max(0, (1 - tLip) / 0.7)) : Math.max(0, signU.uFill.value - dt * 1.5);
    if (near && tLip < 0.3) F.signFlash = 1;
    signU.uFlash.value = F.signFlash *= Math.exp(-dt * 5);
    // booster sparks
    const wv = rider.world;
    if (wv.flame > 0.3) {
      F.spark += dt * SPARK_RATE[wv.tier] * wv.flame;
      for (; F.spark >= 1; F.spark--) {
        const a = wv.nozzleA + (Math.random() - 0.5) * 0.5, v = 4 + Math.random() * 7;
        emit(SPARK, wv.x, wv.y, r.vx * 0.6 + Math.cos(a) * v, r.vy * 0.6 + Math.sin(a) * v, (wv.tier === 1 ? 0.14 : 0.1) * s, 0.25 + Math.random() * 0.35, wv.spark);
      }
    } else F.spark = 0;
    flushParticles();

    // air trail from the body centre
    const bx = r.x - ca * 0.5 * s - sa * 0.35 * s, by = r.y - sa * 0.5 * s + ca * 0.35 * s;
    if (!r.ground && !r.crashed) {
      if (!trailLive) { trailLive = true; trailN = 0; }
      if (trailN === 0 || F.t - F.trailLast > 1 / 45) { trailHead = (trailHead + 1) % TN_; trailN = Math.min(TN_, trailN + 1); F.trailLast = F.t; }
      trailRing[trailHead * 3] = bx; trailRing[trailHead * 3 + 1] = by; trailRing[trailHead * 3 + 2] = F.t;
    } else trailLive = false;
    trail.mesh.visible = !pdMesh.visible; // a dragon's body is its own trail
    if (trailN > 1) {
      const P = trail.pts;
      for (let i = 0; i < trailN; i++) {
        const j = ((trailHead - i) % TN_ + TN_) % TN_, u = Math.min(1, (F.t - trailRing[j * 3 + 2]) / 1.35);
        P[i * 4] = trailRing[j * 3]; P[i * 4 + 1] = trailRing[j * 3 + 1]; P[i * 4 + 2] = u < 1 ? s * (0.09 + 0.10 * F.rib) * (1 - u) * Math.min(1, i / 5) : 0; P[i * 4 + 3] = u; // a comet's tail: full at the shoulder, tapering to nothing
      }
      trail.commit(trailN);
    }

    const tc = r.boosting ? TRAIL.burn : r.swim > 0.2 ? TRAIL.swim : bestX > 20 && r.x > bestX ? TRAIL.gold : TRAIL.cruise, tk = 1 - Math.exp(-dt * 8), tu = trail.mesh.material.uniforms;
    tu.uC0.value.lerp(tc[0], tk); tu.uC1.value.lerp(tc[1], tk);
    F.rib += ((r.boosting || r.swim > 0.2 ? 1 : Math.min(1, r.speed / 60)) - F.rib) * tk;
    // vapour off the wingtips: only when the wing is pulling or the dive is fast, so it means something
    const pull = wv.tips > 0.9 && !r.ground && !r.crashed && !pdMesh.visible ? Math.min(1, smooth(20, 46, r.speed) * 0.8 + smooth(0.5, 1.8, turn) * smooth(12, 24, r.speed)) : 0;
    F.pull += (pull - F.pull) * (1 - Math.exp(-dt * 6));
    if (F.pull > 0.02 || vN) {
      if (F.t - F.vapLast > 1 / 40) { vHead = (vHead + 1) % VN; vN = Math.min(VN, vN + 1); F.vapLast = F.t; }
      for (let q = 0; q < 2; q++) {
        const R = vapour[q].ring, P = vapour[q].pts, h = vHead * 4;
        R[h] = q ? wv.t1x : wv.t0x; R[h + 1] = q ? wv.t1y : wv.t0y; R[h + 2] = F.t; R[h + 3] = wv.tips > 0.5 ? F.pull : 0;
        for (let i = 0; i < vN; i++) { const j = ((vHead - i + VN) % VN) * 4, u = Math.min(1, (F.t - R[j + 2]) / 0.85); P[i * 4] = R[j]; P[i * 4 + 1] = R[j + 1]; P[i * 4 + 2] = u < 1 && R[j + 3] > 0.02 ? 0.055 * s * R[j + 3] * (1 - u) : 0; P[i * 4 + 3] = u; }
        vapour[q].commit(vN); vapour[q].mesh.visible = vN > 1;
      }
      if (F.pull <= 0.02 && F.t - F.vapOff > 1) vN = 0;
    }
    if (F.pull > 0.02) F.vapOff = F.t;

    // speed lines (screen space), bloom kick, flash, milestone beam
    const v = r.speed, sl = 0.7 * Math.min(1, Math.max(0, (v - 25) / 25));
    slU.uAlpha.value += (sl - slU.uAlpha.value) * (1 - Math.exp(-dt * 5));
    speedLines.visible = slU.uAlpha.value > 0.01;
    if (v > 1) slU.uDir.value.set(r.vx / v, r.vy / v);
    slU.uRider.value.set(((r.x - cam.x) / cam.h) * 2 / camera.aspect, ((r.y - cam.y) / cam.h) * 2);
    F.kick *= Math.exp(-dt * 3.5); bloom.strength = (cam.mirror ? 0.6 : 1) * BLOOM + F.kick; // the mirror is a portrait: gentler light
    F.flash *= Math.exp(-dt * 14); flash.visible = F.flash > 0.01; flashU.uCol.value.copy(flashCol).multiplyScalar(F.flash);
    if (F.mile > 0) { F.mile = Math.max(0, F.mile - dt * 0.9); setBeam(1, F.mileX, 60, 0.1, MILE, F.mile * F.mile); }

    composer.render(dt);
  }

  // precompile every material against the composer target (the one the scene renders into)
  resize();
  renderer.setRenderTarget(composer.readBuffer);
  renderer.compileAsync(scene, camera).catch(() => {});
  renderer.setRenderTarget(null);

  return { setLoadout, startRun, collect, fx, frame, resize, debug: { renderer, scene, camera, composer } };
}
