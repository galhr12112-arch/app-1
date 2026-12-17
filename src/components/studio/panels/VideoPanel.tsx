import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText, Button } from '@/components/ui';
import type { Project } from '@/features/projects/types';
import { colors, radii, spacing } from '@/theme';

import { Group, Note } from '../controls/Row';

export function VideoPanel({ project, dirty, onCreate }: { project: Project; dirty: boolean; onCreate: () => void }) {
  const videos = project.assets.videos;
  return (
    <View style={{ gap: spacing.lg }}>
      <Group title="CREATE VIDEO">
        <Button label={dirty ? 'Save & create video' : 'Create video'} icon="video" size="md" onPress={onCreate} testID="studio-create-video" />
        <Note>Render a real MP4 from this 3D scene (360° spin, cinematic moves, close-ups) in 9:16, 1:1 or 16:9, or generate an AI video from a frame of it.</Note>
      </Group>
      <Group title={`VIDEOS (${videos.length})`}>
        {videos.length === 0 ? <Note>No videos yet.</Note> : null}
        {videos.slice(0, 8).map((v) => (
          <Pressable key={v.id} style={styles.row} onPress={() => router.push({ pathname: '/video/[id]', params: { id: project.id, play: v.id } })} accessibilityRole="button" accessibilityLabel={`Open video ${v.style}`}>
            <Feather name={v.source === 'ai' ? 'cpu' : 'film'} size={16} color={colors.cyan} />
            <View style={{ flex: 1 }}>
              <AppText variant="bodyMedium" numberOfLines={1}>
                {v.style || (v.source === 'ai' ? 'AI video' : 'Rendered video')}
              </AppText>
              <AppText variant="caption" tone="muted">
                {v.format} · {Math.round(v.durationSec)}s · {v.source === 'ai' ? 'AI' : '3D render'}
              </AppText>
            </View>
            <Feather name="play" size={15} color={colors.textMuted} />
          </Pressable>
        ))}
      </Group>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, padding: spacing.sm, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
});
