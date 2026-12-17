import { useRef, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, usePanGesture, useSimultaneousGestures, useTapGesture } from 'react-native-gesture-handler';

import { AppText } from '@/components/ui';
import { colors, radii } from '@/theme';

export interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Live updates while dragging (not an undo step). */
  onChange: (v: number) => void;
  /** Final value when the finger lifts (one undo step). */
  onCommit: (v: number) => void;
  format?: (v: number) => string;
  disabled?: boolean;
  testID?: string;
}

const THUMB = 22;

export function Slider({ label, value, min, max, step = 0.01, onChange, onCommit, format, disabled, testID }: SliderProps) {
  const [width, setWidth] = useState(0);
  const widthRef = useRef(0);
  const last = useRef(value);
  const dragging = useRef(false);
  const range = max - min || 1;
  const ratio = Math.min(1, Math.max(0, (value - min) / range));

  const quantize = (v: number) => {
    const q = Math.round((v - min) / step) * step + min;
    return Number(Math.min(max, Math.max(min, q)).toFixed(4));
  };
  const fromX = (x: number) => quantize(min + (Math.min(Math.max(x - THUMB / 2, 0), Math.max(1, widthRef.current - THUMB)) / Math.max(1, widthRef.current - THUMB)) * range);
  const emit = (x: number) => {
    const v = fromX(x);
    if (v !== last.current) {
      last.current = v;
      onChange(v);
    }
  };

  const pan = usePanGesture({
    runOnJS: true,
    enabled: !disabled,
    activeOffsetX: [-4, 4],
    failOffsetY: [-12, 12],
    onActivate: (e) => {
      dragging.current = true;
      last.current = value;
      emit(e.x);
    },
    onUpdate: (e) => emit(e.x),
    onDeactivate: () => onCommit(last.current),
    onFinalize: () => {
      // Released after a drag: let a trailing tap event see the flag first.
      setTimeout(() => {
        dragging.current = false;
      }, 0);
    },
  });
  const tap = useTapGesture({
    runOnJS: true,
    enabled: !disabled,
    onActivate: (e) => {
      if (dragging.current) return;
      const v = fromX(e.x);
      last.current = v;
      onChange(v);
      onCommit(v);
    },
  });
  const gesture = useSimultaneousGestures(pan, tap);

  const onLayout = (e: LayoutChangeEvent) => {
    widthRef.current = e.nativeEvent.layout.width;
    setWidth(e.nativeEvent.layout.width);
  };

  const nudge = (dir: 1 | -1) => {
    const inc = Math.max(step, range / 20);
    const v = quantize(value + dir * inc);
    onChange(v);
    onCommit(v);
  };

  const shown = format ? format(value) : value.toFixed(2);
  const travel = Math.max(0, width - THUMB);

  return (
    <View style={[styles.wrap, disabled && { opacity: 0.4 }]}>
      <View style={styles.labelRow}>
        <AppText variant="caption" tone="secondary">
          {label}
        </AppText>
        <AppText variant="caption" tone="muted" style={styles.value}>
          {shown}
        </AppText>
      </View>
      <GestureDetector gesture={gesture}>
        <View
          style={styles.hit}
          onLayout={onLayout}
          testID={testID}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={label}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          aria-valuetext={shown}
          accessibilityState={{ disabled }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => nudge(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
        >
          <View style={styles.track}>
            <View style={[styles.fill, { width: THUMB / 2 + ratio * travel }]} />
          </View>
          <View style={[styles.thumb, { transform: [{ translateX: ratio * travel }] }]} />
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 2 },
  labelRow: { flexDirection: 'row', justifyContent: 'space-between' },
  value: { fontVariant: ['tabular-nums'] },
  hit: { height: 34, justifyContent: 'center' },
  track: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.10)', overflow: 'hidden' },
  fill: { height: 4, backgroundColor: colors.accent },
  thumb: {
    position: 'absolute',
    left: 0,
    width: THUMB,
    height: THUMB,
    borderRadius: radii.pill,
    backgroundColor: '#FFFFFF',
    borderWidth: 3,
    borderColor: colors.accent,
  },
});
