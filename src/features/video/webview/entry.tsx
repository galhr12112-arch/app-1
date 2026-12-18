/**
 * Entry of the self-contained renderer page that the mobile app loads into a hidden
 * WebView (bundled by scripts/build-renderer.mjs). It runs the same offscreen renderer
 * as the web app, because iOS/Android WebViews provide WebGL + WebCodecs H.264 encoding.
 */
import { CommercialPlayer } from '@/features/commercial/player';
import { CommercialAbortedError, renderCommercialToMp4 } from '@/features/commercial/render';

import { RenderAbortedError, renderSceneToMp4, renderStill } from '../renderScene';

import { CHUNK_BYTES, type FromRenderer, type ToRenderer } from './protocol';

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage(data: string): void };
    __spin3d?: { receive(msg: ToRenderer): void };
  }
}

const post = (m: FromRenderer) => window.ReactNativeWebView?.postMessage(JSON.stringify(m));
const jobs = new Map<string, AbortController>();

function toBase64(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function send(id: string, bytes: Uint8Array, mime: string, extra: { report?: import('@/features/commercial/qc').QcReport; width?: number; height?: number } = {}) {
  let seq = 0;
  for (let off = 0; off < bytes.length; off += CHUNK_BYTES) {
    post({ type: 'chunk', id, seq: seq++, data: toBase64(bytes.subarray(off, off + CHUNK_BYTES)) });
    await new Promise((r) => setTimeout(r, 0));
  }
  post({ type: 'done', id, chunks: seq, bytes: bytes.length, mime, ...extra });
}

// ---------- Visible commercial preview (the page itself is the preview) ----------
let player: CommercialPlayer | null = null;
let pendingPlan: import('@/features/commercial/types').CommercialPlan | null = null;
let checksTimer: ReturnType<typeof setTimeout> | undefined;

function previewCanvas(width: number, height: number) {
  let c = document.getElementById('preview') as HTMLCanvasElement | null;
  if (!c) {
    c = document.createElement('canvas');
    c.id = 'preview';
    c.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;display:block;object-fit:contain;background:#000';
    document.body.appendChild(c);
  }
  c.width = width;
  c.height = height;
  return c;
}

function applyPlan(plan: import('@/features/commercial/types').CommercialPlan) {
  if (!player) {
    pendingPlan = plan;
    return;
  }
  player.setPlan(plan);
  clearTimeout(checksTimer);
  checksTimer = setTimeout(() => player && post({ type: 'preview-checks', checks: player.checks() }), 250);
}

async function handlePreview(msg: ToRenderer) {
  try {
    switch (msg.type) {
      case 'preview-load': {
        player?.dispose();
        player = null;
        const p = await CommercialPlayer.create(msg.input, previewCanvas(msg.width, msg.height), msg.width, msg.height, (state) => post({ type: 'preview-state', state }));
        player = p;
        post({ type: 'preview-ready', bounds: p.bounds, geometry: p.geometry });
        if (pendingPlan) applyPlan(pendingPlan);
        pendingPlan = null;
        break;
      }
      case 'preview-plan':
        applyPlan(msg.plan);
        break;
      case 'preview-size':
        player?.setSize(msg.width, msg.height);
        break;
      case 'preview-play':
        player?.play();
        break;
      case 'preview-pause':
        player?.pause();
        break;
      case 'preview-seek':
        player?.seek(msg.t);
        break;
    }
  } catch (e) {
    post({ type: 'preview-error', message: e instanceof Error ? e.message : String(e) });
  }
}

async function handle(msg: ToRenderer) {
  if (msg.type.startsWith('preview-')) return handlePreview(msg);
  if (msg.type === 'cancel') {
    jobs.get(msg.id)?.abort();
    return;
  }
  if (msg.type !== 'render' && msg.type !== 'still' && msg.type !== 'commercial') return;
  const ctrl = new AbortController();
  jobs.set(msg.id, ctrl);
  let last = 0;
  const onProgress = (p: number) => {
    if (p - last >= 0.01 || p === 1) {
      last = p;
      post({ type: 'progress', id: msg.id, p });
    }
  };
  try {
    if (msg.type === 'render') {
      const bytes = await renderSceneToMp4(msg.job, { signal: ctrl.signal, onProgress });
      await send(msg.id, bytes, 'video/mp4');
    } else if (msg.type === 'commercial') {
      const r = await renderCommercialToMp4(msg.job, { signal: ctrl.signal, onProgress: (p) => onProgress(p) });
      await send(msg.id, r.bytes, 'video/mp4', { report: r.report, width: r.width, height: r.height });
    } else {
      const blob = await renderStill(msg.job);
      await send(msg.id, new Uint8Array(await blob.arrayBuffer()), 'image/jpeg');
    }
  } catch (e) {
    post({ type: 'error', id: msg.id, message: e instanceof Error ? e.message : String(e), aborted: e instanceof RenderAbortedError || e instanceof CommercialAbortedError });
  } finally {
    jobs.delete(msg.id);
  }
}

window.__spin3d = { receive: (msg) => void handle(msg) };
window.addEventListener('error', (e) => post({ type: 'error', id: '*', message: e.message }));

const webgl = (() => {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
})();
post({ type: 'ready', webcodecs: typeof VideoEncoder !== 'undefined', webgl });
