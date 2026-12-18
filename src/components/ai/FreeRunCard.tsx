import { Feather } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { AppText, Button } from '@/components/ui';
import type { FreeAiProgress } from '@/features/free/protocol';
import { colors, radii, spacing } from '@/theme';

/** Live progress of a free generation running on this device or on a free Hugging Face GPU. */
export function FreeRunCard({ title, progress, onCancel }: { title: string; progress: FreeAiProgress | null; onCancel?: () => void }) {
  const pct = progress?.p != null ? Math.round(progress.p * 100) : null;
  return (
    <View style={styles.card} testID="free-run">
      <View style={styles.row}>
        <Feather name="loader" size={16} color={colors.cyan} />
        <AppText variant="subheading" style={{ flex: 1 }} numberOfLines={1}>
          {title}
        </AppText>
        {pct != null ? (
          <AppText variant="caption" style={{ color: colors.cyan }}>
            {pct}%
          </AppText>
        ) : null}
      </View>
      <View style={styles.track} accessibilityRole="progressbar" aria-valuenow={pct ?? 0} aria-valuemin={0} aria-valuemax={100}>
        <View style={[styles.fill, { width: `${Math.max(3, pct ?? 3)}%` }]} />
      </View>
      <AppText variant="caption" tone="secondary" testID="free-run-stage">
        {progress?.stage ?? 'Starting…'}
        {progress?.eta ? ` · about ${Math.round(progress.eta)} s` : ''}
      </AppText>
      <AppText variant="caption" tone="muted">
        Keep this screen open until it finishes.
      </AppText>
      {onCancel ? <Button label="Cancel" size="sm" variant="secondary" onPress={onCancel} style={{ alignSelf: 'flex-start' }} testID="free-run-cancel" /> : null}
    </View>
  );
}

/** A free generation that did not produce a result, with the honest reason. */
export function FreeErrorCard({ message, children }: { message: string; children?: React.ReactNode }) {
  return (
    <View style={[styles.card, { borderColor: 'rgba(255,92,92,0.35)' }]} testID="free-error">
      <View style={styles.row}>
        <Feather name="alert-triangle" size={16} color={colors.danger} />
        <AppText variant="subheading" style={{ flex: 1 }}>
          No result
        </AppText>
      </View>
      <AppText variant="caption" tone="secondary" testID="free-error-message">
        {message}
      </AppText>
      {children ? <View style={[styles.row, { flexWrap: 'wrap' }]}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.xs, padding: spacing.md, borderRadius: radii.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.surfaceRaised, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: colors.cyan },
});
