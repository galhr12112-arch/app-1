import { Feather } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, PressableScale } from '@/components/ui';
import { useHaptics } from '@/hooks/useHaptics';
import { colors, gradients, layout, radii, spacing } from '@/theme';

const ICONS: Record<string, keyof typeof Feather.glyphMap> = {
  index: 'aperture',
  library: 'grid',
  profile: 'user',
};

/** Height the floating bar occupies above the bottom safe area; screens pad by this. */
export const TAB_BAR_SPACE = layout.tabBarHeight + spacing.md;

export function TabBar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const haptics = useHaptics();

  return (
    <View style={[styles.host, { paddingBottom: Math.max(insets.bottom, spacing.sm) }]} pointerEvents="box-none">
      <View style={styles.row}>
        <View style={styles.pill}>
          {Platform.OS === 'ios' ? (
            <BlurView intensity={40} tint="dark" style={StyleSheet.absoluteFill} />
          ) : null}
          <View style={[StyleSheet.absoluteFill, styles.pillTint]} />
          {state.routes.map((route, index) => {
            const focused = state.index === index;
            const { options } = descriptors[route.key];
            const label = typeof options.title === 'string' ? options.title : route.name;
            return (
              <Pressable
                key={route.key}
                testID={`tab-${route.name}`}
                accessibilityRole="tab"
                accessibilityState={{ selected: focused }}
                accessibilityLabel={label}
                onPress={() => {
                  const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                  if (!focused && !event.defaultPrevented) {
                    haptics.tap();
                    navigateToTab(route.key);
                  }
                }}
                style={styles.tab}
              >
                <View style={[styles.tabInner, focused && styles.tabFocused]}>
                  <Feather name={ICONS[route.name] ?? 'circle'} size={19} color={focused ? colors.text : colors.textMuted} />
                  {focused ? (
                    <AppText variant="caption" style={{ color: colors.text }}>
                      {label}
                    </AppText>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
        <PressableScale
          testID="tab-create"
          accessibilityRole="button"
          accessibilityLabel="Create project"
          onPress={() => {
            haptics.tap();
            router.push('/new-project');
          }}
          activeScale={0.92}
          style={styles.fab}
        >
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.fabFill}>
            <Feather name="plus" size={26} color="#fff" />
          </LinearGradient>
        </PressableScale>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  host: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center', paddingHorizontal: spacing.lg },
  row: { flexDirection: 'row', gap: spacing.sm, width: '100%', maxWidth: layout.maxContentWidth - 40 },
  pill: {
    flex: 1,
    flexDirection: 'row',
    height: layout.tabBarHeight,
    borderRadius: radii.pill,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: 6,
  },
  pillTint: { backgroundColor: Platform.OS === 'ios' ? 'rgba(17,18,27,0.72)' : 'rgba(17,18,27,0.97)' },
  tab: { flex: 1 },
  tabInner: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: radii.pill,
  },
  tabFocused: { backgroundColor: 'rgba(255,255,255,0.08)' },
  fab: {
    width: layout.tabBarHeight,
    height: layout.tabBarHeight,
    borderRadius: radii.pill,
    shadowColor: colors.accent,
    shadowOpacity: 0.55,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
  },
  fabFill: { flex: 1, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center' },
});
