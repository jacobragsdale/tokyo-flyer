// Cherry trees along the in-run and, sparser, down the landing hill: one texture atlas painted once, one instanced draw.
// They carry the weather's story too: in full flower at dusk, thinned petal by petal as the rain comes, bare branches in
// the storm (MS.bloom, mood.js), and in flower again once the gate has been leapt.
import * as THREE from 'three';
import { M, MS } from './mood.js';
import { PREMUL, U } from './rider.js';

const KINDS = 3, S = 512;

// Red channel: light on the blossom. Green: when a petal falls (0 first, 1 last). Blue: 1 = wood. Alpha: coverage.
function paint(seed) {
  let s = seed; const r = () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
  const cv = document.createElement('canvas'); cv.width = S * KINDS; cv.height = S; const g = cv.getContext('2d');
  for (let k = 0; k < KINDS; k++) {
    g.save(); g.beginPath(); g.rect(k * S, 0, S, S); g.clip(); g.translate(k * S + S / 2, S);
    const tips = [], limb = (x, y, a, len, w, n) => { // a crooked trunk that forks its way up and out
      let px = x, py = y; g.strokeStyle = '#1800ff'; g.lineCap = 'round';
      for (let i = 0; i < 4; i++) { a += (r() - 0.5) * 0.42; const nx = px + Math.cos(a) * len / 4, ny = py - Math.sin(a) * len / 4; g.lineWidth = w * (1 - i * 0.12); g.beginPath(); g.moveTo(px, py); g.lineTo(nx, ny); g.stroke(); px = nx; py = ny; if (n < 3) tips.push([px, py]); }
      if (n) for (const d of [-1, 1]) limb(px, py, a + d * (0.35 + 0.4 * r()) + (Math.PI / 2 - a) * 0.12, len * (0.66 + 0.16 * r()), w * 0.6, n - 1);
      else tips.push([px, py]);
    };
    limb(0, 6, Math.PI / 2 + (r() - 0.5) * 0.3, 142, 19, 4);
    const tame = x => Math.sign(x) * (Math.abs(x) < 130 ? Math.abs(x) : 130 + 62 * (1 - Math.exp(-(Math.abs(x) - 130) / 62))); // keep the crown inside its tile, round at the edges
    const puffs = [];
    for (const [x, y] of tips) for (let i = 0; i < 3; i++) puffs.push([tame(x + (r() - 0.5) * 78), Math.max(-S + 52, y + (r() - 0.5) * 58), 12 + 20 * r()]);
    puffs.sort((a, b) => a[2] < b[2] ? 1 : -1);
    for (const [x, y, R] of puffs) { // clouds of blossom, each a cluster of small discs lit from above
      const last = Math.floor(255 * r());
      for (let i = 0; i < 16; i++) {
        const a = r() * 6.283, q = Math.sqrt(r()) * R, cx = x + Math.cos(a) * q, cy = Math.min(-150, y + Math.sin(a) * q * 0.8), up = 0.5 - (cy - y) / (2.2 * R), hi = Math.min(1, 0.25 + 0.5 * up + 0.3 * Math.min(1, -cy / 480) * r() + 0.15 * r());
        if (cy < -S + 12) continue;
        g.fillStyle = `rgb(${Math.floor(255 * hi)},${Math.min(255, Math.floor(last * 0.7 + 76 * r()))},0)`; g.beginPath(); g.ellipse(cx, cy, 3 + 5 * r(), 2.4 + 3.6 * r(), a, 0, 6.3); g.fill();
      }
    }
    g.restore();
  }
  return cv;
}

// spots: [{ x, y, z, h, k }]: foot of the trunk, height in metres, how much lamplight it gets
export function createSakura(spots) {
  const tex = new THREE.CanvasTexture(paint(1234)); tex.minFilter = THREE.LinearMipmapLinearFilter; tex.anisotropy = 4;
  const geo = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0)), A = new Float32Array(spots.length * 4), B = new Float32Array(spots.length * 4);
  [...spots].sort((a, b) => a.z - b.z).forEach((p, i) => { A.set([p.x, p.y, p.z, p.h], i * 4); B.set([i % KINDS, (i * 0.618) % 1, p.k, i % 2 ? 1 : -1], i * 4); });
  geo.setAttribute('sA', new THREE.InstancedBufferAttribute(A, 4)).setAttribute('sB', new THREE.InstancedBufferAttribute(B, 4));
  geo.instanceCount = spots.length;
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    ...PREMUL, uniforms: { uMap: { value: tex }, uTime: U.uTime, uTree: M.tree, uHaze: M.haze, uKey: M.key, uGlow: M.street, uBloom: MS.bloom, uFlash: MS.flash },
    vertexShader: `attribute vec4 sA, sB; uniform float uTime; varying vec2 vUv, vP; varying vec4 vB; varying float vZ;
      void main() {
        vec2 p = position.xy; vP = p; vB = sB; vZ = sA.z;
        float sway = p.y * p.y * (.035 * sin(uTime * .9 + sB.y * 20.) + .012 * sin(uTime * 2.3 + sB.y * 47. + p.x * 4.));
        vUv = vec2((sB.x + .5 + p.x * sB.w * .985) / ${KINDS}., p.y);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(sA.xy + vec2(p.x + sway, p.y) * sA.w, sA.z, 1.);
      }`,
    fragmentShader: `uniform sampler2D uMap; uniform vec3 uTree, uHaze, uKey, uGlow; uniform float uBloom, uFlash; varying vec2 vUv, vP; varying vec4 vB; varying float vZ;
      void main() {
        vec4 t = texture2D(uMap, vUv); float a = t.a; if (a < .02) discard;
        t.rgb /= max(a, .001); // undo the alpha in the filtered texel
        float wood = smoothstep(.35, .65, t.b), kept = smoothstep(t.g - .06, t.g + .06, 1.12 * uBloom);
        a *= mix(kept, 1., wood); if (a < .02) discard;
        float lit = t.r * (.30 + .75 * vP.y), under = (1. - vP.y) * vB.z;
        vec3 c = uTree * mix(uKey, vec3(1.), .6) * (.035 + .78 * lit * lit * lit) + uHaze * uTree * .16 * (1. - lit) + mix(uGlow, uTree, .7) * uTree * under * .34 * (.25 + t.r); // moon above, lamplight below
        c = mix(c, vec3(.012, .010, .018) + uGlow * .05 * under, wood);
        c = mix(c, uHaze * .55, clamp(-vZ / 45., 0., .6)) + uKey * uFlash * .10 * (1. - wood);
        gl_FragColor = vec4(c * a, a);
      }`,
  }));
  mesh.frustumCulled = false;
  return mesh;
}
