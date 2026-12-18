/**
 * The free-AI page. Bundled by scripts/build-free-ai.mjs into public/ai/index.html (web, loaded
 * in a hidden same-origin iframe) and freeAiHtml.generated.ts (iOS/Android hidden WebView).
 *
 * - relief: on-device background removal + depth estimation (transformers.js / ONNX Runtime
 *   WebAssembly), turned into a closed textured GLB. Models download once from huggingface.co.
 * - space3d / spaceVideo: public Hugging Face Spaces over the Gradio API, called from the device.
 */
import { Client, handle_file } from '@gradio/client';
import { env, pipeline, RawImage } from '@huggingface/transformers';

import { writeGlb } from '../glb';
import { FREE_CHUNK_BYTES, type FreeAiErrorCode, type FromFreeAi, type ToFreeAi } from '../protocol';
import { reprojectPhoto } from './reproject';
import { buildBackTexture, buildReliefMesh, refineMask, ReliefError, smoothOutlineBand, type ReliefShape } from '../relief';
import { classifySpaceError, IMAGE, space3DCall, spaceVideoCall, type SpaceCall } from '../spaces';

declare const __ORT_WASM_CDN__: string;
declare global {
  interface Window {
    ReactNativeWebView?: { postMessage(data: string): void };
    __spin3dAi?: { receive(msg: ToFreeAi): void };
  }
}

const native = typeof window.ReactNativeWebView !== 'undefined';
// Web serves the ONNX Runtime files next to this page; the app WebView fetches the same pinned
// version from the public jsDelivr CDN (it has no local web server).
const wasmBase = native ? __ORT_WASM_CDN__ : new URL('./', location.href).href;
// Mutate ONNX Runtime's own settings object (env.backends.onnx is a copy that shares it).
const ortWasm = (env.backends.onnx as { wasm: { wasmPaths?: unknown; numThreads?: number; proxy?: boolean } }).wasm;
ortWasm.wasmPaths = { mjs: `${wasmBase}ort-wasm-simd-threaded.mjs`, wasm: `${wasmBase}ort-wasm-simd-threaded.wasm` };
ortWasm.numThreads = 1;
ortWasm.proxy = false;
env.allowLocalModels = false;
env.useBrowserCache = typeof caches !== 'undefined';

function post(msg: FromFreeAi, transfer?: Transferable[]) {
  if (native) window.ReactNativeWebView!.postMessage(JSON.stringify(msg));
  else window.parent.postMessage({ __spin3dAi: true, ...msg }, location.origin, transfer);
}

class Failure extends Error {
  constructor(
    public code: FreeAiErrorCode,
    message: string,
  ) {
    super(message);
  }
}

const aborted = new Set<string>();
const checkAbort = (id: string) => {
  if (aborted.has(id)) throw new Failure('aborted', 'Cancelled.');
};

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function sendResult(id: string, bytes: Uint8Array, mime: string, meta?: Record<string, unknown>) {
  if (!native) {
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    post({ type: 'result', id, bytes: buf, mime, meta }, [buf]);
    return;
  }
  let seq = 0;
  for (let o = 0; o < bytes.length; o += FREE_CHUNK_BYTES) post({ type: 'chunk', id, seq: seq++, data: toBase64(bytes.subarray(o, o + FREE_CHUNK_BYTES)) });
  post({ type: 'done', id, chunks: seq, bytes: bytes.length, mime, meta });
}

async function loadImageBlob(uri: string): Promise<Blob> {
  const res = await fetch(uri);
  if (!res.ok) throw new Failure('input', 'Could not read the photo.');
  return res.blob();
}

async function drawScaled(blob: Blob, maxSide: number): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(blob);
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * s));
  c.height = Math.max(1, Math.round(bmp.height * s));
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c;
}

const canvasBlob = (c: HTMLCanvasElement, type: string, q?: number) =>
  new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Failure('failed', 'Could not encode the texture.'))), type, q));

// ---------- On-device relief ----------

const MODELS = {
  cutout: { id: 'onnx-community/ormbg-ONNX', dtype: 'uint8' as const },
  depth: { id: 'onnx-community/depth-anything-v2-small', dtype: 'q8' as const },
};

type Pipe = (input: unknown) => Promise<unknown>;
const pipes: Partial<Record<keyof typeof MODELS, Promise<Pipe>>> = {};

function loadPipe(key: keyof typeof MODELS, onProgress: (loaded: number, total: number) => void): Promise<Pipe> {
  if (!pipes[key]) {
    const files = new Map<string, { loaded: number; total: number }>();
    const task = key === 'cutout' ? 'background-removal' : 'depth-estimation';
    pipes[key] = (pipeline as unknown as (t: string, m: string, o: object) => Promise<Pipe>)(task, MODELS[key].id, {
      dtype: MODELS[key].dtype,
      device: 'wasm',
      progress_callback: (e: { status: string; file?: string; loaded?: number; total?: number }) => {
        if (e.status === 'progress' && e.file && e.total) {
          files.set(e.file, { loaded: e.loaded ?? 0, total: e.total });
          let l = 0;
          let t = 0;
          for (const f of files.values()) {
            l += f.loaded;
            t += f.total;
          }
          onProgress(l, t);
        }
      },
    }).catch((e: unknown) => {
      delete pipes[key];
      throw new Failure('unavailable', `Could not load the on-device AI model (${e instanceof Error ? e.message : String(e)}). Check your connection; the first run downloads about 70 MB.`);
    });
  }
  return pipes[key]!;
}

async function relief(id: string, image: string, detail: 'standard' | 'high', shape: ReliefShape = 'auto') {
  const progress = (stage: string, p: number | null) => post({ type: 'progress', id, stage, p });
  progress('Preparing photo', 0.02);
  const blob = await loadImageBlob(image);
  const canvas = await drawScaled(blob, 1024);
  const { width, height } = canvas;
  const rgba = canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
  const raw = new RawImage(new Uint8ClampedArray(rgba), width, height, 4);
  checkAbort(id);

  const dl = { cutout: [0, 0], depth: [0, 0] };
  const reportDl = () => {
    const l = dl.cutout[0] + dl.depth[0];
    const t = dl.cutout[1] + dl.depth[1];
    if (t > 0 && l < t) progress(`Downloading AI models (first time only) · ${(l / 1048576).toFixed(0)} / ${(t / 1048576).toFixed(0)} MB`, 0.05 + 0.45 * (l / t));
  };
  const [cut, dep] = await Promise.all([
    loadPipe('cutout', (l, t) => ((dl.cutout = [l, t]), reportDl())),
    loadPipe('depth', (l, t) => ((dl.depth = [l, t]), reportDl())),
  ]);
  checkAbort(id);

  progress('Cutting out the product', 0.55);
  const cutImg = (await cut(raw)) as RawImage;
  checkAbort(id);
  const rawMask = new Float32Array(width * height);
  const cd = cutImg.data;
  for (let i = 0; i < rawMask.length; i++) rawMask[i] = cd[i * 4 + 3] / 255;
  const refined = refineMask(rawMask, rgba, width, height);
  const mask = refined.mask;

  progress('Estimating depth', 0.7);
  const depthOut = (await dep(raw)) as { depth: RawImage };
  checkAbort(id);
  const dimg = depthOut.depth;
  const depth = dimg.width === width && dimg.height === height ? dimg.data : (await dimg.resize(width, height)).data;

  progress('Building the 3D volume', 0.85);
  let mesh;
  try {
    mesh = buildReliefMesh({ width, height, mask, depth }, { resolution: detail === 'high' ? 240 : 170, shape });
  } catch (e) {
    throw new Failure('input', e instanceof ReliefError ? e.message : 'Could not build a 3D shape from this photo.');
  }

  // Texture atlas at up to 2048 px per panel, from the full-resolution photo:
  // left = the photo (observed front), right = the inferred back (colours only, no text).
  progress('Texturing', 0.92);
  const { x, y, width: cw, height: ch } = mesh.crop;
  const bmp = await createImageBitmap(blob);
  const k = bmp.width / width; // photo pixels per analysis pixel
  const texScale = Math.min(2048 / Math.max(cw, ch), k);
  const tw = Math.max(8, Math.round(cw * texScale));
  const th = Math.max(8, Math.round(ch * texScale));
  const panel = document.createElement('canvas');
  panel.width = tw;
  panel.height = th;
  const pctx = panel.getContext('2d')!;
  pctx.imageSmoothingQuality = 'high';
  pctx.drawImage(bmp, x * k, y * k, cw * k, ch * k, 0, 0, tw, th);
  bmp.close();
  const img = pctx.getImageData(0, 0, tw, th);
  const px = img.data;
  const tmask = new Float32Array(tw * th);
  for (let row = 0; row < th; row++) {
    const sy = y + ((row + 0.5) * ch) / th - 0.5;
    for (let col = 0; col < tw; col++) tmask[row * tw + col] = sampleMask(mask, width, height, x + ((col + 0.5) * cw) / tw - 0.5, sy);
  }
  // Background pixels take the nearest product colour along their row, so the outline and the
  // side walls do not pick up the backdrop.
  for (let row = 0; row < th; row++) {
    let firstIn = -1;
    for (let col = 0; col < tw; col++) {
      if (tmask[row * tw + col] > 0.5) {
        firstIn = col;
        break;
      }
    }
    if (firstIn < 0) continue;
    let last = -1;
    for (let col = 0; col < tw; col++) {
      const o = (row * tw + col) * 4;
      if (tmask[row * tw + col] > 0.5) last = col;
      else {
        const src = (row * tw + (last >= 0 ? last : firstIn)) * 4;
        px[o] = px[src];
        px[o + 1] = px[src + 1];
        px[o + 2] = px[src + 2];
      }
    }
  }
  smoothOutlineBand(px, tmask, tw, th);
  const backPx = buildBackTexture(px, tmask, tw, th);
  const atlas = document.createElement('canvas');
  atlas.width = tw * 2;
  atlas.height = th;
  const actx = atlas.getContext('2d')!;
  actx.putImageData(img, 0, 0);
  actx.putImageData(new ImageData(new Uint8ClampedArray(backPx), tw, th), tw, 0);
  const texBytes = new Uint8Array(await (await canvasBlob(atlas, 'image/jpeg', 0.92)).arrayBuffer());

  const m = mesh.metrics;
  const info = {
    method: 'relief',
    version: 2,
    models: [MODELS.cutout.id, MODELS.depth.id],
    shape: m.shape,
    thicknessRatio: Math.round(m.thicknessRatio * 1000) / 1000,
    size: m.size.map((v) => Math.round(v * 1000) / 1000),
    depthAgreement: Math.round(m.depthAgreement * 100) / 100,
    triangles: m.triangles,
    texture: [tw * 2, th],
    mask: { filledHoles: refined.filledHoles, addedFromKey: refined.addedFromKey, plainBackdrop: refined.plainBackdrop },
    observed: 'front (from the photo)',
    inferred: 'back and hidden sides: volume inflated from the outline, colours carried over without text or logos',
  };
  const glb = writeGlb(mesh, { bytes: texBytes, mimeType: 'image/jpeg' }, { roughness: 0.45, extras: { spin3d: info } });
  progress('Done', 1);
  sendResult(id, glb, 'model/gltf-binary', info);
}

function sampleMask(mask: Float32Array, w: number, h: number, x: number, y: number) {
  const x0 = Math.max(0, Math.min(w - 1, Math.floor(x)));
  const y0 = Math.max(0, Math.min(h - 1, Math.floor(y)));
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const fx = Math.max(0, Math.min(1, x - x0));
  const fy = Math.max(0, Math.min(1, y - y0));
  const a = mask[y0 * w + x0] * (1 - fx) + mask[y0 * w + x1] * fx;
  const b = mask[y1 * w + x0] * (1 - fx) + mask[y1 * w + x1] * fx;
  return a * (1 - fy) + b * fy;
}

// ---------- Hugging Face Spaces ----------

async function runSpace(id: string, call: SpaceCall, image: string, token: string | null | undefined, expect: 'glb' | 'mp4') {
  const progress = (stage: string, p: number | null, extra?: { queue?: number | null; eta?: number | null }) => post({ type: 'progress', id, stage, p, ...extra });
  const hasToken = !!token;
  progress('Connecting to the free model', 0.02);
  const blob = await loadImageBlob(image);
  checkAbort(id);
  let client: Awaited<ReturnType<typeof Client.connect>>;
  try {
    client = await Client.connect(call.space, { events: ['data', 'status'], ...(token ? { token: token as `hf_${string}` } : {}) });
  } catch (e) {
    const c = classifySpaceError(e instanceof Error ? e.message : String(e), hasToken);
    throw new Failure(c.code === 'failed' ? 'unavailable' : c.code, c.message);
  }
  checkAbort(id);
  if (call.session) await client.predict(call.session, {}).catch(() => undefined);
  let input: Blob = blob;
  if (call.preprocess) {
    progress('Preparing the photo on the free GPU', 0.04);
    try {
      const pre = (await client.predict(call.preprocess.endpoint, { [call.preprocess.arg]: handle_file(blob) })) as { data: unknown[] };
      const f = pre.data?.[0] as { url?: string } | undefined;
      if (!f?.url) throw new Error('no image');
      const r = await fetch(f.url, token ? { headers: { Authorization: `Bearer ${token}` } } : undefined);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      input = await r.blob();
    } catch (e) {
      const c = classifySpaceError(e instanceof Error ? e.message : String(e), hasToken);
      throw new Failure(c.code, c.message);
    }
    checkAbort(id);
  }
  const file = handle_file(input);
  const args = Array.isArray(call.args) ? call.args.map((v) => (v === IMAGE ? file : v)) : Object.fromEntries(Object.entries(call.args).map(([k, v]) => [k, v === IMAGE ? file : v]));
  const job = client.submit(call.endpoint, args as Record<string, unknown>);
  const started = Date.now();
  let running = 0;
  let result: unknown[] | null = null;
  const timer = setInterval(() => {
    if (aborted.has(id)) void job.cancel();
    if (running) progress('Generating on a free GPU', Math.min(0.95, 0.1 + (0.85 * (Date.now() - running)) / 1000 / call.expectedSeconds));
  }, 1000);
  try {
    for await (const m of job as AsyncIterable<Record<string, unknown>>) {
      if (aborted.has(id)) break;
      if (m.type === 'status') {
        const stage = m.stage as string;
        if (stage === 'error') {
          const c = classifySpaceError(String(m.message ?? m.title ?? ''), hasToken);
          throw new Failure(c.code, c.message);
        }
        if (stage === 'pending') {
          const pos = typeof m.position === 'number' ? m.position : null;
          progress(pos ? `Waiting in the free queue (position ${pos + 1})` : 'Waiting for a free GPU', 0.05, { queue: pos, eta: typeof m.eta === 'number' ? m.eta : null });
        } else if (stage === 'generating' && !running) running = Date.now();
      } else if (m.type === 'data') {
        result = m.data as unknown[];
        break;
      }
    }
  } finally {
    clearInterval(timer);
  }
  checkAbort(id);
  if (!result) throw new Failure('failed', 'The free model finished without a result.');
  const out = call.pick(result);
  if (!out?.url) throw new Failure('failed', 'The free model returned no file.');
  progress('Downloading the result', 0.97);
  const res = await fetch(out.url, token ? { headers: { Authorization: `Bearer ${token}` } } : undefined);
  if (!res.ok) throw new Failure('unavailable', `Could not download the result (HTTP ${res.status}).`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  let output: Uint8Array = bytes;
  let reprojection: Record<string, unknown> | undefined;
  if (expect === 'glb') {
    const ok = bytes.length > 20 && new DataView(bytes.buffer).getUint32(0, true) === 0x46546c67;
    if (!ok) throw new Failure('failed', 'The free model did not return a valid GLB file.');
    progress('Sharpening the front with your photo', 0.98);
    try {
      const r = await reprojectPhoto(bytes, blob);
      output = r.glb;
      reprojection = { applied: r.applied, overlap: Math.round(r.iou * 100) / 100, ...(r.reason ? { reason: r.reason } : {}) };
    } catch (e) {
      reprojection = { applied: false, reason: e instanceof Error ? e.message : String(e) };
    }
  } else {
    const ok = bytes.length > 12 && String.fromCharCode(...bytes.subarray(4, 8)) === 'ftyp';
    if (!ok) throw new Failure('failed', 'The free model did not return a valid MP4 file.');
  }
  progress('Done', 1);
  sendResult(id, output, expect === 'glb' ? 'model/gltf-binary' : 'video/mp4', { space: call.space, seconds: Math.round((Date.now() - started) / 1000), ...(reprojection ? { reprojection } : {}) });
}

// ---------- Dispatch ----------

async function handle(msg: ToFreeAi) {
  if (msg.type === 'cancel') {
    aborted.add(msg.id);
    return;
  }
  const { id } = msg;
  try {
    if (msg.type === 'relief') await relief(id, msg.req.image, msg.req.detail, msg.req.shape);
    else if (msg.type === 'space3d') await runSpace(id, space3DCall(msg.req), msg.req.image, msg.req.token, 'glb');
    else if (msg.type === 'spaceVideo') await runSpace(id, spaceVideoCall(msg.req), msg.req.image, msg.req.token, 'mp4');
  } catch (e) {
    if (aborted.has(id)) post({ type: 'error', id, code: 'aborted', message: 'Cancelled.' });
    else if (e instanceof Failure) post({ type: 'error', id, code: e.code, message: e.message });
    else post({ type: 'error', id, code: 'failed', message: e instanceof Error ? e.message : String(e) });
  } finally {
    aborted.delete(id);
  }
}

window.__spin3dAi = { receive: (msg) => void handle(msg) };
if (!native) {
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.source !== window.parent) return;
    const d = e.data as { __spin3dAi?: boolean } & ToFreeAi;
    if (d && d.__spin3dAi) void handle(d);
  });
}
post({ type: 'ready' });
