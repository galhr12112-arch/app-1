import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';

import { AppText, Badge, IconButton, PressableScale } from '@/components/ui';
import type { Project } from '@/features/projects/types';
import { formatRelative, statusLabel } from '@/lib/format';
import { colors, gradients, radii, spacing } from '@/theme';

import { ProjectThumbnail } from './ProjectThumbnail';

export interface ProjectCardProps {
  project: Project;
  onOpen: () => void;
  onMore: () => void;
  width?: number;
}

/** Portrait tile used in the library grid and the dashboard carousel. */
export function ProjectCard({ project, onOpen, onMore, width }: ProjectCardProps) {
  return (
    <PressableScale
      testID={`project-card-${project.id}`}
      accessibilityRole="button"
      accessibilityLabel={`Open project ${project.name}`}
      onPress={onOpen}
      onLongPress={onMore}
      style={[styles.card, width ? { width } : null]}
    >
      <View style={styles.media}>
        <ProjectThumbnail uri={project.sourceImageUri} style={StyleSheet.absoluteFill} />
        <LinearGradient colors={['rgba(7,7,11,0.55)', 'rgba(7,7,11,0)']} style={styles.fadeTop} pointerEvents="none" />
        <LinearGradient colors={gradients.fadeBottom} style={styles.fade} pointerEvents="none" />
        <View style={styles.badge}>
          <Badge label={statusLabel(project.status)} tone={project.status === 'draft' ? 'neutral' : 'cyan'} />
        </View>
        <IconButton
          testID={`project-more-${project.id}`}
          icon="more-horizontal"
          size={34}
          accessibilityLabel={`More actions for ${project.name}`}
          onPress={onMore}
          style={styles.more}
        />
      </View>
      <View style={styles.meta}>
        <AppText variant="subheading" numberOfLines={1}>
          {project.name}
        </AppText>
        <AppText variant="caption" tone="muted">
          Edited {formatRelative(project.updatedAt)}
        </AppText>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  media: { aspectRatio: 0.92, backgroundColor: colors.surface },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '45%' },
  fadeTop: { position: 'absolute', left: 0, right: 0, top: 0, height: '35%' },
  badge: { position: 'absolute', left: spacing.sm, top: spacing.sm + 6, borderRadius: 999, backgroundColor: 'rgba(7,7,11,0.6)' },
  more: { position: 'absolute', right: spacing.xs, top: spacing.xs, backgroundColor: 'rgba(7,7,11,0.55)' },
  meta: { padding: spacing.sm, paddingTop: spacing.xs + 2, gap: 2 },
});
