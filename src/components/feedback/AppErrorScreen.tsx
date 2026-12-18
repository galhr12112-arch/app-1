import { Feather } from '@expo/vector-icons';
import type { ErrorBoundaryProps } from 'expo-router';
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { colors, spacing } from '@/theme';

/**
 * Last-resort screen when a route throws while rendering. Uses only core components so it
 * works even if fonts or providers failed. The project data is untouched by a render error.
 */
export function AppErrorScreen({ error, retry }: ErrorBoundaryProps) {
  if (__DEV__) console.error(error);
  return (
    <View style={styles.root} testID="app-error">
      <View style={styles.icon}>
        <Feather name="alert-triangle" size={26} color={colors.warning} />
      </View>
      <Text style={styles.title}>Something went wrong</Text>
      <Text style={styles.body}>This screen hit an unexpected error. Your projects are safe. Try again, or go back to the studio.</Text>
      <Text style={styles.detail} numberOfLines={3}>
        {error?.message || 'Unknown error'}
      </Text>
      <View style={styles.row}>
        <Text style={[styles.button, styles.primary]} accessibilityRole="button" onPress={() => void retry()}>
          Try again
        </Text>
        <Text style={styles.button} accessibilityRole="button" onPress={() => router.replace('/')}>
          Back to studio
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.md },
  icon: { width: 56, height: 56, borderRadius: 28, backgroundColor: 'rgba(255,181,71,0.12)', alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.text, fontSize: 22, fontWeight: '700', textAlign: 'center' },
  body: { color: colors.textSecondary, fontSize: 15, lineHeight: 22, textAlign: 'center', maxWidth: 340 },
  detail: { color: colors.textMuted, fontSize: 12, textAlign: 'center', maxWidth: 340 },
  row: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  button: { color: colors.text, fontSize: 15, fontWeight: '600', paddingVertical: 12, paddingHorizontal: 18, borderRadius: 14, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  primary: { backgroundColor: colors.accent, borderColor: colors.accent },
});
