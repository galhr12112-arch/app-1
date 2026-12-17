import { Feather } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { useToast } from '@/components/feedback/Toast';
import { useProjectActions } from '@/components/projects/useProjectActions';
import { ProductStage } from '@/components/stage/ProductStage';
import { AppText, Badge, Button, Card, EmptyState, IconButton, Screen, SectionHeader } from '@/components/ui';
import { usePreferences } from '@/features/preferences/PreferencesProvider';
import { useProject, useProjects } from '@/features/projects/ProjectsProvider';
import { errorMessage } from '@/lib/errors';
import { PLANNED_CAPABILITIES } from '@/features/roadmap';
import { useHaptics } from '@/hooks/useHaptics';
import { useImagePicker, type ImageSource } from '@/hooks/useImagePicker';
import { formatRelative, statusLabel } from '@/lib/format';
import { colors, layout, radii, spacing } from '@/theme';

export default function Studio() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const project = useProject(id);
  const { isLoading, setSourceImage, storage } = useProjects();
  const { prefs, update } = usePreferences();
  const { width } = useWindowDimensions();
  const toast = useToast();
  const haptics = useHaptics();
  const picker = useImagePicker();
  const [uploading, setUploading] = useState(false);
  const actions = useProjectActions({ showOpen: false, onDeleted: () => (router.canGoBack() ? router.back() : router.replace('/')) });

  const stageHeight = Math.round(Math.min(width, layout.maxContentWidth) * 1.05);

  if (!project) {
    return (
      <Screen scroll={false} edges={['top', 'bottom']} contentStyle={{ justifyContent: 'center' }}>
        {isLoading ? (
          <ActivityIndicator color={colors.cyan} />
        ) : (
          <EmptyState
            icon="alert-circle"
            title="Project not found"
            message="It may have been deleted, or it belongs to a different account."
            action={<Button label="Back to studio" onPress={() => router.replace('/')} />}
          />
        )}
      </Screen>
    );
  }

  const choose = async (source: ImageSource) => {
    const result = await picker.pick(source);
    if (!result.image) {
      if (result.error) {
        toast.show(result.permissionBlocked ? `${result.error} Enable it in Settings.` : result.error, 'error');
        if (result.permissionBlocked) void picker.openSettings();
      }
      return;
    }
    setUploading(true);
    try {
      await setSourceImage(project.id, result.image);
      haptics.success();
      toast.show(storage === 'cloud' ? 'Photo uploaded' : 'Photo saved');
    } catch (e) {
      toast.show(errorMessage(e), 'error');
    } finally {
      setUploading(false);
    }
  };

  const hasPhoto = !!project.sourceImageUri;

  return (
    <Screen edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <IconButton icon="chevron-left" accessibilityLabel="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} testID="studio-back" />
        <Pressable
          style={styles.titleWrap}
          onPress={() => actions.startRename(project)}
          accessibilityRole="button"
          accessibilityLabel={`Project name ${project.name}. Tap to rename.`}
          testID="studio-title"
        >
          <AppText variant="subheading" numberOfLines={1} style={{ flexShrink: 1 }}>
            {project.name}
          </AppText>
          <Feather name="edit-2" size={13} color={colors.textMuted} />
        </Pressable>
        <IconButton icon="more-horizontal" accessibilityLabel="Project actions" onPress={() => actions.open(project)} testID="studio-more" />
      </View>

      <Animated.View entering={FadeInDown.duration(400)}>
        <ProductStage uri={project.sourceImageUri} autoRotate={prefs.autoRotateStage} height={stageHeight} />
        <View style={styles.stageOverlayTop} pointerEvents="none">
          <Badge label="Photo preview" tone="neutral" />
        </View>
        {uploading ? (
          <View style={[StyleSheet.absoluteFill, styles.uploading]}>
            <ActivityIndicator color={colors.cyan} />
            <AppText variant="caption" tone="secondary">
              {storage === 'cloud' ? 'Uploading photo…' : 'Saving photo…'}
            </AppText>
          </View>
        ) : null}
      </Animated.View>

      <View style={styles.controls}>
        <Chip
          icon="rotate-cw"
          label="Auto-rotate"
          active={prefs.autoRotateStage}
          onPress={() => update({ autoRotateStage: !prefs.autoRotateStage })}
          testID="studio-autorotate"
        />
        <AppText variant="caption" tone="muted" style={{ flexShrink: 1 }}>
          Drag the stage to spin
        </AppText>
      </View>

      <Animated.View entering={FadeInDown.delay(80).duration(400)} style={styles.section}>
        {hasPhoto ? (
          <View style={styles.row}>
            <Button
              testID="studio-replace-photo"
              label="Replace photo"
              icon="image"
              variant="secondary"
              size="md"
              disabled={uploading || picker.busy}
              onPress={() => choose('library')}
              style={{ flex: 1 }}
            />
            {Platform.OS !== 'web' ? (
              <Button label="Camera" icon="camera" variant="secondary" size="md" disabled={uploading || picker.busy} onPress={() => choose('camera')} style={{ flex: 1 }} />
            ) : null}
          </View>
        ) : (
          <Card style={{ gap: spacing.md }}>
            <View style={{ gap: 4 }}>
              <AppText variant="subheading">Add your product photo</AppText>
              <AppText variant="caption" tone="secondary">
                It appears on the turntable above and becomes the source for future 3D generation.
              </AppText>
            </View>
            <Button testID="studio-upload-photo" label="Upload photo" icon="upload" loading={uploading} disabled={picker.busy} onPress={() => choose('library')} />
            {Platform.OS !== 'web' ? (
              <Button label="Take a photo" icon="camera" variant="secondary" size="md" disabled={uploading || picker.busy} onPress={() => choose('camera')} />
            ) : null}
          </Card>
        )}
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(140).duration(400)} style={styles.section}>
        <SectionHeader title="Generate" />
        <Card padded={false}>
          {PLANNED_CAPABILITIES.map((c, i) => (
            <View
              key={c.key}
              style={[styles.tool, i > 0 && styles.toolDivider]}
              accessible
              accessibilityState={{ disabled: true }}
              accessibilityLabel={`${c.title}. Not available yet, planned for a future release.`}
            >
              <View style={styles.toolIcon}>
                <Feather name={c.icon} size={18} color={colors.textMuted} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="bodyMedium" tone="secondary">
                  {c.title}
                </AppText>
                <AppText variant="caption" tone="muted" numberOfLines={2}>
                  {c.description}
                </AppText>
              </View>
              <Badge label="Planned" tone="accent" />
            </View>
          ))}
        </Card>
        <AppText variant="caption" tone="muted" style={{ marginTop: spacing.xs }}>
          The stage shows your photo on a 3D card. Generating a true 3D model arrives in a later phase.
        </AppText>
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(200).duration(400)} style={styles.section}>
        <SectionHeader title="Details" />
        <Card style={{ gap: spacing.sm }}>
          <Detail label="Status" value={statusLabel(project.status)} />
          <Detail label="Saved to" value={storage === 'cloud' ? 'Cloud (Supabase)' : 'This device'} />
          <Detail label="Created" value={formatRelative(project.createdAt)} />
          <Detail label="Last edited" value={formatRelative(project.updatedAt)} />
        </Card>
      </Animated.View>

      {actions.element}
    </Screen>
  );
}

function Chip({ icon, label, active, onPress, testID }: { icon: keyof typeof Feather.glyphMap; label: string; active: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="switch"
      accessibilityState={{ checked: active }}
      accessibilityLabel={label}
      style={[styles.chip, active && styles.chipActive]}
    >
      <Feather name={icon} size={14} color={active ? colors.cyan : colors.textMuted} />
      <AppText variant="caption" tone={active ? 'primary' : 'muted'}>
        {label}
      </AppText>
    </Pressable>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detail}>
      <AppText variant="caption" tone="muted">
        {label}
      </AppText>
      <AppText variant="caption">{value}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
  titleWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  stageOverlayTop: { position: 'absolute', top: spacing.md, left: spacing.md },
  uploading: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: 'rgba(7,7,11,0.6)',
    borderRadius: radii.xl,
  },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.sm, gap: spacing.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    height: 34,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipActive: { borderColor: 'rgba(63,216,242,0.35)', backgroundColor: colors.cyanSoft },
  section: { marginTop: spacing.xl },
  row: { flexDirection: 'row', gap: spacing.sm },
  tool: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, opacity: 0.85 },
  toolDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderStrong },
  toolIcon: {
    width: 40,
    height: 40,
    borderRadius: radii.sm,
    backgroundColor: 'rgba(255,255,255,0.04)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  detail: { flexDirection: 'row', justifyContent: 'space-between' },
});
