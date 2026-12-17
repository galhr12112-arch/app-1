/**
 * Entry of the self-contained renderer page that the mobile app loads into a hidden
 * WebView (bundled by scripts/build-renderer.mjs). It runs the same offscreen renderer
 * as the web app, because iOS/Android WebViews provide WebGL + WebCodecs H.264 encoding.
 */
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

async function send(id: string, bytes: Uint8Array, mime: string) {
  let seq = 0;
  for (let off = 0; off < bytes.length; off += CHUNK_BYTES) {
    post({ type: 'chunk', id, seq: seq++, data: toBase64(bytes.subarray(off, off + CHUNK_BYTES)) });
    await new Promise((r) => setTimeout(r, 0));
  }
  post({ type: 'done', id, chunks: seq, bytes: bytes.length, mime });
}

async function handle(msg: ToRenderer) {
  if (msg.type === 'cancel') {
    jobs.get(msg.id)?.abort();
    return;
  }
  const ctrl = new AbortController();
  jobs.set(msg.id, ctrl);
  try {
    if (msg.type === 'render') {
      let last = 0;
      const bytes = await renderSceneToMp4(msg.job, {
        signal: ctrl.signal,
        onProgress: (p) => {
          if (p - last >= 0.01 || p === 1) {
            last = p;
            post({ type: 'progress', id: msg.id, p });
          }
        },
      });
      await send(msg.id, bytes, 'video/mp4');
    } else {
      const blob = await renderStill(msg.job);
      await send(msg.id, new Uint8Array(await blob.arrayBuffer()), 'image/jpeg');
    }
  } catch (e) {
    post({ type: 'error', id: msg.id, message: e instanceof Error ? e.message : String(e), aborted: e instanceof RenderAbortedError });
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
