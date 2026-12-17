import { randomUUID } from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Image, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AiStatusNotice } from '@/components/ai/AiStatusNotice';
import { CropView } from '@/components/ai/CropView';
import { toImageRect, type Box } from '@/components/ai/cropMath';
import { JobCard } from '@/components/ai/JobCard';
import { useToast } from '@/components/feedback/Toast';
import { ChipGroup } from '@/components/studio/controls/Chips';
import { Group, Note, ToggleRow } from '@/components/studio/controls/Row';
import { AmbientBackground, AppText, Button, EmptyState, IconButton } from '@/components/ui';
import { cropToJpeg } from '@/features/ai/crop';
import { setPendingModel } from '@/features/ai/pendingModel';
import { sourceFileName } from '@/features/ai/sync';
import { useGenerationJobs } from '@/features/ai/useGenerationJobs';
import { useProject, useProjects } from '@/features/projects/ProjectsProvider';
import type { PickedImage, Project } from '@/features/projects/types';
import { useHaptics } from '@/hooks/useHaptics';
import { useImagePicker, type ImageSource } from '@/hooks/useImagePicker';
import { errorMessage } from '@/lib/errors';
import { colors, spacing } from '@/theme';

const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function GenerateRoute() {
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
  return <GenerateModel key={project.id} project={project} />;
}

type Quality = 'standard' | 'high';

function GenerateModel({ project }: { project: Project }) {
  const { putFile } = useProjects();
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
  const ready = ai.cloud && !ai.error && configured.length > 0;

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

  const generate = async () => {
    if (!photo || !crop) return;
    try {
      setSubmitting('crop');
      const rect = toImageRect(crop.box, crop.displayWidth, photo.width, photo.height);
      const cropped = await cropToJpeg(photo.uri, rect);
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

  const submitLabel = submitting === 'crop' ? 'Preparing photo…' : submitting === 'upload' ? 'Uploading photo…' : submitting === 'submit' ? 'Submitting…' : 'Generate 3D model';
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
            <AiStatusNotice cloud={ai.cloud} error={ai.error} providers={ai.providers} kind="model" onRetry={() => void ai.reload()} />

            <Group title="1 · PHOTO">
              <Note>Use one product on a plain background, fully in frame. The AI reconstructs the hidden sides.</Note>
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
                <ChipGroup label="AI model" testIDPrefix="ai-model" options={modelOptions} value={model} onSelect={setModel} />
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
                <ToggleRow label="Textured (PBR)" hint="Bakes colour and material maps into the model" value={textured} onChange={setTextured} />
                <Button label={submitLabel} icon="cpu" loading={!!submitting} disabled={!ready || !crop || !!submitting} onPress={() => void generate()} testID="generate-submit" />
                {!ready ? <Note>Generation is disabled until the AI service is available (see the notice above).</Note> : <Note>Typical time: 1–4 minutes. You can leave this screen; the job keeps running.</Note>}
              </Group>
            ) : null}

            <Group title="GENERATIONS">
              {ai.loading ? <ActivityIndicator color={colors.cyan} /> : null}
              {!ai.loading && ai.jobs.length === 0 ? <Note>{ai.cloud ? 'No generations for this project yet.' : 'Generations appear here once you use a cloud account.'}</Note> : null}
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
});
