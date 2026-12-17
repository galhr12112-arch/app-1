import { Feather } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { colors, radii, spacing } from '@/theme';

import { AppText } from './AppText';

export function EmptyState({ icon, title, message, action }: { icon: keyof typeof Feather.glyphMap; title: string; message: string; action?: ReactNode }) {
  return (
    <View style={styles.wrap}>
      <View style={styles.icon}>
        <Feather name={icon} size={26} color={colors.cyan} />
      </View>
      <AppText variant="heading" align="center">
        {title}
      </AppText>
      <AppText variant="body" tone="secondary" align="center" style={{ maxWidth: 300 }}>
        {message}
      </AppText>
      {action ? <View style={{ marginTop: spacing.sm, alignSelf: 'stretch' }}>{action}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xxl, paddingHorizontal: spacing.md },
  icon: {
    width: 64,
    height: 64,
    borderRadius: radii.lg,
    backgroundColor: colors.cyanSoft,
    borderWidth: 1,
    borderColor: 'rgba(63,216,242,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
});
