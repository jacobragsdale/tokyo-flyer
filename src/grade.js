// The last pass: the wet street, then the film. It replaces three's OutputPass, so the reflections cost no extra pass.
// The street mirrors the finished frame (bloom, rider and all) about the ground line: every pixel below it looks up the
// pixel as far above it, smeared downwards and rippled the way wet asphalt does. A one-row texture of ground heights,
// refilled each frame, says where the line is. Then highlights roll off with their hue intact, a gentle split tone, a vignette.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { M, MS } from './mood.js';

const N = 256;

export class GradePass extends Pass {
  constructor(uTime) {
    super();
    this.line = new Float32Array(N);
    this.tex = new THREE.DataTexture(this.line, N, 1, THREE.RedFormat, THREE.FloatType);
    this.u = { tDiffuse: { value: null }, uLine: { value: this.tex }, uTime, uCam: { value: new THREE.Vector2() }, uView: { value: new THREE.Vector2(1, 1) }, uRot: { value: new THREE.Vector2(1, 0) },
      uHw: { value: 1 }, uWet: MS.wet, uRain: { value: 0 }, uLo: M.lo, uHi: M.hi, uVig: { value: 0.34 }, uExpo: { value: 1 } };
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, toneMapped: false, uniforms: this.u,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform highp sampler2D uLine; uniform vec2 uCam, uView, uRot; uniform vec3 uLo, uHi; uniform float uTime, uHw, uWet, uRain, uVig, uExpo; varying vec2 vUv;
        float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1., 0.)), f.x), mix(h21(i + vec2(0., 1.)), h21(i + 1.), f.x), f.y); }
        float ground(float x) { float u = clamp((x - uCam.x) / uHw * .5 + .5, 0., 1.) * ${N - 1}., i = min(floor(u), ${N - 2}.);
          return mix(texelFetch(uLine, ivec2(int(i), 0), 0).r, texelFetch(uLine, ivec2(int(i) + 1, 0), 0).r, u - i); }
        vec2 toUv(vec2 w) { w -= uCam; return vec2(w.x * uRot.x + w.y * uRot.y, w.y * uRot.x - w.x * uRot.y) / uView + .5; }
        void main() {
          vec3 c = texture2D(tDiffuse, vUv).rgb;
          vec2 s = (vUv - .5) * uView, w = uCam + vec2(s.x * uRot.x - s.y * uRot.y, s.x * uRot.y + s.y * uRot.x);
          float d = ground(w.x) - w.y;
          if (d > 0.) {
            float H = uView.y, t = d / H, z = 1. - t * .9; // t: how far down the frame; the street comes towards you as it drops
            vec2 r = vec2(uCam.x + (w.x - uCam.x) * z, t);
            float ripple = vn(vec2(r.x * 26. / H, t * 90. - uTime * 1.4)) - .5, fine = vn(vec2(r.x * 90. / H, t * 260. + uTime * 2.5)) - .5;
            float pool = smoothstep(.32, .72, vn(vec2(r.x * 7. / H + 3., t * 16.)) * .65 + vn(vec2(r.x * 19. / H, t * 44.)) * .35); // puddles, flattened by perspective
            float dx = H * (ripple * (.006 + .05 * t) + fine * (.002 + .012 * uRain)) * (1.3 - .7 * pool);
            vec3 m = vec3(0.); float n = 0., j = .7 * fract(52.9829 * fract(dot(gl_FragCoord.xy + 5.588 * floor(mod(uTime * 60., 64.)), vec2(.06711, .00584)))) - .35; // j: dither that moves every frame, so five taps read as one long smear
            for (int i = 0; i < 5; i++) { // smear: near lights stay sharp, high ones run down the street
              float k = float(i) + j, up = d * (.72 + .19 * k) + H * .004 * k; vec2 q = toUv(vec2(w.x + dx * (1. + .22 * k), w.y + d + up));
              float a = (1. - .13 * k) * smoothstep(1., .9, q.y) * step(0., q.x) * step(q.x, 1.);
              m += min(texture2D(tDiffuse, q).rgb, 2.5) * a; n += 1. - .13 * k;
            }
            m /= n;
            float k = uWet * (.30 + .55 * pool) * mix(1., .55, step(w.x, -20.)) * exp(-t * 3.4) * smoothstep(0., .004, t);
            c = c * (1. - .35 * k) + m * k;
          }
          c *= uExpo * (1. - uVig * smoothstep(.35, 1.15, length((vUv - vec2(.5, .47)) * vec2(1.25, 1.))));
          float l = dot(c, vec3(.2126, .7152, .0722));
          c *= mix(uLo, uHi, smoothstep(.0, .5, l));
          float hi = max(max(c.r, c.g), max(c.b, 1e-4)), f = hi < .72 ? hi : .72 + .28 * (1. - exp(-(hi - .72) / .5)); // shoulder on the brightest channel: neon keeps its hue
          c = mix(c * f / hi, vec3(f), .6 * smoothstep(1.4, 6., hi));
          c = mix(c * 12.92, 1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, step(.0031308, c));
          gl_FragColor = vec4(c + (h21(gl_FragCoord.xy + fract(uTime) * 61.) - .5) / 255., 1.);
        }`,
    }));
  }
  // cam = { x, y, h, roll }; hw: half the world width in view (roll included); ground: the street as a table { x0, step, h, n }
  aim(cam, aspect, hw, rain, ground) {
    const u = this.u, L = this.line, r = cam.roll || 0;
    u.uCam.value.set(cam.x, cam.y); u.uView.value.set(cam.h * aspect, cam.h); u.uRot.value.set(Math.cos(r), Math.sin(r)); u.uHw.value = hw; u.uRain.value = rain;
    const H = ground.h, k = 1 / ground.step, q0 = (cam.x - hw - ground.x0) * k, dq = 2 * hw / (N - 1) * k, last = ground.n - 2;
    for (let i = 0; i < N; i++) { const q = Math.min(Math.max(q0 + dq * i, 0), last), j = Math.floor(q); L[i] = H[j] + (H[j + 1] - H[j]) * (q - j); }
    this.tex.needsUpdate = true;
  }
  render(renderer, writeBuffer, readBuffer) {
    this.u.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
  dispose() { this.quad.material.dispose(); this.quad.dispose(); this.tex.dispose(); }
}
