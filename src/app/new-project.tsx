import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { useToast } from '@/components/feedback/Toast';
import { AppText, Button, IconButton, PressableScale, Screen, TextField } from '@/components/ui';
import { useProjects } from '@/features/projects/ProjectsProvider';
import { errorMessage } from '@/lib/errors';
import type { PickedImage } from '@/features/projects/types';
import { PROJECT_NAME_MAX, suggestProjectName, validateProjectName } from '@/features/projects/validation';
import { useHaptics } from '@/hooks/useHaptics';
import { useImagePicker, type ImageSource } from '@/hooks/useImagePicker';
import { colors, radii, spacing } from '@/theme';

export default function NewProject() {
  const { projects, create } = useProjects();
  const toast = useToast();
  const haptics = useHaptics();
  const picker = useImagePicker();
  const suggested = useMemo(() => suggestProjectName(projects), [projects]);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [image, setImage] = useState<PickedImage | null>(null);
  const [saving, setSaving] = useState(false);

  const choose = async (source: ImageSource) => {
    const result = await picker.pick(source);
    if (result.image) {
      setImage(result.image);
      haptics.tap();
    } else if (result.error) {
      toast.show(result.permissionBlocked ? `${result.error} Enable it in Settings.` : result.error, 'error');
      if (result.permissionBlocked) void picker.openSettings();
    }
  };

  const submit = async () => {
    const validation = validateProjectName(name.trim() ? name : suggested);
    if (!validation.ok) return setNameError(validation.error);
    setSaving(true);
    try {
      const project = await create({ name: validation.value, image });
      haptics.success();
      if (image && !project.sourceImagePath) toast.show('Project created, but the photo upload failed. Try again in the studio.', 'error');
      router.replace(`/studio/${project.id}`);
    } catch (e) {
      toast.show(errorMessage(e), 'error');
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={['top', 'bottom']} contentStyle={{ gap: spacing.xl }}>
        <View style={styles.header}>
          <AppText variant="title">New project</AppText>
          <IconButton icon="x" accessibilityLabel="Close" onPress={() => router.back()} testID="new-project-close" />
        </View>

        <Animated.View entering={FadeInDown.duration(350)}>
          <TextField
            testID="new-project-name"
            label="Project name"
            placeholder={suggested}
            value={name}
            onChangeText={(t) => {
              setName(t);
              if (nameError) setNameError(null);
            }}
            maxLength={PROJECT_NAME_MAX + 10}
            returnKeyType="done"
            error={nameError}
            hint="You can rename it any time."
          />
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(80).duration(350)} style={{ gap: spacing.xs }}>
          <AppText variant="caption" tone="secondary">
            Product photo
          </AppText>
          {image ? (
            <Animated.View entering={FadeIn} style={styles.preview}>
              <Image source={{ uri: image.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
              <View style={styles.previewActions}>
                <Button label="Replace" icon="refresh-cw" size="md" variant="secondary" onPress={() => choose('library')} />
                <IconButton icon="trash-2" tone="danger" accessibilityLabel="Remove photo" onPress={() => setImage(null)} />
              </View>
            </Animated.View>
          ) : (
            <PressableScale
              testID="new-project-pick"
              accessibilityRole="button"
              accessibilityLabel="Choose a product photo from your library"
              onPress={() => choose('library')}
              disabled={picker.busy}
              activeScale={0.98}
              style={styles.drop}
            >
              <View style={styles.dropIcon}>
                <Feather name="upload" size={24} color={colors.cyan} />
              </View>
              <AppText variant="subheading">Upload product photo</AppText>
              <AppText variant="caption" tone="muted" align="center" style={{ maxWidth: 260 }}>
                JPG, PNG or HEIC. Optional — you can add it later in the studio.
              </AppText>
            </PressableScale>
          )}
          {!image && Platform.OS !== 'web' ? (
            <Button label="Take a photo" icon="camera" variant="secondary" size="md" onPress={() => choose('camera')} />
          ) : null}
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(140).duration(350)} style={styles.tips}>
          <AppText variant="overline" tone="muted">
            FOR THE BEST RESULTS
          </AppText>
          {['One product, centred in frame', 'Plain, uncluttered background', 'Soft, even lighting — no harsh shadows'].map((t) => (
            <View key={t} style={styles.tip}>
              <Feather name="check" size={14} color={colors.success} />
              <AppText variant="caption" tone="secondary">
                {t}
              </AppText>
            </View>
          ))}
        </Animated.View>

        <Button testID="new-project-submit" label="Create project" icon="arrow-right" loading={saving} onPress={submit} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: spacing.sm },
  drop: {
    height: 220,
    borderRadius: radii.xl,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(63,216,242,0.35)',
    backgroundColor: 'rgba(63,216,242,0.04)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  dropIcon: {
    width: 56,
    height: 56,
    borderRadius: radii.lg,
    backgroundColor: colors.cyanSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  preview: {
    height: 280,
    borderRadius: radii.xl,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'flex-end',
  },
  previewActions: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: spacing.sm },
  tips: { gap: spacing.xs, padding: spacing.md, borderRadius: radii.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  tip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
});
