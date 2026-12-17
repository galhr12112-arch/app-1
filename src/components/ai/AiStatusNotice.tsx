import { Feather } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { AppText, Button } from '@/components/ui';
import type { AiError, ProviderModelInfo } from '@/features/ai/client';
import { colors, radii, spacing } from '@/theme';

/**
 * Honest service state: explains exactly what is missing (cloud sign-in, deployed
 * function, provider secrets) instead of pretending AI is available.
 */
export function AiStatusNotice({ cloud, error, providers, kind, onRetry }: { cloud: boolean; error: AiError | null; providers: ProviderModelInfo[] | null; kind: 'model' | 'video'; onRetry?: () => void }) {
  let title: string | null = null;
  let body: string | null = null;
  if (!cloud) {
    title = 'AI generation needs a cloud account';
    body = 'Generation runs on the SPIN3D backend (a Supabase Edge Function), which keeps the AI provider keys off your device. This device is in on-device mode: sign in with a cloud account to generate.';
  } else if (error) {
    title = error.code === 'function_unavailable' ? 'AI service not deployed' : 'AI service unavailable';
    body = error.message;
  } else if (providers && !providers.some((p) => p.configured)) {
    const secrets = [...new Set(providers.map((p) => p.secretName))].join(' or ');
    title = 'No AI provider configured';
    body = `The ai-generate function is deployed, but no ${kind === 'model' ? 'image-to-3D' : 'video'} provider key is set. The server operator must set ${secrets} as a function secret.`;
  }
  if (!title) return null;
  return (
    <View style={styles.box} testID="ai-status-notice">
      <View style={{ flexDirection: 'row', gap: spacing.xs, alignItems: 'center' }}>
        <Feather name="alert-circle" size={16} color={colors.warning} />
        <AppText variant="subheading" style={{ flex: 1 }}>
          {title}
        </AppText>
      </View>
      <AppText variant="caption" tone="secondary">
        {body}
      </AppText>
      {cloud && onRetry ? <Button label="Check again" size="sm" variant="secondary" icon="refresh-cw" onPress={onRetry} style={{ alignSelf: 'flex-start' }} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: spacing.xs, padding: spacing.md, borderRadius: radii.lg, backgroundColor: 'rgba(255,181,71,0.08)', borderWidth: 1, borderColor: 'rgba(255,181,71,0.3)' },
});
