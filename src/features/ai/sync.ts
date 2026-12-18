import { FREE_MODEL_LABELS } from '@/features/free/labels';
import { withModel, withVideo, type ModelAsset, type ProjectAssets, type VideoAsset, type VideoFormat } from '@/features/projects/assets';

import type { GenerationJob } from './client';

/** Encodes the target aspect in the uploaded start-frame name, so it survives app restarts. */
const FORMAT_TAG: Record<VideoFormat, string> = { '9:16': '916', '1:1': '11', '16:9': '169' };
export const frameFileName = (format: VideoFormat, id: string) => `ai-frame-${FORMAT_TAG[format]}-${id}.jpg`;
export const sourceFileName = (id: string) => `ai-source-${id}.jpg`;

export function formatFromSource(path: string): VideoFormat {
  const m = /ai-frame-(916|11|169)-/.exec(path);
  return m?.[1] === '916' ? '9:16' : m?.[1] === '169' ? '16:9' : '1:1';
}

export const NOMINAL_SIZE: Record<VideoFormat, { width: number; height: number }> = {
  '9:16': { width: 1080, height: 1920 },
  '1:1': { width: 1080, height: 1080 },
  '16:9': { width: 1920, height: 1080 },
};

export function modelAssetFromJob(job: GenerationJob, label: string): ModelAsset | null {
  if (job.kind !== 'model' || job.status !== 'succeeded' || !job.outputPath) return null;
  return { id: `ai-${job.id}`, path: job.outputPath, name: label, source: 'ai', model: job.model, jobId: job.id, createdAt: job.completedAt ?? job.createdAt };
}

export function videoAssetFromJob(job: GenerationJob, style: string): VideoAsset | null {
  if (job.kind !== 'video' || job.status !== 'succeeded' || !job.outputPath) return null;
  const format = formatFromSource(job.sourcePath ?? '');
  return {
    id: `ai-${job.id}`,
    path: job.outputPath,
    source: 'ai',
    format,
    // Kling keeps the start frame's aspect; its exact pixel size is set by the provider.
    width: 0,
    height: 0,
    durationSec: job.options?.duration === 10 ? 10 : 5,
    style,
    model: job.model,
    jobId: job.id,
    createdAt: job.completedAt ?? job.createdAt,
  };
}

/** Adds every succeeded job that isn't in the project yet. Returns null when nothing changes. */
export function syncJobsIntoAssets(assets: ProjectAssets, jobs: GenerationJob[], labelFor: (job: GenerationJob) => string): ProjectAssets | null {
  let next = assets;
  for (const job of jobs) {
    if (job.status !== 'succeeded') continue;
    if (job.kind === 'model' && !next.models.some((m) => m.jobId === job.id)) {
      const asset = modelAssetFromJob(job, labelFor(job));
      if (asset) next = withModel(next, asset);
    } else if (job.kind === 'video' && !next.videos.some((v) => v.jobId === job.id)) {
      const asset = videoAssetFromJob(job, labelFor(job));
      if (asset) next = withVideo(next, asset);
    }
  }
  return next === assets ? null : next;
}

export const MODEL_LABELS: Record<string, string> = {
  'fal-ai/trellis-2': 'TRELLIS.2',
  'fal-ai/hunyuan3d/v2': 'Hunyuan3D 2',
  'meshy-latest': 'Meshy',
  'fal-ai/kling-video/v2.6/pro/image-to-video': 'Kling 2.6 Pro',
  ...FREE_MODEL_LABELS,
};
export const modelLabel = (id: string) => MODEL_LABELS[id] ?? id;
