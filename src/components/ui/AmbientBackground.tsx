import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';

import { colors } from '@/theme';

/** Soft, static colour fields behind content. Cheap to render (no blur filters). */
export function AmbientBackground() {
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }]} pointerEvents="none">
      <LinearGradient
        colors={['rgba(139,108,255,0.20)', 'rgba(139,108,255,0)']}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.6, y: 0.45 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={['rgba(63,216,242,0)', 'rgba(63,216,242,0.07)']}
        start={{ x: 0.2, y: 0.5 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}
