import { StyleSheet, View } from 'react-native';

import { colors, radii } from '@/theme';

import { AppText } from './AppText';

type Tone = 'accent' | 'cyan' | 'neutral' | 'success';

const tones: Record<Tone, { bg: string; fg: string; border: string }> = {
  accent: { bg: colors.accentSoft, fg: '#B9A6FF', border: 'rgba(139,108,255,0.3)' },
  cyan: { bg: colors.cyanSoft, fg: colors.cyan, border: 'rgba(63,216,242,0.28)' },
  neutral: { bg: 'rgba(255,255,255,0.05)', fg: colors.textSecondary, border: colors.border },
  success: { bg: 'rgba(61,220,151,0.12)', fg: colors.success, border: 'rgba(61,220,151,0.3)' },
};

export function Badge({ label, tone = 'neutral' }: { label: string; tone?: Tone }) {
  const t = tones[tone];
  return (
    <View style={[styles.badge, { backgroundColor: t.bg, borderColor: t.border }]}>
      <AppText variant="overline" style={{ color: t.fg, fontSize: 10 }}>
        {label.toUpperCase()}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
});
