import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui';
import { applyCreativePreset, CREATIVE_PRESETS, type CreativePresetKey } from '@/features/studio/creativePresets';
import type { StudioDocument } from '@/features/studio/useStudioDocument';
import { colors, radii, spacing } from '@/theme';

import { Group, Note } from '../controls/Row';

/** One-tap advertising looks that set lights, backdrop, material, lens and camera move. */
export function LooksPanel({ studio }: { studio: StudioDocument }) {
  const [applied, setApplied] = useState<CreativePresetKey | null>(null);
  return (
    <View style={{ gap: spacing.lg }}>
      <Group title="CREATIVE PRESETS">
        <View style={styles.grid}>
          {CREATIVE_PRESETS.map((p) => {
            const active = applied === p.key;
            return (
              <Pressable
                key={p.key}
                onPress={() => {
                  studio.commit((d) => applyCreativePreset(d, p.key));
                  setApplied(p.key);
                }}
                style={[styles.card, active && styles.cardActive]}
                accessibilityRole="button"
                aria-selected={active}
                accessibilityLabel={`${p.label}: ${p.tagline}`}
                testID={`look-${p.key}`}
              >
                <LinearGradient colors={[p.swatch[1], p.swatch[0]]} style={styles.swatch} />
                <AppText variant="bodyMedium" numberOfLines={1}>
                  {p.label}
                </AppText>
                <AppText variant="caption" tone="muted" numberOfLines={2}>
                  {p.tagline}
                </AppText>
              </Pressable>
            );
          })}
        </View>
        <Note>A look sets the lighting rig, backdrop gradient, exposure, shadows, lens and depth of field, a camera move with pacing, and the material (generated models keep their scanned materials unless set to Studio material). Every value stays editable, and Undo reverts it.</Note>
      </Group>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  card: { width: '47.5%', flexGrow: 1, gap: 4, padding: spacing.sm, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  cardActive: { borderColor: colors.cyan, backgroundColor: colors.cyanSoft },
  swatch: { height: 44, borderRadius: radii.sm, marginBottom: 4 },
});
