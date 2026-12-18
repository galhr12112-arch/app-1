import { Feather } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui';
import type { QcCheck } from '@/features/commercial/qc';
import { colors, radii, spacing } from '@/theme';

const ICON = { pass: 'check-circle', warn: 'alert-triangle', fail: 'x-octagon' } as const;
const TONE = { pass: colors.success, warn: colors.warning, fail: colors.danger } as const;

/** Automated quality checks, worst first. */
export function QcReportCard({ title, checks, testID }: { title: string; checks: QcCheck[]; testID?: string }) {
  const order = { fail: 0, warn: 1, pass: 2 } as const;
  const sorted = [...checks].sort((a, b) => order[a.level] - order[b.level]);
  const fails = checks.filter((c) => c.level === 'fail').length;
  const warns = checks.filter((c) => c.level === 'warn').length;
  return (
    <View style={styles.card} testID={testID}>
      <AppText variant="bodyMedium">
        {title} · {fails ? `${fails} problem${fails > 1 ? 's' : ''}` : warns ? `${warns} note${warns > 1 ? 's' : ''}` : 'all checks passed'}
      </AppText>
      {sorted.map((c) => (
        <View key={c.id} style={styles.row} testID={`qc-${c.id}-${c.level}`}>
          <Feather name={ICON[c.level]} size={15} color={TONE[c.level]} style={{ marginTop: 2 }} />
          <View style={{ flex: 1 }}>
            <AppText variant="caption" tone="secondary">
              <AppText variant="caption">{c.label}: </AppText>
              {c.detail}
            </AppText>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.xs, padding: spacing.md, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  row: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
});
