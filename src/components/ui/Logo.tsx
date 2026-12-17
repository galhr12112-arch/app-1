import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';

import { colors, fonts, gradients } from '@/theme';

import { AppText } from './AppText';

/** Brand mark: a gradient orbit ring around a solid core, plus the wordmark. */
export function LogoMark({ size = 36 }: { size?: number }) {
  const ring = Math.max(2, Math.round(size * 0.09));
  return (
    <LinearGradient
      colors={gradients.brand}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ width: size, height: size, borderRadius: size / 2, padding: ring }}
    >
      <View style={[styles.inner, { borderRadius: size / 2 }]}>
        <View
          style={{
            width: size * 0.34,
            height: size * 0.34,
            borderRadius: size,
            backgroundColor: colors.text,
            transform: [{ translateX: size * 0.1 }, { translateY: -size * 0.08 }],
          }}
        />
      </View>
    </LinearGradient>
  );
}

export function Logo({ size = 32 }: { size?: number }) {
  return (
    <View style={styles.row} accessibilityRole="image" accessibilityLabel="SPIN3D">
      <LogoMark size={size} />
      <AppText style={{ fontFamily: fonts.displayBold, fontSize: size * 0.62, letterSpacing: 1.5, color: colors.text }}>
        SPIN<AppText style={{ fontFamily: fonts.displayBold, fontSize: size * 0.62, color: colors.cyan }}>3D</AppText>
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  inner: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
});
