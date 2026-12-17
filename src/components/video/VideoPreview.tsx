import { useVideoPlayer, VideoView } from 'expo-video';
import { StyleSheet, View } from 'react-native';

import { colors, radii } from '@/theme';

/** Looping preview of an exported MP4. Keyed by URI by the caller. */
export function VideoPreview({ uri, aspect, maxHeight }: { uri: string; aspect: number; maxHeight: number }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });
  const height = Math.min(maxHeight, 520);
  return (
    <View style={[styles.frame, { height, aspectRatio: aspect, maxWidth: '100%' }]} testID="video-preview">
      <VideoView player={player} style={styles.video} contentFit="contain" nativeControls />
    </View>
  );
}

const styles = StyleSheet.create({
  video: { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%' },
  frame: { alignSelf: 'center', borderRadius: radii.lg, overflow: 'hidden', backgroundColor: '#000', borderWidth: 1, borderColor: colors.border },
});
