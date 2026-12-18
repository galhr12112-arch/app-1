import { Feather } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { useToast } from '@/components/feedback/Toast';
import { QUALITY_LABELS } from '@/components/studio/engine/quality';
import { TAB_BAR_SPACE } from '@/components/navigation/TabBar';
import { AppText, Badge, Button, ConfirmDialog, Screen, SectionHeader, TextField, Toggle } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useHfToken } from '@/features/free/hfToken';
import { usePreferences } from '@/features/preferences/PreferencesProvider';
import { useProjects } from '@/features/projects/ProjectsProvider';
import { LEGAL_URLS } from '@/lib/config';
import { errorMessage } from '@/lib/errors';
import { colors, gradients, radii, spacing } from '@/theme';

type Confirm = 'signOut' | 'deleteAll' | 'deleteAccount' | null;
const RENDER_QUALITIES = ['performance', 'balanced', 'high'] as const;

export default function Profile() {
  const { session, signOut, cloudAvailable, deleteAccount } = useAuth();
  const { prefs, update } = usePreferences();
  const { projects, removeAll } = useProjects();
  const toast = useToast();
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [busy, setBusy] = useState(false);

  const isCloud = session?.mode === 'cloud';
  const email = isCloud ? session.email : null;
  const initials = (email?.[0] ?? 'S').toUpperCase();

  const run = async (fn: () => Promise<void>, success: string) => {
    setBusy(true);
    try {
      await fn();
      toast.show(success);
      setConfirm(null);
    } catch (e) {
      toast.show(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen bottomInset={TAB_BAR_SPACE}>
      <AppText variant="title" style={{ marginBottom: spacing.lg }}>
        Profile
      </AppText>

      <Animated.View entering={FadeInDown.duration(350)} style={styles.account}>
        <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.avatar}>
          <AppText variant="heading" style={{ color: '#fff' }}>
            {initials}
          </AppText>
        </LinearGradient>
        <View style={{ flex: 1, gap: 4 }}>
          <AppText variant="subheading" numberOfLines={1}>
            {email ?? 'On-device studio'}
          </AppText>
          <Badge label={isCloud ? 'Cloud sync on' : 'Stored on this device'} tone={isCloud ? 'success' : 'neutral'} />
        </View>
      </Animated.View>

      <Section title="Preferences" delay={60}>
        <Row
          icon="smartphone"
          label="Haptic feedback"
          detail={Platform.OS === 'web' ? 'Available on iOS and Android' : undefined}
          right={
            <Toggle
              testID="pref-haptics"
              value={prefs.hapticsEnabled}
              onValueChange={(v) => update({ hapticsEnabled: v })}
              accessibilityLabel="Haptic feedback"
            />
          }
        />
        <Row
          icon="rotate-cw"
          label="Auto-rotate new scenes"
          detail="Turntable default for scenes you haven't saved yet"
          right={
            <Toggle
              testID="pref-autorotate"
              value={prefs.autoRotateStage}
              onValueChange={(v) => update({ autoRotateStage: v })}
              accessibilityLabel="Auto-rotate new scenes"
            />
          }
        />
      </Section>

      <Section title="Render quality" delay={100}>
        <View style={styles.quality} accessibilityRole="radiogroup">
          {RENDER_QUALITIES.map((q) => {
            const active = prefs.renderQuality === q;
            return (
              <Pressable
                key={q}
                testID={`quality-${q}`}
                onPress={() => update({ renderQuality: q })}
                accessibilityRole="radio"
                aria-checked={active}
                accessibilityLabel={`${QUALITY_LABELS[q].label}. ${QUALITY_LABELS[q].description}`}
                style={[styles.qualityOption, active && styles.qualityActive]}
              >
                <AppText variant="bodyMedium" tone={active ? 'primary' : 'secondary'}>
                  {QUALITY_LABELS[q].label}
                </AppText>
                <AppText variant="caption" tone="muted">
                  {QUALITY_LABELS[q].description}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      </Section>

      <Section title="Free AI" delay={110}>
        <FreeAiToken />
      </Section>

      <Section title="Account" delay={120}>
        {isCloud ? (
          <Row icon="log-out" label="Sign out" onPress={() => setConfirm('signOut')} testID="profile-signout" />
        ) : (
          <>
            {cloudAvailable ? (
              <Row icon="cloud" label="Sign in or create account" detail="Your device projects stay on this device" onPress={() => signOut()} testID="profile-signin" />
            ) : (
              <Row icon="cloud-off" label="Cloud sync" detail="Not configured in this build" right={<Badge label="Off" />} />
            )}
            <Row icon="log-out" label="Leave on-device mode" detail="Projects are kept for when you return" onPress={() => setConfirm('signOut')} testID="profile-signout" />
          </>
        )}
      </Section>

      <Section title="Data" delay={180}>
        <Row
          icon="trash-2"
          label="Delete all projects"
          detail={`${projects.length} ${projects.length === 1 ? 'project' : 'projects'} ${isCloud ? 'in your account' : 'on this device'}`}
          destructive
          disabled={projects.length === 0}
          onPress={() => setConfirm('deleteAll')}
          testID="profile-delete-all"
        />
        {isCloud ? (
          <Row icon="user-x" label="Delete account" detail="Permanently deletes your account, projects and files" destructive onPress={() => setConfirm('deleteAccount')} testID="profile-delete-account" />
        ) : null}
      </Section>

      <Section title="About" delay={240}>
        <Row icon="map" label="Roadmap" detail="What works today and what’s next" onPress={() => router.push('/roadmap')} testID="profile-roadmap" />
        <Row icon="shield" label="Privacy policy" onPress={() => void Linking.openURL(LEGAL_URLS.privacy)} testID="profile-privacy" />
        <Row icon="life-buoy" label="Help & support" onPress={() => void Linking.openURL(LEGAL_URLS.support)} testID="profile-support" />
        <Row icon="play-circle" label="Replay introduction" onPress={() => update({ onboardingComplete: false })} testID="profile-replay-onboarding" />
        <Row icon="info" label="Version" right={<AppText variant="caption" tone="muted">{Constants.expoConfig?.version ?? '1.0.0'}</AppText>} />
      </Section>

      <ConfirmDialog
        visible={confirm === 'signOut'}
        title={isCloud ? 'Sign out?' : 'Leave on-device mode?'}
        message={isCloud ? 'Your projects stay safely in your account.' : 'Your projects stay on this device and reappear when you continue on this device again.'}
        confirmLabel={isCloud ? 'Sign out' : 'Leave'}
        loading={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={() => run(signOut, isCloud ? 'Signed out' : 'Left on-device mode')}
      />
      <ConfirmDialog
        visible={confirm === 'deleteAll'}
        title="Delete all projects?"
        message={`This permanently deletes ${projects.length} ${projects.length === 1 ? 'project' : 'projects'} and their photos. This can’t be undone.`}
        confirmLabel="Delete all"
        destructive
        loading={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={() => run(removeAll, 'All projects deleted')}
      />
      <ConfirmDialog
        visible={confirm === 'deleteAccount'}
        title="Delete your account?"
        message="This permanently deletes your SPIN3D account, every project, photo, 3D model and video stored in it. This can’t be undone."
        confirmLabel="Delete account"
        destructive
        loading={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={() => run(deleteAccount, 'Account deleted')}
      />
    </Screen>
  );
}

/** Optional free Hugging Face token: more free GPU time for AI 3D and video. Stored only on this device. */
function FreeAiToken() {
  const { token, loaded, save } = useHfToken();
  const toast = useToast();
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async (v: string | null) => {
    setSaving(true);
    try {
      await save(v);
      setValue('');
      toast.show(v ? 'Token saved on this device' : 'Token removed');
    } catch (e) {
      toast.show(errorMessage(e), 'error');
    } finally {
      setSaving(false);
    }
  };
  return (
    <View style={{ padding: spacing.md, gap: spacing.sm }}>
      <AppText variant="caption" tone="secondary">
        AI 3D and video run free on Hugging Face GPUs with a small allowance per device. A free Hugging Face account token (Settings → Access Tokens, “Read”) raises it. No payment involved. It is stored only on this device and sent only to Hugging Face.
      </AppText>
      {loaded && token ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Badge label={`Token saved · ${token.slice(0, 6)}…`} tone="success" />
          <Button label="Remove" size="sm" variant="secondary" loading={saving} onPress={() => void submit(null)} testID="hf-token-remove" />
        </View>
      ) : (
        <>
          <TextField label="Hugging Face token (optional)" value={value} onChangeText={setValue} placeholder="hf_…" autoCapitalize="none" autoCorrect={false} secureTextEntry testID="hf-token-input" />
          <Button label="Save token" size="sm" variant="secondary" disabled={!value.trim()} loading={saving} onPress={() => void submit(value)} style={{ alignSelf: 'flex-start' }} testID="hf-token-save" />
        </>
      )}
    </View>
  );
}

function Section({ title, children, delay }: { title: string; children: ReactNode; delay: number }) {
  return (
    <Animated.View entering={FadeInDown.delay(delay).duration(350)} style={{ marginTop: spacing.xl }}>
      <SectionHeader title={title} />
      <View style={styles.group}>{children}</View>
    </Animated.View>
  );
}

function Row({
  icon,
  label,
  detail,
  right,
  onPress,
  destructive,
  disabled,
  testID,
}: {
  icon: keyof typeof Feather.glyphMap;
  label: string;
  detail?: string;
  right?: ReactNode;
  onPress?: () => void;
  destructive?: boolean;
  disabled?: boolean;
  testID?: string;
}) {
  const content = (
    <>
      <View style={[styles.rowIcon, destructive && { backgroundColor: colors.dangerSoft }]}>
        <Feather name={icon} size={17} color={destructive ? colors.danger : colors.textSecondary} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="bodyMedium" tone={destructive ? 'danger' : 'primary'}>
          {label}
        </AppText>
        {detail ? (
          <AppText variant="caption" tone="muted">
            {detail}
          </AppText>
        ) : null}
      </View>
      {right ?? (onPress ? <Feather name="chevron-right" size={18} color={colors.textMuted} /> : null)}
    </>
  );
  if (!onPress) return <View style={styles.row}>{content}</View>;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfacePressed }, disabled && { opacity: 0.4 }]}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  quality: { gap: spacing.xs, padding: spacing.sm },
  qualityOption: { gap: 2, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border },
  qualityActive: { borderColor: 'rgba(63,216,242,0.45)', backgroundColor: colors.cyanSoft },
  account: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radii.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  avatar: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  group: {
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    minHeight: 60,
  },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: radii.sm,
    backgroundColor: 'rgba(255,255,255,0.05)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
