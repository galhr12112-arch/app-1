import { randomUUID } from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AiStatusNotice } from '@/components/ai/AiStatusNotice';
import { FreeErrorCard, FreeRunCard } from '@/components/ai/FreeRunCard';
import { CropView } from '@/components/ai/CropView';
import { toImageRect, type Box } from '@/components/ai/cropMath';
import { JobCard } from '@/components/ai/JobCard';
import { useToast } from '@/components/feedback/Toast';
import { ChipGroup } from '@/components/studio/controls/Chips';
import { Group, Note, ToggleRow } from '@/components/studio/controls/Row';
import { AmbientBackground, AppText, Badge, Button, EmptyState, IconButton } from '@/components/ui';
import { cropToJpeg } from '@/features/ai/crop';
import { setPendingModel } from '@/features/ai/pendingModel';
import { sourceFileName } from '@/features/ai/sync';
import { useGenerationJobs } from '@/features/ai/useGenerationJobs';
import { useThirdPartyAiConsent } from '@/features/free/consent';
import { useHfToken } from '@/features/free/hfToken';
import { FREE_MODEL_LABELS } from '@/features/free/labels';
import { FreeAiError, type FreeAiProgress, type FreeEngine3D, type ReliefRequest } from '@/features/free/protocol';
import { saveFreeModel } from '@/features/free/save';
import { FREE_3D_ENGINES } from '@/features/free/spaces';
import { useFreeAi } from '@/features/free/useFreeAi';
import { useProject, useProjects } from '@/features/projects/ProjectsProvider';
import type { PickedImage, Project } from '@/features/projects/types';
import { useHaptics } from '@/hooks/useHaptics';
import { useImagePicker, type ImageSource } from '@/hooks/useImagePicker';
import { errorMessage } from '@/lib/errors';
import { colors, spacing } from '@/theme';

const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function GenerateRoute() {
  const { id, then } = useLocalSearchParams<{ id: string; then?: string }>();
  const project = useProject(id);
  const { isLoading } = useProjects();
  if (!project) {
    return (
      <SafeAreaView style={[styles.root, { justifyContent: 'center' }]}>
        {isLoading ? <ActivityIndicator color={colors.cyan} /> : <EmptyState icon="alert-circle" title="Project not found" message="It may have been deleted." action={<Button label="Back" onPress={goBack} />} />}
      </SafeAreaView>
    );
  }
  return <GenerateModel key={project.id} project={project} then={then === 'commercial' ? 'commercial' : undefined} />;
}

type Quality = 'standard' | 'high';
/** free-gpu: Hugging Face Spaces (free GPU allowance) · relief: on this device · cloud: paid keys on the SPIN3D backend. */
type Engine = 'free-gpu' | 'relief' | 'cloud';
type FreeFailure = { message: string; code: string };

function GenerateModel({ project, then }: { project: Project; then?: 'commercial' }) {
  const { putFile, updateAssets } = useProjects();
  const free = useFreeAi();
  const hf = useHfToken();
  const consent = useThirdPartyAiConsent();
  const [engine, setEngine] = useState<Engine>('free-gpu');
  const [freeModel, setFreeModel] = useState<FreeEngine3D>('trellis');
  const [fallback, setFallback] = useState(true);
  const [reliefShape, setReliefShape] = useState<NonNullable<ReliefRequest['shape']>>('auto');
  const [freeRun, setFreeRun] = useState<{ title: string; progress: FreeAiProgress | null } | null>(null);
  const [freeFailure, setFreeFailure] = useState<FreeFailure | null>(null);
  const abort = useRef<AbortController | null>(null);
  const toast = useToast();
  const haptics = useHaptics();
  const picker = useImagePicker();
  const { height } = useWindowDimensions();
  const ai = useGenerationJobs(project.id, 'model');
  const [photo, setPhoto] = useState<PickedImage | null>(null);
  const [crop, setCrop] = useState<{ box: Box; displayWidth: number } | null>(null);
  const [model, setModel] = useState<string>('auto');
  const [quality, setQuality] = useState<Quality>('standard');
  const [textured, setTextured] = useState(true);
  const [submitting, setSubmitting] = useState<null | 'crop' | 'upload' | 'submit'>(null);
  const [busyJob, setBusyJob] = useState<string | null>(null);

  const configured = (ai.providers ?? []).filter((p) => p.configured);
  const cloudReady = ai.cloud && !ai.error && configured.length > 0;
  const ready = engine === 'cloud' ? cloudReady : true;
  const freeModels = project.assets.models.filter((m) => m.model?.startsWith('free/'));

  const selectPhoto = (uri: string, width: number, height: number) => {
    setPhoto({ uri, width, height, mimeType: 'image/jpeg' });
    setCrop(null);
  };

  const pick = async (source: ImageSource) => {
    const r = await picker.pick(source);
    if (r.image) setPhoto(r.image);
    else if (r.error) toast.show(r.error, 'error');
    setCrop(null);
  };

  const projectPhoto = async () => {
    const uri = project.sourceImageUri;
    if (!uri) return;
    const size = await new Promise<{ w: number; h: number }>((resolve, reject) => {
      Image.getSize(uri, (w, h) => resolve({ w, h }), reject);
    }).catch(() => null);
    if (!size) return toast.show('Could not read the project photo.', 'error');
    selectPhoto(uri, size.w, size.h);
  };

  const cropPhoto = async () => {
    if (!photo || !crop) return null;
    const rect = toImageRect(crop.box, crop.displayWidth, photo.width, photo.height);
    return cropToJpeg(photo.uri, rect);
  };

  /** Runs a free engine; on quota/busy/unavailable optionally moves on to the next free model. */
  const generateFree = async (which: Engine, only?: FreeEngine3D) => {
    if (!photo || !crop) return;
    setFreeFailure(null);
    if (which !== 'relief' && !(await consent.ensure())) return;
    const controller = new AbortController();
    abort.current = controller;
    try {
      setSubmitting('crop');
      const cropped = await cropPhoto();
      if (!cropped) return;
      setSubmitting(null);
      const onProgress = (p: FreeAiProgress) => setFreeRun((r) => (r ? { ...r, progress: p } : r));
      let modelKey: string;
      let result;
      if (which === 'relief') {
        modelKey = 'free/relief';
        setFreeRun({ title: FREE_MODEL_LABELS[modelKey], progress: null });
        result = await free.relief({ image: cropped.uri, detail: quality, shape: reliefShape }, { onProgress, signal: controller.signal });
      } else {
        const first = only ?? freeModel;
        const order = fallback && !only ? [first, ...FREE_3D_ENGINES.map((e) => e.key).filter((k) => k !== first)] : [first];
        const failures: { code: FreeAiError['code']; text: string }[] = [];
        result = null;
        modelKey = '';
        for (const key of order) {
          modelKey = `free/${key}`;
          setFreeRun({ title: FREE_MODEL_LABELS[modelKey], progress: null });
          try {
            result = await free.space3d({ image: cropped.uri, engine: key, detail: quality, token: hf.token }, { onProgress, signal: controller.signal });
            break;
          } catch (e) {
            if (!(e instanceof FreeAiError) || e.code === 'aborted' || e.code === 'input' || controller.signal.aborted) throw e;
            failures.push({ code: e.code, text: `${FREE_3D_ENGINES.find((x) => x.key === key)?.label}: ${e.message}` });
          }
        }
        if (!result) {
          if (failures.length === 1) throw new FreeAiError(failures[0].code, failures[0].text);
          const code = failures.some((f) => f.code === 'quota') ? 'quota' : failures[0].code;
          throw new FreeAiError(code, `None of the free GPU models could run right now.\n${failures.map((f) => `• ${f.text}`).join('\n')}`);
        }
      }
      const asset = await saveFreeModel({ putFile, updateAssets }, project.id, result, modelKey);
      haptics.success();
      toast.show(`${asset.name} ready`);
      setPhoto(null);
    } catch (e) {
      if (e instanceof FreeAiError && e.code === 'aborted') toast.show('Generation cancelled');
      else setFreeFailure({ message: errorMessage(e), code: e instanceof FreeAiError ? e.code : 'failed' });
    } finally {
      abort.current = null;
      setFreeRun(null);
      setSubmitting(null);
    }
  };

  const generate = async () => {
    if (!photo || !crop) return;
    if (engine !== 'cloud') return generateFree(engine);
    if (!(await consent.ensure('cloud'))) return;
    try {
      setSubmitting('crop');
      const cropped = await cropPhoto();
      if (!cropped) return;
      setSubmitting('upload');
      const sourcePath = await putFile(project.id, { name: sourceFileName(randomUUID()), mimeType: 'image/jpeg', uri: cropped.uri });
      setSubmitting('submit');
      const job = await ai.create({ sourcePath, model: model === 'auto' ? undefined : model, options: { quality, textured } });
      if (job.status === 'failed') {
        toast.show(job.error ?? 'The provider rejected the request.', 'error');
      } else {
        haptics.success();
        toast.show('Generation started');
        setPhoto(null);
      }
    } catch (e) {
      toast.show(errorMessage(e), 'error');
    } finally {
      setSubmitting(null);
    }
  };

  const jobAction = async (id: string, fn: () => Promise<unknown>) => {
    setBusyJob(id);
    try {
      await fn();
    } catch (e) {
      toast.show(errorMessage(e), 'error');
    } finally {
      setBusyJob(null);
    }
  };

  const submitLabel = submitting === 'crop' ? 'Preparing photo…' : submitting === 'upload' ? 'Uploading photo…' : submitting === 'submit' ? 'Submitting…' : freeRun ? 'Generating…' : 'Generate 3D model';
  const engineOptions = [
    { key: 'free-gpu', label: 'Free · AI GPU (360°)' },
    { key: 'relief', label: 'Free · On this device' },
    ...(cloudReady ? [{ key: 'cloud', label: 'Cloud API' }] : []),
  ];
  const freeInfo = FREE_3D_ENGINES.find((e) => e.key === freeModel)!;
  const modelOptions = [{ key: 'auto', label: 'Best available' }, ...(ai.providers ?? []).map((p) => ({ key: p.id, label: `${p.label}${p.configured ? '' : ' (not set up)'}` }))];

  return (
    <View style={styles.root}>
      <AmbientBackground />
      <SafeAreaView edges={['top', 'bottom']} style={styles.root}>
        <View style={styles.header}>
          <IconButton icon="chevron-left" accessibilityLabel="Back" onPress={goBack} testID="generate-back" />
          <View style={{ flex: 1 }}>
            <AppText variant="subheading">Generate 3D with AI</AppText>
            <AppText variant="caption" tone="muted" numberOfLines={1}>
              {project.name}
            </AppText>
          </View>
        </View>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.column}>
            {free.element}
            {consent.dialog}
            {engine === 'cloud' ? <AiStatusNotice cloud={ai.cloud} error={ai.error} providers={ai.providers} kind="model" onRetry={() => void ai.reload()} /> : null}

            <Group title="1 · PHOTO">
              <Note>Use one product on a plain background, fully in frame.</Note>
              <View style={styles.row}>
                {project.sourceImageUri ? <Button label="Project photo" icon="image" size="md" variant="secondary" onPress={() => void projectPhoto()} style={{ flex: 1 }} testID="generate-use-project-photo" /> : null}
                <Button label="Choose" icon="upload" size="md" variant="secondary" loading={picker.busy} onPress={() => void pick('library')} style={{ flex: 1 }} testID="generate-pick" />
                {Platform.OS !== 'web' ? <Button label="Camera" icon="camera" size="md" variant="secondary" onPress={() => void pick('camera')} style={{ flex: 1 }} /> : null}
              </View>
            </Group>

            {photo ? (
              <Group title="2 · CROP">
                <CropView uri={photo.uri} imageWidth={photo.width} imageHeight={photo.height} maxHeight={Math.min(460, height * 0.5)} onChange={(box, displayWidth) => setCrop({ box, displayWidth })} />
                <Note>Drag the square to frame the product; drag the corner to resize.</Note>
              </Group>
            ) : null}

            {photo ? (
              <Group title="3 · MODEL">
                <ChipGroup label="Engine" testIDPrefix="ai-engine" options={engineOptions} value={engine} onSelect={(k) => setEngine(k as Engine)} />
                {engine === 'free-gpu' ? (
                  <>
                    <ChipGroup label="Free model" testIDPrefix="free-engine" options={FREE_3D_ENGINES.map((e) => ({ key: e.key, label: e.label }))} value={freeModel} onSelect={(k) => setFreeModel(k as FreeEngine3D)} />
                    <Note>
                      {freeInfo.detail}. Runs on a free Hugging Face GPU, paid for by nobody: each device gets a small daily allowance{hf.token ? ' (raised by your Hugging Face token)' : ''}, and busy times can mean a queue. Licence: {freeInfo.license}.
                    </Note>
                    <ToggleRow label="Try other free models if busy" hint="Moves on to the next free model when one is out of allowance or offline" value={fallback} onChange={setFallback} testID="free-fallback" />
                  </>
                ) : null}
                {engine === 'relief' ? (
                  <>
                    <ChipGroup
                      label="Body shape"
                      testIDPrefix="relief-shape"
                      options={[
                        { key: 'auto', label: 'Auto' },
                        { key: 'round', label: 'Round' },
                        { key: 'soft', label: 'Soft' },
                        { key: 'boxy', label: 'Boxy' },
                        { key: 'flat', label: 'Flat' },
                      ]}
                      value={reliefShape}
                      onSelect={setReliefShape}
                    />
                    <Note>
                      Runs fully on this device, offline after a one-time ~70 MB model download. It cuts out the product (ORMBG), estimates depth (Depth Anything V2) and builds a closed 3D body: the volume is inflated from the product’s outline (round bottles, soft bags, boxy cartons) and shaped by the depth estimate. The front is your photo; the back and hidden sides cannot be seen in one photo, so they are inferred (smooth, the product’s colours, no text). Auto picks the shape from how the depth estimate curves. For a full 360° model, use TRELLIS on a free GPU.
                    </Note>
                  </>
                ) : null}
                {engine === 'cloud' ? <ChipGroup label="AI model" testIDPrefix="ai-model" options={modelOptions} value={model} onSelect={setModel} /> : null}
                <ChipGroup
                  label="Detail"
                  testIDPrefix="ai-quality"
                  options={[
                    { key: 'standard', label: 'Standard' },
                    { key: 'high', label: 'High detail' },
                  ]}
                  value={quality}
                  onSelect={setQuality}
                />
                {engine === 'cloud' ? <ToggleRow label="Textured (PBR)" hint="Bakes colour and material maps into the model" value={textured} onChange={setTextured} /> : null}
                <Button label={submitLabel} icon="cpu" loading={!!submitting || !!freeRun} disabled={!ready || !crop || !!submitting || !!freeRun} onPress={() => void generate()} testID="generate-submit" />
                {engine === 'cloud' ? (
                  !ready ? <Note>Generation is disabled until the AI service is available (see the notice above).</Note> : <Note>Typical time: 1–4 minutes. You can leave this screen; the job keeps running.</Note>
                ) : (
                  <Note>{engine === 'relief' ? 'Typical time: 10–60 seconds, depending on the device.' : 'Typical time: 1–3 minutes when a free GPU is available.'}</Note>
                )}
              </Group>
            ) : null}

            {freeRun ? <FreeRunCard title={freeRun.title} progress={freeRun.progress} onCancel={() => abort.current?.abort()} /> : null}
            {freeFailure ? (
              <FreeErrorCard message={freeFailure.message}>
                {photo && crop ? <Button label="Try again" icon="refresh-cw" size="sm" variant="secondary" onPress={() => void generateFree(engine === 'relief' ? 'relief' : 'free-gpu')} testID="free-retry" /> : null}
                {photo && crop && engine !== 'relief' ? <Button label="Make it on this device" icon="smartphone" size="sm" onPress={() => (setEngine('relief'), void generateFree('relief'))} testID="free-use-relief" /> : null}
                {freeFailure.code === 'quota' && !hf.token ? <Button label="Add free HF token" icon="key" size="sm" variant="ghost" onPress={() => router.push('/profile')} /> : null}
              </FreeErrorCard>
            ) : null}

            {freeModels.length ? (
              <Group title="FREE MODELS">
                {freeModels.map((m) => (
                  <View key={m.id} style={styles.freeItem} testID={`free-model-${m.id}`}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <AppText variant="bodyMedium" numberOfLines={1}>
                        {m.name}
                      </AppText>
                      <AppText variant="caption" tone="muted">
                        {new Date(m.createdAt).toLocaleString()}
                      </AppText>
                    </View>
                    {m.model === 'free/relief' ? <Badge label="3D · inferred back" /> : <Badge label="360°" tone="success" />}
                    <Button
                      label={then === 'commercial' ? 'Use in commercial' : 'Use in studio'}
                      icon="box"
                      size="sm"
                      onPress={() => {
                        setPendingModel(project.id, m.id, then);
                        goBack();
                      }}
                      testID="free-use"
                    />
                  </View>
                ))}
              </Group>
            ) : null}

            <Group title="CLOUD API GENERATIONS">
              {ai.loading ? <ActivityIndicator color={colors.cyan} /> : null}
              {!ai.loading && ai.jobs.length === 0 ? <Note>{ai.cloud ? 'No cloud generations for this project yet.' : 'Optional: paid cloud AI providers need a cloud account and server keys. The free engines above need neither.'}</Note> : null}
              {ai.jobs.map((job) => (
                <JobCard
                  key={job.id}
                  job={job}
                  busy={busyJob === job.id}
                  onCancel={() => void jobAction(job.id, () => ai.cancel(job.id))}
                  onRetry={() => void jobAction(job.id, () => ai.retry(job.id))}
                  onUse={() => {
                    setPendingModel(project.id, `ai-${job.id}`);
                    goBack();
                  }}
                />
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
  freeItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.04)' },
});
