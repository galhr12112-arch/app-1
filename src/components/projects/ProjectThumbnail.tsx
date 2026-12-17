import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors } from '@/theme';

export function ProjectThumbnail({ uri, style, iconSize = 28 }: { uri: string | null; style?: StyleProp<ViewStyle>; iconSize?: number }) {
  return (
    <View style={[styles.wrap, style]}>
      {uri ? (
        <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={180} accessibilityIgnoresInvertColors />
      ) : (
        <LinearGradient colors={['#1B1D2E', '#0E0F18']} style={[StyleSheet.absoluteFill, styles.center]}>
          <View style={styles.iconRing}>
            <Feather name="box" size={iconSize} color={colors.textMuted} />
          </View>
        </LinearGradient>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { overflow: 'hidden', backgroundColor: colors.surface },
  center: { alignItems: 'center', justifyContent: 'center' },
  iconRing: {
    padding: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
  },
});
