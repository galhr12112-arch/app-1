import { randomUUID } from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AiStatusNotice } from '@/components/ai/AiStatusNotice';
import { FreeErrorCard, FreeRunCard } from '@/components/ai/FreeRunCard';
import { JobCard } from '@/components/ai/JobCard';
import { useToast } from '@/components/feedback/Toast';
import { ChipGroup } from '@/components/studio/controls/Chips';
import { Group, Note } from '@/components/studio/controls/Row';
import { AmbientBackground, AppText, Button, EmptyState, IconButton, TextField } from '@/components/ui';
import { VideoPreview } from '@/components/video/VideoPreview';
import { frameFileName } from '@/features/ai/sync';
import { useGenerationJobs } from '@/features/ai/useGenerationJobs';
import { useThirdPartyAiConsent } from '@/features/free/consent';
import { useHfToken } from '@/features/free/hfToken';
import { FreeAiError, type FreeAiProgress } from '@/features/free/protocol';
import { saveFreeVideo } from '@/features/free/save';
import { FREE_VIDEO_SPACE, videoSizeFor } from '@/features/free/spaces';
import { useFreeAi } from '@/features/free/useFreeAi';
import { withoutVideo, withVideo, type VideoAsset, type VideoFormat } from '@/features/projects/assets';
import { useProject, useProjects } from '@/features/projects/ProjectsProvider';
import type { Project } from '@/features/projects/types';
import { applyCreativePreset, CREATIVE_PRESETS, creativePreset, type CreativePresetKey } from '@/features/studio/creativePresets';
import { parseScene } from '@/features/studio/scene';
import { canSaveToPhotos, exportVideo, saveToPhotos } from '@/features/video/exportVideo';
import { VIDEO_FORMATS, videoFormat, videoSize, type VideoResolution } from '@/features/video/formats';
import { VIDEO_SHOTS, type VideoShot } from '@/features/video/shots';
import { useVideoRenderer } from '@/features/video/useVideoRenderer';
import { useHaptics } from '@/hooks/useHaptics';
import { errorMessage } from '@/lib/errors';
import { formatBytes } from '@/lib/format';
import { colors, radii, spacing } from '@/theme';

const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));
const FPS = 30;
const DEFAULT_PROMPT = 'Premium product commercial: smooth slow camera move around the product, clean studio lighting, soft reflections, high-end and elegant, no text';

export default function VideoRoute() {
  const { id, play } = useLocalSearchParams<{ id: string; play?: string }>();
  const project = useProject(id);
  const { isLoading } = useProjects();
  if (!project) {
    return (
      <SafeAreaView style={[styles.root, { justifyContent: 'center' }]}>
        {isLoading ? <ActivityIndicator color={colors.cyan} /> : <EmptyState icon="alert-circle" title="Project not found" message="It may have been deleted." action={<Button label="Back" onPress={goBack} />} />}
      </SafeAreaView>
    );
  }
  return <VideoStudio key={project.id} project={project} initialVideo={play ?? null} />;
}

type Mode = 'render' | 'ai';
type AiEngine = 'free' | 'cloud';
type Look = 'asDesigned' | CreativePresetKey;

function VideoStudio({ project, initialVideo }: { project: Project; initialVideo: string | null }) {
  const { putFile, fileUrl, updateAssets, removeFile } = useProjects();
  const toast = useToast();
  const haptics = useHaptics();
  const { height } = useWindowDimensions();
  const renderer = useVideoRenderer();
  const ai = useGenerationJobs(project.id, 'video');
  const free = useFreeAi();
  const hf = useHfToken();
  const consent = useThirdPartyAiConsent();
  const [aiEngine, setAiEngine] = useState<AiEngine>('free');
  const [freeSeconds, setFreeSeconds] = useState(3);
  const [freeRun, setFreeRun] = useState<FreeAiProgress | null | undefined>(undefined);
  const [freeFailure, setFreeFailure] = useState<string | null>(null);

  const [mode, setMode] = useState<Mode>('render');
  const [format, setFormat] = useState<VideoFormat>('9:16');
  const [resolution, setResolution] = useState<VideoResolution>('fhd');
  const [shot, setShot] = useState<VideoShot>('spin');
  const [duration, setDuration] = useState(8);
  const [look, setLook] = useState<Look>('asDesigned');
  const [prompt, setPrompt] = useState(DEFAULT_PROMPT);
  const [aiDuration, setAiDuration] = useState<5 | 10>(5);
  const [progress, setProgress] = useState<number | null>(null);
  const [phase, setPhase] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(initialVideo ?? project.assets.videos[0]?.id ?? null);
  const [selectedUri, setSelectedUri] = useState<{ path: string; uri: string } | null>(null);
  const [modelUri, setModelUri] = useState<string | null>(null);
  const [exporting, setExporting] = useState<null | 'export' | 'photos'>(null);
  const abort = useRef<AbortController | null>(null);

  const baseDoc = useMemo(() => parseScene(project.scene, { hasPhoto: !!project.sourceImageUri }), [project.scene, project.sourceImageUri]);
  const doc = useMemo(() => (look === 'asDesigned' ? baseDoc : applyCreativePreset(baseDoc, look)), [baseDoc, look]);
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

  const video = project.assets.videos.find((v) => v.id === selected) ?? null;
  const videoPath = video?.path ?? null;
  useEffect(() => {
    if (!videoPath) return;
    let alive = true;
    void fileUrl(videoPath).then((uri) => alive && uri && setSelectedUri({ path: videoPath, uri }));
    return () => {
      alive = false;
    };
  }, [videoPath, fileUrl]);
  const previewUri = videoPath && selectedUri?.path === videoPath ? selectedUri.uri : null;

  const sceneReady = !missingModel && (doc.product.form !== 'model' || !!modelUri);
  const busy = progress !== null;
  const [w, h] = videoSize(format, resolution);
  const styleLabel = `${look === 'asDesigned' ? 'As designed' : creativePreset(look).label} · ${VIDEO_SHOTS.find((s) => s.key === shot)?.label ?? ''}`;

  const job = () => ({ doc, photoUri: project.sourceImageUri, modelUri: doc.product.form === 'model' ? modelUri : null, shot, format, resolution, durationSec: duration });

  const render = async () => {
    const ctrl = new AbortController();
    abort.current = ctrl;
    setProgress(0);
    setPhase('Rendering frames…');
    try {
      const out = await renderer.renderVideo({ ...job(), fps: FPS }, { signal: ctrl.signal, onProgress: setProgress });
      setPhase('Saving video…');
      const id = randomUUID();
      const path = await putFile(project.id, { name: `render-${id}.mp4`, mimeType: 'video/mp4', bytes: out.bytes, uri: out.uri });
      const asset: VideoAsset = { id: `r-${id}`, path, source: 'render', format, width: w, height: h, durationSec: duration, style: styleLabel, bytes: out.byteLength, createdAt: new Date().toISOString() };
      await updateAssets(project.id, (a) => withVideo(a, asset));
      setSelected(asset.id);
      haptics.success();
      toast.show(`Video ready · ${formatBytes(out.byteLength)}`);
    } catch (e) {
      if (!ctrl.signal.aborted) toast.show(errorMessage(e), 'error');
      else toast.show('Render canceled');
    } finally {
      abort.current = null;
      setProgress(null);
      setPhase(null);
    }
  };

  const generateAi = async () => {
    if (!(await consent.ensure('cloud'))) return;
    setProgress(0);
    try {
      setPhase('Rendering start frame…');
      const frame = await renderer.renderFrame({ ...job(), time: 0 });
      setPhase('Uploading frame…');
      const sourcePath = await putFile(project.id, { name: frameFileName(format, randomUUID()), mimeType: 'image/jpeg', bytes: frame.bytes, uri: frame.uri });
      setPhase('Submitting…');
      const created = await ai.create({ sourcePath, options: { prompt: prompt.trim() || DEFAULT_PROMPT, duration: aiDuration } });
      if (created.status === 'failed') toast.show(created.error ?? 'The provider rejected the request.', 'error');
      else {
        haptics.success();
        toast.show('AI video started — usually 2–6 minutes');
      }
    } catch (e) {
      toast.show(errorMessage(e), 'error');
    } finally {
      setProgress(null);
      setPhase(null);
    }
  };

  /** Free AI video: LTX-Video on a free Hugging Face GPU animates a frame rendered from the scene. */
  const generateFree = async () => {
    if (!(await consent.ensure())) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    setFreeFailure(null);
    setFreeRun(null);
    let blobUrl: string | null = null;
    try {
      setFreeRun({ stage: 'Rendering start frame', p: 0.01 });
      const frame = await renderer.renderFrame({ ...job(), resolution: 'hd', time: 0 });
      if (frame.bytes) blobUrl = URL.createObjectURL(new Blob([frame.bytes], { type: 'image/jpeg' }));
      const image = blobUrl ?? frame.uri;
      if (!image) throw new Error('Could not render the start frame.');
      const size = videoSizeFor(videoFormat(format).aspect);
      const out = await free.spaceVideo(
        { image, prompt: prompt.trim() || DEFAULT_PROMPT, width: size.width, height: size.height, seconds: freeSeconds, token: hf.token },
        { onProgress: setFreeRun, signal: ctrl.signal },
      );
      const asset = await saveFreeVideo({ putFile, updateAssets }, project.id, out, {
        format,
        width: size.width,
        height: size.height,
        durationSec: freeSeconds,
        style: `${look === 'asDesigned' ? 'As designed' : creativePreset(look).label} · ${FREE_VIDEO_SPACE.label} (free)`,
      });
      setSelected(asset.id);
      haptics.success();
      toast.show(`AI video ready · ${formatBytes(out.byteLength)}`);
    } catch (e) {
      if (e instanceof FreeAiError && e.code === 'aborted') toast.show('Generation cancelled');
      else setFreeFailure(errorMessage(e));
    } finally {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
      abort.current = null;
      setFreeRun(undefined);
    }
  };

  const doExport = async (kind: 'export' | 'photos') => {
    if (!video || !previewUri) return;
    setExporting(kind);
    const name = `spin3d-${video.format.replace(':', 'x')}-${video.id.slice(-8)}.mp4`;
    try {
      if (kind === 'photos') {
        await saveToPhotos(previewUri, name);
        toast.show('Saved to Photos');
      } else {
        await exportVideo(previewUri, name);
      }
    } catch (e) {
      toast.show(errorMessage(e), 'error');
    } finally {
      setExporting(null);
    }
  };

  const remove = async (v: VideoAsset) => {
    try {
      await updateAssets(project.id, (a) => withoutVideo(a, v.id));
      await removeFile(v.path).catch(() => undefined);
      if (selected === v.id) setSelected(null);
    } catch (e) {
      toast.show(errorMessage(e), 'error');
    }
  };

  const aiReady = ai.cloud && !ai.error && (ai.providers ?? []).some((p) => p.configured);
  const rendererNote =
    renderer.status === 'unsupported'
      ? Platform.OS === 'web'
        ? 'This browser cannot encode H.264 video (WebCodecs). Use a current Chrome, Edge or Safari.'
        : 'This device’s web engine cannot encode video (needs iOS 16.4+ or a current Android System WebView).'
      : null;

  return (
    <View style={styles.root}>
      <AmbientBackground />
      {renderer.element}
      {free.element}
      {consent.dialog}
      <SafeAreaView edges={['top', 'bottom']} style={styles.root}>
        <View style={styles.header}>
          <IconButton icon="chevron-left" accessibilityLabel="Back" onPress={goBack} testID="video-back" />
          <View style={{ flex: 1 }}>
            <AppText variant="subheading">Video</AppText>
            <AppText variant="caption" tone="muted" numberOfLines={1}>
              {project.name}
            </AppText>
          </View>
        </View>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.column}>
            {video ? (
              <Group title="PREVIEW">
                {previewUri ? <VideoPreview key={previewUri} uri={previewUri} aspect={videoFormat(video.format).aspect} maxHeight={height * 0.55} /> : <ActivityIndicator color={colors.cyan} />}
                <AppText variant="caption" tone="secondary" align="center">
                  {video.style} · {video.format}
                  {video.width ? ` · ${video.width}×${video.height}` : ''} · {Math.round(video.durationSec)}s{video.bytes ? ` · ${formatBytes(video.bytes)}` : ''}
                </AppText>
                <View style={styles.row}>
                  <Button label={Platform.OS === 'web' ? 'Download MP4' : 'Share'} icon={Platform.OS === 'web' ? 'download' : 'share'} size="md" loading={exporting === 'export'} disabled={!previewUri || !!exporting} onPress={() => void doExport('export')} style={{ flex: 1 }} testID="video-export" />
                  {canSaveToPhotos ? <Button label="Save to Photos" icon="image" size="md" variant="secondary" loading={exporting === 'photos'} disabled={!previewUri || !!exporting} onPress={() => void doExport('photos')} style={{ flex: 1 }} /> : null}
                </View>
              </Group>
            ) : null}

            <Pressable onPress={() => router.push(`/commercial/${project.id}`)} style={styles.promo} accessibilityRole="button" accessibilityLabel="Direct a cinematic commercial" testID="video-open-commercial">
              <View style={{ flex: 1 }}>
                <AppText variant="bodyMedium">Cinematic commercial</AppText>
                <AppText variant="caption" tone="secondary">
                  Multi-shot advert with styled sets, lighting cues, close-ups and a hero shot.
                </AppText>
              </View>
              <AppText variant="caption" style={{ color: colors.cyan }}>
                Open ›
              </AppText>
            </Pressable>

            <ChipGroup
              label="Video type"
              testIDPrefix="video-mode"
              options={[
                { key: 'render', label: 'Render from 3D', icon: 'film' },
                { key: 'ai', label: 'AI video', icon: 'cpu' },
              ]}
              value={mode}
              onSelect={setMode}
            />

            <Group title="FORMAT">
              <ChipGroup label="Aspect ratio" testIDPrefix="video-format" options={VIDEO_FORMATS.map((f) => ({ key: f.key, label: f.key }))} value={format} onSelect={setFormat} />
              <Note>{videoFormat(format).platforms}</Note>
              {mode === 'render' ? (
                <ChipGroup
                  label="Resolution"
                  testIDPrefix="video-res"
                  options={[
                    { key: 'fhd', label: `1080p (${videoSize(format, 'fhd').join('×')})` },
                    { key: 'hd', label: `720p (${videoSize(format, 'hd').join('×')})` },
                  ]}
                  value={resolution}
                  onSelect={setResolution}
                />
              ) : null}
            </Group>

            <Group title="LOOK">
              <ChipGroup
                label="Creative preset"
                testIDPrefix="video-look"
                options={[{ key: 'asDesigned', label: 'As designed' }, ...CREATIVE_PRESETS.map((p) => ({ key: p.key, label: p.label }))]}
                value={look}
                onSelect={(k) => {
                  setLook(k);
                  if (k !== 'asDesigned') {
                    const p = creativePreset(k);
                    setPrompt(p.videoPrompt);
                    setShot(p.motion.move);
                    setDuration(p.motion.duration);
                  }
                }}
              />
            </Group>

            <Group title={mode === 'render' ? 'CAMERA' : 'START FRAME'}>
              <ChipGroup label="Shot" testIDPrefix="video-shot" options={VIDEO_SHOTS.map((s) => ({ key: s.key, label: s.label }))} value={shot} onSelect={setShot} />
              <Note>{mode === 'render' ? VIDEO_SHOTS.find((s) => s.key === shot)?.description : 'The AI animates the first frame of this shot, rendered from your 3D scene at the chosen aspect ratio.'}</Note>
              {mode === 'render' ? (
                <ChipGroup label="Length" testIDPrefix="video-duration" options={[5, 8, 10, 15].map((d) => ({ key: String(d), label: `${d}s` }))} value={String(duration)} onSelect={(k) => setDuration(Number(k))} />
              ) : null}
            </Group>

            {missingModel ? <Note>The scene uses a 3D model that is no longer in this project. Pick another form in the studio.</Note> : null}
            {mode === 'render' ? (
              <Group title="RENDER">
                {rendererNote ? <Note>{rendererNote}</Note> : null}
                {busy ? (
                  <View style={{ gap: spacing.xs }} testID="render-progress">
                    <AppText variant="caption" tone="secondary">
                      {phase} {Math.round((progress ?? 0) * 100)}%
                    </AppText>
                    <View style={styles.track}>
                      <View style={[styles.fill, { width: `${Math.max(2, (progress ?? 0) * 100)}%` }]} />
                    </View>
                    <Button label="Cancel" size="sm" variant="secondary" onPress={() => abort.current?.abort()} style={{ alignSelf: 'flex-start' }} testID="render-cancel" />
                  </View>
                ) : (
                  <Button label={`Render ${duration}s MP4`} icon="film" disabled={!sceneReady || renderer.status !== 'ready'} onPress={() => void render()} testID="video-render" />
                )}
                <Note>
                  H.264 · {w}×{h} · {FPS} fps · rendered frame by frame from the 3D engine on this device (no upload needed).
                </Note>
              </Group>
            ) : (
              <Group title="AI VIDEO">
                <ChipGroup
                  label="Engine"
                  testIDPrefix="video-ai-engine"
                  options={[
                    { key: 'free', label: 'Free · LTX-Video' },
                    ...(aiReady ? [{ key: 'cloud', label: 'Cloud API (Kling)' }] : []),
                  ]}
                  value={aiEngine}
                  onSelect={(k) => setAiEngine(k as AiEngine)}
                />
                <TextField label="Motion prompt" value={prompt} onChangeText={setPrompt} multiline maxLength={1200} />
                {aiEngine === 'free' ? (
                  <>
                    <ChipGroup label="Length" testIDPrefix="free-duration" options={[2, 3, 5].map((d) => ({ key: String(d), label: `${d}s` }))} value={String(freeSeconds)} onSelect={(k) => setFreeSeconds(Number(k))} />
                    {freeRun !== undefined ? (
                      <FreeRunCard title="LTX-Video (free)" progress={freeRun} onCancel={() => abort.current?.abort()} />
                    ) : (
                      <Button label="Generate free AI video" icon="cpu" disabled={!sceneReady || renderer.status !== 'ready'} onPress={() => void generateFree()} testID="video-free-generate" />
                    )}
                    {freeFailure ? <FreeErrorCard message={freeFailure} /> : null}
                    <Note>
                      {(() => {
                        const s = videoSizeFor(videoFormat(format).aspect);
                        return `${s.width}×${s.height} · 30 fps · ${freeSeconds}s. `;
                      })()}
                      LTX-Video ({FREE_VIDEO_SPACE.license}) runs on a free Hugging Face GPU with a small allowance per device{hf.token ? ', raised by your token' : '; a free Hugging Face token in Profile raises it'}. AI video is generated, so details such as label text can change; use Render from 3D for exact, full-resolution product videos.
                    </Note>
                  </>
                ) : null}
                {aiEngine === 'cloud' ? <AiStatusNotice cloud={ai.cloud} error={ai.error} providers={ai.providers} kind="video" onRetry={() => void ai.reload()} /> : null}
                {aiEngine === 'cloud' ? (
                <ChipGroup
                  label="Length"
                  testIDPrefix="ai-duration"
                  options={[
                    { key: '5', label: '5s' },
                    { key: '10', label: '10s' },
                  ]}
                  value={String(aiDuration)}
                  onSelect={(k) => setAiDuration(k === '10' ? 10 : 5)}
                />
                ) : null}
                {aiEngine === 'cloud' ? (
                  <>
                    <Button label={busy ? phase ?? 'Working…' : 'Generate AI video'} icon="cpu" loading={busy} disabled={!aiReady || !sceneReady || busy || renderer.status !== 'ready'} onPress={() => void generateAi()} testID="video-ai-generate" />
                    <Note>Kling 2.6 Pro image-to-video via fal.ai (paid key on the server). The video keeps the start frame&apos;s aspect ratio. AI output is generated, so details of the product can change.</Note>
                  </>
                ) : null}
                {ai.jobs.map((j) => (
                  <JobCard
                    key={j.id}
                    job={j}
                    useLabel="Preview"
                    onCancel={() => void ai.cancel(j.id).catch((e: unknown) => toast.show(errorMessage(e), 'error'))}
                    onRetry={() => void ai.retry(j.id).catch((e: unknown) => toast.show(errorMessage(e), 'error'))}
                    onUse={() => setSelected(`ai-${j.id}`)}
                  />
                ))}
              </Group>
            )}

            <Group title={`LIBRARY (${project.assets.videos.length})`}>
              {project.assets.videos.length === 0 ? <Note>Rendered and AI videos are saved to the project and appear here.</Note> : null}
              {project.assets.videos.map((v) => (
                <View key={v.id} style={[styles.videoRow, v.id === selected && styles.videoRowActive]}>
                  <Pressable style={{ flex: 1, padding: spacing.sm }} onPress={() => setSelected(v.id)} accessibilityRole="button" accessibilityLabel={`Preview ${v.style}`} testID={`video-item-${v.source}`}>
                    <AppText variant="bodyMedium" numberOfLines={1}>
                      {v.style || 'Video'}
                    </AppText>
                    <AppText variant="caption" tone="muted">
                      {v.format} · {Math.round(v.durationSec)}s · {v.source === 'ai' ? 'AI video' : '3D render'} · {new Date(v.createdAt).toLocaleDateString()}
                    </AppText>
                  </Pressable>
                  <IconButton icon="trash-2" size={36} tone="plain" accessibilityLabel={`Delete ${v.style}`} onPress={() => void remove(v)} />
                </View>
              ))}
            </Group>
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
  column: { width: '100%', maxWidth: 620, gap: spacing.lg },
  row: { flexDirection: 'row', gap: spacing.sm },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.surfaceRaised, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: colors.cyan },
  videoRow: { flexDirection: 'row', alignItems: 'center', borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  videoRowActive: { borderColor: colors.cyan },
  promo: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderRadius: radii.md, borderWidth: 1, borderColor: colors.cyan, backgroundColor: colors.cyanSoft },
});
