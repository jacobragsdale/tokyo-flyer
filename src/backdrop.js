// Tokyo Night backdrop: everything behind the gameplay plane (z ≤ −45) plus camera-relative weather.
// Sky + moon + stars (screen quad, drawn last), Fuji & ranges (ridge strip built in the vertex shader), cloud belts,
// four parallax skyline layers painted once into canvas textures (neon pixels get an HDR boost → bloom),
// serpentine neon dragons (one mesh), hanabi, lightning, and sakura petals / rain with speed streaks.
// No allocations per frame. createBackdrop(scene, camera, hooks) -> { update(dt), setLook, escort, strike }: call update
// after the camera is placed each frame; keeps its own clock from dt (a second `t` argument is accepted and ignored,
// so a per-run timer can't stall the schedules). hooks.bolt(delay, k) fires on every lightning strike. Seeded.
// The Dragon class and its mesh are exported: the player's own dragon form is built with them.
import * as THREE from 'three';
import { M, MS, setMood, easeMood } from './mood.js';

const TN = {
  bg_dark1: '#0c0e14', blue: '#7aa2f7', blue1: '#2ac3de', blue5: '#89ddff', cyan: '#7dcfff', teal: '#1abc9c',
  green1: '#73daca', magenta: '#bb9af7', magenta2: '#ff007c', purple: '#9d7cd8', orange: '#ff9e64', yellow: '#e0af68',
  red: '#f7768e', fg: '#c0caf5',
};
const BASE = -80; // street level of the city in the valley below the hills (m)
const JP = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic","Meiryo","Noto Sans CJK JP","Noto Sans JP",sans-serif';

const lin = hex => new THREE.Color(hex);
const neon = (hex, lum = 1) => { const c = new THREE.Color(hex); return c.multiplyScalar(lum / (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b)); };
const vivid = hex => { const c = new THREE.Color(hex); return '#' + c.multiplyScalar(1 / Math.max(c.r, c.g, c.b)).getHexString(); };
const dim = (hex, k) => '#' + new THREE.Color(hex).multiplyScalar(k).getHexString();
const smooth = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
function rng(seed) { // mulberry32
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NEON = [TN.cyan, TN.blue1, TN.blue5, TN.blue, TN.magenta, TN.magenta2, TN.purple, TN.green1, TN.blue1, TN.magenta2,
  TN.cyan, TN.orange, TN.yellow, TN.red].map(vivid);
const WARM = ['#b08850', '#a67c48', '#b8914f', '#9c6a40', '#b89868'];
const COOL = ['#6d88b8', '#6a92b8', '#8a9cc0', '#5f9aa8', '#8088c0'];
const LAMP = {}; // dimmed lamp colours, by colour and level
const WORDS_V = ['居酒屋', 'ラーメン', 'カラオケ', 'ネオン', '東京', '龍', '夜', '寿司', '酒場', 'ホテル', '喫茶', '焼鳥', '花見', '夢'];
const WORDS_H = ['東京', 'ラーメン', 'カラオケ', 'ネオン', '居酒屋', '龍', '夜', 'TOKYO', 'BAR', 'HOTEL', '渋谷', '新宿', '24H', '夜景'];
const WORDS_ROOF = ['東京', 'TOKYO', 'BAR', 'HOTEL', 'ネオン', 'カラオケ', 'ラーメン', '24H', '夜']; // few strokes: stays legible when small

const GL_NOISE = `
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y); }`;
const WORLD_VS = `varying vec2 vW; varying float vSx;
void main() { vec4 w = modelMatrix * vec4(position, 1.); vW = w.xy; gl_Position = projectionMatrix * viewMatrix * w; vSx = gl_Position.x / gl_Position.w * .5 + .5; }`; // vSx: across the screen, 0..1 (the planes face the camera, so it's linear)
const PREMUL = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };

// ------------------------------------------------------------------ skyline layers
// Layers are designed in screen space: from the lip, each farther layer's roofline sits higher on screen,
// so every layer peeks over the one in front; bases share one street level so the city reads as a valley.
// sight: [from, to, max height]: a gap in the near blocks, so Tokyo Tower is in plain view from the start gate and the lip.
const LAYERS = [
  { z: -180, rho: 5, px: 640, seed: 11, minH: 30, maxH: 82, tallH: 106, tallP: .06, minW: 10, maxW: 26, gap: 7, floor: 3.4, col: 2.3,
    body: ['#0d0e16', '#10111b', '#12131f', '#0b0c13'], rim: '#1c1f33', snow: '#646b8e', unlit: '#171a29',
    vsign: .5, hsign: .28, board: .14, tank: .25, mast: .15, shrine: .05, roof: .14, edge: .15, pagodas: 2, shop: true, mips: true,
    neon: 1.6, fog: .02, valley: .5, fogH: 40, far: 0, air: 1, sight: [20, 215, 50] },
  { z: -520, rho: 3, px: 512, seed: 23, minH: 30, maxH: 84, tallH: 134, tallP: .08, minW: 14, maxW: 34, gap: 9, floor: 3.6, col: 2.6,
    body: ['#131523', '#161829', '#181b2e', '#111320'], rim: '#23273e', snow: '#565d80', unlit: '#1b1e30',
    vsign: .45, roof: .2, board: .12, tank: .15, mast: .2, crown: .1, edge: .15, viaduct: 20, shop: true, mips: true,
    neon: 1.4, fog: .14, valley: .6, fogH: 80, far: .3, air: .8, sight: [70, 470, 78] },
  { z: -1300, rho: 1.25, px: 384, seed: 37, minH: 60, maxH: 172, tallH: 238, tallP: .07, minW: 22, maxW: 55, gap: 12, floor: 4.2, col: 3.2,
    body: ['#1a1e33', '#1d2138', '#20253d'], rim: '#2a2f4c', snow: '#4d5578', mast: .2, crown: .45, edge: .12,
    neon: 1.15, fog: .32, valley: .5, fogH: 170, lights: .15, far: .65, air: .5 },
  { z: -2800, rho: .5, px: 320, seed: 53, minH: 170, maxH: 380, tallH: 470, tallP: .05, minW: 40, maxW: 110, gap: 25, floor: 6, col: 5,
    body: ['#222744', '#252a4a', '#282e50'], rim: '#30365a', snow: '#474f72', mast: .25, crown: .3, skytree: 900,
    neon: .95, fog: .5, valley: .36, fogH: 330, lights: .15, far: 1, air: .3 },
];

// Paints one seamless skyline tile (4096 px wide). Units in meters; y is height above the street.
// Plain colors stay ≤ #b8 per channel; saturated full-intensity colors are "neon" and get boosted in the shader.
function paintSkyline(o) {
  const { rho } = o, W = 4096, H = o.px, TW = W / rho, r = rng(o.seed), dark = o.body[0];
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const pick = a => a[Math.floor(r() * a.length)];
  const X = m => m * rho, Y = m => H - m * rho;
  const rect = (x, y, w, h, c) => {
    g.fillStyle = c; const x0 = Math.round(X(x)), y0 = Math.round(Y(y + h));
    g.fillRect(x0, y0, Math.max(1, Math.round(X(x + w)) - x0), Math.max(1, Math.round(Y(y)) - y0));
  };
  const font = m => { g.font = `bold ${Math.round(X(m))}px ${JP}`; g.textAlign = 'center'; g.textBaseline = 'middle'; };
  const beacon = (x, y) => rect(x - Math.max(.8, 1 / rho), y, Math.max(1.6, 2 / rho), Math.max(1.6, 2 / rho), '#ff0000');

  const lamp = (c, k) => { const q = Math.round(k * 7) / 7, id = c + q; return LAMP[id] ??= dim(c, q * q); }; // (dim works in linear light)
  const pane = (x, y, w, h, c, k) => { // one lit window: brighter towards the ceiling light, split by a mullion close up
    rect(x, y, w, h, lamp(c, k * .72));
    if (rho < 2) return;
    rect(x, y + h * .5, w, h * .5, lamp(c, k));
    if (rho > 4 && w < 3) rect(x + w * .46, y, .2, h, dark);
  };
  const windows = (x, w, h) => {
    const style = r(), fh = o.floor, cw = o.col * (.85 + r() * .4), n = Math.floor((w - 2) / cw), x0 = x + (w - n * cw) / 2;
    const lit = .1 + r() * .45, tint = r() < .1 ? dim(pick(NEON), .42) : null, pal = r() < .55 ? WARM : COOL, cA = tint || pick(pal), cB = pick(pal);
    if (style > .85 && n > 2) { // modern tower: vertical light strips
      for (let i = 0; i < n; i += 2) rect(x0 + i * cw + cw * .4, 4, Math.max(cw * .18, .8 / rho), h - 6, cB);
      return;
    }
    for (let y = 4.5; y + fh < h - 1.5; y += fh) {
      const floorOn = r() < lit;
      for (let i = 0; i < n; i++) {
        const band = style < .3, on = band ? floorOn && r() < .96 : r() < lit;
        if (on) pane(x0 + i * cw + (band ? cw * .06 : cw * .2), y + fh * .28, band ? cw * .88 : cw * .6, fh * .46, r() < .8 ? cA : cB, band ? .86 : .62 + .38 * Math.sqrt(r()));
        else if (o.unlit && !band) rect(x0 + i * cw + cw * .2, y + fh * .28, cw * .6, fh * .46, o.unlit);
      }
    }
  };
  const vsign = (x, top, w, text, col) => { // tate-kanban: dark board, neon frame, vertical glyphs
    const ch = [...text], cs = w * .74, h = ch.length * cs * 1.12 + w * .4, y = top - h;
    if (y < 4) return;
    rect(x, y, w, h, '#07080d');
    g.strokeStyle = col; g.lineWidth = Math.max(1, X(w * .07));
    g.strokeRect(X(x + w * .12), Y(top - w * .12), X(w * .76), X(h - w * .24));
    if (X(cs) < 9) return rect(x + w * .38, y + w * .35, w * .24, h - w * .7, col);
    g.fillStyle = col; font(cs);
    ch.forEach((c, i) => g.fillText(c, X(x + w / 2), Y(top - w * .2 - cs * 1.12 * (i + .5))));
  };
  const hsign = (cx, y, text, col, fs, lit) => { // horizontal board; lit = backlit panel with dark letters
    font(fs); const w = g.measureText(text).width / rho + fs * .9, h = fs * 1.45;
    rect(cx - w / 2, y, w, h, lit ? dim(col, .38) : '#07080d');
    if (!lit) { g.strokeStyle = col; g.lineWidth = Math.max(1, X(fs * .08)); g.strokeRect(X(cx - w / 2 + fs * .12), Y(y + h - fs * .12), X(w - fs * .24), X(h - fs * .24)); }
    if (X(fs) < 8) return;
    g.fillStyle = lit ? '#0b0c12' : col; g.fillText(text, X(cx), Y(y + h / 2));
  };
  const tank = (cx, y, s) => { // rooftop water tank on legs
    rect(cx - s * .45, y, s * .1, s * .8, dark); rect(cx + s * .35, y, s * .1, s * .8, dark);
    rect(cx - s * .5, y + s * .75, s, s * .95, dark);
    g.fillStyle = dark; g.beginPath(); g.moveTo(X(cx - s * .56), Y(y + s * 1.7)); g.lineTo(X(cx), Y(y + s * 2.05)); g.lineTo(X(cx + s * .56), Y(y + s * 1.7)); g.fill();
    g.strokeStyle = o.snow; g.lineWidth = Math.max(1, X(.3)); g.beginPath(); g.moveTo(X(cx - s * .56), Y(y + s * 1.7)); g.lineTo(X(cx), Y(y + s * 2.05)); g.lineTo(X(cx + s * .56), Y(y + s * 1.7)); g.stroke();
  };
  const torii = (cx, y, h) => {
    const c = '#b03c32', w = h * 1.2, p = h * .085;
    rect(cx - w * .36 - p / 2, y, p, h * .86, c); rect(cx + w * .36 - p / 2, y, p, h * .86, c);
    rect(cx - w * .45, y + h * .62, w * .9, h * .07, c); rect(cx - p * .35, y + h * .69, p * .7, h * .16, c);
    g.fillStyle = c; g.beginPath();
    g.moveTo(X(cx - w * .56), Y(y + h * 1.02)); g.quadraticCurveTo(X(cx), Y(y + h * .84), X(cx + w * .56), Y(y + h * 1.02));
    g.lineTo(X(cx + w * .5), Y(y + h * .86)); g.quadraticCurveTo(X(cx), Y(y + h * .76), X(cx - w * .5), Y(y + h * .86)); g.fill();
    g.strokeStyle = o.snow; g.lineWidth = Math.max(1, X(.35)); g.beginPath();
    g.moveTo(X(cx - w * .56), Y(y + h * 1.02)); g.quadraticCurveTo(X(cx), Y(y + h * .84), X(cx + w * .56), Y(y + h * 1.02)); g.stroke();
  };
  const lanterns = (x0, y0, x1, y1, sag) => { // festival string of paper lanterns
    const n = Math.max(3, Math.round(Math.abs(x1 - x0) / 2.2));
    g.strokeStyle = '#05060a'; g.lineWidth = 1; g.beginPath();
    for (let i = 0; i <= n; i++) { const u = i / n, x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * u - sag * 4 * u * (1 - u); i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)); }
    g.stroke();
    for (let i = 1; i < n; i++) {
      const u = i / n, x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * u - sag * 4 * u * (1 - u);
      g.fillStyle = i % 3 ? '#ff5a3c' : '#ffb070'; g.beginPath(); g.ellipse(X(x), Y(y - .6), X(.32), X(.45), 0, 0, 7); g.fill();
    }
  };
  const pagoda = (cx, Ht) => { // five-storey pagoda, eaves strung with lanterns; returns its spire top
    const sp = Ht * .22, th = (Ht - sp) / 5;
    for (let i = 0; i < 5; i++) {
      const y = i * th, k = 1 - i * .1, bw = Ht * .17 * k, rw = Ht * .42 * k, e = y + th * .55, top = y + th, up = th * .3;
      rect(cx - bw / 2, y, bw, th, dark);
      rect(cx - bw * .3, y + th * .12, bw * .6, th * .2, '#9a6a3c');
      const roof = () => {
        g.moveTo(X(cx - rw / 2), Y(e + up)); g.quadraticCurveTo(X(cx - rw * .2), Y(e + up * .1), X(cx - bw * .55), Y(top));
        g.lineTo(X(cx + bw * .55), Y(top)); g.quadraticCurveTo(X(cx + rw * .2), Y(e + up * .1), X(cx + rw / 2), Y(e + up));
      };
      g.fillStyle = dark; g.beginPath(); roof(); g.quadraticCurveTo(X(cx), Y(e - up * .9), X(cx - rw / 2), Y(e + up)); g.fill();
      g.strokeStyle = o.snow; g.lineWidth = Math.max(1, X(.35)); g.beginPath(); roof(); g.stroke();
      for (let j = 1; j < 9; j++) {
        const u = j / 9, yy = (e + up) * ((1 - u) ** 2 + u * u) + (e - up * .9) * 2 * u * (1 - u);
        g.fillStyle = j % 2 ? '#ffb070' : '#ff5a3c'; g.beginPath(); g.ellipse(X(cx + rw / 2 - rw * u), Y(yy - .7), X(.3), X(.42), 0, 0, 7); g.fill();
      }
    }
    rect(cx - .3, Ht - sp, .6, sp, dark);
    for (let j = 0; j < 9; j++) rect(cx - 1, Ht - sp * (.85 - j * .07), 2, .3, dark);
    return Ht;
  };
  const skytree = (cx, Ht) => {
    const prof = [[0, 70], [.3, 42], [.55, 26], [.72, 17], [.86, 11], [.9, 6], [1, 2.5]];
    g.fillStyle = dark; g.beginPath();
    prof.forEach(([f, w], i) => (i ? g.lineTo(X(cx - w / 2), Y(f * Ht)) : g.moveTo(X(cx - w / 2), Y(0))));
    [...prof].reverse().forEach(([f, w]) => g.lineTo(X(cx + w / 2), Y(f * Ht)));
    g.fill();
    rect(cx - 27, Ht * .55, 54, 16, dark); rect(cx - 20, Ht * .7, 40, 10, dark);
    g.strokeStyle = '#4f78a8'; g.lineWidth = 1;
    for (const s of [-1, 1]) { g.beginPath(); prof.slice(0, 5).forEach(([f, w], i) => (i ? g.lineTo(X(cx + s * w * .32), Y(f * Ht)) : g.moveTo(X(cx + s * w * .32), Y(0)))); g.stroke(); }
    rect(cx - 25, Ht * .55 + 6, 50, 3, vivid(TN.cyan)); rect(cx - 18, Ht * .7 + 4, 36, 2.5, vivid(TN.magenta));
    beacon(cx, Ht * .93); beacon(cx, Ht);
  };

  // pagodas get a gap in the street; everything else is a run of buildings
  const pag = [], pagIdx = [], tops = [];
  const pT = o.tank || 0, pM = o.mast || 0, pS = o.shrine || 0, pR = o.roof || 0;
  for (let i = 0; i < (o.pagodas || 0); i++) pag.push(TW * (.2 + i * .5 + r() * .15));
  for (let x = 2; x < TW - o.maxW * .6;) {
    if (pag.length && pag[0] < x + 30) {
      pag.shift();
      const top = pagoda(x + 16, 50 + r() * 12);
      torii(x + 16, 0, 15);
      pagIdx.push(tops.length); tops.push([x + 16, top]);
      x += 33; continue;
    }
    const w = o.minW + r() * (o.maxW - o.minW);
    const district = .5 + .5 * Math.sin((x / TW) * Math.PI * 2 * 3 + o.seed);
    let h = o.minH + (o.maxH - o.minH) * (.3 + .7 * district) * (.35 + .65 * r() ** 1.3);
    if (r() < o.tallP) h = o.tallH * (.85 + .15 * r());
    if (o.skytree && Math.abs(x + w / 2 - o.skytree) < 160) h *= .45;
    if (o.sight && x + w > o.sight[0] && x < o.sight[1]) h = Math.min(h, o.sight[2] * (.7 + .3 * r()));
    const body = pick(o.body);
    rect(x, 0, w, h, body);
    let top = h;
    if (w > 12 && r() < .3) { // stepped crown
      const w2 = w * (.45 + r() * .3), h2 = h * (.06 + r() * .1);
      rect(x + (w - w2) / 2, h, w2, h2, body); rect(x + (w - w2) / 2, h + h2, w2, Math.max(.4, 1 / rho), o.snow);
      top = h + h2;
    }
    rect(x + w - Math.max(.6, 1 / rho), 0, Math.max(.6, 1 / rho), h, o.rim); // moonlit edge
    if (r() < (o.edge || 0)) rect(r() < .5 ? x + .4 : x + w - .4 - Math.max(.35, 1 / rho), h * (.1 + .4 * r()), Math.max(.35, 1 / rho), h * (.3 + .3 * r()), pick(NEON)); // LED edge strip
    windows(x, w, h);
    rect(x, h, w, Math.max(.45, 1 / rho), o.snow); // moonlit roof edge (wet with the rain, these days)
    if (o.shop && r() < .55) rect(x + 1 + r() * w * .2, 0, w * (.3 + r() * .4), 3.2, pick(r() < .6 ? WARM : COOL)); // lit shopfront
    if (o.crown && r() < o.crown) { // neon crown on a far tower
      const c = pick(NEON);
      if (r() < .5) rect(x + w * .08, h - 2.2 * (1 / rho + 1), w * .84, Math.max(1.2, 1.4 / rho), c);
      else { rect(x, h - 8 / rho, Math.max(1, 1 / rho), 8 / rho, c); rect(x + w - 1 / rho, h - 8 / rho, Math.max(1, 1 / rho), 8 / rho, c); rect(x, h, w, Math.max(1, 1 / rho), c); }
    }
    const roofR = r();
    if (roofR < pT) tank(x + w * (.25 + r() * .5), top, 3.2 + r() * 1.5);
    else if (roofR < pT + pM && h > o.minH + (o.maxH - o.minH) * .45) {
      const mh = 6 + r() * 14 / Math.max(rho, 1) * 3; rect(x + w * .5 - .25, top, Math.max(.5, 1 / rho), mh, dark); beacon(x + w * .5, top + mh);
    } else if (roofR > 1 - pS) torii(x + w * .5, top, 5); // rooftop shrine
    else if (roofR > 1 - pS - pR) { // rooftop letters on a frame
      const fs = (rho > 4 ? 3.6 : 6) + r() * 2.5, t = pick(WORDS_ROOF), c = pick(NEON);
      font(fs); const tw = g.measureText(t).width / rho;
      if (tw < w * 1.1) { rect(x + w / 2 - tw / 2, top, tw, .6, dark); rect(x + w * .3, top, .5, 1.4, dark); rect(x + w * .7, top, .5, 1.4, dark); g.strokeStyle = c; g.lineWidth = Math.max(1.5, X(fs * .07)); g.strokeText(t, X(x + w / 2), Y(top + 1.4 + fs * .55)); } // tube outlines
    }
    if (o.vsign && r() < o.vsign && w > 11) {
      const sw = rho > 4 ? (r() < .25 ? 5 : 3) + r() * 1.6 : 5.5 + r() * 2.5;
      vsign(r() < .5 ? x + 1 : x + w - sw - 1.2, h * (.55 + r() * .35), sw, pick(WORDS_V), pick(NEON));
    }
    if (o.hsign && r() < o.hsign && w > 14) hsign(x + w / 2, 5 + r() * Math.max(1, h * .5 - 8), pick(WORDS_H), pick(NEON), 3 + r() * 1.6, r() < .35);
    if (o.board && r() < o.board && w > 16) { // billboard with gradient panel
      const bw = Math.min(w - 3, 16 + r() * 8), bh = bw * .55, by = Math.min(h - bh - 3, 8 + r() * h * .4), bx = x + (w - bw) / 2, c = pick(NEON);
      if (by > 4) {
        const gr = g.createLinearGradient(X(bx), 0, X(bx + bw), 0); gr.addColorStop(0, dim(c, .3)); gr.addColorStop(1, dim(pick(NEON), .22));
        g.fillStyle = gr; g.fillRect(X(bx), Y(by + bh), X(bw), X(bh));
        g.strokeStyle = c; g.lineWidth = Math.max(1, X(.45)); g.strokeRect(X(bx), Y(by + bh), X(bw), X(bh));
        font(bh * .42); g.fillStyle = c; g.fillText(pick(WORDS_H), X(bx + bw / 2), Y(by + bh / 2));
      }
    }
    tops.push([x + w / 2, top]);
    x += w + (r() < .3 ? r() * o.gap : .3);
  }
  // festival lanterns strung from each pagoda spire down to the neighbouring rooftops
  for (const i of pagIdx) {
    const [sx, sy] = tops[i];
    for (const j of [i - 2, i - 1, i + 1, i + 2]) if (tops[j]) lanterns(sx, sy - 2, tops[j][0], tops[j][1] + .5, 3);
  }
  if (o.viaduct) { // elevated railway (the shader runs the train along it)
    rect(0, o.viaduct, TW, 2.2, dark); rect(0, o.viaduct + 2.2, TW, .3, '#2e3452');
    for (let x = 12; x < TW - 6; x += 30) rect(x, 0, 2.2, o.viaduct, dark);
  }
  if (o.skytree) skytree(o.skytree, 540);
  g.clearRect(0, 0, W, 2); // keep the top rows empty: the texture clamps vertically
  return cv;
}

function skylineLayer(o, uTime) {
  const tex = new THREE.CanvasTexture(paintSkyline(o));
  tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping;
  if (!o.mips) { tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; }
  const TW = 4096 / o.rho, TH = o.px / o.rho;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: tex }, uTile: { value: new THREE.Vector2(TW, TH) }, uTime, uBase: { value: BASE }, uSeed: { value: o.seed },
      uNeon: { value: o.neon }, uFog: { value: o.fog }, uValley: { value: o.valley }, uFogH: { value: o.fogH }, uFar: { value: o.far }, uAir: { value: o.air },
      uHaze: M.haze, uStreet: M.street, uCity: M.city, uDeep: M.roadD, uFlash: MS.flash, uFlashX: MS.flashX, uBolt: { value: lin('#a9bcff') },
      uLamp: { value: lin('#ffb870') }, uCell: { value: new THREE.Vector2(30 / o.rho, 20 / o.rho) }, uTrain: { value: o.viaduct ? o.viaduct + 2.5 : -1 }, uStripe: { value: neon(TN.green1, .7) },
    },
    vertexShader: WORLD_VS,
    fragmentShader: `uniform sampler2D uMap; uniform vec2 uTile, uCell; uniform vec3 uHaze, uStreet, uCity, uDeep, uLamp, uStripe, uBolt;
      uniform float uTime, uBase, uSeed, uNeon, uFog, uValley, uFogH, uTrain, uFar, uAir, uFlash, uFlashX; varying vec2 vW; varying float vSx;
      ${GL_NOISE}
      vec3 hue(vec3 c, float a) { const vec3 k = vec3(.57735); float ca = cos(a); return max(c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1. - ca), 0.); }
      vec3 glow(vec3 c) { return c * min(uNeon / max(dot(c, vec3(.2126, .7152, .0722)), .03), 3.6); } // equal light per hue, capped for deep reds
      void main() {
        float hy = vW.y - uBase, e = 0., lamp = 0., u = uCell.y; // u: a storey-ish length that stays about the same size on screen for every layer
        vec3 haze = uHaze * (1. + .35 * uFar) + uBolt * uFlash * (.01 + .42 * uFar * exp(-abs(vSx - uFlashX) * 4.5)); // a strike lights the air behind the city, so the near blocks go black against it
        if (hy < 0.) { // below the embankment: the river, with the city lying in it
          float dp = -hy, rip = noise(vec2(vW.x / u * .5, dp / u * 2.6 - uTime * .7)) - .5;
          vec4 t = texture2D(uMap, vec2((vW.x + rip * (u * .25 + dp * .1)) / uTile.x, min(dp * 1.25 + rip * u * .3, uTile.y * .98) / uTile.y));
          float m = max(t.r, max(t.g, t.b)), n = smoothstep(.5, .9, m), sh = .35 + .65 * noise(vec2(vW.x / u * .22 + 7., dp / u * 1.7 + uTime * .25));
          vec3 c = mix(haze * .5, uDeep + haze * .1, smoothstep(0., u * 7., dp));
          c += step(.5, t.a) * mix(t.rgb * uCity * .55, glow(t.rgb) * .8, n) * sh * exp(-dp / (u * 9.));
          c += uStreet * (.16 * exp(-dp / (u * .3)) + .07 * exp(-dp / (u * 2.5)) * sh) * uAir;
          gl_FragColor = vec4(c, 1.);
          return;
        }
        vec3 c;
        float ty = hy - uTrain, tx = mod(vW.x - uTime * 34., 2300.), car = mod(tx, 20.5);
        if (uTrain > 0. && ty > 0. && ty < 4. && tx < 164. && car < 20.) { // elevated train, 8 cars
          float win = step(1.7, ty) * step(ty, 3.1) * step(.55, fract(car / 1.7)) * step(1., car) * step(car, 19.);
          c = vec3(.03, .035, .05) + win * vec3(.55, .48, .34) + step(.8, ty) * step(ty, 1.2) * uStripe;
          c += step(163.2, tx) * step(1.1, ty) * step(ty, 1.8) * vec3(4., 3.6, 3.); e = win;
        } else {
          vec4 t = texture2D(uMap, vec2(vW.x / uTile.x, hy / uTile.y));
          if (t.a < .5) discard;
          c = t.rgb;
          float m = max(c.r, max(c.g, c.b));
          if (m > .5 && c.g < .03 && c.b < .03) { // aviation beacon
            c = vec3(1., .05, .03) * (.25 + 5. * step(.8, fract(uTime * .45 + hash(vec2(floor(vW.x / 4.), uSeed)))));
          } else {
            e = smoothstep(.5, .9, m);
            float wall = 1. - smoothstep(.02, .12, m);
            lamp = smoothstep(.10, .34, m) * (1. - e); c *= 1. + .5 * lamp;
            c *= mix(vec3(1.), uCity, 1. - e) * (1. - .72 * uFlash * (1. - uFar) * wall);
            c += uStreet * wall * (.10 * exp(-hy / (u * 2.2)) + .03 * exp(-hy / (u * 9.))) * uAir; // the street's light climbing the walls
            if (e > 0.) {
              float tile = floor(vW.x / uTile.x), cell = floor(vW.x / 11.);
              if (c.b > c.r * .8) c = hue(c, (hash(vec2(tile, uSeed)) - .5) * 1.6);   // per-tile variety for cool neon
              float fl = 1. - .85 * step(.93, hash(vec2(cell, floor(uTime * 8.)))) * step(.8, hash(vec2(cell, uSeed + 3.)));
              c = mix(c, glow(c), e) * fl;
            }
          }
        }
        float mist = noise(vec2(vW.x / uFogH * .55 + uTime * .012, hy / uFogH * 1.6 + uSeed)); // banks of mist drifting between the blocks
        float f = min(uFog + uValley * (1. - smoothstep(0., uFogH * (.6 + .9 * mist), hy)), 1.);
        gl_FragColor = vec4(mix(c, haze, f * (1. - .5 * e - .3 * lamp)), 1.);
      }`,
  }));
  m.userData = { z: o.z, top: BASE + TH };
  return m;
}

// ------------------------------------------------------------------ dragons
const DN = 64, NF = 26, RING = 256, SEG = 160;           // body samples, dorsal fins, trail ring, trail points per body
const STRANDS = [10, 10, 5, 5, 3, 3, 6, 6, 6, 6, 6, 5, 6, 6, 6]; // whiskers ×2, antlers ×2, their tines ×2, mane ×5, beard, tail tufts ×3
const LEGN = 4;                                          // points per leg (hip, knee, ankle, claw)
const WHISKER = [.08, .025], ANTLER = [.17, .05], TINE = [.11, .04], MANE = [.2, .03], BEARD = [.16, .03], TUFT = [.16, .04], LEG = [.34, .14]; // strand tapers
// The head, facing +x with the brow up, in body half-widths; [slot, points] fills, back to front, then rim strokes. Slots: 0 hide,
// 1 the mouth's dark, 2 ivory, 3 the eye, 4 pupil and nostril, 5 the crown's red patch (koi only), 6 frill. Points of the
// jaw group swing about HINGE.
const HINGE = [-1.5, -0.3], JAW = 100;
const HEAD = [
  [6, [-1.7, 0.35, -2.5, 0.78, -3.5, 1.0, -2.85, 0.5, -3.75, 0.3, -2.9, 0.08, -3.5, -0.42, -2.55, -0.3, -1.9, -0.5]],
  [1, [-1.3, -0.12, 0.42, 0.08, 0.3, -0.3, -0.5, -0.42, -1.4, -0.5]],
  [2 + JAW, [0.2, -0.36, 0.32, -0.36, 0.28, -0.1]], [2 + JAW, [-0.28, -0.42, -0.16, -0.42, -0.2, -0.24]],
  [0 + JAW, [-1.5, -0.22, -0.9, -0.36, -0.2, -0.42, 0.26, -0.36, 0.38, -0.46, 0.26, -0.64, -0.3, -0.76, -1.1, -0.8, -1.9, -0.66]],
  [2, [0.44, 0.1, 0.26, 0.06, 0.34, -0.24]], [2, [0.0, 0.02, -0.15, 0.0, -0.07, -0.18]], [2, [-0.42, -0.03, -0.54, -0.05, -0.47, -0.18]],
  [0, [-2.9, 0.62, -2.2, 0.95, -1.55, 1.12, -1.02, 1.02, -0.74, 0.66, -0.3, 0.5, 0.04, 0.6, 0.34, 0.62, 0.54, 0.44, 0.58, 0.22, 0.46, 0.06, 0.0, 0.0, -0.6, -0.08, -1.15, -0.16, -1.45, -0.5, -2.1, -0.72, -2.9, -0.62]],
  [5, [-2.3, 0.88, -1.62, 1.08, -1.06, 1.0, -0.8, 0.72, -1.2, 0.66, -1.7, 0.42, -2.2, 0.5]],
  [3, [-1.16, 0.42, -1.0, 0.56, -0.8, 0.56, -0.62, 0.4, -0.82, 0.32, -1.02, 0.33]], [4, [-0.9, 0.54, -0.82, 0.54, -0.8, 0.36, -0.88, 0.35]],
  [4, [0.24, 0.44, 0.36, 0.48, 0.42, 0.38, 0.3, 0.34]],
];
const HRIM = [ // [half-width, points]
  [0.05, [-2.9, 0.62, -2.2, 0.95, -1.55, 1.12, -1.02, 1.02, -0.74, 0.66, -0.3, 0.5, 0.04, 0.6, 0.34, 0.62, 0.54, 0.44, 0.58, 0.22, 0.46, 0.06, 0.0, 0.0, -0.6, -0.08, -1.15, -0.16, -1.45, -0.5, -2.1, -0.72, -2.9, -0.62]],
  [0.045 + JAW, [-1.5, -0.22, -0.9, -0.36, -0.2, -0.42, 0.26, -0.36, 0.38, -0.46, 0.26, -0.64, -0.3, -0.76, -1.1, -0.8, -1.9, -0.66]],
  [0.075, [-1.5, 0.78, -1.1, 0.74, -0.7, 0.5, -0.5, 0.42]],
  [0.035, [-1.7, 0.35, -2.5, 0.78, -3.5, 1.0, -2.85, 0.5, -3.75, 0.3, -2.9, 0.08, -3.5, -0.42, -2.55, -0.3, -1.9, -0.5]],
];
const HF = [], HT = [], HS = 1.22; // fill points [x, y, slot, jaw], their triangles, and the head's size next to the body
for (const [slot, p] of HEAD) {
  const v = [], b = HF.length; for (let i = 0; i < p.length; i += 2) { v.push(new THREE.Vector2(p[i], p[i + 1])); HF.push([p[i], p[i + 1], slot % JAW, slot >= JAW]); }
  for (const t of THREE.ShapeUtils.triangulateShape(v, [])) HT.push(b + t[0], b + t[1], b + t[2]);
}
const HR = HRIM.map(([w, p]) => { // rim points [x, y, nx, ny], w, jaw
  const n = p.length / 2, q = [];
  for (let i = 0; i < n; i++) { const a = Math.max(i - 1, 0), b = Math.min(i + 1, n - 1), x = p[b * 2] - p[a * 2], y = p[b * 2 + 1] - p[a * 2 + 1], l = Math.hypot(x, y) || 1; q.push([p[i * 2], p[i * 2 + 1], -y / l, x / l]); }
  return { w: w % JAW, jaw: w >= JAW, q };
});
const VPD = DN * 2 + NF * 3 + STRANDS.reduce((a, n) => a + 2 * n, 0) + 4 * LEGN * 2 + HF.length + HR.reduce((a, r) => a + 2 * r.q.length, 0);
const S = Float32Array.from({ length: DN }, (_, k) => (k / (DN - 1)) ** 1.25); // arc fraction per sample (dense at the head)
const PROF = S.map(s => (.55 + .45 * smooth(.07, .25, s)) * (1 - .88 * smooth(.3, 1, s))); // the neck's front end is hidden inside the head (build())
const DRAGONS = [ // far → near (also the draw order inside the mesh)
  { c1: TN.yellow, c2: TN.orange, glow: .95, z: [-2350, -1900], L: 900, y: [.34, .5] },
  { c1: TN.purple, c2: TN.blue, glow: 1.2, z: [-1050, -850], L: 380, y: [.3, .52] },
  { c1: TN.yellow, c2: TN.orange, koi: 1, glow: 1.25, z: [-760, -620], L: 280, y: [.36, .54] }, // LEGACY: a flyer from an earlier playthrough
  { c1: TN.blue1, c2: TN.green1, glow: 1.5, z: [-420, -330], L: 160, y: [.28, .5] },
  { c1: TN.yellow, c2: TN.orange, koi: 1, glow: 1.45, z: [-140, -100], L: 60, y: [.42, .56], near: -48 }, // YOU: the rider's colours
];
const LEGACY = 2, YOU = 4;
// the rider's own dragon: a kohaku koi's colours (white, red patches) under gold rims. Dimmer than the sky dragons:
// it's close, so its rims are thick
export const PLAYER_DRAGON = { c1: TN.yellow, c2: TN.orange, koi: 1, glow: .95 };
const CX = new Float32Array(DN), CY = new Float32Array(DN), PX = new Float32Array(DN), PY = new Float32Array(DN);
const FX = new Float32Array(DN), FY = new Float32Array(DN), NX = new Float32Array(DN), NY = new Float32Array(DN);
const SX = new Float32Array(12), SY = new Float32Array(12);

export function dragonMesh(specs) {
  const n = specs.length, ap = [], idx = [];
  let v = 0;
  const vert = (u, w, part, d) => { ap.push(u, w, part, d); return v++; };
  const strip = (m, part, d, us) => {
    for (let k = 0; k < m; k++) {
      const u = us ? us[k] : k / (m - 1); vert(u, 1, part, d); vert(u, -1, part, d);
      if (k) idx.push(v - 4, v - 3, v - 2, v - 3, v - 1, v - 2);
    }
  };
  for (let d = 0; d < n; d++) {
    strip(DN, 0, d, S);
    for (let f = 0; f < NF; f++) idx.push(vert(0, 0, 1, d), vert(1, 0, 1, d), vert(.5, 1, 1, d));
    for (let l = 0; l < 4; l++) strip(LEGN, 3, d);
    STRANDS.forEach(m => strip(m, 2, d));
    const h0 = v; for (const [, y, slot] of HF) vert(slot, y, 4, d); for (const i of HT) idx.push(h0 + i);
    for (const r of HR) strip(r.q.length, 5, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aP', new THREE.Float32BufferAttribute(ap, 4));
  g.setIndex(idx);
  return new THREE.Mesh(g, new THREE.ShaderMaterial({
    ...PREMUL, side: THREE.DoubleSide,
    uniforms: { uT: { value: 0 }, uAlpha: { value: 1 }, uC1: { value: specs.map(d => neon(d.c1)) }, uC2: { value: specs.map(d => neon(d.c2)) }, uGlow: { value: specs.map(d => d.glow) },
      uKoi: { value: specs.map(d => d.koi ?? 0) } },
    vertexShader: 'attribute vec4 aP; varying vec4 vP; void main() { vP = aP; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform float uT, uAlpha; uniform vec3 uC1[${n}], uC2[${n}]; uniform float uGlow[${n}], uKoi[${n}]; varying vec4 vP;
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f);
        return mix(mix(h21(i), h21(i + vec2(1., 0.)), f.x), mix(h21(i + vec2(0., 1.)), h21(i + vec2(1., 1.)), f.x), f.y); }
      void main() {
        int i = int(vP.w + .5); vec3 c1 = uC1[i], c2 = uC2[i]; float g = uGlow[i], u = vP.x, v = vP.y, av = abs(v), a;
        vec3 add; float koi = step(.5, uKoi[i]), lum = g / 1.45; vec3 hot = mix(c1, c2, smoothstep(.2, 1., u)); // lum: 0.6..1, the near ones dimmer
        vec3 dark = c1 * .055, white = vec3(.80, .81, .86), red = vec3(.60, .07, .05);
        if (vP.z < .5) { // body: a rounded, scaled flank under a thin glowing rim, with pulses of light running to the tail
          float nz = sqrt(max(1. - v * v, 0.)), top = .5 + .5 * v, rim = smoothstep(.78, .97, av), fr = pow(av, 5.);
          vec2 q = vec2(u * 46., v * 2.4 + .5); q.x += .5 * floor(q.y);
          float px = fwidth(q.x), show = 1. - smoothstep(.12, .4, px), r = length(vec2(fract(q.x) - .5, fract(q.y)));
          float edge = smoothstep(.16, 0., abs(r - .55)) * show, plate = smoothstep(.30, .62, r) * show; // each scale: a bright lip, shade under the one before
          float belly = smoothstep(-.34, -.46, v), rib = smoothstep(.25, .0, abs(fract(u * 70.) - .5) - .25) * (1. - smoothstep(.2, .6, fwidth(u * 70.)));
          float pulse = pow(.5 + .5 * sin(u * 42. - uT * 5.), 10.), sheen = pow(max(nz * .55 + top * .75 - .28, 0.), 4.);
          vec3 iri = mix(c2, c1, .5 + .5 * sin(u * 26. + v * 2.6 - uT * .8)); // the colour slides along it as it turns
          vec3 skin = mix(dark + iri * .10 * top * (1. - .5 * plate), iri * (.07 + .05 * rib), belly);
          vec3 kohaku = mix(white, red, smoothstep(.5, .55, vn(vec2(u * 16., v * 1.2 + 3.1 * float(i)))) * (1. - belly)) * (.30 + .62 * smoothstep(-1., .7, v)) * (1. - .34 * plate) + vec3(.10) * sheen;
          a = mix(.88, .97, koi) * (1. - .6 * rim);
          add = mix(skin + iri * (.24 * edge * (1. - belly) + .16 * sheen), kohaku * a + c1 * .10 * edge, koi) + hot * lum * (rim * .95 + fr * .22 + pulse * (.10 + .22 * edge));
        } else if (vP.z < 1.5) { a = mix(.30, .55, koi); add = c2 * lum * (.10 + .75 * v * v) + red * koi * .35 * (1. - v); }  // dorsal fin
        else if (vP.z < 2.5) { a = .25 * (1. - smoothstep(.4, 1., av)); add = mix(c2, c1, u) * lum * (1. - .55 * u) * (1. - smoothstep(.35, 1., av)); } // whiskers, antlers, mane, beard, tuft
        else if (vP.z < 3.5) { float e = smoothstep(.55, 1., av); a = .92 * (1. - e); add = mix(mix(dark * 1.6, white * .62, koi) * (1. - e), c1 * lum * .8, max(e, smoothstep(.72, 1., u))); } // legs, claws alight
        else if (vP.z < 4.5) { // the head
          a = .97; float up = .42 + .58 * smoothstep(-.8, 1., v);
          if (u < .5) add = mix(dark * (.6 + 1.9 * up), white * up, koi);
          else if (u < 1.5) add = vec3(.09, .008, .014);
          else if (u < 2.5) add = vec3(.86, .82, .72);
          else if (u < 3.5) add = mix(vec3(1.5, 1.35, .9), vec3(1.45, .95, .25), koi);
          else if (u < 4.5) add = vec3(.01, .008, .014);
          else if (u < 5.5) { a *= koi; add = red * up * koi; }
          else { a = .75; add = c2 * lum * .20 + red * koi * .16; }
        } else { float e = 1. - smoothstep(.5, 1., av); a = .4 * e; add = c1 * lum * .95 * e; } // the head's rim light
        gl_FragColor = vec4(add + c1 * .012 * a, a) * uAlpha;
      }`,
  }));
}

export class Dragon {
  constructor(spec, index, pos, r) { Object.assign(this, { spec, pos, r, base: index * VPD, on: false, rx: new Float32Array(RING), ry: new Float32Array(RING), w: 0, ax: 0, ay: 0, z: 0, dir: 1, ph: 0, age: 0 }); }

  // o.near 0..1: come in closer (spec.near is the closest depth); o.pace 0..1: linger alongside the camera, lower down
  spawn(env, mid, o = {}) {
    const r = this.r, s = this.spec, near = o.near || 0, pace = o.pace || 0;
    this.on = true;
    const z = s.z[0] + (s.z[1] - s.z[0]) * r();
    this.z = s.near ? z + (s.near - z) * near : z;
    this.L = s.L * (.85 + .3 * r()) * Math.min(1, Math.max(.55, env.asp / 1.6)) * (1 - .3 * near);
    this.step = this.L / SEG; this.T = (11 + 5 * r()) * (1 + 1.6 * pace);
    this.dir = env.speed < 4 && r() < .4 && !pace ? -1 : 1; // right-to-left only while the camera idles; those stay world-anchored
    this.ax = env.fx; this.ay = env.fy;
    const y0 = s.y[0] + (s.y[1] - s.y[0]) * r();
    this.y0 = y0 + (.14 - y0) * .75 * pace; this.w1 = .45 + .35 * r(); this.w2 = 1.1 + .5 * r(); this.p1 = 6.28 * r(); this.p2 = 6.28 * r();
    this.loop = r() < .5 ? this.T * (.35 + .25 * r()) : -99; this.ph = 6.28 * r();
    const H = (env.D - this.z) * env.th, W = H * env.asp, a0 = mid ? this.T * (.28 + .12 * r()) : 0;
    const pre = Math.min(8, .75 * this.L * this.T / (W * 1.08 + this.L * 1.15));
    this.age = a0 - pre; this.path(W, H);
    this.w = RING - 1; this.lx = this.hx; this.ly = this.hy;
    for (let i = 0; i < RING; i++) { this.rx[i] = this.hx - this.dir * (RING - 1 - i) * this.step; this.ry[i] = this.hy; }
    for (; this.age < a0; this.age += 1 / 30) { this.path(W, H); this.advance(); } // pre-warm: lay the trail
    this.age = a0;
  }

  off() { this.on = false; this.pos.fill(0, this.base * 3, (this.base + VPD) * 3); }

  path(W, H) { // head position relative to the anchor: crosses the view with sine weaves and maybe a loop-the-loop
    const a = this.age, span = W * 1.08 + this.L * 1.15;
    let x = this.dir * (2 * a / this.T - 1) * span;
    let y = H * (this.y0 + .11 * Math.sin(this.w1 * a + this.p1) + .05 * Math.sin(this.w2 * a + this.p2));
    const lp = smooth(this.loop - 1.3, this.loop + 1.3, a) * 6.2832;
    if (lp > 0 && lp < 6.2832) { const R = .22 * H; x += this.dir * R * Math.sin(lp); y += R * (1 - Math.cos(lp)); }
    this.hx = x; this.hy = y;
  }

  advance() { // drop a trail point every `step` meters the head travels
    let dx = this.hx - this.lx, dy = this.hy - this.ly, d = Math.sqrt(dx * dx + dy * dy);
    while (d >= this.step) {
      this.lx += dx / d * this.step; this.ly += dy / d * this.step;
      this.w = (this.w + 1) % RING; this.rx[this.w] = this.lx; this.ry[this.w] = this.ly;
      dx = this.hx - this.lx; dy = this.hy - this.ly; d = Math.sqrt(dx * dx + dy * dy);
    }
  }

  // lay the whole trail at once, head at (hx, hy): behind(d, out) writes the point d metres back along the path
  settle(hx, hy, behind) {
    const p = [0, 0];
    this.hx = this.lx = hx; this.hy = this.ly = hy; this.w = RING - 1;
    for (let i = 0; i < RING; i++) { behind((RING - 1 - i) * this.step, p); this.rx[i] = p[0]; this.ry[i] = p[1]; }
  }

  sample(a) { // point at arc length a behind the head → (this.sx, this.sy)
    const dx = this.lx - this.hx, dy = this.ly - this.hy, d0 = Math.sqrt(dx * dx + dy * dy);
    if (a <= d0) { const f = d0 > 0 ? a / d0 : 0; this.sx = this.hx + dx * f; this.sy = this.hy + dy * f; return; }
    const k = Math.min((a - d0) / this.step, RING - 2), i = Math.floor(k), f = k - i;
    const p = (this.w - i + RING) % RING, q = (p - 1 + RING) % RING;
    this.sx = this.rx[p] + (this.rx[q] - this.rx[p]) * f; this.sy = this.ry[p] + (this.ry[q] - this.ry[p]) * f;
  }

  put(v, x, y) { const o = (this.base + v) * 3; this.pos[o] = this.ax + x; this.pos[o + 1] = this.ay + y; this.pos[o + 2] = this.z; }

  headward(m) { // SX/SY from the head's own frame (half-widths, facing +x, brow up) to the sky
    const { ox, oy, ux, uy, nx, ny } = this;
    for (let k = 0; k < m; k++) { const x = SX[k], y = SY[k]; SX[k] = ox + ux * x + nx * y; SY[k] = oy + uy * x + ny * y; }
  }

  strand(v, m, taper) { // tapered ribbon through SX/SY; taper: half-width at the root and the tip, in body half-widths
    const w0 = taper[0] * this.W0, w1 = taper[1] * this.W0, minW = this.minW;
    for (let k = 0; k < m; k++) {
      const a = Math.max(k - 1, 0), b = Math.min(k + 1, m - 1);
      let tx = SX[b] - SX[a], ty = SY[b] - SY[a]; const l = Math.sqrt(tx * tx + ty * ty) || 1; tx /= l; ty /= l;
      const w = Math.max(w0 + (w1 - w0) * k / (m - 1), minW);
      this.put(v++, SX[k] - ty * w, SY[k] + tx * w); this.put(v++, SX[k] + ty * w, SY[k] - tx * w);
    }
    return v;
  }

  update(dt, env) {
    if (!this.on) return;
    this.age += dt;
    const H = (env.D - this.z) * env.th, W = H * env.asp;
    if (this.age > this.T || (this.dir < 0 && Math.abs(this.ax + this.hx - env.cx) > W * 1.1 + this.L * 1.3)) return this.off();
    if (this.dir > 0) { this.ax = env.fx; this.ay = env.fy; } // rides along with the camera
    this.path(W, H); this.advance();
    this.build(this.age, .6 * 2 * H / env.bufH);
  }

  // Body, fins, legs, whiskers, antlers, mane, beard, tail and head along the trail. wave scales the swimming undulation;
  // thick is the body half-width per metre of length.
  build(t, minW, wave = 1, thick = .028) {
    this.W0 = thick * this.L; this.minW = minW;
    const L = this.L, W0 = this.W0, dir = this.dir, nk = 1.9 * HS * thick; // nk: where the neck comes out of the head
    for (let k = 0; k < DN; k++) { this.sample(S[k] * L); CX[k] = this.sx; CY[k] = this.sy; }
    for (let k = 0; k < DN; k++) { // travelling-wave undulation across the trail
      const a = Math.max(k - 1, 0), b = Math.min(k + 1, DN - 1), s = S[k];
      const fx = CX[a] - CX[b], fy = CY[a] - CY[b], l = Math.sqrt(fx * fx + fy * fy) || 1;
      const amp = wave * L * Math.min(1, s * 3.5) * (.055 * Math.sin(7.2 * s - 2.1 * t + this.ph) + .015 * Math.sin(15 * s - 3.4 * t));
      PX[k] = CX[k] - fy / l * amp; PY[k] = CY[k] + fx / l * amp;
    }
    let v = 0;
    for (let k = 0; k < DN; k++) { // body ribbon; v = +1 is the dorsal side
      const a = Math.max(k - 1, 0), b = Math.min(k + 1, DN - 1);
      let fx = PX[a] - PX[b], fy = PY[a] - PY[b]; const l = Math.sqrt(fx * fx + fy * fy) || 1; fx /= l; fy /= l;
      FX[k] = fx; FY[k] = fy; NX[k] = -dir * fy; NY[k] = dir * fx;
      const hw = Math.max(PROF[k] * W0 * smooth(nk * .7, nk * 1.15, S[k]), k > 6 ? minW : 0);
      this.put(v++, PX[k] + NX[k] * hw, PY[k] + NY[k] * hw); this.put(v++, PX[k] - NX[k] * hw, PY[k] - NY[k] * hw);
    }
    for (let f = 0; f < NF; f++) { // dorsal fins, rippling
      const k = 8 + 2 * f, hw = PROF[k] * W0, h = hw * (1.1 + .5 * Math.sin(5 * t - .6 * f));
      this.put(v++, PX[k] + NX[k] * hw * .85, PY[k] + NY[k] * hw * .85);
      this.put(v++, PX[k + 1] + NX[k + 1] * hw * .85, PY[k + 1] + NY[k + 1] * hw * .85);
      this.put(v++, PX[k] + NX[k] * (hw + h) - FX[k] * h * .9, PY[k] + NY[k] * (hw + h) - FY[k] * h * .9);
    }
    v = this.legs(v, t);
    // the head's frame: along the first stretch of neck, so it leads the body's waves without shaking with them
    let kn = 2; while (kn < 14 && S[kn] < nk) kn++;
    let fx = PX[0] - PX[kn], fy = PY[0] - PY[kn]; const fl = Math.sqrt(fx * fx + fy * fy) || 1; fx /= fl; fy /= fl;
    const w = HS * W0; this.ox = PX[0]; this.oy = PY[0]; this.ux = fx * w; this.uy = fy * w; this.nx = -dir * fy * w; this.ny = dir * fx * w;
    for (let side = 1; side > -2; side -= 2) { // whiskers from the snout, flowing back in waves
      for (let j = 0; j < 10; j++) {
        const back = j * .34, out = .3 + side * .12 + side * back * .16 + .75 * (j / 9) * Math.sin(3.2 * t - .55 * j + side);
        SX[j] = .5 - back; SY[j] = out;
      }
      this.headward(10); v = this.strand(v, 10, WHISKER);
    }
    for (let hn = 0; hn < 2; hn++) { // antlers, swept back
      const k = 1 - .16 * hn; for (let j = 0; j < 5; j++) { SX[j] = -1.62 - .2 * hn - j * .46 * k; SY[j] = 1.0 + (.52 * j - .055 * j * j) * k; }
      this.headward(5); v = this.strand(v, 5, ANTLER);
    }
    for (let hn = 0; hn < 2; hn++) { // and a tine on each
      const k = 1 - .16 * hn; for (let j = 0; j < 3; j++) { SX[j] = -2.45 - .2 * hn - j * .1; SY[j] = 1.0 + (.82 + j * .36) * k; }
      this.headward(3); v = this.strand(v, 3, TINE);
    }
    for (let mn = 0; mn < 5; mn++) { // mane, streaming off the nape
      const y0 = .95 - .32 * mn, x0 = -2.2 - .12 * Math.sin(mn * 1.7);
      for (let j = 0; j < 6; j++) {
        const b = j * (.62 + .1 * Math.sin(mn * 2.6)), o = y0 + j * (.24 - .13 * mn) + Math.sin(4 * t - .8 * j + mn * 1.3) * .11 * j;
        SX[j] = x0 - b; SY[j] = o;
      }
      this.headward(6); v = this.strand(v, 6, MANE);
    }
    const open = .05 + .07 * Math.sin(1.7 * t) - .32 * (this.roar || 0), cj = Math.cos(open), sj = Math.sin(open);
    const X0 = HINGE[0], Y0 = HINGE[1], cx = X0 + (-.35 - X0) * cj - (-.76 - Y0) * sj, cy = Y0 + (-.35 - X0) * sj + (-.76 - Y0) * cj; // c: the chin
    for (let j = 0; j < 5; j++) { SX[j] = cx - j * .42; SY[j] = cy - .14 * j + Math.sin(3.6 * t - .9 * j) * .07 * j; } // beard
    this.headward(5); v = this.strand(v, 5, BEARD);
    const kt = DN - 1;
    for (let tf = -1; tf < 2; tf++) { // flame-like tail tuft
      const ca = Math.cos(.6 * tf), sa = Math.sin(.6 * tf);
      for (let j = 0; j < 6; j++) {
        const b = j * .011 * L, wv = Math.sin(4.5 * t - .7 * j + 1.3 * tf) * .004 * L * j;
        SX[j] = PX[kt] + (-FX[kt] * ca + NX[kt] * sa) * b + NX[kt] * wv; SY[j] = PY[kt] + (-FY[kt] * ca + NY[kt] * sa) * b + NY[kt] * wv;
      }
      v = this.strand(v, 6, TUFT);
    }
    const { ox, oy, ux, uy, nx, ny } = this;
    for (let i = 0; i < HF.length; i++) {
      const p = HF[i], dx = p[0] - X0, dy = p[1] - Y0, x = p[3] ? X0 + dx * cj - dy * sj : p[0], y = p[3] ? Y0 + dx * sj + dy * cj : p[1];
      this.put(v++, ox + ux * x + nx * y, oy + uy * x + ny * y);
    }
    for (let q = 0; q < HR.length; q++) {
      const r = HR[q], pts = r.q, jaw = r.jaw, e = Math.max(r.w, .8 * minW / w);
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], dx = p[0] - X0, dy = p[1] - Y0, x = jaw ? X0 + dx * cj - dy * sj : p[0], y = jaw ? Y0 + dx * sj + dy * cj : p[1];
        const px = ox + ux * x + nx * y, py = oy + uy * x + ny * y, qx = (ux * p[2] + nx * p[3]) * e, qy = (uy * p[2] + ny * p[3]) * e;
        this.put(v++, px + qx, py + qy); this.put(v++, px - qx, py - qy);
      }
    }
  }

  legs(v, t) { // four of them, paddling through the air; the far-side pair trails in phase
    const W0 = this.W0;
    for (let lg = 0; lg < 4; lg++) {
      const k = lg < 2 ? 17 : 37, ph = 2.2 * t + (lg & 1) * 2.4 + (lg < 2 ? 0 : 1.6), hw = PROF[k] * W0;
      const fx = FX[k], fy = FY[k], nx = NX[k], ny = NY[k], a1 = .55 + .45 * Math.sin(ph), a2 = .35 + .45 * Math.sin(ph + 1.2);
      SX[0] = PX[k] - nx * hw * .6; SY[0] = PY[k] - ny * hw * .6;
      SX[1] = SX[0] + (-nx * Math.cos(a1) - fx * Math.sin(a1)) * 1.3 * W0; SY[1] = SY[0] + (-ny * Math.cos(a1) - fy * Math.sin(a1)) * 1.3 * W0;
      SX[2] = SX[1] + (-nx * Math.cos(a2) + fx * Math.sin(a2)) * 1.1 * W0; SY[2] = SY[1] + (-ny * Math.cos(a2) + fy * Math.sin(a2)) * 1.1 * W0;
      SX[3] = SX[2] + (fx * .7 - nx * .15) * W0; SY[3] = SY[2] + (fy * .7 - ny * .15) * W0;
      v = this.strand(v, 4, LEG);
    }
    return v;
  }
}

// ------------------------------------------------------------------ backdrop
export function createBackdrop(scene, camera, hooks = {}) {
  const phone = matchMedia('(pointer: coarse)').matches;
  const uTime = { value: 0 };
  const add = (m, order, z = 0) => { m.renderOrder = order; m.frustumCulled = false; m.matrixAutoUpdate = false; m.position.z = z; m.updateMatrix(); scene.add(m); return m; };

  // sky, stars, moon: full-screen quad at the far plane, drawn after the opaque layers so covered pixels are skipped
  const sky = add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    depthWrite: false,
    uniforms: {
      uTime, uCam: { value: new THREE.Vector2() }, uAsp: { value: 1 }, uHz: { value: .5 }, uMoonP: { value: new THREE.Vector2(.8, .8) }, uMoonR: { value: .06 },
      uTop: M.top, uMid: M.mid, uHor: M.hor, uGlow: M.glow, uMoon: M.moon, uFlash: MS.flash, uFlashX: MS.flashX, uStorm: MS.storm, uBolt: { value: lin('#9fb4ff') },
    },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 1., 1.); }',
    fragmentShader: `uniform vec3 uTop, uMid, uHor, uGlow, uMoon, uBolt; uniform vec2 uCam, uMoonP; uniform float uTime, uAsp, uHz, uMoonR, uFlash, uFlashX, uStorm; varying vec2 vUv;
      ${GL_NOISE}
      void main() {
        float e = vUv.y - uHz; // screen heights above the city horizon
        vec3 c = mix(mix(uHor * .62, uMid, smoothstep(-.04, .30, e)), uTop, smoothstep(.22, .78, e));
        c += uGlow * (.30 * exp(-max(e, 0.) * 13.) + .13 * exp(-max(e, 0.) * 4.)); // the city's light on the low sky
        vec2 sp = vec2(vUv.x * uAsp, vUv.y) + uCam * vec2(1e-5, 5e-6);
        for (int k = 0; k < 2; k++) {
          float sc = k == 0 ? 70. : 190., th = k == 0 ? .955 : .9;
          vec2 g = sp * sc + float(k) * 17.3, id = floor(g), f = fract(g) - .5;
          float r = hash(id);
          if (r > th) {
            float s = (r - th) / (1. - th), tw = .6 + .4 * sin(uTime * (1.2 + 3. * s) + r * 90.);
            vec2 o = (vec2(hash(id + 3.1), hash(id + 7.7)) - .5) * .6;
            vec3 col = mix(vec3(.75, .82, 1.), mix(vec3(.55, .9, 1.), vec3(1., .82, .65), step(.5, fract(r * 31.))), step(.75, s) * .6);
            c += col * smoothstep(k == 0 ? .14 : .1, 0., length(f - o)) * tw * (k == 0 ? .3 + 1.2 * s * s : .26) * smoothstep(.08, .4, e) * (1. - .85 * uStorm);
          }
        }
        vec2 m = (vUv - uMoonP) * vec2(uAsp, 1.) / uMoonR; float md = length(m), disc = smoothstep(1., .96, md);
        float mar = noise(m * 1.7 + 4.) * .6 + noise(m * 4.3 + 1.) * .3 + noise(m * 11. + 7.) * .1;
        float veil = uStorm * (.35 + .5 * noise(vec2(m.x * .7 - uTime * .12, m.y * 2.2))); // storm cloud drifting over it
        vec3 moon = uMoon * (1. - veil); // kept under the bloom threshold: the seas and the hare stay visible
        c = mix(c, moon * (1.24 - .46 * smoothstep(.42, .68, mar)) * (1. - .22 * md * md), disc);
        c += moon * (1. - disc) * (.17 * exp(-(md - 1.) * 2.2) + .055 * exp(-(md - 1.) * .34));
        float dx = (vUv.x - uFlashX) * uAsp;
        c += uBolt * uFlash * (.02 + .70 * exp(-abs(dx) * 3.2) * smoothstep(.75, -.05, e) + .02 * smoothstep(-.1, .5, e)); // sheet light, strongest behind the bolt
        gl_FragColor = vec4(c + (hash(gl_FragCoord.xy) - .5) * .0015, 1.);
      }`,
  })), 10);

  // Mt. Fuji (repeats every 16 km so the endless flight meets it again) over a range of snowy ridges
  const RIDGE = `float ridge(float x) {
      return 150. + 120. * sin(x * .00061 + 1.7) * sin(x * .00023 + .4) + 120. * (1. - abs(sin(x * .0011 + .3))) + 50. * (1. - abs(sin(x * .0037 + 2.1))); }
    float top(float x, out float d) {
      d = x - (uFX + uFP * floor((x - uFX) / uFP + .5));
      float u = abs(d) / uFW;
      float rim = .912 + .010 * sin(d * .045) + .014 * sin(d * .021 + 1.) - .02 * exp(-d * d / 676.); // the crater's broken lip
      return max(ridge(x), u < 1. ? uFH * min(pow(1. - u, 1.7), rim) : 0.); }`;
  const mtnU = { uBase: { value: BASE }, uFP: { value: 16000 }, uFX: { value: -1300 }, uFH: { value: 1300 }, uFW: { value: 3400 } };
  const mtn = add(new THREE.Mesh(new THREE.PlaneGeometry(20000, 1, 900, 1), new THREE.ShaderMaterial({
    uniforms: { ...mtnU, uRock: { value: lin('#1d2038') }, uSnow: { value: lin('#aab4dc') }, uKey: M.key, uGlow: M.glow, uHaze: M.haze, uFlash: MS.flash, uBolt: { value: lin('#8fa4e8') } },
    vertexShader: `uniform float uBase, uFP, uFX, uFH, uFW; varying vec2 vW; varying float vTop, vF, vSlope;
      ${RIDGE}
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.); float d0, d1;
        vTop = top(w.x, vF); vSlope = (top(w.x + 20., d0) - top(w.x - 20., d1)) / 40.;
        w.y = position.y > 0. ? uBase + vTop : uBase - 3000.;
        vW = w.xy; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 uRock, uSnow, uKey, uGlow, uHaze, uBolt; uniform float uBase, uFH, uFW, uFlash; varying vec2 vW; varying float vTop, vF, vSlope;
      ${GL_NOISE}
      void main() {
        float hy = vW.y - uBase, u = abs(vF) / uFW, fuji = u < 1. ? uFH * min(pow(1. - u, 1.7), .94) : 0.;
        float lit = smoothstep(.45, -.6, vSlope), snow;
        if (fuji >= vTop - 1.) {
          float gully = noise(vec2(vF * .0062 + hy * .0011, 2.)) * .6 + noise(vec2(vF * .017 - hy * .002, 5.)) * .4; // ridges fanning down from the summit
          lit = clamp(smoothstep(-.34, .42, vF / uFW) + (gully - .5) * .85, 0., 1.); // moon from the right
          float streak = .7 * noise(vec2(vF * .012, hy * .0012)) + .3 * noise(vec2(vF * .03, hy * .003)); // snow-filled gullies
          snow = smoothstep(-.08, .25, (hy - uFH * (.62 + .04 * sin(vF * .0023))) / (uFH * .27) + (streak - .45) * 1.1);
        } else {
          float line = vTop - 40. - 60. * noise(vec2(vW.x * .004, 3.));
          snow = step(330., vTop) * smoothstep(line - 5., line + 5., hy);
        }
        vec3 c = mix(uRock * (.7 + .6 * lit), uSnow * uKey * (.24 + .72 * lit) * (.8 + .2 * hy / uFH), snow);
        c += uGlow * .10 * snow * (1. - lit); // the city's light on the shaded snow
        gl_FragColor = vec4(mix(c, uHaze * 1.15, .2 + .66 * (1. - smoothstep(40., 760., hy))) + uBolt * uFlash * .05 * (1. - lit), 1.);
      }`,
  })), 6, -6000);

  // cloud belts: a low one wrapping Fuji's flanks, lit from below by the city, and high wisps near the moon
  const clouds = add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    ...PREMUL,
    uniforms: { uTime, uBase: { value: BASE }, uDark: M.cloudD, uGlow: M.cloudG, uMoonC: M.moon, uMoonP: { value: new THREE.Vector2(.6, .6) }, uAsp: { value: 1 },
      uFlash: MS.flash, uFlashX: MS.flashX, uStorm: MS.storm, uBolt: { value: lin('#b8c6ff') } },
    vertexShader: 'varying vec2 vW, vN; void main() { vec4 w = modelMatrix * vec4(position, 1.); vW = w.xy; gl_Position = projectionMatrix * viewMatrix * w; vN = gl_Position.xy / gl_Position.w; }',
    fragmentShader: `uniform float uTime, uBase, uAsp, uFlash, uFlashX, uStorm; uniform vec3 uDark, uGlow, uMoonC, uBolt; uniform vec2 uMoonP; varying vec2 vW, vN;
      ${GL_NOISE}
      void main() {
        float y = vW.y - uBase;
        float band = smoothstep(180., 380., y) * (1. - smoothstep(520., 780., y)) + .75 * smoothstep(1080., 1280., y) * (1. - smoothstep(1420., 1700., y));
        if (band < .01) discard;
        vec2 p = vec2((vW.x + uTime * 7.) / 900., y / 150.);
        float n = 0., a = .5;
        for (int i = 0; i < 5; i++) { n += a * noise(p); p = p * 2.03 + vec2(17.1, 3.7); a *= .5; }
        float d = smoothstep(.36 - .16 * uStorm, .7 - .1 * uStorm, n) * band;
        if (d < .005) discard;
        float moon = exp(-2.2 * length((vN - uMoonP) * vec2(uAsp, 1.)));
        vec3 c = mix(uDark, uGlow, (1. - smoothstep(150., 1000., y)) * (1. - .5 * n)) + uMoonC * moon * .5 * (1. - n) * (1. - .5 * uStorm);
        c += uBolt * uFlash * (.05 + 1.2 * (1. - n) * exp(-abs(vN.x * .5 + .5 - uFlashX) * uAsp * 1.8)); // lit from inside by the strike
        gl_FragColor = vec4(c * d * .75, d * (.6 + .25 * uStorm));
      }`,
  })), 0, -4200);

  const layers = LAYERS.map((o, i) => add(skylineLayer(o, uTime), 2 + i, o.z));

  // dragons
  const dmesh = add(dragonMesh(DRAGONS), 0);
  const dpos = dmesh.geometry.attributes.position, dr = rng(2024);
  const dragons = DRAGONS.map((s, i) => new Dragon(s, i, dpos.array, dr));

  // hanabi: 3 shells in flight at most; each spark drawn with 3 lagged samples → short trails
  const FS = 3, FPN = 110, fr = rng(77), fa = new Float32Array(FS * FPN * 3 * 4);
  for (let s = 0, i = 0; s < FS; s++) for (let p = 0; p < FPN; p++) {
    const ang = fr() * 6.2832, u = fr() * 2 - 1, sp = Math.sqrt(1 - u * u) * (.9 + .1 * fr()), rr = fr();
    for (let k = 0; k < 3; k++, i += 4) fa.set([s + k * .25, ang, sp, rr], i);
  }
  const fw = { O: [], K: [], C1: [], C2: [], next: [2, 6.5, 11] }; // first bursts, seconds after the first update
  for (let s = 0; s < FS; s++) { fw.O.push(new THREE.Vector4(0, 0, -1100, -99)); fw.K.push(new THREE.Vector4(80, 2, 0, 0)); fw.C1.push(new THREE.Color()); fw.C2.push(new THREE.Color()); }
  const FWC = [[TN.magenta2, TN.purple], [TN.cyan, TN.blue], [TN.yellow, TN.orange], [TN.green1, TN.teal], [TN.magenta, TN.magenta2], [TN.blue5, TN.magenta]].map(([a, b]) => [neon(a), neon(b)]);
  const fgeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(fa.length / 4 * 3), 3)).setAttribute('aF', new THREE.BufferAttribute(fa, 4));
  const fwU = { uTime, uO: { value: fw.O }, uK: { value: fw.K }, uC1: { value: fw.C1 }, uC2: { value: fw.C2 }, uPx: { value: 1000 } };
  add(new THREE.Points(fgeo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: fwU,
    vertexShader: `attribute vec4 aF; uniform vec4 uO[3], uK[3]; uniform vec3 uC1[3], uC2[3]; uniform float uTime, uPx; varying vec3 vC;
      void main() {
        int s = int(aF.x); float lag = fract(aF.x) * .24; vec4 o = uO[s], k = uK[s];
        float age = uTime - o.w - lag, R = k.x, b; vec2 p = o.xy;
        if (age < 0.) { // shell climbing out of the city
          float f = clamp(-age / 1.1, 0., 1.), tr = aF.w / .05; p.y -= (f * f + tr * .1) * R * 2.3; p.x += sin(age * 11. + aF.w * 9.) * R * .01;
          b = step(aF.w, .05) * step(-1.1, age) * .45 * (1. - tr) * (1. - lag * 3.);
        } else {
          float willow = k.z, life = mix(2.3, 3.6, willow);
          p += vec2(cos(aF.y), sin(aF.y)) * aF.z * R * (1. - exp(-2.8 * age)) - vec2(0., R * mix(.1, .28, willow) * age * age);
          b = (1. - smoothstep(life * .45, life, age)) * (1. + 3. * exp(-age * 10.)) * (.65 + .35 * sin(aF.w * 91. + age * (18. + aF.w * 25.))) * (1. - lag * 3.);
        }
        vC = mix(uC1[s], uC2[s], smoothstep(.2, 1.4, age)) * b * k.y;
        vec4 mv = viewMatrix * vec4(p, o.z, 1.);
        gl_Position = b > .01 ? projectionMatrix * mv : vec4(2., 2., 2., 1.);
        gl_PointSize = max(1.5, 2.6 * uPx / -mv.z);
      }`,
    fragmentShader: 'varying vec3 vC; void main() { gl_FragColor = vec4(vC * smoothstep(.5, .1, length(gl_PointCoord - .5)), 1.); }',
  })), 0, -1100);

  // weather: drops live at fixed distances from the camera and wrap inside its view (endless, world-stable when
  // panning). Each is a cherry-blossom petal (tumbling, drifting) or a raindrop, in the mix setLook() picks from the
  // rider's progress; every drop is a quad stretched along its motion relative to the camera → streaks at speed
  const SN = phone ? 1100 : 2600, sa = new Float32Array(SN * 4), sr = rng(99);
  for (let i = 0; i < SN; i++) sa.set([sr(), sr(), 7 + 143 * sr() ** 1.3, sr()], i * 4);
  const sg = new THREE.InstancedBufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)).setIndex([0, 1, 2, 0, 2, 3]);
  sg.setAttribute('aF', new THREE.InstancedBufferAttribute(sa, 4)); sg.instanceCount = SN;
  const snowU = { uTime, uCam: { value: new THREE.Vector2() }, uVel: { value: new THREE.Vector2() }, uAsp: { value: 1 }, uK: { value: .73 }, uBufH: { value: 1000 },
    uPetal: { value: .45 }, uRain: { value: 0 }, uPink: M.tree, uDrop: M.key };
  add(new THREE.Mesh(sg, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: snowU,
    vertexShader: `attribute vec4 aF; uniform float uTime, uAsp, uK, uBufH, uPetal, uRain; uniform vec2 uCam, uVel; varying vec2 vQ; varying float vA, vK, vR;
      void main() {
        float d = aF.z, r = aF.w, rain = step(fract(r * 91.7), uRain * .999);
        if (rain < .5 && fract(r * 53.1) >= uPetal) { gl_Position = vec4(0., 0., -2., 1.); return; }
        vec2 box = d * uK * vec2(uAsp, 1.) * 1.2;
        vec2 fall = rain > .5 ? vec2(2.5 + 1.5 * r, -15. - 6. * fract(r * 7.3)) : vec2(1.4 + 1.8 * r, -.8 - 1.1 * fract(r * 7.3));
        vec2 sway = (1. - rain) * vec2(.9 * sin(uTime * (.6 + r) + r * 40.), .35 * sin(uTime * (1.1 + r) + r * 13.));
        vec2 c = mod(aF.xy * box + fall * uTime + sway - uCam, box) - .5 * box;
        float px = .9 * d * uK / uBufH, rad = max(rain > .5 ? .006 : .036 + .03 * r, px);
        vec2 rel = fall - uVel;
        float sl = rain > .5 ? min(length(rel) * .02, d * uK * .25) : min(length(rel) / 60. * smoothstep(4., 14., length(rel)), d * uK * .18);
        float spin = uTime * (1. + 2. * r) + r * 40.;
        vec2 dir = rain > .5 || sl > 1e-4 ? normalize(rel + 1e-5) : vec2(cos(spin), sin(spin));
        float across = rain > .5 ? rad : max(rad * .62 * (.25 + .75 * abs(sin(uTime * (1.3 + r) + r * 9.))) / (1. + sl * 2.5), px * .8); // petals flip edge-on as they tumble, and thin into streaks at speed
        vec2 p = c - dir * sl * .5 + dir * position.x * (rad + sl * .5) + vec2(-dir.y, dir.x) * position.y * across;
        vQ = position.xy; vK = sl * .5 / rad; vR = rain;
        vA = smoothstep(7., 14., d) * (rain > .5 ? .3 * (1. - .5 * d / 150.) : .85 * pow(rad / (rad + sl * .5), 1.3));
        gl_Position = projectionMatrix * vec4(p, -d, 1.);
      }`,
    fragmentShader: `uniform vec3 uPink, uDrop; varying vec2 vQ; varying float vA, vK, vR;
      void main() {
        vec2 q = vec2(max(abs(vQ.x) * (1. + vK) - vK, 0.), vQ.y);
        if (vR > .5) { gl_FragColor = vec4(uDrop, vA * smoothstep(1., .2, length(q))); return; }
        float notch = smoothstep(.45, .25, length(vQ - vec2(1., 0.))) * step(vK, .5); // the petal's notched tip
        gl_FragColor = vec4(uPink * (.8 + .2 * vQ.y), vA * smoothstep(1., .55, length(q)) * (1. - notch));
      }`,
  })), 0);

  // lightning: a jagged bolt (main channel + two forks) from the cloud base into the city, flickering out while
  // the sky and clouds flash. Storms schedule strikes; strike() can also place one (the reveal).
  const BP = 34, bolt = { t: -99, k: 0, x: 0, z: -1000 }, bpos = new Float32Array(BP * 2 * 3), bside = new Float32Array(BP * 2), bidx = [], br = rng(7);
  for (const [a, b] of [[0, 20], [20, 27], [27, 34]]) for (let i = a; i < b - 1; i++) bidx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  for (let i = 0; i < BP * 2; i++) bside[i] = i % 2 ? 1 : -1;
  const bgeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(bpos, 3).setUsage(THREE.DynamicDrawUsage))
    .setAttribute('side', new THREE.BufferAttribute(bside, 1)).setIndex(bidx);
  const boltU = { uA: { value: 0 }, uCol: { value: neon('#c8d4ff', 4) } };
  const boltMesh = add(new THREE.Mesh(bgeo, new THREE.ShaderMaterial({
    ...PREMUL, side: THREE.DoubleSide, uniforms: boltU,
    vertexShader: 'attribute float side; varying float vS; void main() { vS = side; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform float uA; uniform vec3 uCol; varying float vS; void main() { float d = abs(vS); gl_FragColor = vec4(uCol * uA * (smoothstep(.35, .1, d) + .35 * (1. - d) * (1. - d)), 0.); }',
  })), 1);
  boltMesh.visible = false;
  const BX = new Float32Array(20), BY = new Float32Array(20);
  const jag = (a, b, x0, y0, x1, y1, z, w, j) => { // points a..b-1 of a jagged strip from (x0,y0) to (x1,y1); keeps them in BX/BY
    const n = b - a; let ox = 0;
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1), mid = i > 0 && i < n - 1;
      ox = mid ? ox * .5 + (br() - .5) * j : 0;
      BX[i] = x0 + (x1 - x0) * u + ox; BY[i] = y0 + (y1 - y0) * u + (mid ? (br() - .5) * j * .3 : 0);
    }
    for (let i = 0; i < n; i++) {
      const i0 = Math.max(i - 1, 0), i1 = Math.min(i + 1, n - 1);
      let tx = BX[i1] - BX[i0], ty = BY[i1] - BY[i0]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      const ww = w * (1 - .6 * i / n), o = (a + i) * 6;
      bpos[o] = BX[i] - ty * ww; bpos[o + 1] = BY[i] + tx * ww; bpos[o + 2] = z; bpos[o + 3] = BX[i] + ty * ww; bpos[o + 4] = BY[i] - tx * ww; bpos[o + 5] = z;
    }
  };
  function strike(x, y0, y1, z, k = 1) { // k > 1.5: right on top of you (no thunder delay)
    const w = Math.max(.6, (camera.position.z - z) * .0028), L = y0 - y1;
    jag(0, 20, x, y0, x + (br() - .5) * L * .25, y1, z, w, L * .09);
    const f1 = [BX[6], BY[6]], f2 = [BX[11], BY[11]];
    for (const [a, b, [fx, fy]] of [[20, 27, f1], [27, 34, f2]]) {
      const len = L * (.22 + .15 * br()), sd = br() < .5 ? -1 : 1;
      jag(a, b, fx, fy, fx + sd * len * .6, fy - len, z, w * .6, len * .15);
    }
    bgeo.attributes.position.needsUpdate = true;
    bolt.t = env.time; bolt.k = k; bolt.x = x; bolt.z = z;
    hooks.bolt?.(k > 1.5 ? .05 : .5 + br() * 1.2, k);
  }

  // per-frame state lives in object fields (doubles in closure variables get re-boxed on every write)
  const env = { cx: 0, cy: 0, fx: 0, fy: 0, vx: 0, vy: 0, D: 1, th: 1, asp: 1, bufH: 1000, winH: 0, speed: 0, next: 0, time: 0, boltT: 3 };
  const look = { p: 0, won: false, away: false, legacy: 0, petals: .45, rain: 0, storm: 0 }; // rider progress, from setLook()
  let first = true;

  return {
    strike,
    // p: how far the rider has turned (items.js progress), won: already a dragon, legacy: dragons from past
    // playthroughs, petals / rain / storm: the weather
    setLook(l) {
      Object.assign(look, l);
      // after the leap the storm is still there (it's his), but it parts: thin gilded rain, and the blossom back on the wind
      snowU.uPetal.value = look.won ? .5 : look.petals; snowU.uRain.value = look.rain * (look.won ? .3 : 1);
      setMood(look, l.slow);
      if (look.won) dragons[YOU].off();
    },
    away(on) { // the rider's colours are out front, in the gameplay plane: the one in the sky is that same dragon
      look.away = on;
      if (on && dragons[YOU].on) dragons[YOU].off();
    },
    escort() { // the reveal: the watcher is gone (it's you now) and the others come to fly alongside
      dragons[YOU].off();
      dragons.forEach((d, i) => { if (i !== YOU && (i !== LEGACY || look.legacy) && !d.on) d.spawn(env, true, { pace: 1 }); });
    },
    update(dt) {
      dt = Math.min(Math.max(dt || 0, 0), .1);
      const t = (env.time += dt); easeMood(dt);
      const c = camera.position, th = Math.tan(camera.fov * Math.PI / 360), asp = camera.aspect, D = c.z;
      const cut = first || Math.abs(c.x - env.cx) + Math.abs(c.y - env.cy) > 400;
      if (cut) { env.fx = c.x; env.fy = c.y; env.vx = env.vy = 0; }
      else if (dt > 0) { // smoothed camera velocity (snow streaks, spawn choices) and a shake-free anchor for dragons
        const k = 1 - Math.exp(-4 * dt), kf = 1 - Math.exp(-3 * dt);
        env.vx += (Math.min(Math.max((c.x - env.cx) / dt, -150), 150) - env.vx) * k;
        env.vy += (Math.min(Math.max((c.y - env.cy) / dt, -150), 150) - env.vy) * k;
        env.fx += (c.x - env.fx) * kf; env.fy += (c.y - env.fy) * kf;
      }
      env.cx = c.x; env.cy = c.y; env.D = D; env.th = th; env.asp = asp; env.speed = Math.sqrt(env.vx * env.vx + env.vy * env.vy);
      if (innerHeight !== env.winH) { env.winH = innerHeight; env.bufH = innerHeight * Math.min(devicePixelRatio || 1, 2); } // ~drawing-buffer px
      uTime.value = t;

      const su = sky.material.uniforms;
      su.uCam.value.set(c.x, c.y); su.uAsp.value = asp;
      su.uHz.value = .5 + .5 * (BASE + 60 - c.y) / ((D + 4000) * th);
      su.uMoonR.value = .082 * Math.min(1, .45 + asp * .4);
      su.uMoonP.value.set(asp < 1 ? .76 : .81, asp < 1 ? .775 : .81); // portrait: under the speed and height read-outs
      clouds.material.uniforms.uMoonP.value.set(su.uMoonP.value.x * 2 - 1, su.uMoonP.value.y * 2 - 1);
      clouds.material.uniforms.uAsp.value = asp;

      for (let i = 0; i < layers.length; i++) { // planes follow the camera; texture coordinates come from world x
        const l = layers[i], hz = (D - l.userData.z) * th;
        l.scale.set(2.4 * hz * asp, l.userData.top - BASE + 4000, 1);
        l.position.set(c.x, (l.userData.top + BASE - 4000) / 2, l.userData.z); l.updateMatrix();
      }
      mtn.position.x = Math.round(c.x / (20000 / 900)) * (20000 / 900); mtn.updateMatrix();
      clouds.scale.set(2.4 * (D + 4200) * th * asp, 1700, 1); clouds.position.set(c.x, BASE + 1000, -4200); clouds.updateMatrix();

      snowU.uCam.value.set(c.x, c.y); snowU.uVel.value.set(env.vx, env.vy); snowU.uAsp.value = asp; snowU.uK.value = 2 * th; snowU.uBufH.value = env.bufH;

      fwU.uPx.value = env.bufH / (2 * th);
      for (let s = 0; s < FS; s++) if (cut) fw.O[s].w = -99; else if (t >= fw.next[s]) {
        const z = -1000 - fr() * 300, H = (D - z) * th, pal = FWC[Math.floor(fr() * FWC.length)];
        fw.O[s].set(env.fx + (fr() - .5) * 1.5 * H * asp, env.fy + H * (.2 + fr() * .38), z, t + 1.1);
        fw.K[s].set(H * (.13 + fr() * .08), 1.8 + fr() * 1.2, fr() < .25 ? 1 : 0, 0);
        fw.C1[s].copy(pal[0]); fw.C2[s].copy(pal[1]);
        fw.next[s] = t + 6 + fr() * 10;
      }

      if (first) { dragons[3].spawn(env, true); env.next = t + 4; for (let s = 0; s < FS; s++) fw.next[s] += t; }
      else if (t >= env.next) {
        // the kohaku one (the rider's colours) turns up more, comes closer and lingers, the further the rider has turned
        if (!look.won && !look.away && !dragons[YOU].on && dr() < .15 + .6 * look.p) dragons[YOU].spawn(env, false, { near: look.p, pace: smooth(.6, .95, look.p) });
        else for (let i = 0, j = Math.floor(dr() * dragons.length); i < dragons.length; i++) {
          const k = (i + j) % dragons.length, d = dragons[k];
          if (d.on || k === YOU || (k === LEGACY && !look.legacy)) continue;
          d.spawn(env, false); break;
        }
        env.next = t + 7 + dr() * 6;
      }
      for (let i = 0; i < dragons.length; i++) dragons[i].update(dt, env);
      dmesh.material.uniforms.uT.value = t;
      dpos.needsUpdate = true;

      if (look.storm > 0 && t >= env.boltT) { // lightning, every few seconds in a full storm
        const z = -1400 - br() * 1200, H = (D - z) * th;
        strike(env.fx + (br() - .5) * 1.6 * H * asp, BASE + 700 + br() * 400, BASE + 10, z, .6 + .5 * br());
        env.boltT = t + (4 + 12 * (1 - look.storm)) * (.4 + br());
      } else if (look.storm <= 0) env.boltT = Math.max(env.boltT, t + 3);
      const ba = t - bolt.t, fl = ba < 0 || ba > 1 ? 0 : Math.exp(-ba * 5) * (Math.floor(ba * 14) % 3 === 1 ? .3 : 1); // two-stroke flicker
      boltMesh.visible = fl > .01; boltU.uA.value = fl * Math.min(1.4, bolt.k);
      MS.flash.value = fl * Math.min(1, bolt.k) * .9;
      MS.flashX.value = .5 + .5 * (bolt.x - c.x) / ((D - bolt.z) * th * asp);
      first = false;
    },
  };
}
