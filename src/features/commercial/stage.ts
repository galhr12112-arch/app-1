/**
 * The commercial's 3D set, built per style in plain three.js around the product group:
 * backdrops, floors (reflective where the style calls for it), podiums, practical lights,
 * particles, light streaks and a style-specific studio environment for reflections.
 * `apply()` poses everything for one evaluated frame.
 */
import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

import type { ShotState } from './evaluate';
import type { CommercialPlan, CommercialStyle, ProductBounds } from './types';

const DEG = Math.PI / 180;

// ---------- Geometry helpers ----------

/** Seamless studio cove: floor curving up into a back wall (the classic infinity backdrop). */
function coveGeometry(width: number, floorDepth: number, height: number, radius: number, segments = 24): THREE.BufferGeometry {
  const profile: [number, number][] = [];
  profile.push([floorDepth, 0]);
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * (Math.PI / 2);
    profile.push([-(Math.sin(a) * radius), radius - Math.cos(a) * radius]);
  }
  profile.push([-radius, height]);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const cols = 2;
  for (let p = 0; p < profile.length; p++) {
    for (let c = 0; c < cols; c++) {
      const x = (c / (cols - 1) - 0.5) * width;
      positions.push(x, profile[p][1], profile[p][0] - 0);
      uvs.push(c / (cols - 1), p / (profile.length - 1));
    }
  }
  for (let p = 0; p < profile.length - 1; p++) {
    const a = p * cols;
    const b = (p + 1) * cols;
    indices.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

const GRADIENT_VERTEX = `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const GRADIENT_FRAGMENT = `uniform vec3 top; uniform vec3 bottom; uniform float level; varying vec3 vDir;
void main(){ float t = smoothstep(-0.2, 0.7, vDir.y); gl_FragColor = vec4(mix(bottom, top, t) * level, 1.0); }`;

// ---------- Particles ----------

const PARTICLE_VERTEX = `
uniform float time; uniform float size; uniform vec3 box; uniform float rise; uniform float pixelRatio;
attribute vec4 seed;
varying float vAlpha;
void main() {
  vec3 p = seed.xyz * box;
  p.y = mod(p.y + time * rise * (0.4 + seed.w), box.y);
  p.x += sin(time * 0.35 + seed.w * 12.0) * 0.08 * box.x;
  p.z += cos(time * 0.3 + seed.w * 9.0) * 0.08 * box.z;
  p.xz -= box.xz * 0.5;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = size * (0.5 + seed.w) * pixelRatio / max(0.1, -mv.z);
  float edge = min(p.y / (box.y * 0.15), (box.y - p.y) / (box.y * 0.15));
  vAlpha = clamp(edge, 0.0, 1.0) * (0.55 + 0.45 * sin(time * 2.0 + seed.w * 40.0));
}`;
const PARTICLE_FRAGMENT = `
uniform vec3 color; uniform float opacity; uniform float softness;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  float a = smoothstep(1.0, softness, d) * vAlpha * opacity;
  if (a < 0.003) discard;
  gl_FragColor = vec4(color * a, a);
}`;

function particles(count: number, box: THREE.Vector3, color: string, size: number, rise: number, opacity: number, softness: number, rng: () => number) {
  const g = new THREE.BufferGeometry();
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) seeds.set([rng(), rng(), rng(), rng()], i * 4);
  g.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  const m = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, size: { value: size }, box: { value: box }, rise: { value: rise }, color: { value: new THREE.Color(color) }, opacity: { value: opacity }, softness: { value: softness }, pixelRatio: { value: 1 } },
    vertexShader: PARTICLE_VERTEX,
    fragmentShader: PARTICLE_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  return pts;
}

// ---------- Light streaks (tech) ----------

const STREAK_VERTEX = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const STREAK_FRAGMENT = `
uniform float head; uniform float tail; uniform vec3 color; uniform float intensity;
varying vec2 vUv;
void main() {
  float d = head - vUv.x;
  float trail = d >= 0.0 ? exp(-d / tail) : 0.0;
  float core = 1.0 - abs(vUv.y - 0.5) * 2.0;
  float a = trail * core * intensity;
  if (a < 0.002) discard;
  gl_FragColor = vec4(color * a * 2.2, a);
}`;

interface Streak {
  mesh: THREE.Mesh;
  speed: number;
  phase: number;
}

function streaks(radius: number, height: number, colors: string[], rng: () => number): Streak[] {
  const out: Streak[] = [];
  for (let i = 0; i < 7; i++) {
    const r = radius * (1.05 + rng() * 0.9);
    const turns = 0.6 + rng() * 0.7;
    const y0 = height * (0.05 + rng() * 0.5);
    const y1 = height * (0.3 + rng() * 0.8);
    const a0 = rng() * Math.PI * 2;
    const dir = rng() < 0.5 ? -1 : 1;
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 40; k++) {
      const u = k / 40;
      const a = a0 + dir * u * turns * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * r, y0 + (y1 - y0) * u, Math.sin(a) * r));
    }
    const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 160, radius * 0.006 + 0.002, 6, false);
    const mat = new THREE.ShaderMaterial({
      uniforms: { head: { value: 0 }, tail: { value: 0.12 }, color: { value: new THREE.Color(colors[i % colors.length]) }, intensity: { value: 0 } },
      vertexShader: STREAK_VERTEX,
      fragmentShader: STREAK_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    out.push({ mesh, speed: 0.35 + rng() * 0.4, phase: rng() });
  }
  return out;
}

// ---------- Tech grid floor ----------

const GRID_FRAGMENT = `
uniform vec3 color; uniform float scan; uniform float level; uniform float cell; uniform float reach;
varying vec3 vWorld;
void main() {
  vec2 g = abs(fract(vWorld.xz / cell - 0.5) - 0.5) / fwidth(vWorld.xz / cell);
  float line = 1.0 - min(min(g.x, g.y), 1.0);
  float r = length(vWorld.xz);
  float fade = 1.0 - smoothstep(reach * 0.25, reach, r);
  float ring = scan >= 0.0 ? exp(-pow((r - scan * reach) / (reach * 0.03), 2.0)) : 0.0;
  float a = (line * 0.4 * fade + ring * 1.1 * (1.0 - scan)) * level;
  gl_FragColor = vec4(color * a, a);
}`;
const WORLD_VERTEX = `varying vec3 vWorld; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

// ---------- Light shaft (luxury) ----------

const SHAFT_VERTEX = `varying vec2 vUv; varying float vDepth; varying float vFacing;
void main(){
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDepth = -mv.z;
  vFacing = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
  gl_Position = projectionMatrix * mv;
}`;
const SHAFT_FRAGMENT = `
uniform vec3 color; uniform float intensity; uniform float near; uniform float outside; varying vec2 vUv; varying float vDepth; varying float vFacing;
void main() {
  // Soft volumetric edges, and no haze when the camera is in or right next to the shaft.
  float a = pow(1.0 - vUv.y, 1.6) * 0.1 * intensity * smoothstep(0.1, 0.6, vFacing) * smoothstep(near, near * 2.5, vDepth) * outside;
  gl_FragColor = vec4(color * a, a);
}`;

/** Studio environment for reflections: a dark room with style-specific emissive panels. */
function environmentScene(style: CommercialStyle, accent: string, accent2: string): THREE.Scene {
  const scene = new THREE.Scene();
  const bg = { luxury: '#050403', tech: '#03050A', cosmetic: '#C9B7BA', fashion: '#9A938A', minimal: '#B9BCC2' }[style];
  scene.background = new THREE.Color(bg);
  const panel = (w: number, h: number, color: string, intensity: number, pos: [number, number, number], look: [number, number, number] = [0, 0, 0]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
    m.position.set(...pos);
    m.lookAt(...look);
    scene.add(m);
  };
  switch (style) {
    case 'luxury':
      panel(6, 1.2, '#FFF4E0', 6, [0, 6, 2]);
      panel(1.2, 7, accent, 3, [-6, 2, 1]);
      panel(1, 6, '#FFFFFF', 2, [6, 2, -3]);
      break;
    case 'tech':
      panel(0.5, 8, accent, 5, [-5, 2, 2]);
      panel(0.5, 8, accent2, 5, [5, 2, -1]);
      panel(8, 0.6, '#FFFFFF', 3, [0, 6, 0]);
      break;
    case 'cosmetic':
      panel(8, 4, '#FFFFFF', 3, [0, 6, 3]);
      panel(4, 5, accent2, 2, [-6, 2, 2]);
      panel(4, 5, accent, 1.5, [6, 2, 2]);
      break;
    case 'fashion':
      panel(3, 3, '#FFFFFF', 6, [4, 5, 4]);
      panel(2, 6, accent, 1.2, [-6, 2, 0]);
      break;
    default:
      panel(10, 4, '#FFFFFF', 3, [0, 7, 2]);
      panel(4, 6, '#FFFFFF', 1.6, [-6, 2, 3]);
      panel(4, 6, '#FFFFFF', 1.2, [6, 2, -2]);
  }
  return scene;
}

export interface StageOptions {
  plan: CommercialPlan;
  bounds: ProductBounds;
  quality: { shadowMapSize: number; reflections: boolean };
}

/** Everything the stage poses per frame. */
export class CommercialStage {
  readonly root = new THREE.Group();
  readonly productPivot = new THREE.Group();
  readonly envTarget: THREE.WebGLRenderTarget | null;
  /** Height of the surface the product stands on. */
  readonly standHeight: number;
  private key: THREE.DirectionalLight | THREE.SpotLight;
  private fill: THREE.DirectionalLight;
  private rim: THREE.DirectionalLight;
  private rim2: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private base = { key: 2.5, fill: 0.6, rim: 2.5, rim2: 1.2, hemi: 0.3, env: 1, exposure: 1 };
  private keyAzimuth = 35;
  private keyElevation = 45;
  private backdrop: THREE.ShaderMaterial | null = null;
  private dust: THREE.Points | null = null;
  private bokeh: THREE.Points | null = null;
  private streakSet: Streak[] = [];
  private grid: THREE.ShaderMaterial | null = null;
  private shaft: THREE.ShaderMaterial | null = null;
  private shaftRadius = 0;
  private accents: THREE.Material[] = [];
  private pearls: THREE.Mesh[] = [];
  private productMaterials: { m: THREE.MeshStandardMaterial; env: number }[] = [];
  private disposables: { dispose(): void }[] = [];
  readonly exposure: number;
  readonly scale: number;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    product: THREE.Object3D,
    private opts: StageOptions,
  ) {
    const { plan, bounds } = opts;
    const style = plan.style;
    const pal = plan.palette;
    let seed = plan.seed * 9301 + 49297;
    const rng = () => ((seed = (seed * 9301 + 49297) % 233280), seed / 233280);
    const size = Math.max(bounds.height, bounds.width, bounds.depth);
    this.scale = size;
    const reach = size * 6;

    // Environment (reflections).
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = environmentScene(style, pal.accent, pal.accent2);
    this.envTarget = pmrem.fromScene(envScene, 0.035);
    pmrem.dispose();
    envScene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
    });
    scene.environment = this.envTarget.texture;

    // Backdrop gradient sphere (behind every set piece).
    this.backdrop = new THREE.ShaderMaterial({
      uniforms: { top: { value: new THREE.Color(pal.backdropTop) }, bottom: { value: new THREE.Color(pal.backdropBottom) }, level: { value: 1 } },
      vertexShader: GRADIENT_VERTEX,
      fragmentShader: GRADIENT_FRAGMENT,
      side: THREE.BackSide,
      depthWrite: false,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(reach * 3, 32, 16), this.backdrop);
    sky.renderOrder = -10;
    this.add(sky);

    // Stand (podium) height by style.
    this.standHeight = style === 'luxury' ? size * 0.12 : style === 'cosmetic' ? size * 0.18 : style === 'minimal' ? size * 0.04 : 0;
    const standRadius = Math.max(bounds.width, bounds.depth) * 0.85 + size * 0.08;

    // Floors and sets.
    // Every floor below receives shadows itself (a separate shadow catcher at the same height would z-fight).

    if (style === 'luxury' || style === 'tech') {
      if (opts.quality.reflections && plan.layers.reflections) {
        const mirror = new Reflector(new THREE.PlaneGeometry(reach * 2, reach * 2), {
          textureWidth: 1024,
          textureHeight: 1024,
          color: new THREE.Color(style === 'luxury' ? '#6A6A6A' : '#5A6678'),
          clipBias: 0.003,
        });
        mirror.rotation.x = -Math.PI / 2;
        mirror.position.y = -0.0005;
        this.add(mirror);
      }
      // Dark glossy floor over the mirror: reflections read through it softly.
      const floor = new THREE.Mesh(
        new THREE.CircleGeometry(reach, 64),
        new THREE.MeshPhysicalMaterial({ color: pal.floor, roughness: 0.55, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.35, transparent: true, opacity: opts.quality.reflections && plan.layers.reflections ? 0.78 : 1 }),
      );
      floor.rotation.x = -Math.PI / 2;
      floor.receiveShadow = true;
      this.add(floor);
      if (style === 'tech') {
        this.grid = new THREE.ShaderMaterial({
          uniforms: { color: { value: new THREE.Color(pal.accent) }, scan: { value: -1 }, level: { value: 1 }, cell: { value: size * 0.25 }, reach: { value: reach } },
          vertexShader: WORLD_VERTEX,
          fragmentShader: GRID_FRAGMENT,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          extensions: { derivatives: true } as unknown as THREE.ShaderMaterial['extensions'],
        });
        const grid = new THREE.Mesh(new THREE.PlaneGeometry(reach * 2, reach * 2), this.grid);
        grid.rotation.x = -Math.PI / 2;
        grid.position.y = 0.001;
        this.add(grid);
        this.streakSet = plan.layers.streaks ? streaks(standRadius + size * 0.25, bounds.height * 1.2, [pal.accent, pal.accent2, '#FFFFFF'], rng) : [];
        for (const s of this.streakSet) this.add(s.mesh);
      }
      if (style === 'luxury') {
        // Black podium with a thin gold edge and a soft shaft of light from above.
        const podium = new THREE.Mesh(
          new THREE.CylinderGeometry(standRadius, standRadius * 1.02, this.standHeight, 96),
          new THREE.MeshPhysicalMaterial({ color: '#0B0B0D', roughness: 0.4, metalness: 0.1, clearcoat: 0.7, clearcoatRoughness: 0.25, envMapIntensity: 0.5 }),
        );
        podium.position.y = this.standHeight / 2;
        podium.castShadow = true;
        podium.receiveShadow = true;
        this.add(podium);
        const goldMat = new THREE.MeshStandardMaterial({ color: pal.accent, emissive: new THREE.Color(pal.accent), emissiveIntensity: 0.6, metalness: 1, roughness: 0.25 });
        this.accents.push(goldMat);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(standRadius * 1.005, size * 0.004, 8, 160), goldMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = this.standHeight;
        this.add(ring);
        this.shaft = new THREE.ShaderMaterial({
          uniforms: { color: { value: new THREE.Color(pal.accent2) }, intensity: { value: 1 }, near: { value: size * 0.6 }, outside: { value: 1 } },
          vertexShader: SHAFT_VERTEX,
          fragmentShader: SHAFT_FRAGMENT,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        });
        const shaftHeight = size * 4.5;
        this.shaftRadius = standRadius * 1.35;
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(standRadius * 0.55, standRadius * 1.35, shaftHeight, 64, 1, true), this.shaft);
        shaft.position.y = this.standHeight + shaftHeight / 2;
        this.add(shaft);
      }
    } else {
      // Seamless cove (cosmetic, fashion, minimal).
      const coveMat = new THREE.MeshStandardMaterial({ color: pal.floor, roughness: 0.92, metalness: 0 });
      const cove = new THREE.Mesh(coveGeometry(reach * 3, reach * 1.5, reach * 1.6, size * 2.2), coveMat);
      cove.position.z = -size * 2.2;
      cove.receiveShadow = true;
      this.add(cove);
      if (style === 'cosmetic') {
        const podiumColors = [pal.floor, pal.accent2, pal.accent];
        const sizes: [number, number, number, number][] = [
          [standRadius, this.standHeight, 0, 0],
          [standRadius * 0.7, this.standHeight * 2.4, -standRadius * 1.9, -standRadius * 1.3],
          [standRadius * 0.55, this.standHeight * 0.6, standRadius * 1.7, -standRadius * 0.6],
        ];
        sizes.forEach(([r, h, x, z], i) => {
          const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 96), new THREE.MeshPhysicalMaterial({ color: podiumColors[i], roughness: 0.55, clearcoat: 0.3, sheen: 0.4 }));
          m.position.set(x, h / 2, z);
          m.castShadow = true;
          m.receiveShadow = true;
          this.add(m);
        });
        // Floating pearls: real 3D spheres with soft reflections, drifting around the product.
        for (let i = 0; i < 6; i++) {
          const r = size * (0.035 + rng() * 0.05);
          const pearl = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 16), new THREE.MeshPhysicalMaterial({ color: i % 2 ? pal.accent2 : '#FFFFFF', roughness: 0.15, clearcoat: 1, sheen: 1, sheenColor: new THREE.Color(pal.accent) }));
          pearl.userData = { a: rng() * Math.PI * 2, r: standRadius * (1.4 + rng() * 1.2), y: this.standHeight + bounds.height * (0.2 + rng() * 0.9), s: 0.12 + rng() * 0.2 };
          pearl.castShadow = true;
          this.pearls.push(pearl);
          this.add(pearl);
        }
      } else if (style === 'fashion') {
        // Colour-blocked panels for a graphic, editorial composition.
        const panelMat = (c: string) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 });
        const p1 = new THREE.Mesh(new THREE.BoxGeometry(size * 1.6, size * 3.2, size * 0.05), panelMat(pal.accent));
        p1.position.set(-size * 1.1, size * 1.6, -size * 1.6);
        p1.rotation.y = 0.35;
        p1.castShadow = true;
        p1.receiveShadow = true;
        const p2 = new THREE.Mesh(new THREE.BoxGeometry(size * 1.2, size * 2.4, size * 0.05), panelMat(pal.accent2));
        p2.position.set(size * 1.3, size * 1.2, -size * 1.2);
        p2.rotation.y = -0.5;
        p2.castShadow = true;
        p2.receiveShadow = true;
        this.add(p1);
        this.add(p2);
      } else {
        const plinth = new THREE.Mesh(new THREE.CylinderGeometry(standRadius * 1.1, standRadius * 1.1, this.standHeight, 128), new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.6 }));
        plinth.position.y = this.standHeight / 2;
        plinth.castShadow = true;
        plinth.receiveShadow = true;
        this.add(plinth);
      }
    }

    // Particles.
    if (plan.layers.particles) {
      if (style === 'luxury') this.dust = particles(700, new THREE.Vector3(size * 4, size * 3, size * 4), pal.accent, size * 22, size * 0.05, 0.9, 0.0, rng);
      if (style === 'tech') this.dust = particles(400, new THREE.Vector3(size * 4, size * 3, size * 4), pal.accent, size * 16, size * 0.18, 0.8, 0.2, rng);
      if (style === 'cosmetic') {
        this.dust = particles(250, new THREE.Vector3(size * 4, size * 3, size * 4), '#FFFFFF', size * 18, size * 0.04, 0.55, 0.3, rng);
        this.bokeh = particles(28, new THREE.Vector3(size * 6, size * 3, size * 6), pal.accent2, size * 220, size * 0.03, 0.22, 0.75, rng);
      }
      for (const p of [this.dust, this.bokeh]) if (p) this.add(p);
    }

    // Lights.
    const hard = style === 'fashion';
    if (style === 'luxury') {
      const spot = new THREE.SpotLight('#FFF1DC', 1, size * 12, 0.42, 0.55, 1.2);
      spot.position.set(0, size * 4.5, size * 1.2);
      spot.target.position.set(0, this.standHeight, 0);
      this.add(spot.target);
      this.key = spot;
    } else {
      this.key = new THREE.DirectionalLight('#FFFFFF', 1);
    }
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(opts.quality.shadowMapSize, opts.quality.shadowMapSize);
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.02;
    this.key.shadow.radius = hard ? 2 : 8;
    this.key.shadow.blurSamples = hard ? 8 : 16;
    if (this.key instanceof THREE.DirectionalLight) {
      const c = this.key.shadow.camera;
      c.left = -size * 3;
      c.right = size * 3;
      c.top = size * 3;
      c.bottom = -size * 3;
      c.near = 0.01;
      c.far = size * 20;
      this.add(this.key.target);
    }
    this.fill = new THREE.DirectionalLight('#FFFFFF', 1);
    this.rim = new THREE.DirectionalLight(pal.accent, 1);
    this.rim2 = new THREE.DirectionalLight(style === 'tech' ? pal.accent2 : '#FFFFFF', 1);
    this.hemi = new THREE.HemisphereLight('#FFFFFF', pal.backdropBottom, 1);
    for (const l of [this.key, this.fill, this.rim, this.rim2, this.hemi]) this.add(l);
    const B = {
      luxury: { key: 9, fill: 0.08, rim: 4.5, rim2: 1.4, hemi: 0.05, env: 0.85, exposure: 1.0, keyAz: 0, keyEl: 70 },
      tech: { key: 2.0, fill: 0.25, rim: 3.2, rim2: 2.4, hemi: 0.08, env: 0.9, exposure: 1.0, keyAz: 25, keyEl: 50 },
      cosmetic: { key: 2.0, fill: 1.0, rim: 1.5, rim2: 0.9, hemi: 0.6, env: 1.0, exposure: 1.0, keyAz: 30, keyEl: 55 },
      fashion: { key: 4.2, fill: 0.35, rim: 2.2, rim2: 0.4, hemi: 0.35, env: 0.8, exposure: 1.0, keyAz: 55, keyEl: 38 },
      minimal: { key: 1.7, fill: 0.7, rim: 1.2, rim2: 0.5, hemi: 0.4, env: 0.85, exposure: 0.95, keyAz: 30, keyEl: 60 },
    }[style];
    this.base = { key: B.key, fill: B.fill, rim: B.rim, rim2: B.rim2, hemi: B.hemi, env: B.env, exposure: B.exposure };
    this.exposure = B.exposure;
    this.keyAzimuth = B.keyAz;
    this.keyElevation = B.keyEl;
    scene.environmentIntensity = B.env;

    // Product on its stand.
    this.productPivot.add(product);
    this.productPivot.position.y = this.standHeight;
    this.add(this.productPivot);
    product.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) this.productMaterials.push({ m: m as THREE.MeshStandardMaterial, env: (m as THREE.MeshStandardMaterial).envMapIntensity ?? 1 });
    });
    scene.add(this.root);
  }

  private add(o: THREE.Object3D) {
    this.root.add(o);
    o.traverse((c) => {
      const m = c as THREE.Mesh;
      if (m.geometry) this.disposables.push(m.geometry);
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (mat) (Array.isArray(mat) ? mat : [mat]).forEach((x) => this.disposables.push(x));
    });
  }

  /** World-space point for a product-normalised focus coordinate. */
  focusPoint(focus: [number, number, number], bounds: ProductBounds): THREE.Vector3 {
    return new THREE.Vector3(focus[0] * bounds.width, this.standHeight + focus[1] * bounds.height, focus[2] * bounds.depth);
  }

  /** Distance at which the whole product fits the frame (vertical and horizontal). */
  framingDistance(fovDeg: number, aspect: number): number {
    const b = this.opts.bounds;
    const v = Math.tan((fovDeg * DEG) / 2);
    const h = v * aspect;
    const fitV = (b.height * 0.5 * 1.35) / v + Math.max(b.width, b.depth) * 0.5;
    const fitH = (Math.max(b.width, b.depth) * 0.5 * 1.35) / h + Math.max(b.width, b.depth) * 0.5;
    return Math.max(fitV, fitH);
  }

  /** Poses the camera for a shot state; returns the focus distance (for depth of field). */
  poseCamera(camera: THREE.PerspectiveCamera, s: ShotState): number {
    const c = s.camera;
    const target = this.focusPoint(c.focus, this.opts.bounds);
    camera.fov = c.fov;
    camera.updateProjectionMatrix();
    const dist = c.distance * this.framingDistance(c.fov, camera.aspect);
    const az = c.azimuth * DEG;
    const po = Math.min(150, Math.max(5, c.polar)) * DEG;
    camera.position.set(target.x + dist * Math.sin(po) * Math.sin(az), target.y + dist * Math.cos(po), target.z + dist * Math.sin(po) * Math.cos(az));
    // Keep the lens above the floor.
    camera.position.y = Math.max(camera.position.y, this.scale * 0.03);
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
    if (c.roll) camera.rotateZ(c.roll * DEG);
    camera.near = Math.max(0.005, dist * 0.02);
    camera.far = this.scale * 60;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    if (this.shaft) {
      // Seen from inside, the shaft would only be a flat haze over the frame: fade it out there.
      const d = Math.hypot(camera.position.x, camera.position.z);
      const k = Math.min(1, Math.max(0, (d - this.shaftRadius) / (this.shaftRadius * 0.6)));
      this.shaft.uniforms.outside.value = k * k * (3 - 2 * k);
    }
    return camera.position.distanceTo(target);
  }

  /** Swaps in an edited plan whose set is unchanged (see setKey). */
  setPlan(plan: CommercialPlan) {
    this.opts = { ...this.opts, plan };
  }

  /** Applies every layer except the camera for one evaluated shot state at global time t. */
  apply(s: ShotState, t: number) {
    const b = this.opts.bounds;
    const style = this.opts.plan.style;
    // Product layer.
    const p = s.product;
    this.productPivot.position.y = this.standHeight + p.lift * b.height;
    this.productPivot.rotation.set(p.pitch * DEG, p.yaw * DEG, p.roll * DEG, 'YXZ');
    // Lighting layer.
    const L = s.light;
    const level = s.env.level;
    const size = this.scale;
    const az = (this.keyAzimuth + L.keyAzimuth) * DEG;
    const el = this.keyElevation * DEG;
    const r = size * 6;
    if (this.key instanceof THREE.SpotLight) {
      this.key.intensity = this.base.key * L.key * level * size * size;
      this.key.position.set(Math.sin(az) * size * 1.4, size * 4.5, Math.cos(az) * size * 1.4);
    } else {
      this.key.intensity = this.base.key * L.key * level;
      this.key.position.set(r * Math.cos(el) * Math.sin(az), r * Math.sin(el), r * Math.cos(el) * Math.cos(az));
      this.key.target.position.set(0, this.standHeight + b.height * 0.4, 0);
    }
    const fa = (this.keyAzimuth - 120) * DEG;
    this.fill.position.set(r * Math.sin(fa), r * 0.35, r * Math.cos(fa));
    this.fill.intensity = this.base.fill * L.fill * level;
    const ra = (this.keyAzimuth + 165) * DEG;
    this.rim.position.set(r * Math.sin(ra), r * 0.6, r * Math.cos(ra));
    this.rim.intensity = this.base.rim * L.rim * Math.max(level, 0.5);
    const ra2 = (this.keyAzimuth - 160) * DEG;
    this.rim2.position.set(r * Math.sin(ra2), r * 0.45, r * Math.cos(ra2));
    this.rim2.intensity = this.base.rim2 * L.rim * Math.max(level, 0.5);
    this.hemi.intensity = this.base.hemi * level;
    this.scene.environmentIntensity = this.base.env * Math.max(0.15, level);
    this.scene.environmentRotation.set(0, L.envRotation + t * 0.03, 0);
    for (const a of this.accents) (a as THREE.MeshStandardMaterial).emissiveIntensity = 0.6 * L.accent * level;
    // Material layer: stronger reflections on detail and hero shots.
    for (const pm of this.productMaterials) pm.m.envMapIntensity = pm.env * s.material.reflection;
    // Environment layer.
    if (this.backdrop) this.backdrop.uniforms.level.value = style === 'luxury' || style === 'tech' ? 0.6 + 0.4 * level : 0.7 + 0.3 * level;
    if (this.grid) {
      this.grid.uniforms.scan.value = s.env.scan;
      this.grid.uniforms.level.value = 0.4 + 0.6 * level;
    }
    if (this.shaft) this.shaft.uniforms.intensity.value = L.key * level;
    // Effects layer.
    for (const p2 of [this.dust, this.bokeh]) if (p2) (p2.material as THREE.ShaderMaterial).uniforms.time.value = t;
    for (const st of this.streakSet) {
      const m = st.mesh.material as THREE.ShaderMaterial;
      m.uniforms.head.value = ((t * st.speed + st.phase) % 1.4) - 0.1;
      m.uniforms.intensity.value = s.fx.streaks;
    }
    for (const pearl of this.pearls) {
      const u = pearl.userData as { a: number; r: number; y: number; s: number };
      const a = u.a + t * u.s;
      pearl.position.set(Math.cos(a) * u.r, u.y + Math.sin(t * 0.8 + u.a * 3) * size * 0.04, Math.sin(a) * u.r - size * 0.3);
    }
  }

  setPixelRatio(ratio: number) {
    for (const p of [this.dust, this.bokeh]) if (p) (p.material as THREE.ShaderMaterial).uniforms.pixelRatio.value = ratio;
  }

  dispose() {
    this.scene.remove(this.root);
    this.productPivot.clear();
    for (const pm of this.productMaterials) pm.m.envMapIntensity = pm.env;
    for (const d of this.disposables) d.dispose();
    this.envTarget?.dispose();
    this.scene.environment = null;
  }
}
