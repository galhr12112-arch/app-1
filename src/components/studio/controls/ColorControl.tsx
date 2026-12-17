import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui';
import { colors, radii, spacing } from '@/theme';

import { hexToHsl, hslToHex } from './color';
import { Slider } from './Slider';
import { Swatches } from './Swatches';

/** Swatches plus an optional fine-tune (hue / saturation / lightness) editor. */
export function ColorControl({
  label,
  value,
  swatches,
  onChange,
  onCommit,
}: {
  label: string;
  value: string;
  swatches: string[];
  onChange: (c: string) => void;
  onCommit: (c: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [h, s, l] = hexToHsl(value);
  const set = (fn: (hsl: [number, number, number]) => [number, number, number], commit: boolean) => {
    const next = hslToHex(...fn([h, s, l]));
    if (commit) onCommit(next);
    else onChange(next);
  };
  return (
    <View style={{ gap: spacing.xs }}>
      <View style={styles.head}>
        <AppText variant="caption" tone="secondary">
          {label}
        </AppText>
        <Pressable onPress={() => setOpen((o) => !o)} style={styles.custom} accessibilityRole="button" accessibilityLabel={`Fine-tune ${label}`} accessibilityState={{ expanded: open }}>
          <View style={[styles.preview, { backgroundColor: value }]} />
          <AppText variant="caption" tone="muted">
            {value.toUpperCase()}
          </AppText>
        </Pressable>
      </View>
      <Swatches label={label} value={value} options={swatches} onSelect={onCommit} />
      {open ? (
        <View style={styles.editor}>
          <Slider label="Hue" value={h} min={0} max={359} step={1} format={(v) => `${Math.round(v)}°`} onChange={(v) => set(([, ss, ll]) => [v, ss, ll], false)} onCommit={(v) => set(([, ss, ll]) => [v, ss, ll], true)} />
          <Slider label="Saturation" value={s} min={0} max={100} step={1} format={(v) => `${Math.round(v)}%`} onChange={(v) => set(([hh, , ll]) => [hh, v, ll], false)} onCommit={(v) => set(([hh, , ll]) => [hh, v, ll], true)} />
          <Slider label="Lightness" value={l} min={0} max={100} step={1} format={(v) => `${Math.round(v)}%`} onChange={(v) => set(([hh, ss]) => [hh, ss, v], false)} onCommit={(v) => set(([hh, ss]) => [hh, ss, v], true)} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  custom: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
  preview: { width: 14, height: 14, borderRadius: radii.pill, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.borderStrong },
  editor: { gap: spacing.xs, padding: spacing.sm, borderRadius: radii.md, backgroundColor: 'rgba(255,255,255,0.03)' },
});
