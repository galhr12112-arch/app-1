import { useState } from 'react';
import { Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { AppText } from '@/components/ui';
import { BEAT_LABELS } from '@/features/commercial/labels';
import type { Beat, CommercialPlan } from '@/features/commercial/types';
import { colors, radii, spacing } from '@/theme';

const BEAT_COLORS: Record<Beat, string> = {
  opening: '#5B5F86',
  reveal: '#8B6CFF',
  detail: '#3FD8F2',
  showcase: '#5B7CFF',
  hero: '#3DDC97',
};

/**
 * Storyboard timeline: one block per shot, sized by its duration, with the playhead.
 * Tap a block to select it (and jump there); tap the ruler to scrub.
 */
export function Timeline({ plan, time, selected, onSelect, onSeek }: { plan: CommercialPlan; time: number; selected: number; onSelect: (i: number) => void; onSeek: (t: number) => void }) {
  const [width, setWidth] = useState(0);
  const seekAt = (e: GestureResponderEvent) => {
    if (width > 0) onSeek((e.nativeEvent.locationX / width) * plan.duration);
  };
  const head = plan.duration > 0 ? Math.min(1, time / plan.duration) : 0;
  return (
    <View style={{ gap: spacing.xs }}>
      <Pressable onPress={seekAt} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={styles.ruler} accessibilityRole="adjustable" accessibilityLabel="Scrub the commercial" testID="timeline-ruler">
        {Array.from({ length: Math.floor(plan.duration) + 1 }, (_, s) => (
          <View key={s} style={[styles.tick, { left: `${(s / plan.duration) * 100}%` }, s % 5 === 0 && styles.tickMajor]} />
        ))}
        <View style={[styles.head, { left: `${head * 100}%` }]} />
      </Pressable>
      <View style={styles.track}>
        {plan.shots.map((s, i) => (
          <Pressable
            key={s.id}
            onPress={() => {
              onSelect(i);
              onSeek(s.start + 0.01);
            }}
            style={[styles.block, { flex: s.duration, backgroundColor: BEAT_COLORS[s.beat] }, i === selected && styles.blockActive]}
            accessibilityRole="button"
            accessibilityLabel={`Shot ${i + 1}: ${s.label}, ${s.duration.toFixed(1)} seconds`}
            testID={`timeline-shot-${i}`}
          >
            <AppText variant="caption" numberOfLines={1} style={styles.blockText}>
              {i + 1}. {BEAT_LABELS[s.beat]}
            </AppText>
            <AppText variant="caption" numberOfLines={1} style={[styles.blockText, { opacity: 0.75 }]}>
              {s.duration.toFixed(1)}s
            </AppText>
          </Pressable>
        ))}
        <View pointerEvents="none" style={[styles.headLine, { left: `${head * 100}%` }]} />
      </View>
      <View style={styles.times}>
        <AppText variant="caption" tone="muted">
          {time.toFixed(1)}s
        </AppText>
        <AppText variant="caption" tone="muted">
          {plan.duration.toFixed(1)}s
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  ruler: { height: 18, borderRadius: radii.sm, backgroundColor: colors.surfaceRaised, overflow: 'hidden' },
  tick: { position: 'absolute', bottom: 0, width: 1, height: 6, backgroundColor: colors.borderStrong },
  tickMajor: { height: 10, backgroundColor: colors.textMuted },
  head: { position: 'absolute', top: 0, bottom: 0, width: 2, marginLeft: -1, backgroundColor: colors.text },
  track: { flexDirection: 'row', gap: 2, height: 46 },
  block: { borderRadius: radii.sm, paddingHorizontal: 6, paddingVertical: 4, justifyContent: 'center', opacity: 0.72, minWidth: 0 },
  blockActive: { opacity: 1, borderWidth: 2, borderColor: colors.text },
  blockText: { color: '#FFFFFF' },
  headLine: { position: 'absolute', top: -2, bottom: -2, width: 2, marginLeft: -1, backgroundColor: colors.text },
  times: { flexDirection: 'row', justifyContent: 'space-between' },
});
