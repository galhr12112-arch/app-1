/**
 * Offscreen 3D-to-video renderer (browser / WebView only — uses DOM, WebGL and WebCodecs).
 *
 * Renders the same SceneContent as the interactive viewport into a fixed-size canvas,
 * steps time deterministically frame by frame (independent of display refresh or speed),
 * and encodes each frame to H.264 in an MP4 container with mediabunny.
 */
import { advance, createRoot, extend } from "@react-three/fiber";
import {
  BufferTarget,
  CanvasSource,
  canEncodeVideo,
  Mp4OutputFormat,
  Output,
} from "mediabunny";
import { Component, Suspense, type ReactNode } from "react";
import * as THREE from "three";

import { QUALITY } from "@/components/studio/engine/quality";
import { SceneContent } from "@/components/studio/engine/SceneContent";
import { StudioEngine, type GpuCapabilities } from "@/features/studio/engine";
import type { SceneDocument } from "@/features/studio/types";

import { bitrateFor, videoSize } from "./formats";
import { buildShot, renderDocument } from "./shots";
import type { RenderJob, StillJob } from "./types";

export class RenderAbortedError extends Error {
  constructor() {
    super("Render canceled.");
    this.name = "RenderAbortedError";
  }
}

const ASSET_TIMEOUT_MS = 90_000;

// <Canvas> registers three.js classes for JSX on mount; a bare createRoot does not, and the
// renderer must also work when no interactive viewport was ever shown (WebView, deep links).
extend(THREE as unknown as Parameters<typeof extend>[0]);

/** Turns any error while building the scene into a failed render instead of a hang. */
class RenderErrorBoundary extends Component<
  { onError: (e: Error) => void; children: ReactNode },
  { failed: boolean }
> {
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
const nextTick = () => new Promise<void>((r) => setTimeout(r, 0));

interface SceneHandle {
  canvas: HTMLCanvasElement;
  engine: StudioEngine;
  renderAt(t: number): void;
  dispose(): void;
}

async function mountScene(
  doc: SceneDocument,
  photoUri: string | null,
  modelUri: string | null,
  width: number,
  height: number,
): Promise<SceneHandle> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const root = createRoot(canvas);
  let renderer: THREE.WebGLRenderer | null = null;
  await root.configure({
    gl: (defaults) => {
      renderer = new THREE.WebGLRenderer({
        ...(defaults as THREE.WebGLRendererParameters),
        canvas,
        antialias: true,
        preserveDrawingBuffer: true,
        powerPreference: "high-performance",
      });
      return renderer;
    },
    size: { width, height, top: 0, left: 0 },
    dpr: 1,
    frameloop: "never",
    shadows: "soft",
    camera: {
      position: [0, 1.6, 4.4],
      fov: doc.camera.view.fov,
      near: 0.05,
      far: 60,
    },
  });
  const gl = renderer as THREE.WebGLRenderer | null;
  if (!gl) throw new Error("WebGL is not available for rendering.");
  const caps: GpuCapabilities = {
    webgl2: gl.capabilities.isWebGL2,
    floatRenderTargets:
      gl.capabilities.isWebGL2 &&
      (gl.extensions.has("EXT_color_buffer_float") ||
        gl.extensions.has("EXT_color_buffer_half_float")),
    maxTextureSize: gl.capabilities.maxTextureSize,
  };
  const engine = new StudioEngine(doc);

  let resolveReady: () => void = () => undefined;
  let rejectReady: (e: Error) => void = () => undefined;
  const ready = new Promise<void>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  const store = root.render(
    <RenderErrorBoundary
      onError={(e) =>
        rejectReady(new Error(`The scene could not be rendered: ${e.message}`))
      }
    >
      <Suspense fallback={null}>
        <SceneContent
          engine={engine}
          doc={doc}
          photoUri={photoUri}
          quality={QUALITY.high}
          caps={caps}
          modelUri={modelUri}
          onModelError={(m) =>
            rejectReady(new Error(`The 3D model could not be loaded: ${m}`))
          }
          onProductReady={() => resolveReady()}
        />
      </Suspense>
    </RenderErrorBoundary>,
  );
  const dispose = () => {
    root.unmount(); // also disposes the renderer and releases its WebGL context
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      ready,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error(
                "Scene assets did not load in time (photo or model download).",
              ),
            ),
          ASSET_TIMEOUT_MS,
        );
      }),
    ]);
  } catch (e) {
    dispose();
    throw e;
  } finally {
    clearTimeout(timer);
  }

  const renderAt = (t: number) => {
    engine.player.seek(t);
    engine.markTimeStale();
    advance(t, false, store.getState());
  };
  // Warm up: compile shaders, build shadow maps and the environment map.
  renderAt(0);
  await nextTick();
  renderAt(0);
  return { canvas, engine, renderAt, dispose };
}

/** True when this browser can encode H.264 at the given size via WebCodecs. */
export async function canEncodeH264(
  width: number,
  height: number,
): Promise<boolean> {
  if (typeof VideoEncoder === "undefined") return false;
  try {
    return await canEncodeVideo("avc", {
      width,
      height,
      bitrate: bitrateFor(width, height),
    });
  } catch {
    return false;
  }
}

export async function renderSceneToMp4(
  job: RenderJob,
  opts: { onProgress?: (p: number) => void; signal?: AbortSignal } = {},
): Promise<Uint8Array> {
  const [width, height] = videoSize(job.format, job.resolution);
  if (!(await canEncodeH264(width, height))) {
    throw new Error(
      "This browser cannot encode H.264 video (WebCodecs). Use a current Chrome, Edge or Safari, or the SPIN3D mobile app.",
    );
  }
  const shot = buildShot(job.doc, job.shot, job.durationSec, job.format);
  const scene = await mountScene(
    renderDocument(job.doc, shot),
    job.photoUri,
    job.modelUri,
    width,
    height,
  );
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: "in-memory" }),
    target: new BufferTarget(),
  });
  try {
    const source = new CanvasSource(scene.canvas, {
      codec: "avc",
      bitrate: bitrateFor(width, height),
      keyFrameInterval: 1,
    });
    output.addVideoTrack(source, { frameRate: job.fps });
    await output.start();
    const frames = Math.round(job.durationSec * job.fps);
    for (let i = 0; i < frames; i++) {
      if (opts.signal?.aborted) throw new RenderAbortedError();
      const t = i / job.fps;
      scene.renderAt(t);
      await source.add(t, 1 / job.fps);
      opts.onProgress?.((i + 1) / frames);
      if (i % 8 === 7) await nextTick(); // keep the UI responsive
    }
    await output.finalize();
    const buffer = (output.target as BufferTarget).buffer;
    if (!buffer) throw new Error("The encoder produced no output.");
    return new Uint8Array(buffer);
  } catch (e) {
    if (output.state !== "finalized" && output.state !== "canceled")
      await output.cancel().catch(() => undefined);
    throw e;
  } finally {
    scene.dispose();
  }
}

/** Renders one frame of a shot as a JPEG (used as the start frame for AI video). */
export async function renderStill(job: StillJob): Promise<Blob> {
  const [width, height] = videoSize(job.format, job.resolution);
  const shot = buildShot(
    job.doc,
    job.shot,
    Math.max(job.durationSec, 0.1),
    job.format,
  );
  const scene = await mountScene(
    renderDocument(job.doc, shot),
    job.photoUri,
    job.modelUri,
    width,
    height,
  );
  try {
    scene.renderAt(Math.min(job.time, shot.duration));
    return await new Promise<Blob>((resolve, reject) =>
      scene.canvas.toBlob(
        (b) =>
          b ? resolve(b) : reject(new Error("Could not capture the frame.")),
        "image/jpeg",
        0.92,
      ),
    );
  } finally {
    scene.dispose();
  }
}
