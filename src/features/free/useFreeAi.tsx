import { useEffect, useMemo, useRef, useState } from 'react';

import { FreeAiError, type FreeAiProgress, type FromFreeAi, type ReliefRequest, type Space3DRequest, type SpaceVideoRequest, type ToFreeAi } from './protocol';
import type { FreeAiResult } from './types';

interface Pending {
  onProgress?: (p: FreeAiProgress) => void;
  resolve: (r: FreeAiResult) => void;
  reject: (e: Error) => void;
}

let counter = 0;
// Respects a sub-path deployment (app.json experiments.baseUrl, e.g. GitHub Pages).
const PAGE = `${(process.env.EXPO_BASE_URL ?? '').replace(/\/$/, '')}/ai/index.html`;

/**
 * Web: the free-AI page runs in a hidden same-origin iframe (public/ai/index.html), so its
 * large WebAssembly runtime and models never load unless someone uses a free AI feature.
 */
export function useFreeAi() {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const ready = useRef<Promise<void> | null>(null);
  const markReady = useRef<() => void>(() => {});
  const pending = useRef(new Map<string, Pending>());
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready'>('idle');

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || !frame.current || e.source !== frame.current.contentWindow) return;
      const msg = e.data as FromFreeAi & { __spin3dAi?: boolean };
      if (!msg || !msg.__spin3dAi) return;
      if (msg.type === 'ready') {
        markReady.current();
        setStatus('ready');
        return;
      }
      const p = pending.current.get(msg.id);
      if (!p) return;
      if (msg.type === 'progress') p.onProgress?.({ stage: msg.stage, p: msg.p, queue: msg.queue, eta: msg.eta });
      else if (msg.type === 'result') {
        pending.current.delete(msg.id);
        p.resolve({ bytes: msg.bytes, byteLength: msg.bytes.byteLength, mime: msg.mime, meta: msg.meta });
      } else if (msg.type === 'error') {
        pending.current.delete(msg.id);
        p.reject(new FreeAiError(msg.code, msg.message));
      }
    };
    window.addEventListener('message', onMessage);
    const all = pending.current;
    return () => {
      window.removeEventListener('message', onMessage);
      for (const p of all.values()) p.reject(new FreeAiError('aborted', 'Cancelled.'));
      all.clear();
      frame.current?.remove();
      frame.current = null;
      ready.current = null;
    };
  }, []);

  return useMemo(() => {
    const ensure = () => {
      if (!ready.current) {
        ready.current = new Promise<void>((resolve, reject) => {
          markReady.current = resolve;
          const f = document.createElement('iframe');
          f.src = PAGE;
          f.title = 'SPIN3D free AI';
          f.setAttribute('aria-hidden', 'true');
          f.style.cssText = 'position:fixed;width:1px;height:1px;left:-10px;top:-10px;border:0;opacity:0;pointer-events:none';
          document.body.appendChild(f);
          frame.current = f;
          setTimeout(() => reject(new FreeAiError('unavailable', 'The free AI module did not start. Reload the page and try again.')), 30000);
        });
        ready.current.catch(() => {
          frame.current?.remove();
          frame.current = null;
          ready.current = null;
          setStatus('idle');
        });
        setStatus('loading');
      }
      return ready.current;
    };
    const send = (msg: ToFreeAi) => frame.current?.contentWindow?.postMessage({ __spin3dAi: true, ...msg }, window.location.origin);
    const run = (build: (id: string) => ToFreeAi, opts: { onProgress?: (p: FreeAiProgress) => void; signal?: AbortSignal }) =>
      new Promise<FreeAiResult>((resolve, reject) => {
        const id = `${Date.now().toString(36)}${(counter++).toString(36)}`;
        pending.current.set(id, { onProgress: opts.onProgress, resolve, reject });
        opts.signal?.addEventListener('abort', () => send({ type: 'cancel', id }));
        ensure().then(
          () => send(build(id)),
          (e: Error) => {
            pending.current.delete(id);
            reject(e);
          },
        );
      });
    return {
      element: null,
      status,
      relief: (req: ReliefRequest, opts: { onProgress?: (p: FreeAiProgress) => void; signal?: AbortSignal } = {}) => run((id) => ({ type: 'relief', id, req }), opts),
      space3d: (req: Space3DRequest, opts: { onProgress?: (p: FreeAiProgress) => void; signal?: AbortSignal } = {}) => run((id) => ({ type: 'space3d', id, req }), opts),
      spaceVideo: (req: SpaceVideoRequest, opts: { onProgress?: (p: FreeAiProgress) => void; signal?: AbortSignal } = {}) => run((id) => ({ type: 'spaceVideo', id, req }), opts),
    };
  }, [status]);
}
