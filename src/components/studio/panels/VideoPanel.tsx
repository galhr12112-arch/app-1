import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText, Button } from '@/components/ui';
import type { Project } from '@/features/projects/types';
import { colors, radii, spacing } from '@/theme';

import { Group, Note } from '../controls/Row';

export function VideoPanel({ project, dirty, onCreate, onCommercial }: { project: Project; dirty: boolean; onCreate: () => void; onCommercial: () => void }) {
  const videos = project.assets.videos;
  return (
    <View style={{ gap: spacing.lg }}>
      <Group title="CINEMATIC COMMERCIAL">
        <Button label={dirty ? 'Save & direct a commercial' : 'Direct a commercial'} icon="film" size="md" onPress={onCommercial} testID="studio-create-commercial" />
        <Note>A planned multi-shot advert (opening, reveal, close-ups, showcase, hero shot) in one of five styled sets, with its own lighting, effects, depth of field and motion blur. Preview it live, edit the shots, then export 1080p MP4.</Note>
      </Group>
      <Group title="SIMPLE VIDEO">
        <Button label={dirty ? 'Save & create video' : 'Create video'} icon="video" size="md" variant="secondary" onPress={onCreate} testID="studio-create-video" />
        <Note>One camera move of this studio scene (spin, orbit, close-up) as an MP4, or an AI video generated from a frame of it.</Note>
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
