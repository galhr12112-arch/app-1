import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { AppText, Badge, IconButton, Screen, SectionHeader } from '@/components/ui';
import { PLANNED_CAPABILITIES, SHIPPED_CAPABILITIES, type Capability } from '@/features/roadmap';
import { colors, radii, spacing } from '@/theme';

export default function Roadmap() {
  return (
    <Screen edges={['top', 'bottom']}>
      <View style={styles.top}>
        <IconButton icon="chevron-left" accessibilityLabel="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <AppText variant="subheading">Roadmap</AppText>
        <View style={{ width: 44 }} />
      </View>
      <AppText variant="title">What SPIN3D does today — and what’s next.</AppText>
      <AppText variant="body" tone="secondary" style={{ marginTop: spacing.xs }}>
        We only show features that actually work. Everything below “Planned” is in development.
      </AppText>

      <Group title="Available now" items={SHIPPED_CAPABILITIES} shipped delay={60} />
      <Group title="Planned" items={PLANNED_CAPABILITIES} delay={140} />
    </Screen>
  );
}

function Group({ title, items, shipped, delay }: { title: string; items: Capability[]; shipped?: boolean; delay: number }) {
  return (
    <Animated.View entering={FadeInDown.delay(delay).duration(350)} style={{ marginTop: spacing.xl }}>
      <SectionHeader title={title} />
      <View style={{ gap: spacing.sm }}>
        {items.map((c) => (
          <View key={c.key} style={styles.item}>
            <View style={[styles.icon, shipped && { backgroundColor: 'rgba(61,220,151,0.12)' }]}>
              <Feather name={c.icon} size={18} color={shipped ? colors.success : colors.textSecondary} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="bodyMedium">{c.title}</AppText>
              <AppText variant="caption" tone="muted">
                {c.description}
              </AppText>
            </View>
            <Badge label={shipped ? 'Live' : 'Planned'} tone={shipped ? 'success' : 'accent'} />
          </View>
        ))}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.lg },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: radii.sm,
    backgroundColor: 'rgba(255,255,255,0.05)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
