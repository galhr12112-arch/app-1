import { randomUUID } from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CommercialPreview } from '@/components/commercial/CommercialPreview';
import { QcReportCard } from '@/components/commercial/QcReportCard';
import { Timeline } from '@/components/commercial/Timeline';
import type { CommercialPreviewHandle } from '@/components/commercial/types';
import { useToast } from '@/components/feedback/Toast';
import { ChipGroup } from '@/components/studio/controls/Chips';
import { Group, Note, ToggleRow } from '@/components/studio/controls/Row';
import { Slider } from '@/components/studio/controls/Slider';
import { AmbientBackground, AppText, Button, EmptyState, IconButton } from '@/components/ui';
import { VideoPreview } from '@/components/video/VideoPreview';
import { editShot, planCommercial, type ShotEdit } from '@/features/commercial/director';
import { CAMERA_MOVE_LABELS, LAYER_LABELS, LIGHT_CUE_LABELS, PRODUCT_MOTION_LABELS, TRANSITION_LABELS } from '@/features/commercial/labels';
import type { PlayerState } from '@/features/commercial/player';
import type { GeometryInfo, QcCheck, QcReport } from '@/features/commercial/qc';
import { CATEGORY_LABELS, DURATIONS, STYLE_ORDER, STYLES } from '@/features/commercial/styles';
import type { CameraMove, CommercialLayers, CommercialPlan, CommercialStyle, LightCue, ProductBounds, ProductCategory, ProductMotion, Transition } from '@/features/commercial/types';
import { withVideo, type VideoAsset, type VideoFormat } from '@/features/projects/assets';
import { useProject, useProjects } from '@/features/projects/ProjectsProvider';
import type { Project } from '@/features/projects/types';
import { parseScene } from '@/features/studio/scene';
import { canSaveToPhotos, exportVideo, saveToPhotos } from '@/features/video/exportVideo';
import { VIDEO_FORMATS, videoFormat, videoSize, type VideoResolution } from '@/features/video/formats';
import { useVideoRenderer } from '@/features/video/useVideoRenderer';
import { useHaptics } from '@/hooks/useHaptics';
import { errorMessage } from '@/lib/errors';
import { formatBytes } from '@/lib/format';
import { colors, radii, spacing } from '@/theme';

const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

type Quality = 'draft' | 'standard' | 'high';
const QUALITY: Record<Quality, { label: string; samples: number; hint: string }> = {
  draft: { label: 'Draft', samples: 1, hint: 'No motion blur; fastest' },
  standard: { label: 'Standard', samples: 4, hint: '4 sub-frames of motion blur per frame' },
  high: { label: 'High', samples: 8, hint: '8 sub-frames; smoothest, slowest' },
};

export default function CommercialRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const project = useProject(id);
  const { isLoading } = useProjects();
  if (!project) {
    return (
      <SafeAreaView style={[styles.root, { justifyContent: 'center' }]}>
        {isLoading ? <ActivityIndicator color={colors.cyan} /> : <EmptyState icon="alert-circle" title="Project not found" message="It may have been deleted." action={<Button label="Back" onPress={goBack} />} />}
      </SafeAreaView>
    );
  }
  return <CommercialStudio key={project.id} project={project} />;
}

/** How the project's model was made (for honest quality notes). */
function reconstructionOf(model: string | undefined, source: string | undefined): GeometryInfo['reconstruction'] {
  if (model === 'free/relief') return { method: 'relief' };
  if (source === 'ai') return { method: 'generated' };
  if (source === 'import') return { method: 'import' };
  return null;
}

function CommercialStudio({ project }: { project: Project }) {
  const { putFile, fileUrl, updateAssets } = useProjects();
  const toast = useToast();
  const haptics = useHaptics();
  const { height } = useWindowDimensions();
  const renderer = useVideoRenderer();
  const preview = useRef<CommercialPreviewHandle>(null);

  const [style, setStyle] = useState<CommercialStyle>('luxury');
  const [category, setCategory] = useState<ProductCategory>('general');
  const [duration, setDuration] = useState<number>(15);
  const [seed, setSeed] = useState(1);
  const [views, setViews] = useState<'front' | 'all'>('front');
  const [edited, setEdited] = useState<{ key: string; plan: CommercialPlan } | null>(null);
  const [bounds, setBounds] = useState<ProductBounds | null>(null);
  const [geometry, setGeometry] = useState<GeometryInfo | null>(null);
  const [checks, setChecks] = useState<QcCheck[]>([]);
  const [player, setPlayer] = useState<PlayerState>({ time: 0, playing: false, fps: 0 });
  const [shotIndex, setShotIndex] = useState(0);
  const [keyframe, setKeyframe] = useState<'from' | 'to'>('from');
  const [format, setFormat] = useState<VideoFormat>('9:16');
  const [resolution, setResolution] = useState<VideoResolution>('fhd');
  const [fps, setFps] = useState<30 | 60>(30);
  const [quality, setQuality] = useState<Quality>('standard');
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<{ asset: VideoAsset; report: QcReport | null; uri: string | null } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [exporting, setExporting] = useState<null | 'export' | 'photos'>(null);
  const [modelUri, setModelUri] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  const doc = useMemo(() => parseScene(project.scene, { hasPhoto: !!project.sourceImageUri }), [project.scene, project.sourceImageUri]);
  const modelAsset = doc.product.form === 'model' ? project.assets.models.find((m) => m.id === doc.product.model?.assetId) : undefined;
  const modelPath = modelAsset?.path ?? null;
  const missingModel = doc.product.form === 'model' && !modelAsset;
  useEffect(() => {
    if (!modelPath) return;
    let alive = true;
    void fileUrl(modelPath).then((u) => alive && setModelUri(u));
    return () => {
      alive = false;
    };
  }, [modelPath, fileUrl]);
  useEffect(() => () => abort.current?.abort(), []);

  const reconstruction = reconstructionOf(modelAsset?.model, modelAsset?.source);
  const input = useMemo(
    () => ({ doc, photoUri: project.sourceImageUri, modelUri: doc.product.form === 'model' ? modelUri : null, reconstruction }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, project.sourceImageUri, modelUri, modelAsset?.model, modelAsset?.source],
  );
  const inputReady = !missingModel && (doc.product.form !== 'model' || !!modelUri);

  // The director plans from the real product proportions; changing a direction re-plans (edits reset).
  const planKey = bounds ? JSON.stringify([style, category, duration, seed, views, bounds]) : null;
  const basePlan = useMemo(() => (bounds ? planCommercial({ style, category, duration, seed, bounds, views }) : null), [bounds, style, category, duration, seed, views]);
  const plan = edited && edited.key === planKey ? edited.plan : basePlan;
  const setPlan = (p: CommercialPlan) => planKey && setEdited({ key: planKey, plan: p });

  const aspect = videoFormat(format).aspect;
  const [w, h] = videoSize(format, resolution);
  const shot = plan?.shots[Math.min(shotIndex, (plan?.shots.length ?? 1) - 1)] ?? null;
  const flatCard = geometry?.form === 'card';
  const blocking = checks.filter((c) => c.level === 'fail');
  const busy = progress !== null;

  const edit = (e: ShotEdit) => plan && setPlan(editShot(plan, shotIndex, e));
  const setLayer = (k: keyof CommercialLayers, v: boolean) => plan && setPlan({ ...plan, layers: { ...plan.layers, [k]: v } });

  const render = async () => {
    if (!plan) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    preview.current?.pause();
    setFailure(null);
    setResult(null);
    setProgress(0);
    try {
      const out = await renderer.renderCommercial(
        { ...input, plan, settings: { format, resolution, fps, motionSamples: QUALITY[quality].samples } },
        { signal: ctrl.signal, onProgress: setProgress },
      );
      const id = randomUUID();
      const path = await putFile(project.id, { name: `commercial-${id}.mp4`, mimeType: 'video/mp4', bytes: out.bytes, uri: out.uri });
      const asset: VideoAsset = {
        id: `c-${id}`,
        path,
        source: 'render',
        format,
        width: w,
        height: h,
        durationSec: plan.duration,
        style: `Commercial · ${STYLES[style].label}`,
        bytes: out.byteLength,
        createdAt: new Date().toISOString(),
      };
      await updateAssets(project.id, (a) => withVideo(a, asset));
      const uri = await fileUrl(path);
      setResult({ asset, report: out.report ?? null, uri });
      haptics.success();
      toast.show(`Commercial ready · ${formatBytes(out.byteLength)}`);
    } catch (e) {
      if (ctrl.signal.aborted) toast.show('Render cancelled');
      else setFailure(errorMessage(e));
    } finally {
      abort.current = null;
      setProgress(null);
    }
  };

  const doExport = async (kind: 'export' | 'photos') => {
    if (!result?.uri) return;
    setExporting(kind);
    const name = `spin3d-commercial-${style}-${result.asset.format.replace(':', 'x')}.mp4`;
    try {
      if (kind === 'photos') {
        await saveToPhotos(result.uri, name);
        toast.show('Saved to Photos');
      } else await exportVideo(result.uri, name);
    } catch (e) {
      toast.show(errorMessage(e), 'error');
    } finally {
      setExporting(null);
    }
  };

  // The model is applied in the studio (it owns the scene), which then brings the user back here.
  const buildModel = () => {
    router.dismissTo({ pathname: '/studio/[id]', params: { id: project.id } });
    router.push({ pathname: '/generate/[id]', params: { id: project.id, then: 'commercial' } });
  };

  const pose = shot ? shot.camera[keyframe] : null;
  const rendererNote =
    renderer.status === 'unsupported'
      ? Platform.OS === 'web'
        ? 'This browser cannot encode H.264 video (WebCodecs). Use a current Chrome, Edge or Safari.'
        : 'This device’s web engine cannot encode video (needs iOS 16.4+ or a current Android System WebView).'
      : null;
  const seconds = plan ? plan.duration : duration;
  const frames = Math.round(seconds * fps);

  return (
    <View style={styles.root}>
      <AmbientBackground />
      {renderer.element}
      <SafeAreaView edges={['top', 'bottom']} style={styles.root}>
        <View style={styles.header}>
          <IconButton icon="chevron-left" accessibilityLabel="Back" onPress={goBack} testID="commercial-back" />
          <View style={{ flex: 1 }}>
            <AppText variant="subheading">Commercial</AppText>
            <AppText variant="caption" tone="muted" numberOfLines={1}>
              {project.name}
            </AppText>
          </View>
        </View>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.column}>
            {missingModel ? <Note>The scene uses a 3D model that is no longer in this project. Choose another product form in the studio.</Note> : null}
            {inputReady ? (
              <Group title="PREVIEW">
                <CommercialPreview
                  ref={preview}
                  input={input}
                  plan={plan}
                  aspect={aspect}
                  maxHeight={height * 0.55}
                  onReady={(info) => {
                    setBounds(info.bounds);
                    setGeometry(info.geometry);
                  }}
                  onState={setPlayer}
                  onChecks={setChecks}
                />
                {plan ? (
                  <>
                    <View style={styles.transport}>
                      <IconButton icon="skip-back" accessibilityLabel="Back to start" onPress={() => preview.current?.seek(0)} testID="commercial-rewind" />
                      <IconButton icon={player.playing ? 'pause' : 'play'} accessibilityLabel={player.playing ? 'Pause' : 'Play'} onPress={() => (player.playing ? preview.current?.pause() : preview.current?.play())} testID="commercial-play" />
                      <View style={{ flex: 1 }}>
                        <AppText variant="caption" tone="secondary" numberOfLines={1}>
                          {shot ? `Shot ${plan.shots.indexOf(plan.shots.find((s) => player.time >= s.start && player.time < s.start + s.duration) ?? shot) + 1} of ${plan.shots.length}` : ''} · {STYLES[style].label}
                        </AppText>
                        <AppText variant="caption" tone="muted" numberOfLines={1}>
                          Live preview (no motion blur){player.playing && player.fps ? ` · ${player.fps} fps` : ''}
                        </AppText>
                      </View>
                    </View>
                    <Timeline plan={plan} time={player.time} selected={shotIndex} onSelect={setShotIndex} onSeek={(t) => preview.current?.seek(t)} />
                  </>
                ) : null}
              </Group>
            ) : (
              <ActivityIndicator color={colors.cyan} />
            )}

            {flatCard ? (
              <View style={styles.blocker} testID="commercial-flat">
                <AppText variant="bodyMedium">This product is still a flat photo card</AppText>
                <AppText variant="caption" tone="secondary">
                  A card has no real depth, so any camera move shows a thin cut-out. Build a 3D model from the photo first (free, on this device or on a free GPU), or choose a 3D product shape in the studio.
                </AppText>
                <View style={styles.row}>
                  <Button label="Build 3D model" icon="box" size="md" onPress={buildModel} style={{ flex: 1 }} testID="commercial-build-3d" />
                  <Button label="Open studio" icon="sliders" size="md" variant="secondary" onPress={() => router.push(`/studio/${project.id}`)} style={{ flex: 1 }} />
                </View>
              </View>
            ) : null}

            <Group title="DIRECTION">
              <View style={styles.styleGrid}>
                {STYLE_ORDER.map((k) => {
                  const s = STYLES[k];
                  const active = k === style;
                  return (
                    <Pressable key={k} onPress={() => setStyle(k)} style={[styles.styleCard, active && styles.styleCardActive]} accessibilityRole="button" accessibilityState={{ selected: active }} accessibilityLabel={`${s.label} commercial`} testID={`commercial-style-${k}`}>
                      <View style={styles.swatches}>
                        {[s.palette.backdropTop, s.palette.accent, s.palette.accent2].map((c, i) => (
                          <View key={i} style={[styles.swatch, { backgroundColor: c }]} />
                        ))}
                      </View>
                      <AppText variant="bodyMedium">{s.label}</AppText>
                      <AppText variant="caption" tone="secondary" numberOfLines={2}>
                        {s.tagline}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>
              <Note>{STYLES[style].description}</Note>
              <ChipGroup label="Product category" testIDPrefix="commercial-category" scroll options={(Object.keys(CATEGORY_LABELS) as ProductCategory[]).map((k) => ({ key: k, label: CATEGORY_LABELS[k] }))} value={category} onSelect={setCategory} />
              <ChipGroup label="Length" testIDPrefix="commercial-duration" options={DURATIONS.map((d) => ({ key: String(d), label: `${d}s` }))} value={String(duration)} onSelect={(k) => setDuration(Number(k))} />
              <ToggleRow
                label="Show generated back"
                hint={views === 'front' ? 'Off: shots stay within ~75° of the photographed side, so the inferred back is never featured' : 'On: free 360° moves; the back was inferred from one photo and may not match the real product'}
                value={views === 'all'}
                onChange={(v) => setViews(v ? 'all' : 'front')}
                testID="commercial-views"
              />
              <Button label="New variation" icon="shuffle" size="md" variant="secondary" onPress={() => setSeed((s) => s + 1)} disabled={!bounds} testID="commercial-shuffle" />
              <Note>The director plans each shot from the style, the category and the product’s measured proportions (tall, wide, flat or compact): an opening, a reveal, detail close-ups, a showcase move and a hero shot. Changing these re-plans the commercial and replaces shot edits.</Note>
            </Group>

            {plan && shot ? (
              <Group title={`SHOT ${shotIndex + 1} · ${shot.label.toUpperCase()}`}>
                <ChipGroup label="Camera move" testIDPrefix="shot-move" scroll options={(Object.keys(CAMERA_MOVE_LABELS) as CameraMove[]).map((k) => ({ key: k, label: CAMERA_MOVE_LABELS[k] }))} value={shot.camera.move} onSelect={(k) => edit({ move: k })} />
                <ChipGroup label="Product animation" testIDPrefix="shot-motion" scroll options={(Object.keys(PRODUCT_MOTION_LABELS) as ProductMotion[]).filter((k) => plan.views === 'all' || k !== 'spinUp').map((k) => ({ key: k, label: PRODUCT_MOTION_LABELS[k] }))} value={shot.product.motion} onSelect={(k) => edit({ motion: k })} />
                <ChipGroup label="Lighting" testIDPrefix="shot-light" scroll options={(Object.keys(LIGHT_CUE_LABELS) as LightCue[]).map((k) => ({ key: k, label: LIGHT_CUE_LABELS[k] }))} value={shot.light.cue} onSelect={(k) => edit({ cue: k })} />
                <ChipGroup label="Transition into this shot" testIDPrefix="shot-transition" scroll options={(Object.keys(TRANSITION_LABELS) as Transition[]).map((k) => ({ key: k, label: TRANSITION_LABELS[k] }))} value={shot.transition} onSelect={(k) => edit({ transition: k })} />
                <Slider label="Duration" value={shot.duration} min={0.8} max={8} step={0.1} format={(v) => `${v.toFixed(1)}s`} onChange={() => undefined} onCommit={(v) => edit({ duration: v })} testID="shot-duration" />
                <Slider label="Speed" value={shot.speed[1]} min={0.25} max={1} step={0.05} format={(v) => (v >= 0.99 ? 'Real time' : `${Math.round(v * 100)}% (slow motion)`)} onChange={() => undefined} onCommit={(v) => edit({ slowMotion: v })} testID="shot-speed" />
                <ToggleRow label="Lens depth of field" value={shot.dof} onChange={(v) => edit({ dof: v })} />
                <ChipGroup
                  label="Camera keyframe"
                  testIDPrefix="shot-keyframe"
                  options={[
                    { key: 'from', label: 'Start of shot' },
                    { key: 'to', label: 'End of shot' },
                  ]}
                  value={keyframe}
                  onSelect={(k) => {
                    setKeyframe(k);
                    preview.current?.seek(k === 'from' ? shot.start + 0.01 : shot.start + shot.duration - 0.05);
                  }}
                />
                {pose ? (
                  <>
                    <Slider label="Orbit angle" value={pose.azimuth} min={-180} max={180} step={1} format={(v) => `${Math.round(v)}°`} onChange={() => undefined} onCommit={(v) => edit({ [keyframe]: { azimuth: v } })} testID="kf-azimuth" />
                    <Slider label="Camera height" value={pose.polar} min={40} max={110} step={1} format={(v) => (v < 80 ? 'High' : v > 95 ? 'Low' : 'Eye level') + ` · ${Math.round(v)}°`} onChange={() => undefined} onCommit={(v) => edit({ [keyframe]: { polar: v } })} testID="kf-polar" />
                    <Slider label="Distance" value={pose.distance} min={0.3} max={2} step={0.01} format={(v) => `${v.toFixed(2)}× framing`} onChange={() => undefined} onCommit={(v) => edit({ [keyframe]: { distance: v } })} testID="kf-distance" />
                    <Slider label="Lens" value={pose.fov} min={18} max={50} step={1} format={(v) => `${Math.round(24 / Math.tan((v * Math.PI) / 360))} mm`} onChange={() => undefined} onCommit={(v) => edit({ [keyframe]: { fov: v } })} testID="kf-fov" />
                  </>
                ) : null}
                <Note>Each shot has independent layers: camera (keyframes above), product animation, lighting cue and transition. The environment and effects follow the style; toggle them below.</Note>
              </Group>
            ) : null}

            {plan ? (
              <Group title="LAYERS">
                {(Object.keys(LAYER_LABELS) as (keyof CommercialLayers)[])
                  .filter((k) => k !== 'streaks' || style === 'tech')
                  .filter((k) => k !== 'reflections' || style === 'luxury' || style === 'tech')
                  .map((k) => (
                    <ToggleRow key={k} label={LAYER_LABELS[k].label} hint={LAYER_LABELS[k].hint} value={plan.layers[k]} onChange={(v) => setLayer(k, v)} testID={`layer-${k}`} />
                  ))}
              </Group>
            ) : null}

            <Group title="EXPORT">
              <ChipGroup label="Aspect ratio" testIDPrefix="commercial-format" options={VIDEO_FORMATS.map((f) => ({ key: f.key, label: f.label }))} value={format} onSelect={setFormat} />
              <ChipGroup
                label="Resolution"
                testIDPrefix="commercial-res"
                options={[
                  { key: 'fhd', label: `1080p (${videoSize(format, 'fhd').join('×')})` },
                  { key: 'hd', label: `720p (${videoSize(format, 'hd').join('×')})` },
                ]}
                value={resolution}
                onSelect={setResolution}
              />
              <ChipGroup
                label="Frame rate"
                testIDPrefix="commercial-fps"
                options={[
                  { key: '30', label: '30 fps' },
                  { key: '60', label: '60 fps' },
                ]}
                value={String(fps)}
                onSelect={(k) => setFps(k === '60' ? 60 : 30)}
              />
              <ChipGroup label="Render quality" testIDPrefix="commercial-quality" options={(Object.keys(QUALITY) as Quality[]).map((k) => ({ key: k, label: QUALITY[k].label }))} value={quality} onSelect={setQuality} />
              <Note>
                H.264 MP4 · {w}×{h} · {fps} fps · {frames} frames · {QUALITY[quality].hint}. Every frame is rendered from the 3D scene on this device; it takes longer than real time, more at 60 fps and High quality.
              </Note>
              {checks.length ? <QcReportCard title="Before rendering" checks={checks} testID="qc-preflight" /> : null}
              {rendererNote ? <Note>{rendererNote}</Note> : null}
              {busy ? (
                <View style={{ gap: spacing.xs }} testID="commercial-progress">
                  <AppText variant="caption" tone="secondary">
                    {(progress ?? 0) < 0.02 ? 'Loading and checking' : (progress ?? 0) < 0.92 ? `Rendering ${Math.round((((progress ?? 0) - 0.02) / 0.9) * frames)} of ${frames} frames` : 'Checking the finished video'} · {Math.round((progress ?? 0) * 100)}%
                  </AppText>
                  <View style={styles.track}>
                    <View style={[styles.fill, { width: `${Math.max(2, (progress ?? 0) * 100)}%` }]} />
                  </View>
                  <Button label="Cancel" size="sm" variant="secondary" onPress={() => abort.current?.abort()} style={{ alignSelf: 'flex-start' }} testID="commercial-cancel" />
                </View>
              ) : (
                <Button label={`Render ${Math.round(seconds)}s commercial`} icon="film" disabled={!plan || flatCard || blocking.length > 0 || renderer.status !== 'ready'} onPress={() => void render()} testID="commercial-render" />
              )}
              {failure ? (
                <View style={styles.failure} testID="commercial-failure">
                  <AppText variant="bodyMedium">The commercial was not exported</AppText>
                  <AppText variant="caption" tone="secondary">
                    {failure}
                  </AppText>
                </View>
              ) : null}
            </Group>

            {result ? (
              <Group title="RESULT">
                {result.uri ? <VideoPreview key={result.uri} uri={result.uri} aspect={videoFormat(result.asset.format).aspect} maxHeight={height * 0.55} /> : null}
                <AppText variant="caption" tone="secondary" align="center">
                  {result.asset.style} · {result.asset.width}×{result.asset.height} · {fps} fps · {result.asset.durationSec.toFixed(1)}s{result.asset.bytes ? ` · ${formatBytes(result.asset.bytes)}` : ''}
                </AppText>
                <View style={styles.row}>
                  <Button label={Platform.OS === 'web' ? 'Download MP4' : 'Share'} icon={Platform.OS === 'web' ? 'download' : 'share'} size="md" loading={exporting === 'export'} disabled={!result.uri || !!exporting} onPress={() => void doExport('export')} style={{ flex: 1 }} testID="commercial-download" />
                  {canSaveToPhotos ? <Button label="Save to Photos" icon="image" size="md" variant="secondary" loading={exporting === 'photos'} disabled={!result.uri || !!exporting} onPress={() => void doExport('photos')} style={{ flex: 1 }} /> : null}
                </View>
                {result.report ? <QcReportCard title="Quality control" checks={result.report.checks} testID="qc-final" /> : null}
                <Note>Saved to the project’s video library.</Note>
              </Group>
            ) : null}
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  content: { padding: spacing.md, paddingBottom: spacing.xxxl, alignItems: 'center' },
  column: { width: '100%', maxWidth: 680, gap: spacing.lg },
  row: { flexDirection: 'row', gap: spacing.sm },
  transport: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  styleGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  styleCard: { flexGrow: 1, flexBasis: 150, gap: 4, padding: spacing.sm, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  styleCardActive: { borderColor: colors.cyan, backgroundColor: colors.cyanSoft },
  swatches: { flexDirection: 'row', gap: 4, marginBottom: 2 },
  swatch: { width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: colors.borderStrong },
  blocker: { gap: spacing.sm, padding: spacing.md, borderRadius: radii.md, borderWidth: 1, borderColor: colors.warning, backgroundColor: colors.surface },
  failure: { gap: spacing.xs, padding: spacing.md, borderRadius: radii.md, borderWidth: 1, borderColor: colors.danger, backgroundColor: colors.dangerSoft },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.surfaceRaised, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: colors.cyan },
});
