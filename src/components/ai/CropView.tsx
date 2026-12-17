import { Image } from 'expo-image';
import { useRef, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';

import { colors } from '@/theme';

import { clampBox, initialBox, type Box } from './cropMath';

export interface CropViewProps {
  uri: string;
  imageWidth: number;
  imageHeight: number;
  maxHeight: number;
  /** Called with the box in displayed pixels plus the displayed width (for conversion). */
  onChange: (box: Box, displayWidth: number) => void;
}

/** Square crop box over a photo: drag to move, drag the corner to resize. */
export function CropView({ uri, imageWidth, imageHeight, maxHeight, onChange }: CropViewProps) {
  const [frameW, setFrameW] = useState(0);
  const aspect = imageWidth / imageHeight;
  const dispW = frameW > 0 ? Math.min(frameW, maxHeight * aspect) : 0;
  const dispH = dispW / aspect;
  const [box, setBox] = useState<Box | null>(null);
  const start = useRef<Box | null>(null);
  const current = box ?? (dispW > 0 ? initialBox(dispW, dispH) : null);

  const update = (b: Box) => {
    const next = clampBox(b, dispW, dispH);
    setBox(next);
    onChange(next, dispW);
  };

  const onLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (Math.abs(w - frameW) < 1) return;
    setFrameW(w);
    const dw = Math.min(w, maxHeight * aspect);
    const b = initialBox(dw, dw / aspect);
    setBox(b);
    onChange(b, dw);
  };

  const move = usePanGesture({
    runOnJS: true,
    minDistance: 1,
    onActivate: () => {
      start.current = current;
    },
    onUpdate: (e) => {
      const s = start.current;
      if (s) update({ ...s, x: s.x + e.translationX, y: s.y + e.translationY });
    },
  });
  const resize = usePanGesture({
    runOnJS: true,
    minDistance: 1,
    onActivate: () => {
      start.current = current;
    },
    onUpdate: (e) => {
      const s = start.current;
      if (s) update({ ...s, size: s.size + Math.max(e.translationX, e.translationY) });
    },
  });

  return (
    <View style={styles.frame} onLayout={onLayout}>
      {dispW > 0 && current ? (
        <View style={{ width: dispW, height: dispH }} testID="crop-view">
          <Image source={{ uri }} style={{ width: dispW, height: dispH }} contentFit="fill" />
          {/* Dim outside the crop box */}
          <View pointerEvents="none" style={[styles.shade, { left: 0, top: 0, right: 0, height: current.y }]} />
          <View pointerEvents="none" style={[styles.shade, { left: 0, top: current.y + current.size, right: 0, bottom: 0 }]} />
          <View pointerEvents="none" style={[styles.shade, { left: 0, top: current.y, width: current.x, height: current.size }]} />
          <View pointerEvents="none" style={[styles.shade, { left: current.x + current.size, top: current.y, right: 0, height: current.size }]} />
          <GestureDetector gesture={move}>
            <View style={[styles.box, { left: current.x, top: current.y, width: current.size, height: current.size }]} accessibilityLabel="Crop area. Drag to move." testID="crop-box">
              <View pointerEvents="none" style={[styles.third, { left: '33.3%', top: 0, bottom: 0, width: StyleSheet.hairlineWidth }]} />
              <View pointerEvents="none" style={[styles.third, { left: '66.6%', top: 0, bottom: 0, width: StyleSheet.hairlineWidth }]} />
              <View pointerEvents="none" style={[styles.third, { top: '33.3%', left: 0, right: 0, height: StyleSheet.hairlineWidth }]} />
              <View pointerEvents="none" style={[styles.third, { top: '66.6%', left: 0, right: 0, height: StyleSheet.hairlineWidth }]} />
            </View>
          </GestureDetector>
          <GestureDetector gesture={resize}>
            <View style={[styles.handle, { left: current.x + current.size - 22, top: current.y + current.size - 22 }]} accessibilityLabel="Resize crop area" testID="crop-handle">
              <View style={styles.handleDot} />
            </View>
          </GestureDetector>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { width: '100%', alignItems: 'center' },
  shade: { position: 'absolute', backgroundColor: 'rgba(4,4,8,0.62)' },
  box: { position: 'absolute', borderWidth: 2, borderColor: colors.cyan },
  third: { position: 'absolute', backgroundColor: 'rgba(255,255,255,0.35)' },
  handle: { position: 'absolute', width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  handleDot: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.cyan, borderWidth: 3, borderColor: '#fff' },
});
