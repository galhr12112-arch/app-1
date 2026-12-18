/**
 * Commercial rendering (browser / WebView: DOM, WebGL 2, WebCodecs).
 *
 * The product (photo-textured form or GLB model) is loaded with the studio's own ProductModel
 * in a React Three Fiber root, then moved onto a CommercialStage and rendered by the
 * CommercialPipeline frame by frame, deterministically, and encoded to H.264 MP4.
 * Quality control runs before (geometry, camera path) and after (decoded video) the render.
 */
import { createRoot, extend } from '@react-three/fiber';
import { ALL_FORMATS, BufferSource, BufferTarget, CanvasSink, CanvasSource, canEncodeVideo, Input, Mp4OutputFormat, Output } from 'mediabunny';
import { Component, Suspense, useRef, type ReactNode, type RefObject } from 'react';
import * as THREE from 'three';

import { ProductModel } from '@/components/studio/engine/ProductModel';
import { QUALITY } from '@/components/studio/engine/quality';
import type { SceneDocument } from '@/features/studio/types';
import { videoSize } from '@/features/video/formats';

import { DIP_SECONDS, evaluatePlan, FADE_SECONDS, shotStartYaws } from './evaluate';
import { CommercialPipeline } from './pipeline';
import { checkCameraPath, checkFrames, checkGeometry, checkVideo, frameStat, report, type CameraSample, type FrameStat, type GeometryInfo, type QcCheck, type QcReport } from './qc';
import { CommercialStage } from './stage';
import type { CommercialPlan, CommercialRenderSettings, ProductBounds } from './types';

extend(THREE as unknown as Parameters<typeof extend>[0]);

export class CommercialAbortedError extends Error {
  constructor() {
    super('Render cancelled.');
    this.name = 'CommercialAbortedError';
  }
}

export interface CommercialJob {
  /** The plan, or a function that plans from the measured product bounds. */
  plan: CommercialPlan | ((bounds: ProductBounds) => CommercialPlan);
  doc: SceneDocument;
  photoUri: string | null;
  modelUri: string | null;
  settings: CommercialRenderSettings;
  /** Product width / height in the photo (for the proportion check). */
  photoAspect?: number | null;
  /** How the 3D model was made, when known (from the project's model asset). */
  reconstruction?: GeometryInfo['reconstruction'];
}

/** A job that can cross the WebView bridge (the plan already made). */
export type CommercialWireJob = Omit<CommercialJob, 'plan'> & { plan: CommercialPlan };

export interface CommercialResult {
  bytes: Uint8Array;
  width: number;
  height: number;
  report: QcReport;
}

const ASSET_TIMEOUT_MS = 90_000;
const nextTick = () => new Promise<void>((r) => setTimeout(r, 0));

class ErrorBoundary extends Component<{ onError: (e: Error) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    this.props.onError(error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function ProductHolder({ doc, photoUri, modelUri, holder, onReady, onError }: { doc: SceneDocument; photoUri: string | null; modelUri: string | null; holder: RefObject<THREE.Group | null>; onReady: () => void; onError: (m: string) => void }) {
  const groupRef = useRef<THREE.Group>(null);
  return (
    <group ref={holder}>
      <ProductModel
        form={doc.product.form}
        material={doc.material}
        photoUri={doc.product.usePhoto ? photoUri : null}
        allowTransmission
        detail={QUALITY.high.geometryDetail}
        groupRef={groupRef}
        modelUri={modelUri}
        modelSettings={doc.product.model}
        onModelError={onError}
        onProductReady={onReady}
      />
    </group>
  );
}

/** What to load: the studio's product (photo form or GLB model). */
export type ProductInput = Pick<CommercialJob, 'doc' | 'photoUri' | 'modelUri' | 'photoAspect' | 'reconstruction'>;

export interface LoadedProduct {
  canvas: HTMLCanvasElement;
  gl: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  product: THREE.Group;
  bounds: ProductBounds;
  geometry: GeometryInfo;
  /** Resizes the drawing buffer (preview). */
  setSize(width: number, height: number): void;
  unmount(): void;
}

/** Loads the product into a React Three Fiber root on the canvas and measures it. */
export async function loadProduct(input: ProductInput, width: number, height: number, canvas?: HTMLCanvasElement): Promise<LoadedProduct> {
  const el = canvas ?? document.createElement('canvas');
  el.width = width;
  el.height = height;
  const root = createRoot(el);
  let renderer: THREE.WebGLRenderer | null = null;
  await root.configure({
    gl: (defaults) => {
      renderer = new THREE.WebGLRenderer({ ...(defaults as THREE.WebGLRendererParameters), canvas: el, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
      return renderer;
    },
    size: { width, height, top: 0, left: 0 },
    dpr: 1,
    frameloop: 'never',
    shadows: 'soft',
    camera: { fov: 32, near: 0.01, far: 200, position: [0, 1, 5] },
  });
  const gl = renderer as THREE.WebGLRenderer | null;
  if (!gl) throw new Error('WebGL is not available for rendering.');
  if (!gl.capabilities.isWebGL2) {
    root.unmount();
    throw new Error('Cinematic rendering needs WebGL 2.');
  }
  const holder: { current: THREE.Group | null } = { current: null };
  let resolveReady: () => void = () => undefined;
  let rejectReady: (e: Error) => void = () => undefined;
  const ready = new Promise<void>((res, rej) => ((resolveReady = res), (rejectReady = rej)));
  const store = root.render(
    <ErrorBoundary onError={(e) => rejectReady(new Error(`The product could not be loaded: ${e.message}`))}>
      <Suspense fallback={null}>
        <ProductHolder doc={input.doc} photoUri={input.photoUri} modelUri={input.modelUri} holder={holder} onReady={() => resolveReady()} onError={(m) => rejectReady(new Error(`The 3D model could not be loaded: ${m}`))} />
      </Suspense>
    </ErrorBoundary>,
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([ready, new Promise<never>((_, rej) => (timer = setTimeout(() => rej(new Error('The product did not load in time (photo or model download).')), ASSET_TIMEOUT_MS)))]);
  } catch (e) {
    root.unmount();
    throw e;
  } finally {
    clearTimeout(timer);
  }
  // Let suspended textures settle, then measure the product.
  await nextTick();
  const state = store.getState();
  const product = holder.current!;
  product.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(product);
  if (box.isEmpty()) {
    root.unmount();
    throw new Error('The product has no visible geometry.');
  }
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  product.position.set(-center.x, -box.min.y, -center.z);
  const bounds: ProductBounds = { width: size.x, height: size.y, depth: size.z };

  // Geometry facts for quality control.
  let triangles = 0;
  let textureSize = 0;
  let hasTexture = false;
  let reconstruction: GeometryInfo['reconstruction'] = input.reconstruction ?? null;
  product.traverse((o) => {
    const m = o as THREE.Mesh;
    const extras = o.userData as Record<string, unknown> | undefined;
    if (!reconstruction && extras && typeof extras === 'object' && 'spin3d' in extras) reconstruction = extras.spin3d as GeometryInfo['reconstruction'];
    if (!m.isMesh) return;
    const g = m.geometry;
    triangles += (g.index ? g.index.count : g.attributes.position.count) / 3;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      const map = (mat as THREE.MeshStandardMaterial).map;
      if (map?.image) {
        hasTexture = true;
        const img = map.image as { width?: number; height?: number };
        textureSize = Math.max(textureSize, img.width ?? 0, img.height ?? 0);
      }
    }
  });
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = THREE.VSMShadowMap;
  return {
    canvas: el,
    gl,
    scene: state.scene,
    camera: state.camera as THREE.PerspectiveCamera,
    product,
    bounds,
    geometry: { form: input.doc.product.form, bounds, triangles: Math.round(triangles), hasTexture, textureSize, reconstruction, photoAspect: input.photoAspect ?? null },
    setSize(w, h) {
      el.width = w;
      el.height = h;
      gl.setSize(w, h, false);
    },
    unmount: () => root.unmount(),
  };
}

/** Parts of a plan that need the set (stage) rebuilt when they change. */
const setKey = (p: CommercialPlan) => JSON.stringify([p.style, p.seed, p.palette, p.layers.particles, p.layers.streaks, p.layers.reflections]);

/** The stage and frame pipeline for one plan on a loaded product; rebuilt only when the set changes. */
export class CommercialSet {
  stage!: CommercialStage;
  pipeline!: CommercialPipeline;
  private key = '';

  constructor(
    readonly loaded: LoadedProduct,
    public plan: CommercialPlan,
    private size: { width: number; height: number; motionSamples: number },
  ) {
    this.build();
  }

  private build() {
    const { gl, scene, camera, product, bounds } = this.loaded;
    this.stage = new CommercialStage(gl, scene, product, { plan: this.plan, bounds, quality: { shadowMapSize: 2048, reflections: true } });
    this.pipeline = new CommercialPipeline(gl, scene, camera, this.stage, this.plan, { width: this.size.width, height: this.size.height, motionSamples: this.size.motionSamples, shutter: 0.5 });
    this.key = setKey(this.plan);
  }

  private teardown() {
    this.pipeline.dispose();
    this.stage.dispose();
  }

  setPlan(plan: CommercialPlan) {
    this.plan = plan;
    if (setKey(plan) !== this.key) {
      this.teardown();
      this.build();
    } else {
      this.stage.setPlan(plan);
      this.pipeline.setPlan(plan);
    }
  }

  setSize(width: number, height: number, motionSamples = this.size.motionSamples) {
    this.size = { width, height, motionSamples };
    this.loaded.setSize(width, height);
    this.teardown();
    this.build();
  }

  renderFrame(t: number, fps: number) {
    this.pipeline.renderFrame(t, fps);
  }

  dispose() {
    this.teardown();
  }
}

export interface MountedCommercial {
  canvas: HTMLCanvasElement;
  plan: CommercialPlan;
  set: CommercialSet;
  pipeline: CommercialPipeline;
  stage: CommercialStage;
  camera: THREE.PerspectiveCamera;
  bounds: ProductBounds;
  geometry: GeometryInfo;
  dispose(): void;
}

/** Loads the product and builds the set; resolves once everything is ready to render. */
export async function mountCommercial(job: CommercialJob, width: number, height: number, motionSamples: number, canvas?: HTMLCanvasElement): Promise<MountedCommercial> {
  const loaded = await loadProduct(job, width, height, canvas);
  const plan = typeof job.plan === 'function' ? job.plan(loaded.bounds) : job.plan;
  let set: CommercialSet;
  try {
    set = new CommercialSet(loaded, plan, { width, height, motionSamples: plan.layers.motionBlur ? motionSamples : 1 });
  } catch (e) {
    loaded.unmount();
    throw e;
  }
  return {
    canvas: loaded.canvas,
    plan,
    set,
    pipeline: set.pipeline,
    stage: set.stage,
    camera: loaded.camera,
    bounds: loaded.bounds,
    geometry: loaded.geometry,
    dispose() {
      set.dispose();
      loaded.unmount();
    },
  };
}

/** Samples the camera path for clipping and framing problems (every 0.1 s). */
export function sampleCameraPath(stage: CommercialStage, camera: THREE.PerspectiveCamera, bounds: ProductBounds, plan: CommercialPlan): CameraSample[] {
  const yaws = shotStartYaws(plan);
  const out: CameraSample[] = [];
  const cam = camera.clone();
  const radius = Math.hypot(bounds.width, bounds.depth) / 2;
  for (let t = 0; t <= plan.duration + 1e-6; t += 0.1) {
    const s = evaluatePlan(plan, t, yaws).primary;
    stage.poseCamera(cam, s);
    const base = stage.standHeight + s.product.lift * bounds.height;
    // The product turns, so test against its bounding cylinder around the vertical axis.
    const p = cam.position;
    const inside = Math.hypot(p.x, p.z) < radius * 1.02 && p.y > base && p.y < base + bounds.height;
    let inFrame = 0;
    for (const x of [-bounds.width / 2, bounds.width / 2]) for (const y of [base, base + bounds.height]) for (const z of [-bounds.depth / 2, bounds.depth / 2]) {
      const v = new THREE.Vector3(x, y, z).project(cam);
      if (Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 && v.z < 1) inFrame++;
    }
    const fp = stage.focusPoint(s.camera.focus, bounds).project(cam);
    out.push({ t, shot: s.shotIndex, detail: plan.shots[s.shotIndex].beat === 'detail', inside, inFrame: inFrame / 8, focusInFrame: Math.abs(fp.x) < 1 && Math.abs(fp.y) < 1 });
  }
  return out;
}

/** Checks that can run before rendering: product geometry and camera path. */
export function preflightChecks(geometry: GeometryInfo, stage: CommercialStage, camera: THREE.PerspectiveCamera, plan: CommercialPlan): QcCheck[] {
  return [...checkGeometry(geometry), ...checkCameraPath(sampleCameraPath(stage, camera, geometry.bounds, plan))];
}

/** Times that are dark on purpose (dips to black). */
export function intentionalDarkness(plan: CommercialPlan) {
  return (t: number) =>
    plan.shots.some((s, i) => {
      const nextDip = plan.shots[i + 1]?.transition === 'dip';
      return (s.transition === 'dip' && t >= s.start - 0.05 && t < s.start + DIP_SECONDS + 0.05) || (nextDip && t > s.start + s.duration - DIP_SECONDS - 0.05 && t <= s.start + s.duration + 0.05);
    }) || plan.shots.some((s) => s.beat === 'opening' && t < s.start + Math.min(s.duration, 1.2) && (s.light.cue === 'fadeUp' || s.light.cue === 'rimReveal'));
}

/** Decodes the encoded MP4 and checks it: size, frame count, duration, black/frozen frames, exposure. */
export async function verifyMp4(bytes: Uint8Array, plan: CommercialPlan, expected: { width: number; height: number; fps: number }): Promise<QcCheck[]> {
  const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return [{ id: 'video', label: 'Video track', level: 'fail', detail: 'The file has no video track.' }];
    const stats = await track.computePacketStats();
    const duration = await track.computeDuration();
    const checks = checkVideo(
      { width: track.displayWidth, height: track.displayHeight, frames: stats.packetCount, duration, fps: stats.averagePacketRate },
      { width: expected.width, height: expected.height, frames: Math.round(plan.duration * expected.fps), duration: plan.duration },
    );
    // Decode a frame every 0.1 s at low resolution and analyse it.
    const sink = new CanvasSink(track, { width: 96, height: Math.max(16, Math.round((96 * track.displayHeight) / track.displayWidth)), fit: 'fill' });
    const step = 0.1;
    const times: number[] = [];
    for (let t = 0; t < duration - 1e-3; t += step) times.push(t);
    const frameStats: FrameStat[] = [];
    let prev: Uint8ClampedArray | null = null;
    let i = 0;
    for await (const wrapped of sink.canvasesAtTimestamps(times)) {
      const t = times[i++];
      if (!wrapped) continue;
      const c = wrapped.canvas;
      const ctx = (c as HTMLCanvasElement).getContext('2d') as CanvasRenderingContext2D | null;
      if (!ctx) continue;
      const data = ctx.getImageData(0, 0, c.width, c.height).data;
      frameStats.push(frameStat(data, t, prev));
      prev = new Uint8ClampedArray(data);
    }
    if (frameStats.length < times.length * 0.9) checks.push({ id: 'decode', label: 'Playback', level: 'fail', detail: `Only ${frameStats.length} of ${times.length} sampled frames could be decoded.` });
    else checks.push({ id: 'decode', label: 'Playback', level: 'pass', detail: 'The file decodes and plays from start to end.' });
    checks.push(...checkFrames(frameStats, intentionalDarkness(plan), step));
    return checks;
  } catch (e) {
    return [{ id: 'decode', label: 'Playback', level: 'warn', detail: `The file could not be decoded for checking here (${e instanceof Error ? e.message : String(e)}).` }];
  } finally {
    input.dispose();
  }
}

const bitrate = (w: number, h: number, fps: number) => Math.round(Math.min(20e6, Math.max(4e6, w * h * fps * 0.14)));

/** Renders the commercial to MP4 with quality control before and after. */
export async function renderCommercialToMp4(job: CommercialJob, opts: { onProgress?: (p: number, stage: string) => void; signal?: AbortSignal; allowWarnings?: boolean } = {}): Promise<CommercialResult> {
  const [width, height] = videoSize(job.settings.format, job.settings.resolution);
  const fps = job.settings.fps;
  if (typeof VideoEncoder === 'undefined' || !(await canEncodeVideo('avc', { width, height, bitrate: bitrate(width, height, fps) }).catch(() => false))) {
    throw new Error(`This browser cannot encode ${width}×${height} H.264 video. Use a current Chrome, Edge or Safari, or the SPIN3D app.`);
  }
  opts.onProgress?.(0, 'Loading the product');
  const m = await mountCommercial(job, width, height, job.settings.motionSamples);
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  try {
    opts.onProgress?.(0.01, 'Checking the product and camera path');
    const pre = preflightChecks(m.geometry, m.stage, m.camera, m.plan);
    if (pre.some((c) => c.level === 'fail')) {
      const fail = pre.find((c) => c.level === 'fail')!;
      const err = new Error(fail.detail) as Error & { report?: QcReport };
      err.report = report(pre);
      throw err;
    }
    const source = new CanvasSource(m.canvas, { codec: 'avc', bitrate: bitrate(width, height, fps), keyFrameInterval: 1 });
    output.addVideoTrack(source, { frameRate: fps });
    await output.start();
    const frames = Math.round(m.plan.duration * fps);
    for (let i = 0; i < frames; i++) {
      if (opts.signal?.aborted) throw new CommercialAbortedError();
      const t = i / fps;
      m.pipeline.renderFrame(t, fps);
      await source.add(t, 1 / fps);
      opts.onProgress?.(0.02 + 0.9 * ((i + 1) / frames), `Rendering frame ${i + 1} of ${frames}`);
      if (i % 4 === 3) await nextTick();
    }
    await output.finalize();
    const buffer = (output.target as BufferTarget).buffer;
    if (!buffer) throw new Error('The encoder produced no output.');
    const bytes = new Uint8Array(buffer);
    opts.onProgress?.(0.94, 'Checking the finished video');
    const post = await verifyMp4(bytes, m.plan, { width, height, fps });
    opts.onProgress?.(1, 'Done');
    return { bytes, width, height, report: report([...pre, ...post]) };
  } catch (e) {
    if (output.state !== 'finalized' && output.state !== 'canceled') await output.cancel().catch(() => undefined);
    throw e;
  } finally {
    m.dispose();
  }
}

export { FADE_SECONDS };
