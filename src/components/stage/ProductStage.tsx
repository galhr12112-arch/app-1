import { Component, Suspense, useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';

import { AppText } from '@/components/ui';
import { colors, radii, spacing } from '@/theme';

import { Canvas } from './fiber';
import { PlaceholderForm, StageScene } from './StageScene';
import { createStageControls } from './stageControls';

export interface ProductStageProps {
  uri: string | null;
  autoRotate: boolean;
  height: number;
}

class StageErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode; resetKey: string; onError: () => void },
  { failed: boolean; key: string }
> {
  state = { failed: false, key: this.props.resetKey };
  static getDerivedStateFromProps(props: { resetKey: string }, state: { key: string; failed: boolean }) {
    return props.resetKey !== state.key ? { failed: false, key: props.resetKey } : null;
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn('3D stage failed, showing 2D fallback', error);
    this.props.onError();
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/**
 * Interactive turntable preview of the product photo.
 * NOTE: this is a photo mounted on a 3D card — NOT a generated 3D model.
 * Image-to-3D generation is planned for Phase 2.
 */
export function ProductStage({ uri, autoRotate, height }: ProductStageProps) {
  const [{ motion, pan }] = useState(createStageControls);
  const [ready, setReady] = useState(false);

  const fallback = (
    <View style={[styles.fallback, { height }]}>
      {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="contain" /> : null}
      <View style={styles.fallbackNote}>
        <Feather name="alert-circle" size={14} color={colors.textSecondary} />
        <AppText variant="caption" tone="secondary">
          3D preview unavailable on this device
        </AppText>
      </View>
    </View>
  );

  return (
    <View style={[styles.wrap, { height }]} {...pan.panHandlers} testID="product-stage" accessibilityLabel="3D product stage. Drag to rotate.">
      <StageErrorBoundary fallback={fallback} resetKey={uri ?? 'none'} onError={() => setReady(true)}>
        <Canvas camera={{ position: [0, 1.5, 4.4], fov: 38 }} onCreated={({ camera }) => {
          camera.lookAt(0, 0.85, 0);
          setReady(true);
        }}>
          <Suspense fallback={<PlaceholderForm />}>
            <StageScene uri={uri} motion={motion} autoRotate={autoRotate} />
          </Suspense>
        </Canvas>
      </StageErrorBoundary>
      {!ready ? (
        <View style={[StyleSheet.absoluteFill, styles.loading]} pointerEvents="none">
          <ActivityIndicator color={colors.cyan} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    borderRadius: radii.xl,
    overflow: 'hidden',
    backgroundColor: '#0A0A12',
    borderWidth: 1,
    borderColor: colors.border,
  },
  loading: { alignItems: 'center', justifyContent: 'center' },
  fallback: { width: '100%', alignItems: 'center', justifyContent: 'flex-end', padding: spacing.md },
  fallbackNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(7,7,11,0.7)',
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radii.pill,
  },
});
