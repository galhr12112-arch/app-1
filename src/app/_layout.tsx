import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { SpaceGrotesk_600SemiBold } from '@expo-google-fonts/space-grotesk/600SemiBold';
import { SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk/700Bold';
import { useFonts } from 'expo-font';
import { DarkTheme, SplashScreen, Stack, ThemeProvider, type Theme } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AppErrorScreen } from '@/components/feedback/AppErrorScreen';
import { ToastProvider } from '@/components/feedback/Toast';
import { AuthProvider, useAuth } from '@/features/auth/AuthProvider';
import { PreferencesProvider, usePreferences } from '@/features/preferences/PreferencesProvider';
import { ProjectsProvider } from '@/features/projects/ProjectsProvider';
import { colors } from '@/theme';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

/** Expo Router renders this when any screen throws during rendering. */
export const ErrorBoundary = AppErrorScreen;

const navTheme: Theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: colors.bg,
    card: colors.bg,
    text: colors.text,
    border: colors.border,
    primary: colors.accent,
  },
};

function RootNavigator() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    SpaceGrotesk_600SemiBold,
    SpaceGrotesk_700Bold,
  });
  const { prefs, isLoading: prefsLoading } = usePreferences();
  const { session, isLoading: authLoading } = useAuth();
  const ready = (fontsLoaded || !!fontError) && !prefsLoading && !authLoading;

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);

  if (!ready) return null;

  const onboarded = prefs.onboardingComplete;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: 'fade' }}>
      <Stack.Protected guard={!onboarded}>
        <Stack.Screen name="onboarding" />
      </Stack.Protected>
      <Stack.Protected guard={onboarded && !session}>
        <Stack.Screen name="auth" />
      </Stack.Protected>
      <Stack.Protected guard={onboarded && !!session}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="studio/[id]" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="generate/[id]" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="video/[id]" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="commercial/[id]" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="new-project" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="roadmap" options={{ animation: 'slide_from_right' }} />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <SafeAreaProvider>
        <ThemeProvider value={navTheme}>
          <PreferencesProvider>
            <AuthProvider>
              <ToastProvider>
                <ProjectsProvider>
                  <StatusBar style="light" />
                  <RootNavigator />
                </ProjectsProvider>
              </ToastProvider>
            </AuthProvider>
          </PreferencesProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
