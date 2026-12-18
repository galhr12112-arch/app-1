import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { AppText, Button, Dialog } from '@/components/ui';
import { LEGAL_URLS } from '@/lib/config';
import { spacing } from '@/theme';

/**
 * Explicit permission before a photo or frame is sent to a third-party AI service
 * (App Store Review Guideline 5.1.2(i)). Asked once per device; on-device features never ask.
 */
export type AiRecipient = 'huggingface' | 'cloud';
const KEYS: Record<AiRecipient, string> = { huggingface: 'spin3d.consent.thirdPartyAi.v1', cloud: 'spin3d.consent.cloudAi.v1' };
const TEXT: Record<AiRecipient, { title: string; message: string }> = {
  huggingface: {
    title: 'Send this image to Hugging Face?',
    message:
      "Free AI GPU models run on Hugging Face's servers. To generate, SPIN3D sends the cropped product photo (or a frame rendered from your scene) and your prompt to Hugging Face, Inc., which runs the selected model (TRELLIS.2, Hunyuan3D 2, Stable Fast 3D or LTX-Video). No account details are sent. On-device features never upload anything.",
  },
  cloud: {
    title: 'Send this image to the AI provider?',
    message:
      'Cloud API generation sends the cropped product photo (or a frame rendered from your scene) and your prompt, through the SPIN3D server, to the selected AI provider (fal.ai or Meshy). No account details are sent to the provider.',
  },
};

export function useThirdPartyAiConsent() {
  const [asking, setAsking] = useState<AiRecipient | null>(null);
  const pending = useRef<((ok: boolean) => void) | null>(null);
  const granted = useRef<Partial<Record<AiRecipient, boolean>>>({});

  useEffect(() => {
    for (const r of Object.keys(KEYS) as AiRecipient[]) {
      AsyncStorage.getItem(KEYS[r]).then(
        (v) => (granted.current[r] = v === '1'),
        () => undefined,
      );
    }
  }, []);

  /** Resolves true if the person has agreed (now or before) to send images to this recipient. */
  const ensure = useCallback(async (recipient: AiRecipient = 'huggingface') => {
    if (granted.current[recipient]) return true;
    if ((await AsyncStorage.getItem(KEYS[recipient]).catch(() => null)) === '1') {
      granted.current[recipient] = true;
      return true;
    }
    return new Promise<boolean>((resolve) => {
      pending.current = resolve;
      setAsking(recipient);
    });
  }, []);

  const answer = (ok: boolean) => {
    const recipient = asking;
    setAsking(null);
    if (ok && recipient) {
      granted.current[recipient] = true;
      void AsyncStorage.setItem(KEYS[recipient], '1').catch(() => undefined);
    }
    pending.current?.(ok);
    pending.current = null;
  };
  const text = TEXT[asking ?? 'huggingface'];

  const dialog = (
    <Dialog
      visible={!!asking}
      onClose={() => answer(false)}
      title={text.title}
      message={text.message}
      testID="ai-consent"
    >
      <View style={styles.col}>
        <Button label="Allow and continue" onPress={() => answer(true)} testID="ai-consent-allow" />
        <Button label="Not now" variant="secondary" onPress={() => answer(false)} testID="ai-consent-deny" />
        <AppText variant="caption" tone="muted" align="center" onPress={() => void Linking.openURL(LEGAL_URLS.privacy)} accessibilityRole="link">
          Privacy policy
        </AppText>
      </View>
    </Dialog>
  );

  return { ensure, dialog };
}

const styles = StyleSheet.create({ col: { gap: spacing.sm } });
