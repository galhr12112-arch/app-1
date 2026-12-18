import { File, Paths } from 'expo-file-system';
import { useMemo, useRef, useState, type ComponentType, type Ref } from 'react';
import { StyleSheet } from 'react-native';
import { WebView as RNWebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';

import { FREE_AI_HTML } from './freeAiHtml.generated';
import { FreeAiError, type FreeAiProgress, type FromFreeAi, type ReliefRequest, type Space3DRequest, type SpaceVideoRequest, type ToFreeAi } from './protocol';
import type { FreeAiResult } from './types';

const MAX_INLINE_BYTES = 25 * 1024 * 1024;

interface Pending {
  file: File;
  onProgress?: (p: FreeAiProgress) => void;
  resolve: (r: FreeAiResult) => void;
  reject: (e: Error) => void;
  writes: Promise<void>;
}

interface WebViewHandle {
  injectJavaScript(script: string): void;
  reload(): void;
}
const WebView = RNWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>;

async function inline(uri: string): Promise<string> {
  if (!uri.startsWith('file:')) return uri;
  const f = new File(uri);
  if (f.size > MAX_INLINE_BYTES) throw new FreeAiError('input', 'This photo is too large (over 25 MB).');
  return `data:image/jpeg;base64,${await f.base64()}`;
}

let counter = 0;

/**
 * iOS / Android: the free-AI page runs in a hidden WebView (WKWebView / Android WebView) with
 * a fixed https origin so downloaded models stay in its cache between runs. It is mounted only
 * once a free AI feature is first used. Results are streamed back in base64 chunks.
 */
export function useFreeAi() {
  const ref = useRef<WebViewHandle>(null);
  const [mounted, setMounted] = useState(false);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready'>('idle');
  const ready = useRef<{ promise: Promise<void>; resolve: () => void } | null>(null);
  const pending = useRef(new Map<string, Pending>());

  const api = useMemo(() => {
    const ensure = () => {
      if (!ready.current) {
        let resolve = () => {};
        const promise = new Promise<void>((r) => (resolve = r));
        ready.current = { promise, resolve };
        setMounted(true);
        setStatus('loading');
      }
      return ready.current.promise;
    };
    const send = (msg: ToFreeAi) => ref.current?.injectJavaScript(`window.__spin3dAi && window.__spin3dAi.receive(${JSON.stringify(msg)}); true;`);
    const run = (kind: 'glb' | 'mp4', build: (id: string, image: string) => ToFreeAi, image: string, opts: { onProgress?: (p: FreeAiProgress) => void; signal?: AbortSignal }) =>
      new Promise<FreeAiResult>((resolve, reject) => {
        const id = `${Date.now().toString(36)}${(counter++).toString(36)}`;
        const file = new File(Paths.cache, `free-ai-${id}.${kind}`);
        pending.current.set(id, { file, onProgress: opts.onProgress, resolve, reject, writes: Promise.resolve() });
        opts.signal?.addEventListener('abort', () => send({ type: 'cancel', id }));
        void (async () => {
          try {
            const img = await inline(image);
            await ensure();
            send(build(id, img));
          } catch (e) {
            pending.current.delete(id);
            reject(e instanceof Error ? e : new Error(String(e)));
          }
        })();
      });
    return {
      relief: (req: ReliefRequest, opts: { onProgress?: (p: FreeAiProgress) => void; signal?: AbortSignal } = {}) => run('glb', (id, image) => ({ type: 'relief', id, req: { ...req, image } }), req.image, opts),
      space3d: (req: Space3DRequest, opts: { onProgress?: (p: FreeAiProgress) => void; signal?: AbortSignal } = {}) => run('glb', (id, image) => ({ type: 'space3d', id, req: { ...req, image } }), req.image, opts),
      spaceVideo: (req: SpaceVideoRequest, opts: { onProgress?: (p: FreeAiProgress) => void; signal?: AbortSignal } = {}) => run('mp4', (id, image) => ({ type: 'spaceVideo', id, req: { ...req, image } }), req.image, opts),
    };
  }, []);

  const onMessage = (e: WebViewMessageEvent) => {
    let msg: FromFreeAi;
    try {
      msg = JSON.parse(e.nativeEvent.data) as FromFreeAi;
    } catch {
      return;
    }
    if (msg.type === 'ready') {
      ready.current?.resolve();
      setStatus('ready');
      return;
    }
    if (msg.type === 'result') return;
    const p = pending.current.get(msg.id);
    if (!p) return;
    if (msg.type === 'progress') p.onProgress?.({ stage: msg.stage, p: msg.p, queue: msg.queue, eta: msg.eta });
    else if (msg.type === 'chunk') {
      const { data, seq } = msg;
      p.writes = p.writes.then(async () => {
        if (seq === 0) {
          if (p.file.exists) p.file.delete();
          p.file.create();
        }
        await p.file.write(data, { encoding: 'base64', append: true });
      });
    } else if (msg.type === 'done') {
      pending.current.delete(msg.id);
      const { bytes, mime, meta } = msg;
      p.writes.then(
        () => p.resolve({ uri: p.file.uri, byteLength: bytes, mime, meta }),
        (err: unknown) => p.reject(err instanceof Error ? err : new Error('Could not save the result.')),
      );
    } else if (msg.type === 'error') {
      pending.current.delete(msg.id);
      p.reject(new FreeAiError(msg.code, msg.message));
    }
  };

  const element = mounted ? (
    <WebView
      ref={ref}
      source={{ html: FREE_AI_HTML, baseUrl: 'https://ai.spin3d.app/' }}
      originWhitelist={['*']}
      onMessage={onMessage}
      javaScriptEnabled
      domStorageEnabled
      style={styles.hidden}
      onContentProcessDidTerminate={() => {
        for (const p of pending.current.values()) p.reject(new FreeAiError('failed', 'The device ran out of memory during AI processing. Try Standard detail or close other apps.'));
        pending.current.clear();
        ready.current = null;
        setStatus('idle');
        ref.current?.reload();
      }}
    />
  ) : null;

  return { element, status, ...api };
}

const styles = StyleSheet.create({ hidden: { position: 'absolute', width: 2, height: 2, opacity: 0, left: -10, top: -10 } });
