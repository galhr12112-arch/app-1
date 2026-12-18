import { Feather } from '@expo/vector-icons';
import { randomUUID } from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import { router, useFocusEffect, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useToast } from '@/components/feedback/Toast';
import { useProjectActions } from '@/components/projects/useProjectActions';
import { DOF_SUPPORTED } from '@/components/studio/engine/DepthOfField';
import { QUALITY } from '@/components/studio/engine/quality';
import { Viewport } from '@/components/studio/engine/Viewport';
import { AnimatePanel } from '@/components/studio/panels/AnimatePanel';
import { CameraPanel } from '@/components/studio/panels/CameraPanel';
import { LightingPanel } from '@/components/studio/panels/LightingPanel';
import { LooksPanel } from '@/components/studio/panels/LooksPanel';
import { MaterialPanel } from '@/components/studio/panels/MaterialPanel';
import { ProductPanel } from '@/components/studio/panels/ProductPanel';
import { VideoPanel } from '@/components/studio/panels/VideoPanel';
import { AmbientBackground, AppText, Badge, Button, Dialog, EmptyState, IconButton, Screen } from '@/components/ui';
import { takePendingModel } from '@/features/ai/pendingModel';
import { usePreferences } from '@/features/preferences/PreferencesProvider';
import { withModel, withoutModel, type ModelAsset } from '@/features/projects/assets';
import { readImageBytes } from '@/features/projects/media/readImageBytes';
import { useProject, useProjects } from '@/features/projects/ProjectsProvider';
import type { Project } from '@/features/projects/types';
import type { GpuCapabilities } from '@/features/studio/engine';
import { CAMERA_ANGLES } from '@/features/studio/presets';
import { applyModelAsset } from '@/features/studio/scene';
import { usePlayerState, useStudioDocument } from '@/features/studio/useStudioDocument';
import { useHaptics } from '@/hooks/useHaptics';
import { useImagePicker, type ImageSource } from '@/hooks/useImagePicker';
import { errorMessage } from '@/lib/errors';
import { colors, radii, spacing } from '@/theme';

type Tab = 'product' | 'look' | 'material' | 'lighting' | 'camera' | 'animate' | 'video';
const TABS: { key: Tab; label: string; icon: keyof typeof Feather.glyphMap }[] = [
  { key: 'product', label: 'Product', icon: 'box' },
  { key: 'look', label: 'Looks', icon: 'star' },
  { key: 'material', label: 'Surface', icon: 'layers' },
  { key: 'lighting', label: 'Light', icon: 'sun' },
  { key: 'camera', label: 'Camera', icon: 'aperture' },
  { key: 'animate', label: 'Animate', icon: 'film' },
  { key: 'video', label: 'Video', icon: 'video' },
];

/** GLB import limit (matches the storage bucket's per-file limit). */
const MAX_IMPORT_BYTES = 100 * 1024 * 1024;
const isGlbBytes = (b: Uint8Array) => b.byteLength >= 12 && b[0] === 0x67 && b[1] === 0x6c && b[2] === 0x54 && b[3] === 0x46;

const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function StudioRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const project = useProject(id);
  const { isLoading } = useProjects();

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
  return <StudioEditor key={project.id} project={project} />;
}

function StudioEditor({ project }: { project: Project }) {
  const { setSourceImage, saveScene, storage, updateAssets, putFile, fileUrl, removeFile } = useProjects();
  const { prefs } = usePreferences();
  const toast = useToast();
  const haptics = useHaptics();
  const picker = useImagePicker();
  const { width, height } = useWindowDimensions();
  const [uploading, setUploading] = useState(false);
  const [tab, setTab] = useState<Tab>('product');
  const [caps, setCaps] = useState<GpuCapabilities | null>(null);
  const [leaveAction, setLeaveAction] = useState<null | (() => void)>(null);
  const actions = useProjectActions({ showOpen: false, onDeleted: goBack });
  const [importing, setImporting] = useState(false);
  const [modelUri, setModelUri] = useState<{ path: string; uri: string } | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);

  const studio = useStudioDocument(project, {
    autoRotateDefault: prefs.autoRotateStage,
    save: (scene) => saveScene(project.id, scene),
  });
  const { engine, doc } = studio;
  const { playing } = usePlayerState(engine);
  const hasTimeline = doc.animation.keyframes.length >= 2;
  const quality = QUALITY[prefs.renderQuality];

  const save = useCallback(async () => {
    try {
      await studio.save();
      haptics.success();
      toast.show(storage === 'cloud' ? 'Scene saved to cloud' : 'Scene saved');
      return true;
    } catch (e) {
      toast.show(errorMessage(e), 'error');
      return false;
    }
  }, [studio, haptics, toast, storage]);

  // Resolve the active 3D model's file to a loadable URI (signed URL, object URL or file://).
  const activeModel = doc.product.form === 'model' ? project.assets.models.find((m) => m.id === doc.product.model?.assetId) : undefined;
  const activePath = activeModel?.path ?? null;
  useEffect(() => {
    if (!activePath) return;
    let alive = true;
    fileUrl(activePath).then(
      (uri) => {
        if (!alive) return;
        if (uri) {
          setModelUri({ path: activePath, uri });
          setModelError(null);
        } else setModelError('The model file could not be found in storage.');
      },
      (e: unknown) => alive && setModelError(errorMessage(e)),
    );
    return () => {
      alive = false;
    };
  }, [activePath, fileUrl]);
  const resolvedModelUri = activePath && modelUri?.path === activePath ? modelUri.uri : null;

  // A model picked on the Generate screen ("Use in studio").
  const { commit } = studio;
  const [continueTo, setContinueTo] = useState<'commercial' | null>(null);
  useFocusEffect(
    useCallback(() => {
      const pending = takePendingModel(project.id);
      if (pending) {
        commit((d) => applyModelAsset(d, pending.assetId));
        setTab('product');
        if (pending.then) setContinueTo(pending.then);
      }
    }, [commit, project.id]),
  );
  // Asked from the commercial screen: save the scene with the new model, then go back there.
  useEffect(() => {
    if (!continueTo || !studio.dirty) return;
    let alive = true;
    void save().then((ok) => {
      if (!alive) return;
      setContinueTo(null);
      if (ok) router.push(`/${continueTo}/${project.id}`);
    });
    return () => {
      alive = false;
    };
  }, [continueTo, studio.dirty, save, project.id]);

  const importModel = async () => {
    setImporting(true);
    try {
      const res = await DocumentPicker.getDocumentAsync({ type: Platform.OS === 'web' ? ['.glb', 'model/gltf-binary'] : '*/*', copyToCacheDirectory: true, multiple: false });
      if (res.canceled || !res.assets?.[0]) return;
      const file = res.assets[0];
      if (!/\.glb$/i.test(file.name)) throw new Error('Choose a .glb file (binary glTF with embedded textures).');
      if (file.size && file.size > MAX_IMPORT_BYTES) throw new Error('That model is larger than 100 MB.');
      const bytes = new Uint8Array(file.file ? await file.file.arrayBuffer() : await readImageBytes(file.uri));
      if (!isGlbBytes(bytes)) throw new Error('This file is not a valid GLB model.');
      if (bytes.byteLength > MAX_IMPORT_BYTES) throw new Error('That model is larger than 100 MB.');
      const id = randomUUID();
      const path = await putFile(project.id, { name: `model-import-${id}.glb`, mimeType: 'model/gltf-binary', bytes: bytes.buffer as ArrayBuffer });
      const asset: ModelAsset = { id: `imp-${id}`, path, name: file.name.replace(/\.glb$/i, '').slice(0, 80) || 'Imported model', source: 'import', bytes: bytes.byteLength, createdAt: new Date().toISOString() };
      await updateAssets(project.id, (a) => withModel(a, asset));
      studio.commit((d) => applyModelAsset(d, asset.id));
      haptics.success();
      toast.show('Model imported');
    } catch (e) {
      toast.show(errorMessage(e), 'error');
    } finally {
      setImporting(false);
    }
  };

  const removeModel = async (asset: ModelAsset) => {
    try {
      await updateAssets(project.id, (a) => withoutModel(a, asset.id));
      await removeFile(asset.path).catch(() => undefined);
      if (doc.product.model?.assetId === asset.id) studio.commit((d) => ({ ...d, product: { ...d.product, form: 'box', model: null } }));
      toast.show('Model removed');
    } catch (e) {
      toast.show(errorMessage(e), 'error');
    }
  };

  const openVideo = async () => {
    if (studio.dirty && !(await save())) return;
    router.push(`/video/${project.id}`);
  };
  const openCommercial = async () => {
    if (studio.dirty && !(await save())) return;
    router.push(`/commercial/${project.id}`);
  };

  usePreventRemove(studio.dirty, ({ repeat }) => setLeaveAction(() => repeat));

  // Keyboard shortcuts in the browser: ⌘/Ctrl+Z, ⇧⌘Z / Ctrl+Y, ⌘/Ctrl+S.
  const { undo, redo } = studio;
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) undo();
      else if ((k === 'z' && e.shiftKey) || k === 'y') redo();
      else if (k === 's') void save();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, save]);

  const pick = async (source: ImageSource) => {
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

  const wide = width >= 900;
  const viewportHeight = wide ? undefined : Math.round(Math.min(width * 1.0, height * 0.46));
  const envSupported = caps?.floatRenderTargets ?? false;
  const transmissionSupported = quality.transmission && envSupported;

  const panel = (
    <View style={{ paddingBottom: spacing.xxl }}>
      {tab === 'product' ? (
        <ProductPanel
          studio={studio}
          hasPhoto={!!project.sourceImageUri}
          busy={uploading || picker.busy}
          onPick={pick}
          models={project.assets.models}
          modelError={modelError}
          importing={importing}
          onImport={() => void importModel()}
          onGenerate={() => router.push(`/generate/${project.id}`)}
          onRemoveModel={(a) => void removeModel(a)}
        />
      ) : null}
      {tab === 'look' ? <LooksPanel studio={studio} /> : null}
      {tab === 'material' ? <MaterialPanel studio={studio} transmissionSupported={transmissionSupported} /> : null}
      {tab === 'lighting' ? <LightingPanel studio={studio} environmentSupported={caps ? envSupported : true} /> : null}
      {tab === 'camera' ? (
        <CameraPanel
          studio={studio}
          dofSupported={DOF_SUPPORTED && envSupported}
          dofReason={DOF_SUPPORTED ? 'Not supported by this GPU; saved with the scene' : 'Saved with the scene; renders in the web studio (native depth of field is not available yet)'}
        />
      ) : null}
      {tab === 'animate' ? <AnimatePanel studio={studio} /> : null}
      {tab === 'video' ? <VideoPanel project={project} dirty={studio.dirty} onCreate={() => void openVideo()} onCommercial={() => void openCommercial()} /> : null}
    </View>
  );

  return (
    <View style={styles.root}>
      <AmbientBackground />
      <SafeAreaView edges={['top', 'bottom']} style={styles.root}>
        <View style={styles.header}>
          <IconButton icon="chevron-left" accessibilityLabel="Back" onPress={goBack} testID="studio-back" />
          <Pressable style={styles.titleWrap} onPress={() => actions.startRename(project)} accessibilityRole="button" accessibilityLabel={`Project name ${project.name}. Tap to rename.`} testID="studio-title">
            <AppText variant="subheading" numberOfLines={1} style={{ flexShrink: 1 }}>
              {project.name}
            </AppText>
            {studio.dirty ? <View style={styles.dirtyDot} accessibilityLabel="Unsaved changes" /> : null}
          </Pressable>
          <IconButton icon="corner-up-left" accessibilityLabel="Undo" size={36} tone="plain" disabled={!studio.canUndo} onPress={studio.undo} testID="studio-undo" />
          <IconButton icon="corner-up-right" accessibilityLabel="Redo" size={36} tone="plain" disabled={!studio.canRedo} onPress={studio.redo} testID="studio-redo" />
          {studio.dirty || studio.saving ? (
            <Button label="Save" size="sm" loading={studio.saving} disabled={!studio.dirty} onPress={() => void save()} style={styles.save} testID="studio-save" />
          ) : (
            <IconButton icon="check-circle" accessibilityLabel="All changes saved" size={36} tone="plain" disabled onPress={() => undefined} testID="studio-save" />
          )}
          <IconButton icon="more-horizontal" accessibilityLabel="Project actions" size={36} tone="plain" onPress={() => actions.open(project)} testID="studio-more" />
        </View>

        <View style={[styles.body, wide && styles.bodyWide]}>
          <View style={[styles.viewportFrame, wide ? styles.viewportWide : { height: viewportHeight }]}>
            <Viewport engine={engine} doc={doc} photoUri={project.sourceImageUri} quality={prefs.renderQuality} onCapabilities={setCaps} onViewChanged={studio.markViewChanged} modelUri={resolvedModelUri} onModelError={setModelError} />
            <View style={styles.overlayTop} pointerEvents="box-none">
              <Badge label={hasTimeline ? `${doc.animation.keyframes.length} keyframes` : doc.animation.autoRotate ? 'Turntable' : 'Free camera'} tone="neutral" />
              <View style={styles.overlayButtons}>
                {hasTimeline ? (
                  <IconButton
                    icon={playing ? 'pause' : 'play'}
                    accessibilityLabel={playing ? 'Pause animation' : 'Play animation'}
                    size={38}
                    onPress={() => {
                      engine.player.toggle();
                      engine.requestFrame();
                    }}
                    testID="viewport-play"
                  />
                ) : null}
                <IconButton
                  icon="maximize"
                  accessibilityLabel="Reset view"
                  size={38}
                  onPress={() => {
                    engine.goTo(CAMERA_ANGLES.hero.view);
                    studio.markViewChanged();
                  }}
                  testID="viewport-reset"
                />
              </View>
            </View>
            {uploading ? (
              <View style={[StyleSheet.absoluteFill, styles.uploading]}>
                <ActivityIndicator color={colors.cyan} />
                <AppText variant="caption" tone="secondary">
                  {storage === 'cloud' ? 'Uploading photo…' : 'Saving photo…'}
                </AppText>
              </View>
            ) : null}
          </View>

          <View style={wide ? styles.panelWide : styles.panelCol}>
            <View style={styles.tabs} accessibilityRole="tablist">
              {TABS.map((t) => {
                const active = t.key === tab;
                return (
                  <Pressable key={t.key} onPress={() => setTab(t.key)} style={[styles.tab, active && styles.tabActive]} accessibilityRole="tab" aria-selected={active} accessibilityLabel={t.label} testID={`tab-${t.key}`}>
                    <Feather name={t.icon} size={16} color={active ? colors.text : colors.textMuted} />
                    <AppText variant="caption" tone={active ? 'primary' : 'muted'} numberOfLines={1} style={styles.tabLabel}>
                      {t.label}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.panel} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {panel}
            </ScrollView>
          </View>
        </View>
      </SafeAreaView>

      <Dialog visible={!!leaveAction} onClose={() => setLeaveAction(null)} title="Save changes?" message="Your scene has unsaved changes." testID="unsaved-dialog">
        <View style={{ gap: spacing.sm }}>
          <Button
            label="Save and leave"
            size="md"
            loading={studio.saving}
            onPress={async () => {
              const leave = leaveAction;
              if (await save()) {
                setLeaveAction(null);
                // Let the cleared dirty flag release the navigation guard first.
                setTimeout(() => leave?.(), 0);
              }
            }}
            testID="unsaved-save"
          />
          <Button
            label="Discard changes"
            size="md"
            variant="danger"
            onPress={() => {
              const leave = leaveAction;
              setLeaveAction(null);
              leave?.();
            }}
            testID="unsaved-discard"
          />
          <Button label="Keep editing" size="md" variant="secondary" onPress={() => setLeaveAction(null)} />
        </View>
      </Dialog>
      {actions.element}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  titleWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.xs, minHeight: 44 },
  dirtyDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.cyan },
  save: { minWidth: 66, paddingHorizontal: spacing.xs },
  body: { flex: 1 },
  bodyWide: { flexDirection: 'row', gap: spacing.md, paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  viewportFrame: { marginHorizontal: spacing.sm, borderRadius: radii.xl, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  viewportWide: { flex: 1, minWidth: 0, marginHorizontal: 0 },
  overlayTop: { position: 'absolute', top: spacing.sm, left: spacing.sm, right: spacing.sm, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  overlayButtons: { flexDirection: 'row', gap: spacing.xs },
  uploading: { alignItems: 'center', justifyContent: 'center', gap: spacing.xs, backgroundColor: 'rgba(7,7,11,0.6)' },
  panelCol: { flex: 1 },
  panelWide: { width: 380, flexShrink: 0 },
  tabs: { flexDirection: 'row', gap: 4, marginHorizontal: spacing.sm, marginTop: spacing.sm, padding: 4, borderRadius: radii.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  tab: { flex: 1, minWidth: 0, alignItems: 'center', gap: 2, paddingVertical: 7, borderRadius: radii.md },
  tabLabel: { fontSize: 11 },
  tabActive: { backgroundColor: 'rgba(139,108,255,0.22)' },
  panel: { paddingHorizontal: spacing.md, paddingTop: spacing.md },
});
