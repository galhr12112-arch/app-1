import { BlurView } from 'expo-blur';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';

import { colors, layout, radii, spacing } from '@/theme';

import { AppText } from './AppText';

export interface DialogProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  message?: string;
  children?: ReactNode;
  testID?: string;
}

/** Centered modal dialog that works identically on iOS, Android and web. */
export function Dialog({ visible, onClose, title, message, children, testID }: DialogProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.fill}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Dismiss dialog">
          <BlurView intensity={30} tint="dark" style={StyleSheet.absoluteFill} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]} />
        </Pressable>
        <View style={styles.center} pointerEvents="box-none">
          {visible ? (
            <Animated.View entering={ZoomIn.duration(220).springify().damping(18)} style={styles.card} testID={testID} accessibilityViewIsModal>
              <Animated.View entering={FadeIn.duration(200)} style={{ gap: spacing.xs }}>
                <AppText variant="heading" accessibilityRole="header">
                  {title}
                </AppText>
                {message ? (
                  <AppText variant="body" tone="secondary">
                    {message}
                  </AppText>
                ) : null}
              </Animated.View>
              {children}
            </Animated.View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  card: {
    width: '100%',
    maxWidth: layout.maxContentWidth - 120,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: spacing.xl,
    gap: spacing.lg,
  },
});
