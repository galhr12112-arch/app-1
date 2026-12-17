import { Feather } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, useWindowDimensions, View, type ListViewToken } from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AmbientBackground, AppText, Button, Logo } from '@/components/ui';
import { usePreferences } from '@/features/preferences/PreferencesProvider';
import { colors, gradients, layout, radii, spacing } from '@/theme';

interface Slide {
  key: string;
  icon: keyof typeof Feather.glyphMap;
  eyebrow: string;
  title: string;
  body: string;
}

const SLIDES: Slide[] = [
  {
    key: 'capture',
    icon: 'camera',
    eyebrow: 'Start with a photo',
    title: 'Your product,\non its own stage.',
    body: 'Upload one product photo and SPIN3D builds a project around it — organised, saved and ready to iterate on.',
  },
  {
    key: 'stage',
    icon: 'rotate-cw',
    eyebrow: '3D studio',
    title: 'Spin it.\nLight it. Frame it.',
    body: 'Orbit, zoom and light your product in real time. Choose metal, glass or fabric finishes and animate cinematic camera moves.',
  },
  {
    key: 'roadmap',
    icon: 'zap',
    eyebrow: 'AI & video',
    title: 'From photo to\ncinematic ad.',
    body: 'Turn a product photo into a real 3D model with AI (cloud account), apply a creative look, and export ad-ready videos for TikTok, Reels and YouTube.',
  },
];

function OrbitVisual({ icon, size }: { icon: Slide['icon']; size: number }) {
  const spin = useSharedValue(0);
  useEffect(() => {
    spin.set(withRepeat(withTiming(360, { duration: 14000, easing: Easing.linear }), -1, false));
  }, [spin]);
  const ringStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.get()}deg` }] }));
  const counterStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${-spin.get() * 1.6}deg` }] }));

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <LinearGradient
        colors={['rgba(139,108,255,0.35)', 'rgba(63,216,242,0)']}
        style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2 }}
      />
      <Animated.View style={[styles.ring, { width: size * 0.92, height: size * 0.92, borderRadius: size }, ringStyle]}>
        <View style={[styles.satellite, { backgroundColor: colors.cyan, top: -5 }]} />
      </Animated.View>
      <Animated.View
        style={[styles.ring, { width: size * 0.66, height: size * 0.66, borderRadius: size, borderStyle: 'dashed' }, counterStyle]}
      >
        <View style={[styles.satellite, { backgroundColor: colors.accent, bottom: -5, width: 8, height: 8 }]} />
      </Animated.View>
      <LinearGradient
        colors={gradients.brand}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ width: size * 0.38, height: size * 0.38, borderRadius: radii.xl, padding: 1.5 }}
      >
        <View style={styles.core}>
          <Feather name={icon} size={size * 0.13} color={colors.text} />
        </View>
      </LinearGradient>
    </View>
  );
}

export default function Onboarding() {
  const { width, height } = useWindowDimensions();
  const { update } = usePreferences();
  const [index, setIndex] = useState(0);
  const list = useRef<FlatList<Slide>>(null);
  const visualSize = Math.min(width * 0.72, height * 0.36, 320);
  const isLast = index === SLIDES.length - 1;

  const onViewable = useCallback(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    const first = viewableItems[0];
    if (first?.index != null) setIndex(first.index);
  }, []);

  const finish = () => update({ onboardingComplete: true });
  const next = () => {
    if (isLast) return void finish();
    // Advance immediately so rapid taps never lag behind the scroll animation.
    const target = index + 1;
    setIndex(target);
    list.current?.scrollToIndex({ index: target, animated: true });
  };

  return (
    <View style={styles.root}>
      <AmbientBackground />
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <Logo size={28} />
          {!isLast ? (
            <Pressable onPress={finish} hitSlop={12} accessibilityRole="button" accessibilityLabel="Skip introduction" testID="onboarding-skip">
              <AppText variant="bodyMedium" tone="secondary">
                Skip
              </AppText>
            </Pressable>
          ) : null}
        </View>

        <FlatList
          ref={list}
          data={SLIDES}
          keyExtractor={(s) => s.key}
          horizontal
          pagingEnabled
          bounces={false}
          showsHorizontalScrollIndicator={false}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          renderItem={({ item }) => (
            <View style={[styles.slide, { width }]}>
              <View style={styles.visual}>
                <OrbitVisual icon={item.icon} size={visualSize} />
              </View>
              <View style={styles.copy}>
                <AppText variant="overline" tone="accent">
                  {item.eyebrow.toUpperCase()}
                </AppText>
                <AppText variant="hero" style={{ fontSize: width < 380 ? 34 : 40 }}>
                  {item.title}
                </AppText>
                <AppText variant="body" tone="secondary">
                  {item.body}
                </AppText>
              </View>
            </View>
          )}
        />

        <Animated.View entering={FadeInDown.delay(150)} style={styles.footer}>
          <View style={styles.dots} accessibilityLabel={`Step ${index + 1} of ${SLIDES.length}`}>
            {SLIDES.map((s, i) => (
              <View key={s.key} style={[styles.dot, i === index && styles.dotActive]} />
            ))}
          </View>
          <Button
            testID="onboarding-next"
            label={isLast ? 'Enter the studio' : 'Continue'}
            icon={isLast ? 'arrow-right' : undefined}
            onPress={next}
          />
        </Animated.View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: layout.screenPadding,
    paddingVertical: spacing.sm,
  },
  slide: { flex: 1, paddingHorizontal: layout.screenPadding },
  visual: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  copy: { gap: spacing.sm, paddingBottom: spacing.lg, maxWidth: layout.maxContentWidth, alignSelf: 'center', width: '100%' },
  footer: {
    paddingHorizontal: layout.screenPadding,
    paddingBottom: spacing.sm,
    gap: spacing.lg,
    width: '100%',
    maxWidth: layout.maxContentWidth,
    alignSelf: 'center',
  },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.borderStrong },
  dotActive: { width: 22, backgroundColor: colors.cyan },
  ring: {
    position: 'absolute',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
  },
  satellite: { position: 'absolute', width: 10, height: 10, borderRadius: 5 },
  core: {
    flex: 1,
    borderRadius: radii.xl - 1,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
