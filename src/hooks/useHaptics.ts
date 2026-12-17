import * as Haptics from 'expo-haptics';
import { useMemo } from 'react';
import { Platform } from 'react-native';

import { usePreferences } from '@/features/preferences/PreferencesProvider';

/** Haptic feedback that respects the user's setting and is a no-op on web. */
export function useHaptics() {
  const { prefs } = usePreferences();
  const enabled = prefs.hapticsEnabled && Platform.OS !== 'web';
  return useMemo(
    () => ({
      tap: () => {
        if (enabled) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      },
      success: () => {
        if (enabled) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      },
      warning: () => {
        if (enabled) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
      },
    }),
    [enabled],
  );
}
