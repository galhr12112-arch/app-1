/**
 * Frame pipeline for commercials (WebGL 2, three.js):
 *   scene (HDR, with depth) → depth of field → accumulate N sub-frames (motion blur,
 *   crossfades) → bloom → filmic tone map, vignette, grain, dips/flashes → canvas.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { TexturePass } from 'three/examples/jsm/postprocessing/TexturePass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

import { evaluatePlan, shotStartYaws, type FrameState, type ShotState } from './evaluate';
import type { CommercialStage } from './stage';
import type { CommercialPlan, CommercialStyle } from './types';

const FULLSCREEN_VERTEX = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const DOF_FRAGMENT = `
#include <packing>
uniform sampler2D tColor; uniform sampler2D tDepth;
uniform float cameraNear; uniform float cameraFar; uniform float focus; uniform float aperture; uniform float maxBlur;
uniform vec2 texel;
varying vec2 vUv;
float viewZ(vec2 uv) { return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, cameraNear, cameraFar); }
float coc(float z) { return clamp(aperture * abs(z - focus) / max(z, 1e-4), 0.0, maxBlur); }
void main() {
  float zc = viewZ(vUv);
  float cc = coc(zc);
  vec3 base = texture2D(tColor, vUv).rgb;
  if (cc < 0.5) { gl_FragColor = vec4(base, 1.0); return; }
  vec3 acc = base; float wsum = 1.0;
  const int TAPS = 40;
  for (int i = 1; i < TAPS; i++) {
    float fi = float(i);
    float r = sqrt(fi / float(TAPS)) * cc;
    float a = fi * 2.39996323;
    vec2 uv = vUv + vec2(cos(a), sin(a)) * r * texel;
    float zs = viewZ(uv);
    float cs = coc(zs);
    // Sharp foreground must not bleed into blurred background, and vice versa.
    float w = zs < zc ? smoothstep(r - 1.0, r + 1.0, cs) : 1.0;
    acc += texture2D(tColor, uv).rgb * w; wsum += w;
  }
  gl_FragColor = vec4(acc / wsum, 1.0);
}`;

const ACCUM_FRAGMENT = `uniform sampler2D tColor; uniform float weight; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(tColor, vUv).rgb * weight, weight); }`;

const FINAL_FRAGMENT = `
uniform sampler2D tDiffuse; uniform float exposure; uniform vec3 overlayColor; uniform float overlayAmount;
uniform float vignette; uniform float grain; uniform float time; uniform vec2 resolution; uniform vec3 lift; uniform vec3 gain;
varying vec2 vUv;
vec3 aces(vec3 x) { x *= 0.6; return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 c = texture2D(tDiffuse, vUv).rgb * exposure;
  c = aces(c);
  c = c * gain + lift * (1.0 - c);
  vec2 d = (vUv - 0.5) * vec2(resolution.x / resolution.y, 1.0);
  c *= mix(1.0, smoothstep(1.15, 0.25, length(d)), vignette);
  c = toSRGB(c);
  c += (hash(vUv * resolution + fract(time) * 97.0) - 0.5) * grain;
  c = mix(c, overlayColor, overlayAmount);
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

const LOOK: Record<CommercialStyle, { bloom: [number, number, number]; vignette: number; grain: number; lift: [number, number, number]; gain: [number, number, number] }> = {
  // bloom: strength, radius, threshold
  luxury: { bloom: [0.5, 0.6, 1.5], vignette: 0.55, grain: 0.035, lift: [0.012, 0.008, 0.0], gain: [1.03, 1.0, 0.95] },
  tech: { bloom: [0.6, 0.45, 1.4], vignette: 0.45, grain: 0.03, lift: [0.0, 0.006, 0.014], gain: [0.96, 1.0, 1.05] },
  cosmetic: { bloom: [0.3, 0.8, 1.7], vignette: 0.15, grain: 0.015, lift: [0.02, 0.012, 0.014], gain: [1.02, 0.99, 0.99] },
  fashion: { bloom: [0.18, 0.4, 1.8], vignette: 0.25, grain: 0.04, lift: [0.01, 0.008, 0.004], gain: [1.04, 1.0, 0.96] },
  minimal: { bloom: [0.12, 0.5, 2.0], vignette: 0.08, grain: 0.0, lift: [0.006, 0.006, 0.008], gain: [1.0, 1.0, 1.0] },
};

export interface PipelineOptions {
  width: number;
  height: number;
  /** Sub-frames per frame for motion blur (1 = off). */
  motionSamples: number;
  /** Fraction of the frame interval the shutter is open (0.5 = 180°). */
  shutter: number;
}

export class CommercialPipeline {
  private sceneRT: THREE.WebGLRenderTarget;
  private dofRT: THREE.WebGLRenderTarget;
  private accumRT: THREE.WebGLRenderTarget;
  private quad: THREE.Mesh;
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private dofMat: THREE.ShaderMaterial;
  private accumMat: THREE.ShaderMaterial;
  private composer: EffectComposer;
  private finalPass: ShaderPass;
  private texturePass: TexturePass;
  private bloom: UnrealBloomPass | null;
  private yaws: number[];

  constructor(
    private gl: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    private stage: CommercialStage,
    private plan: CommercialPlan,
    private opts: PipelineOptions,
  ) {
    const { width, height } = opts;
    const float = gl.capabilities.isWebGL2 && (gl.extensions.has('EXT_color_buffer_float') || gl.extensions.has('EXT_color_buffer_half_float'));
    const type = float ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.sceneRT = new THREE.WebGLRenderTarget(width, height, { type, samples: gl.capabilities.isWebGL2 ? 4 : 0, depthTexture: new THREE.DepthTexture(width, height) });
    this.dofRT = new THREE.WebGLRenderTarget(width, height, { type });
    this.accumRT = new THREE.WebGLRenderTarget(width, height, { type });
    this.dofMat = new THREE.ShaderMaterial({
      uniforms: { tColor: { value: null }, tDepth: { value: null }, cameraNear: { value: 0.1 }, cameraFar: { value: 100 }, focus: { value: 1 }, aperture: { value: 0 }, maxBlur: { value: 12 }, texel: { value: new THREE.Vector2(1 / width, 1 / height) } },
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: DOF_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.accumMat = new THREE.ShaderMaterial({
      uniforms: { tColor: { value: null }, weight: { value: 1 } },
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: ACCUM_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      transparent: true,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.dofMat);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);

    const look = LOOK[plan.style];
    this.composer = new EffectComposer(gl, new THREE.WebGLRenderTarget(width, height, { type }));
    this.composer.setPixelRatio(1);
    this.composer.setSize(width, height);
    this.texturePass = new TexturePass(this.accumRT.texture);
    this.composer.addPass(this.texturePass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(width, height), look.bloom[0], look.bloom[1], look.bloom[2]);
    this.bloom.enabled = plan.layers.bloom;
    this.composer.addPass(this.bloom);
    this.finalPass = new ShaderPass(
      new THREE.ShaderMaterial({
        uniforms: {
          tDiffuse: { value: null },
          exposure: { value: stage.exposure },
          overlayColor: { value: new THREE.Color(0, 0, 0) },
          overlayAmount: { value: 0 },
          vignette: { value: look.vignette },
          grain: { value: plan.layers.grain ? look.grain : 0 },
          time: { value: 0 },
          resolution: { value: new THREE.Vector2(width, height) },
          lift: { value: new THREE.Vector3(...look.lift) },
          gain: { value: new THREE.Vector3(...look.gain) },
        },
        vertexShader: FULLSCREEN_VERTEX,
        fragmentShader: FINAL_FRAGMENT,
      }),
    );
    this.composer.addPass(this.finalPass);
    this.yaws = shotStartYaws(plan);
    gl.toneMapping = THREE.NoToneMapping;
    gl.autoClear = true;
    stage.setPixelRatio(height / 1080);
    camera.aspect = width / height;
  }

  /** Swaps in an edited plan of the same style (shots, timing, layers that the pipeline owns). */
  setPlan(plan: CommercialPlan) {
    this.plan = plan;
    this.yaws = shotStartYaws(plan);
    if (this.bloom) this.bloom.enabled = plan.layers.bloom;
    this.finalPass.uniforms.grain.value = plan.layers.grain ? LOOK[plan.style].grain : 0;
  }

  /** The evaluated state at time t (exposed for camera-path checks and the timeline UI). */
  state(t: number): FrameState {
    return evaluatePlan(this.plan, t, this.yaws);
  }

  private renderShot(s: ShotState, t: number, weight: number) {
    const focus = this.stage.poseCamera(this.camera, s);
    this.stage.apply(s, t);
    this.gl.setRenderTarget(this.sceneRT);
    this.gl.setClearColor(0x000000, 1);
    this.gl.clear();
    this.gl.render(this.scene, this.camera);
    let color = this.sceneRT.texture;
    if (s.dof) {
      const h = this.opts.height;
      const u = this.dofMat.uniforms;
      u.tColor.value = this.sceneRT.texture;
      u.tDepth.value = this.sceneRT.depthTexture;
      u.cameraNear.value = this.camera.near;
      u.cameraFar.value = this.camera.far;
      u.focus.value = focus;
      // Shallower focus for close shots, like a real macro lens.
      u.aperture.value = h * 0.028 * Math.min(2.5, Math.max(0.6, (this.stage.scale * 1.2) / focus));
      u.maxBlur.value = h * 0.016;
      this.quad.material = this.dofMat;
      this.gl.setRenderTarget(this.dofRT);
      this.gl.render(this.quadScene, this.quadCam);
      color = this.dofRT.texture;
    }
    this.accumMat.uniforms.tColor.value = color;
    this.accumMat.uniforms.weight.value = weight;
    this.quad.material = this.accumMat;
    this.gl.setRenderTarget(this.accumRT);
    this.gl.autoClear = false;
    this.gl.render(this.quadScene, this.quadCam);
    this.gl.autoClear = true;
  }

  /** Renders the frame at time t (seconds) to the canvas. */
  renderFrame(t: number, fps: number) {
    const n = Math.max(1, Math.round(this.opts.motionSamples));
    this.gl.setRenderTarget(this.accumRT);
    this.gl.setClearColor(0x000000, 0);
    this.gl.clear();
    let overlay = { color: 'black' as 'black' | 'white', amount: 0 };
    for (let k = 0; k < n; k++) {
      const ts = n === 1 ? t : t + ((k + 0.5) / n - 0.5) * (this.opts.shutter / fps);
      const f = this.state(Math.max(0, ts));
      if (f.secondary && f.mix < 1) this.renderShot(f.secondary, ts, (1 - f.mix) / n);
      this.renderShot(f.primary, ts, f.mix / n);
      if (k === Math.floor(n / 2)) overlay = f.overlay;
    }
    this.texturePass.map = this.accumRT.texture;
    const u = this.finalPass.uniforms;
    u.time.value = t;
    (u.overlayColor.value as THREE.Color).set(overlay.color === 'white' ? 0xffffff : 0x000000);
    u.overlayAmount.value = overlay.amount;
    this.gl.setRenderTarget(null);
    this.composer.render();
  }

  dispose() {
    this.sceneRT.depthTexture?.dispose();
    this.sceneRT.dispose();
    this.dofRT.dispose();
    this.accumRT.dispose();
    this.dofMat.dispose();
    this.accumMat.dispose();
    this.quad.geometry.dispose();
    this.bloom?.dispose();
    this.composer.dispose();
  }
}
