import { Feather } from '@expo/vector-icons';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui';
import { colors, radii, spacing } from '@/theme';

type Icon = keyof typeof Feather.glyphMap;

export interface ChipOption<K extends string> {
  key: K;
  label: string;
  icon?: Icon;
  swatch?: string;
}

/** Single-select chip row (presets, forms, angles…). */
export function ChipGroup<K extends string>({
  options,
  value,
  onSelect,
  label,
  scroll,
  testIDPrefix,
}: {
  options: ChipOption<K>[];
  value: K | null;
  onSelect: (k: K) => void;
  label: string;
  scroll?: boolean;
  testIDPrefix?: string;
}) {
  const chips = options.map((o) => {
    const active = o.key === value;
    return (
      <Pressable
        key={o.key}
        testID={testIDPrefix ? `${testIDPrefix}-${o.key}` : undefined}
        onPress={() => onSelect(o.key)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${o.label}`}
        aria-selected={active}
        style={[styles.chip, active && styles.active]}
      >
        {o.swatch ? <View style={[styles.swatch, { backgroundColor: o.swatch }]} /> : null}
        {o.icon ? <Feather name={o.icon} size={14} color={active ? colors.cyan : colors.textSecondary} /> : null}
        <AppText variant="caption" tone={active ? 'primary' : 'secondary'}>
          {o.label}
        </AppText>
      </Pressable>
    );
  });
  if (scroll) {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {chips}
      </ScrollView>
    );
  }
  return <View style={[styles.row, styles.wrap]}>{chips}</View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.xs },
  wrap: { flexWrap: 'wrap' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  active: { borderColor: 'rgba(63,216,242,0.45)', backgroundColor: colors.cyanSoft },
  swatch: { width: 14, height: 14, borderRadius: radii.pill, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.3)' },
});
