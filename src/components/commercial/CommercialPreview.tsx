import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui';
import { CommercialPlayer } from '@/features/commercial/player';
import type { ProductInput } from '@/features/commercial/render';
import { colors, radii, spacing } from '@/theme';

import { previewSize, type CommercialPreviewHandle, type CommercialPreviewProps } from './types';

/** Web: the real commercial plays in a canvas on the page. */
export const CommercialPreview = forwardRef<CommercialPreviewHandle, CommercialPreviewProps>(function CommercialPreview({ input, plan, aspect, maxHeight, onReady, onState, onChecks, onError }, ref) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playerRef = useRef<CommercialPlayer | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [message, setMessage] = useState<string | null>(null);
  const callbacks = useRef({ onReady, onState, onChecks, onError });
  callbacks.current = { onReady, onState, onChecks, onError };
  const [w, h] = previewSize(aspect);

  // Load the product once per input (photo / model / form).
  const inputKey = `${input.doc.product.form}|${input.photoUri ?? ''}|${input.modelUri ?? ''}|${JSON.stringify(input.doc.material)}|${JSON.stringify(input.doc.product.model)}`;
  const inputRef = useRef<ProductInput>(input);
  inputRef.current = input;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let alive = true;
    setStatus('loading');
    const [cw, ch] = previewSize(aspect);
    CommercialPlayer.create(inputRef.current, canvas, cw, ch, (s) => callbacks.current.onState?.(s))
      .then((p) => {
        if (!alive) return p.dispose();
        playerRef.current = p;
        setStatus('ready');
        callbacks.current.onReady({ bounds: p.bounds, geometry: p.geometry });
      })
      .catch((e: unknown) => {
        if (!alive) return;
        const m = e instanceof Error ? e.message : String(e);
        setStatus('error');
        setMessage(m);
        callbacks.current.onError?.(m);
      });
    return () => {
      alive = false;
      playerRef.current?.dispose();
      playerRef.current = null;
    };
    // The aspect only resizes (below); a new product reloads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputKey]);

  useEffect(() => {
    const [cw, ch] = previewSize(aspect);
    playerRef.current?.setSize(cw, ch);
  }, [aspect]);

  useEffect(() => {
    const p = playerRef.current;
    if (!p || !plan || status !== 'ready') return;
    p.setPlan(plan);
    const timer = setTimeout(() => callbacks.current.onChecks?.(p.checks()), 250);
    return () => clearTimeout(timer);
  }, [plan, status]);

  useImperativeHandle(ref, () => ({
    play: () => playerRef.current?.play(),
    pause: () => playerRef.current?.pause(),
    seek: (t: number) => playerRef.current?.seek(t),
  }));

  const height = Math.min(maxHeight, 560);
  return (
    <View style={[styles.frame, { height, aspectRatio: aspect, maxWidth: '100%' }]} testID="commercial-preview">
      <canvas ref={canvasRef} width={w} height={h} style={{ width: '100%', height: '100%', display: 'block' }} data-testid="commercial-canvas" />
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
  overlay: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, padding: spacing.lg, backgroundColor: 'rgba(0,0,0,0.6)' },
});
