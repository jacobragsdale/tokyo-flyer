// Tokyo Tower: the thing on the horizon that every flight is about. It is in sight from the title screen on, a small warm
// light over the far skyline that grows with every metre flown, and it is one object all the way: far off it stands deep in
// the city, held in frame at the right; as the gap closes it slides forward through the layers to its true place by the finish.
import * as THREE from 'three';
import { TN, C, neon, Art, arc, vecMaterial, PREMUL } from './rider.js';
import { M } from './mood.js';

const Z = -70, NEAR = 260, H = 301; // depth at the finish, m; from how far out it starts to recede; height

export function createTower(X, Y) {
  const hw = y => (y < 120 ? 6.5 + 36 * (1 - y / 120) ** 2.1 : y < 132 ? 11 : y < 220 ? 6.2 - (2.6 * (y - 132)) / 88 : y < 228 ? 4.8 : 2.8 - (1.4 * (y - 228)) / 34);
  const LV = [0, 7, 14, 21, 29, 37, 46, 55, 65, 75, 86, 97, 108, 120, 132, 143, 154, 165, 176, 187, 198, 209, 220, 228, 239, 250, 262];
  const WHITE = C('#ffe9d2', 0.95), ORANGE = C('#ff8a3c', 0.92), DIM = C('#ff7a30', 0.62), z0 = C(0);
  const band = y => ((y >= 46 && y < 55) || (y >= 86 && y < 97) || (y >= 154 && y < 165) || (y >= 198 && y < 209) || y >= 239 ? WHITE : ORANGE);
  const a = new Art(), lat = new Art(); // the frame, and the lattice that only shows close up
  // floodlight on the steel: a warm body, brightest at the foot, so it reads as a solid tower at any size
  for (let i = 0; i < 26; i++) {
    if (LV[i] === 120 || LV[i] === 220) continue;
    const y0 = LV[i], y1 = LV[i + 1], w0 = hw(y0 + 0.01), w1 = hw(y1 - 0.01), k = y => C('#ff7a34', 0.10 + 0.20 * Math.exp(-y / 90) + 0.05 * (y > 200)), c0 = k(y0), c1 = k(y1);
    a.fill([-w0, y0, w0, y0, w1, y1, -w1, y1], C('#2a0f0c'), 0.55).glow([-w0, y0, w0, y0, w1, y1, -w0, y0, w1, y1, -w1, y1], [c0, c0, c1, c0, c1, c1]);
  }
  const halo = (y, R, sq, c, n = 28) => { const p = [], q = []; for (let i = 0; i < n; i++) { const t0 = (i / n) * Math.PI * 2, t1 = ((i + 1) / n) * Math.PI * 2; p.push(0, y, Math.cos(t0) * R, y + Math.sin(t0) * R * sq, Math.cos(t1) * R, y + Math.sin(t1) * R * sq); q.push(c, z0, z0); } a.glow(p, q); };
  halo(110, 300, 0.8, neon(TN.orange, 0.028)); halo(126, 70, 0.7, neon(TN.orange, 0.05)); halo(224, 46, 0.8, neon(TN.orange, 0.05));
  for (const sx of [-1, 1]) { const leg = []; for (let y = 0; y <= 262; y += 3) leg.push(sx * hw(y), y); a.line(leg, ORANGE, 0.42); }
  for (let i = 0; i < LV.length - 1; i++) {
    const y0 = LV[i], y1 = LV[i + 1], w0 = hw(y0 + 0.01), w1 = hw(y1 - 0.01), c = band(y0);
    if (y0 === 120 || y0 === 220) continue; // decks
    lat.line([-w0, y0, w0, y0], c, 0.2);
    lat.line([-w0, y0, w1, y1], c === WHITE ? c : DIM, 0.13).line([w0, y0, -w1, y1], c === WHITE ? c : DIM, 0.13);
    if (y0 < 120) lat.line([-w0 * 0.5, y0, -w1 * 0.5, y1], DIM, 0.1).line([w0 * 0.5, y0, w1 * 0.5, y1], DIM, 0.1);
  }
  a.line(arc(0, 0, 26, 40, 0, Math.PI, 16), ORANGE, 0.32);
  for (const [y0, y1, w, win] of [[120, 132, 11.5, neon(TN.yellow, 1.5)], [220, 228, 5.2, neon(TN.blue6, 1.5)]]) {
    a.shape([-w, y0, w, y0, w, y1, -w, y1], C(TN.bg_dark1), WHITE, 0.22, 0.96);
    for (let y = y0 + 3; y < y1 - 1; y += 4) a.line([-w + 1, y, w - 1, y], win, 0.26);
    a.dot(-w, y1, 2.2, neon(TN.red, 1.6), 1, 1).dot(w, y1, 2.2, neon(TN.red, 1.6), 1, 1);
  }
  for (let y = 262; y < 300; y += 6) a.line([0, y, 0, Math.min(300, y + 6)], (y / 6) % 2 ? WHITE : ORANGE, 0.3);
  a.dot(0, H, 5, neon(TN.red, 3), 1, 1);

  const group = new THREE.Group(), frame = new THREE.Mesh(a.geometry(), vecMaterial()), lattice = new THREE.Mesh(lat.geometry(), vecMaterial());
  // two slow searchlights crossing above the top deck
  const slBuf = new THREE.BufferAttribute(new Float32Array(8 * 3), 3).setUsage(THREE.DynamicDrawUsage), slU = { uCol: M.street, uK: { value: 0.2 } };
  const lights = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', slBuf)
    .setAttribute('uv', new THREE.Float32BufferAttribute([0, -1, 0, 1, 1, -1, 1, 1, 0, -1, 0, 1, 1, -1, 1, 1], 2)).setIndex([0, 2, 1, 1, 2, 3, 4, 6, 5, 5, 6, 7]),
  new THREE.ShaderMaterial({
    ...PREMUL, uniforms: slU,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform vec3 uCol; uniform float uK; varying vec2 vUv;
      void main() { float u = vUv.x; gl_FragColor = vec4(uCol * uK * pow(1. - u, 1.6) * (1. - vUv.y * vUv.y) * smoothstep(0., .02, u), 0.); }`,
  }));
  group.add(lights, frame, lattice); lights.renderOrder = 8; frame.renderOrder = 9; lattice.renderOrder = 9;
  for (const m of [lights, frame, lattice]) m.frustumCulled = false;

  return {
    group,
    // cam = camera.position, th = tan(half the vertical field of view)
    update(t, cam, th, aspect) {
      const R = X - cam.x, D = cam.z, back = Math.max(0, R - NEAR) * 0.82, z = Z - back, half = (D - z) * th * aspect; // half: half the view's width at that depth
      const real = R / ((D - Z) * th * aspect), cap = aspect < 1 ? 0.62 : 0.56;
      const at = real > 0 && back >= 0 ? cap * (1 - Math.exp(-real / cap)) : real, f = Math.min(1, back / 2400); // eased towards the right of the frame, never past it
      const k = 1 + 0.75 * f; // a little larger than life while it's far
      group.visible = R > -1.3 * (half + 60);
      if (!group.visible) return;
      group.position.set(cam.x + at * half, Y + (-80 - Y) * f, z); group.scale.setScalar(k);
      const lod = Math.min(1, Math.max(0, (H * k * 0.9) / ((D - z) * 2 * th) * 4 - 0.9)); // lattice fades in once the tower is a quarter of the frame
      lattice.visible = lod > 0.01; lattice.material.uniforms.uAlpha.value = lod; frame.material.uniforms.uAlpha.value = 1 - 0.25 * f;
      slU.uK.value = 0.2 + 0.1 * f;
      const P = slBuf.array;
      for (let b = 0; b < 2; b++) {
        const an = Math.PI / 2 + (b ? -0.5 : 0.5) + 0.34 * Math.sin(t * 0.19 + b * 2.4), L = 700, ca = Math.cos(an), sa = Math.sin(an), o = b * 12, w = L * 0.035;
        P[o] = -sa * 1.5; P[o + 1] = 232 + ca * 1.5; P[o + 3] = sa * 1.5; P[o + 4] = 232 - ca * 1.5;
        P[o + 6] = ca * L - sa * w; P[o + 7] = 232 + sa * L + ca * w; P[o + 9] = ca * L + sa * w; P[o + 10] = 232 + sa * L - ca * w;
      }
      slBuf.needsUpdate = true;
    },
  };
}
