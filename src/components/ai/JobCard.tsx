import { Feather } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { AppText, Button } from '@/components/ui';
import { isActive, type GenerationJob } from '@/features/ai/client';
import { modelLabel } from '@/features/ai/sync';
import { colors, radii, spacing } from '@/theme';

const STATUS_TEXT: Record<GenerationJob['status'], string> = {
  queued: 'Queued at provider',
  running: 'Generating',
  finalizing: 'Saving result',
  succeeded: 'Ready',
  failed: 'Failed',
  canceled: 'Canceled',
};

export interface JobCardProps {
  job: GenerationJob;
  busy?: boolean;
  onCancel?: () => void;
  onRetry?: () => void;
  onUse?: () => void;
  useLabel?: string;
}

export function JobCard({ job, busy, onCancel, onRetry, onUse, useLabel = 'Use in studio' }: JobCardProps) {
  const active = isActive(job.status);
  const tone = job.status === 'succeeded' ? colors.success : job.status === 'failed' ? colors.danger : active ? colors.cyan : colors.textMuted;
  const icon = job.status === 'succeeded' ? 'check-circle' : job.status === 'failed' ? 'alert-triangle' : job.status === 'canceled' ? 'x-circle' : 'loader';
  return (
    <View style={styles.card} testID={`job-${job.status}`}>
      <View style={styles.row}>
        <Feather name={icon} size={16} color={tone} />
        <AppText variant="subheading" style={{ flex: 1 }} numberOfLines={1}>
          {modelLabel(job.model)}
        </AppText>
        <AppText variant="caption" style={{ color: tone }}>
          {STATUS_TEXT[job.status]}
          {active ? ` · ${Math.round(job.progress)}%` : ''}
        </AppText>
      </View>
      {active ? (
        <View style={styles.track} accessibilityRole="progressbar" aria-valuenow={Math.round(job.progress)} aria-valuemin={0} aria-valuemax={100}>
          <View style={[styles.fill, { width: `${Math.max(3, job.progress)}%` }]} />
        </View>
      ) : null}
      {job.error ? (
        <AppText variant="caption" tone="danger" testID="job-error">
          {job.error}
        </AppText>
      ) : null}
      <AppText variant="caption" tone="muted">
        {new Date(job.createdAt).toLocaleString()}
        {active ? ' · Keeps running if you leave this screen' : ''}
      </AppText>
      {(active && onCancel) || ((job.status === 'failed' || job.status === 'canceled') && onRetry) || (job.status === 'succeeded' && onUse) ? (
        <View style={styles.row}>
          {active && onCancel && job.status !== 'finalizing' ? <Button label="Cancel" size="sm" variant="secondary" disabled={busy} onPress={onCancel} testID="job-cancel" /> : null}
          {(job.status === 'failed' || job.status === 'canceled') && onRetry ? <Button label="Retry" icon="refresh-cw" size="sm" variant="secondary" loading={busy} onPress={onRetry} testID="job-retry" /> : null}
          {job.status === 'succeeded' && onUse ? <Button label={useLabel} icon="box" size="sm" onPress={onUse} testID="job-use" /> : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.xs, padding: spacing.md, borderRadius: radii.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.surfaceRaised, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: colors.cyan },
});
