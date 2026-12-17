import { Pressable, StyleSheet, View } from 'react-native';

import { colors, radii, spacing } from '@/theme';

export function Swatches({ value, options, onSelect, label }: { value: string; options: string[]; onSelect: (c: string) => void; label: string }) {
  return (
    <View style={styles.row} accessibilityLabel={label}>
      {options.map((c) => {
        const active = c.toLowerCase() === value.toLowerCase();
        return (
          <Pressable
            key={c}
            onPress={() => onSelect(c)}
            accessibilityRole="button"
            accessibilityLabel={`${label} ${c}`}
            aria-selected={active}
            style={[styles.ring, active && styles.ringActive]}
            hitSlop={4}
          >
            <View style={[styles.dot, { backgroundColor: c }]} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  ring: { padding: 3, borderRadius: radii.pill, borderWidth: 2, borderColor: 'transparent' },
  ringActive: { borderColor: colors.cyan },
  dot: { width: 26, height: 26, borderRadius: radii.pill, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.25)' },
});
