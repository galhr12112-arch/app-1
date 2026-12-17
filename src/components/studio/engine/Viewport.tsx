import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Component, type ComponentRef, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import {
  GestureDetector,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
} from 'react-native-gesture-handler';

import { AppText } from '@/components/ui';
import type { GpuCapabilities, StudioEngine } from '@/features/studio/engine';
import type { RenderQuality, SceneDocument } from '@/features/studio/types';
import { colors, radii, spacing } from '@/theme';

import { Canvas } from './fiber';
import { QUALITY } from './quality';
import { SceneContent } from './SceneContent';

class ViewportErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn('3D viewport failed', error);
    this.props.onError();
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export interface ViewportProps {
  engine: StudioEngine;
  doc: SceneDocument;
  photoUri: string | null;
  quality: RenderQuality;
  onCapabilities?: (caps: GpuCapabilities) => void;
  /** Called when a camera gesture ends (the view changed). */
  onViewChanged?: () => void;
  modelUri?: string | null;
  onModelError?: (message: string) => void;
}

const DEFAULT_CAPS: GpuCapabilities = { webgl2: false, floatRenderTargets: false, maxTextureSize: 2048 };

/**
 * Interactive WebGL viewport.
 *  1 finger / mouse drag: orbit · pinch / wheel: zoom · 2 fingers: pan
 */
export function Viewport({ engine, doc, photoUri, quality, onCapabilities, onViewChanged, modelUri, onModelError }: ViewportProps) {
  const [caps, setCaps] = useState<GpuCapabilities | null>(null);
  const [failed, setFailed] = useState(false);
  const height = useRef(400);
  const host = useRef<ComponentRef<typeof View>>(null);
  const profile = QUALITY[quality];

  const onLayout = (e: LayoutChangeEvent) => {
    height.current = e.nativeEvent.layout.height;
  };

  const begin = useCallback(() => engine.interrupt(), [engine]);
  const end = useCallback(() => onViewChanged?.(), [onViewChanged]);

  const orbit = usePanGesture({
    runOnJS: true,
    maxPointers: 1,
    minDistance: 2,
    onActivate: begin,
    onUpdate: (e) => {
      engine.camera.orbit(e.changeX, e.changeY, height.current);
      engine.requestFrame();
    },
    onDeactivate: end,
  });
  const pan = usePanGesture({
    runOnJS: true,
    minPointers: 2,
    onActivate: begin,
    onUpdate: (e) => {
      engine.camera.pan(e.changeX, e.changeY, height.current);
      engine.requestFrame();
    },
    onDeactivate: end,
  });
  const pinch = usePinchGesture({
    runOnJS: true,
    onActivate: begin,
    onUpdate: (e) => {
      engine.camera.zoom(e.scaleChange);
      engine.requestFrame();
    },
    onDeactivate: end,
  });
  const gesture = useSimultaneousGestures(orbit, pan, pinch);

  // Mouse wheel / trackpad zoom in the browser.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = host.current as unknown as HTMLElement | null;
    if (!node?.addEventListener) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      engine.interrupt();
      engine.camera.zoom(Math.exp(-ev.deltaY * 0.0015));
      engine.requestFrame();
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => onViewChanged?.(), 250);
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      node.removeEventListener('wheel', onWheel);
      if (timer) clearTimeout(timer);
    };
  }, [engine, onViewChanged]);

  const fallback = (
    <View style={styles.fallback}>
      {photoUri ? <Image source={{ uri: photoUri }} style={StyleSheet.absoluteFill} contentFit="contain" /> : null}
      <View style={styles.note}>
        <Feather name="alert-circle" size={14} color={colors.textSecondary} />
        <AppText variant="caption" tone="secondary">
          3D viewport unavailable on this device
        </AppText>
      </View>
    </View>
  );

  return (
    <GestureDetector gesture={gesture}>
      <View ref={host} style={styles.wrap} onLayout={onLayout} testID="studio-viewport" accessibilityLabel="3D viewport. Drag to orbit, pinch to zoom, two fingers to pan.">
        <ViewportErrorBoundary fallback={fallback} onError={() => setFailed(true)}>
          <Canvas
            key={quality}
            shadows="soft"
            frameloop="demand"
            dpr={profile.dpr}
            gl={{ antialias: profile.antialias, powerPreference: 'high-performance' }}
            camera={{ position: [0, 1.6, 4.4], fov: doc.camera.view.fov, near: 0.05, far: 60 }}
            onCreated={({ gl }) => {
              const detected: GpuCapabilities = {
                webgl2: gl.capabilities.isWebGL2,
                floatRenderTargets:
                  gl.capabilities.isWebGL2 &&
                  (gl.extensions.has('EXT_color_buffer_float') || gl.extensions.has('EXT_color_buffer_half_float')),
                maxTextureSize: gl.capabilities.maxTextureSize,
              };
              setCaps(detected);
              onCapabilities?.(detected);
            }}
          >
            <SceneContent engine={engine} doc={doc} photoUri={photoUri} quality={profile} caps={caps ?? DEFAULT_CAPS} modelUri={modelUri} onModelError={onModelError} />
          </Canvas>
        </ViewportErrorBoundary>
        {!caps && !failed ? (
          <View style={[StyleSheet.absoluteFill, styles.loading]} pointerEvents="none">
            <ActivityIndicator color={colors.cyan} />
          </View>
        ) : null}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, overflow: 'hidden', backgroundColor: '#0A0A12' },
  loading: { alignItems: 'center', justifyContent: 'center' },
  fallback: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', padding: spacing.md },
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(7,7,11,0.7)',
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radii.pill,
  },
});
