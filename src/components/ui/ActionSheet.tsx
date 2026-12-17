import { Feather } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useHaptics } from '@/hooks/useHaptics';
import { colors, layout, radii, spacing } from '@/theme';

import { AppText } from './AppText';

export interface SheetAction {
  key: string;
  label: string;
  icon: keyof typeof Feather.glyphMap;
  destructive?: boolean;
  onPress: () => void;
}

export interface ActionSheetProps {
  visible: boolean;
  title?: string;
  subtitle?: string;
  actions: SheetAction[];
  onClose: () => void;
}

/** Bottom action sheet; consistent across platforms (RN's ActionSheetIOS has no web/Android equivalent). */
export function ActionSheet({ visible, title, subtitle, actions, onClose }: ActionSheetProps) {
  const insets = useSafeAreaInsets();
  const haptics = useHaptics();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close menu">
        <BlurView intensity={24} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]} />
      </Pressable>
      <View style={styles.anchor} pointerEvents="box-none">
        {visible ? (
          <Animated.View
            entering={SlideInDown.springify().damping(20)}
            style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.xs }]}
            testID="action-sheet"
          >
            <View style={styles.handle} />
            {title ? (
              <View style={styles.header}>
                <AppText variant="subheading" numberOfLines={1}>
                  {title}
                </AppText>
                {subtitle ? (
                  <AppText variant="caption" tone="muted" numberOfLines={1}>
                    {subtitle}
                  </AppText>
                ) : null}
              </View>
            ) : null}
            {actions.map((a) => (
              <Pressable
                key={a.key}
                testID={`sheet-action-${a.key}`}
                accessibilityRole="button"
                accessibilityLabel={a.label}
                onPress={() => {
                  haptics.tap();
                  onClose();
                  a.onPress();
                }}
                style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfacePressed }]}
              >
                <View style={[styles.icon, a.destructive && { backgroundColor: colors.dangerSoft }]}>
                  <Feather name={a.icon} size={18} color={a.destructive ? colors.danger : colors.text} />
                </View>
                <AppText variant="bodyMedium" tone={a.destructive ? 'danger' : 'primary'}>
                  {a.label}
                </AppText>
              </Pressable>
            ))}
          </Animated.View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  anchor: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    width: '100%',
    maxWidth: layout.maxContentWidth,
    backgroundColor: colors.surfaceRaised,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.xs,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderStrong,
    marginBottom: spacing.sm,
  },
  header: { paddingHorizontal: spacing.sm, paddingBottom: spacing.sm, gap: 2 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
  },
  icon: {
    width: 38,
    height: 38,
    borderRadius: radii.sm,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
