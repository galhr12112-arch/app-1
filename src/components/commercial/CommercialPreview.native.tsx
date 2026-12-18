import { File } from 'expo-file-system';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ComponentType, type Ref } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { WebView as RNWebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';

import { AppText } from '@/components/ui';
import type { ProductInput } from '@/features/commercial/render';
import type { FromRenderer, ToRenderer } from '@/features/video/webview/protocol';
import { RENDERER_HTML } from '@/features/video/webview/rendererHtml.generated';
import { colors, radii, spacing } from '@/theme';

import { previewSize, type CommercialPreviewHandle, type CommercialPreviewProps } from './types';

interface WebViewHandle {
  injectJavaScript(script: string): void;
  reload(): void;
}
const WebView = RNWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>;

const MAX_INLINE_BYTES = 40 * 1024 * 1024;

/** The renderer page cannot read app files: local photos and models are passed inline. */
async function inline(uri: string | null, mime: string): Promise<string | null> {
  if (!uri || !uri.startsWith('file:')) return uri;
  const f = new File(uri);
  if (f.size > MAX_INLINE_BYTES) throw new Error('This file is too large to preview on this device (over 40 MB).');
  return `data:${mime};base64,${await f.base64()}`;
}

/**
 * iOS / Android: the commercial plays in a visible WebView running the same three.js player as
 * the web app (WebGL 2), so the preview is the real animation, not an approximation.
 */
export const CommercialPreview = forwardRef<CommercialPreviewHandle, CommercialPreviewProps>(function CommercialPreview({ input, plan, aspect, maxHeight, onReady, onState, onChecks, onError }, ref) {
  const web = useRef<WebViewHandle>(null);
  const [pageReady, setPageReady] = useState(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [message, setMessage] = useState<string | null>(null);
  const callbacks = useRef({ onReady, onState, onChecks, onError });
  callbacks.current = { onReady, onState, onChecks, onError };
  const send = (msg: ToRenderer) => web.current?.injectJavaScript(`window.__spin3d && window.__spin3d.receive(${JSON.stringify(msg)}); true;`);

  const inputKey = `${input.doc.product.form}|${input.photoUri ?? ''}|${input.modelUri ?? ''}|${JSON.stringify(input.doc.material)}|${JSON.stringify(input.doc.product.model)}`;
  const inputRef = useRef<ProductInput>(input);
  inputRef.current = input;

  useEffect(() => {
    if (!pageReady) return;
    let alive = true;
    setStatus('loading');
    void (async () => {
      try {
        const i = inputRef.current;
        const prepared: ProductInput = { ...i, photoUri: await inline(i.photoUri, 'image/jpeg'), modelUri: await inline(i.modelUri, 'model/gltf-binary') };
        if (!alive) return;
        const [w, h] = previewSize(aspect);
        send({ type: 'preview-load', input: prepared, width: w, height: h });
      } catch (e) {
        const m = e instanceof Error ? e.message : String(e);
        setStatus('error');
        setMessage(m);
        callbacks.current.onError?.(m);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageReady, inputKey]);

  useEffect(() => {
    if (status !== 'ready') return;
    const [w, h] = previewSize(aspect);
    send({ type: 'preview-size', width: w, height: h });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aspect]);

  useEffect(() => {
    if (plan && status === 'ready') send({ type: 'preview-plan', plan });
  }, [plan, status]);

  useImperativeHandle(ref, () => ({
    play: () => send({ type: 'preview-play' }),
    pause: () => send({ type: 'preview-pause' }),
    seek: (t: number) => send({ type: 'preview-seek', t }),
  }));

  const onMessage = (e: WebViewMessageEvent) => {
    let msg: FromRenderer;
    try {
      msg = JSON.parse(e.nativeEvent.data) as FromRenderer;
    } catch {
      return;
    }
    switch (msg.type) {
      case 'ready':
        if (!msg.webgl) {
          setStatus('error');
          setMessage('This device’s web engine has no WebGL 2, which the cinematic preview needs.');
        } else setPageReady(true);
        break;
      case 'preview-ready':
        setStatus('ready');
        callbacks.current.onReady({ bounds: msg.bounds, geometry: msg.geometry });
        break;
      case 'preview-state':
        callbacks.current.onState?.(msg.state);
        break;
      case 'preview-checks':
        callbacks.current.onChecks?.(msg.checks);
        break;
      case 'preview-error':
        setStatus('error');
        setMessage(msg.message);
        callbacks.current.onError?.(msg.message);
        break;
    }
  };

  const height = Math.min(maxHeight, 560);
  return (
    <View style={[styles.frame, { height, aspectRatio: aspect, maxWidth: '100%' }]} testID="commercial-preview">
      <WebView
        ref={web}
        source={{ html: RENDERER_HTML, baseUrl: 'https://renderer.spin3d.app/' }}
        originWhitelist={['*']}
        onMessage={onMessage}
        javaScriptEnabled
        scrollEnabled={false}
        style={styles.web}
        onContentProcessDidTerminate={() => {
          setPageReady(false);
          web.current?.reload();
        }}
      />
      {status !== 'ready' ? (
        <View style={styles.overlay}>
          {status === 'loading' ? <ActivityIndicator color={colors.cyan} /> : null}
          <AppText variant="caption" tone={status === 'error' ? 'danger' : 'secondary'} align="center">
            {status === 'loading' ? 'Loading the product and building the set…' : message}
          </AppText>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  frame: { alignSelf: 'center', borderRadius: radii.lg, overflow: 'hidden', backgroundColor: '#000', borderWidth: 1, borderColor: colors.border },
  web: { flex: 1, backgroundColor: '#000' },
  overlay: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, padding: spacing.lg, backgroundColor: 'rgba(0,0,0,0.6)' },
});
