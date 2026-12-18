import { File, Paths } from 'expo-file-system';
import { useMemo, useRef, useState, type ComponentType, type Ref } from 'react';
import { StyleSheet } from 'react-native';
import { WebView as RNWebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';

import type { CommercialWireJob } from '@/features/commercial/render';

import type { RenderedFile, RenderJob, StillJob } from './types';
import type { FromRenderer, ToRenderer } from './webview/protocol';
import { RENDERER_HTML } from './webview/rendererHtml.generated';

/** Largest local file inlined into the renderer page (it cannot read app files directly). */
const MAX_INLINE_BYTES = 40 * 1024 * 1024;

interface Pending {
  file: File;
  onProgress?: (p: number) => void;
  resolve: (f: RenderedFile) => void;
  reject: (e: Error) => void;
  writes: Promise<void>;
}

async function inline(uri: string | null, mime: string): Promise<string | null> {
  if (!uri || !uri.startsWith('file:')) return uri;
  const f = new File(uri);
  if (f.size > MAX_INLINE_BYTES) throw new Error('This file is too large to render on this device (over 40 MB).');
  return `data:${mime};base64,${await f.base64()}`;
}

let counter = 0;

interface WebViewHandle {
  injectJavaScript(script: string): void;
  reload(): void;
}
// The package's class typings default their extra-props parameter to `undefined`, which
// intersects the props to `never` under current TypeScript; describe what we use instead.
const WebView = RNWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>;

/**
 * iOS / Android: renders in a hidden WebView running the same three.js scene and WebCodecs
 * H.264 encoder as the web app (WKWebView needs iOS 16.4+). Output is streamed back in
 * base64 chunks and written to a cache file.
 */
export function useVideoRenderer() {
  const ref = useRef<WebViewHandle>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unsupported'>('loading');
  const pending = useRef(new Map<string, Pending>());

  const api = useMemo(() => {
    const send = (msg: ToRenderer) => ref.current?.injectJavaScript(`window.__spin3d && window.__spin3d.receive(${JSON.stringify(msg)}); true;`);
    const start = (kind: 'render' | 'still' | 'commercial', job: RenderJob | StillJob | CommercialWireJob, onProgress?: (p: number) => void, signal?: AbortSignal) =>
      new Promise<RenderedFile>((resolve, reject) => {
        const id = `${Date.now().toString(36)}${(counter++).toString(36)}`;
        const file = new File(Paths.cache, `render-${id}.${kind === 'still' ? 'jpg' : 'mp4'}`);
        pending.current.set(id, { file, onProgress, resolve, reject, writes: Promise.resolve() });
        signal?.addEventListener('abort', () => send({ type: 'cancel', id }));
        void (async () => {
          try {
            const prepared = { ...job, photoUri: await inline(job.photoUri, 'image/jpeg'), modelUri: await inline(job.modelUri, 'model/gltf-binary') };
            send(kind === 'render' ? { type: 'render', id, job: prepared as RenderJob } : kind === 'commercial' ? { type: 'commercial', id, job: prepared as CommercialWireJob } : { type: 'still', id, job: prepared as StillJob });
          } catch (e) {
            pending.current.delete(id);
            reject(e instanceof Error ? e : new Error(String(e)));
          }
        })();
      });
    return {
      renderVideo: (job: RenderJob, opts: { onProgress?: (p: number) => void; signal?: AbortSignal }) => start('render', job, opts.onProgress, opts.signal),
      renderFrame: (job: StillJob) => start('still', job),
      /** Cinematic commercial: rendered, encoded and quality-checked in the WebView. */
      renderCommercial: (job: CommercialWireJob, opts: { onProgress?: (p: number) => void; signal?: AbortSignal }) => start('commercial', job, opts.onProgress, opts.signal),
    };
  }, []);

  const onMessage = (e: WebViewMessageEvent) => {
    let msg: FromRenderer;
    try {
      msg = JSON.parse(e.nativeEvent.data) as FromRenderer;
    } catch {
      return;
    }
    if (msg.type === 'ready') {
      setStatus(msg.webcodecs && msg.webgl ? 'ready' : 'unsupported');
      return;
    }
    if (msg.type.startsWith('preview-')) return;
    if (!('id' in msg)) return;
    const all = msg.id === '*' ? [...pending.current.entries()] : [];
    if (msg.type === 'error' && all.length) {
      for (const [id, p] of all) {
        pending.current.delete(id);
        p.reject(new Error(msg.message));
      }
      return;
    }
    const p = pending.current.get(msg.id);
    if (!p) return;
    if (msg.type === 'progress') p.onProgress?.(msg.p);
    else if (msg.type === 'chunk') {
      const data = msg.data;
      const first = msg.seq === 0;
      p.writes = p.writes.then(async () => {
        if (first) {
          if (p.file.exists) p.file.delete();
          p.file.create();
        }
        await p.file.write(data, { encoding: 'base64', append: true });
      });
    } else if (msg.type === 'done') {
      pending.current.delete(msg.id);
      p.writes.then(
        () => p.resolve({ uri: p.file.uri, byteLength: msg.bytes, report: msg.report }),
        (err: unknown) => p.reject(err instanceof Error ? err : new Error('Could not save the render.')),
      );
    } else if (msg.type === 'error') {
      pending.current.delete(msg.id);
      p.reject(new Error(msg.message));
    }
  };

  const element = (
    <WebView
      ref={ref}
      source={{ html: RENDERER_HTML, baseUrl: 'https://renderer.spin3d.app/' }}
      originWhitelist={['*']}
      onMessage={onMessage}
      javaScriptEnabled
      style={styles.hidden}
      onContentProcessDidTerminate={() => ref.current?.reload()}
    />
  );

  return { element, status, ...api };
}

const styles = StyleSheet.create({ hidden: { position: 'absolute', width: 2, height: 2, opacity: 0, left: -10, top: -10 } });
