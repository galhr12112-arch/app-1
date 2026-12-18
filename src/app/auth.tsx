import { Feather } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, View, type TextInputInstance } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { useToast } from '@/components/feedback/Toast';
import { AppText, Button, Card, Logo, Screen, TextField } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { errorMessage } from '@/lib/errors';
import { colors, radii, spacing } from '@/theme';

type Mode = 'signIn' | 'signUp';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 8;

export default function AuthScreen() {
  const { cloudAvailable, signIn, signUp, continueOnDevice } = useAuth();
  const toast = useToast();
  const [mode, setMode] = useState<Mode>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});
  const [busy, setBusy] = useState<'submit' | 'device' | null>(null);
  const passwordRef = useRef<TextInputInstance>(null);

  const submit = async () => {
    const next: typeof errors = {};
    if (!EMAIL_RE.test(email.trim())) next.email = 'Enter a valid email address.';
    if (password.length < MIN_PASSWORD) next.password = `Use at least ${MIN_PASSWORD} characters.`;
    setErrors(next);
    if (next.email || next.password) return;

    setBusy('submit');
    try {
      if (mode === 'signIn') {
        await signIn(email, password);
      } else {
        const { needsConfirmation } = await signUp(email, password);
        if (needsConfirmation) {
          toast.show('Check your inbox to confirm your email, then sign in.', 'info');
          setMode('signIn');
        }
      }
    } catch (e) {
      setErrors({ form: errorMessage(e) });
    } finally {
      setBusy(null);
    }
  };

  const useDevice = async () => {
    setBusy('device');
    try {
      await continueOnDevice();
    } finally {
      setBusy(null);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={['top', 'bottom']} contentStyle={styles.content}>
        <Animated.View entering={FadeInDown.duration(400)} style={styles.hero}>
          <Logo size={34} />
          <AppText variant="title" style={{ marginTop: spacing.xl }}>
            {!cloudAvailable ? 'Your studio\nis ready.' : mode === 'signIn' ? 'Welcome back to\nyour studio.' : 'Create your\nstudio account.'}
          </AppText>
          <AppText variant="body" tone="secondary">
            {cloudAvailable
              ? 'Sign in to sync projects and photos securely across your devices.'
              : 'Your projects will be saved privately on this device.'}
          </AppText>
        </Animated.View>

        {cloudAvailable ? (
          <Animated.View entering={FadeInDown.delay(100).duration(400)} style={{ gap: spacing.lg }}>
            <View style={styles.segment} accessibilityRole="tablist">
              {(['signIn', 'signUp'] as const).map((m) => (
                <Pressable
                  key={m}
                  testID={`auth-mode-${m}`}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: mode === m }}
                  onPress={() => {
                    setMode(m);
                    setErrors({});
                  }}
                  style={[styles.segmentItem, mode === m && styles.segmentActive]}
                >
                  <AppText variant="bodyMedium" tone={mode === m ? 'primary' : 'muted'}>
                    {m === 'signIn' ? 'Sign in' : 'Create account'}
                  </AppText>
                </Pressable>
              ))}
            </View>

            <TextField
              testID="auth-email"
              label="Email"
              value={email}
              onChangeText={setEmail}
              placeholder="you@brand.com"
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              textContentType="emailAddress"
              returnKeyType="next"
              onSubmitEditing={() => passwordRef.current?.focus()}
              error={errors.email}
            />
            <TextField
              ref={passwordRef}
              testID="auth-password"
              label="Password"
              value={password}
              onChangeText={setPassword}
              placeholder={`At least ${MIN_PASSWORD} characters`}
              secureTextEntry
              autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'}
              textContentType={mode === 'signIn' ? 'password' : 'newPassword'}
              returnKeyType="go"
              onSubmitEditing={submit}
              error={errors.password}
            />
            {errors.form ? (
              <View style={styles.formError} accessibilityRole="alert">
                <Feather name="alert-triangle" size={16} color={colors.danger} />
                <AppText variant="caption" tone="danger" style={{ flex: 1 }}>
                  {errors.form}
                </AppText>
              </View>
            ) : null}
            <Button
              testID="auth-submit"
              label={mode === 'signIn' ? 'Sign in' : 'Create account'}
              loading={busy === 'submit'}
              disabled={busy === 'device'}
              onPress={submit}
            />
            <View style={styles.divider}>
              <View style={styles.line} />
              <AppText variant="caption" tone="muted">
                or
              </AppText>
              <View style={styles.line} />
            </View>
          </Animated.View>
        ) : (
          <Animated.View entering={FadeInDown.delay(100).duration(400)}>
            <Card style={{ gap: spacing.sm }}>
              <View style={styles.noticeRow}>
                <Feather name="hard-drive" size={18} color={colors.cyan} />
                <AppText variant="subheading">Private by design</AppText>
              </View>
              <AppText variant="caption" tone="secondary">
                No account and no sign-up. Your photos, 3D scenes and videos are stored only on this device, and the free on-device AI works without uploading anything.
              </AppText>
            </Card>
          </Animated.View>
        )}

        <Animated.View entering={FadeInDown.delay(180).duration(400)} style={{ gap: spacing.sm }}>
          <Button
            testID="auth-device"
            label="Continue on this device"
            icon="smartphone"
            variant={cloudAvailable ? 'secondary' : 'primary'}
            loading={busy === 'device'}
            disabled={busy === 'submit'}
            onPress={useDevice}
          />
          <AppText variant="caption" tone="muted" align="center">
            No account needed. Projects are stored only on this device.
          </AppText>
        </Animated.View>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, justifyContent: 'center', gap: spacing.xl, paddingTop: spacing.xl },
  hero: { gap: spacing.sm },
  segment: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 4,
  },
  segmentItem: { flex: 1, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radii.sm },
  segmentActive: { backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.borderStrong },
  formError: {
    flexDirection: 'row',
    gap: spacing.xs,
    alignItems: 'center',
    padding: spacing.sm,
    borderRadius: radii.sm,
    backgroundColor: colors.dangerSoft,
  },
  divider: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  line: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.borderStrong },
  noticeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
});
