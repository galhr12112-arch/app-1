import {
  clampProgress,
  errorDetail,
  httpError,
  ProviderError,
  type FetchLike,
  type PollResult,
  type Provider,
  type ProviderModel,
  type Submission,
  type SubmitInput,
} from './types.ts';

/**
 * Meshy Image-to-3D (https://api.meshy.ai/openapi/v1/image-to-3d). Auth: Bearer.
 * Create returns { result: taskId }; GET /{id} returns status PENDING | IN_PROGRESS |
 * SUCCEEDED | FAILED | CANCELED, progress 0–100, model_urls.glb and task_error.message.
 */
const BASE = 'https://api.meshy.ai/openapi/v1/image-to-3d';

export const MESHY_MODELS: ProviderModel[] = [
  {
    id: 'meshy-latest',
    label: 'Meshy (latest)',
    kind: 'model',
    description: 'Meshy image-to-3D with PBR textures. Paid plans include commercial use.',
    // Meshy API pricing: 20 credits untextured, 30 textured (credit price depends on the plan).
    estimateUsd: (o) => (o.textured === false ? 0.2 : 0.3),
  },
];

export function createMeshyProvider(apiKey: string, fetchImpl: FetchLike): Provider {
  const headers = { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', Accept: 'application/json' };
  return {
    id: 'meshy',
    label: 'Meshy',
    secretName: 'MESHY_API_KEY',
    models: MESHY_MODELS,

    async submit(_m: ProviderModel, input: SubmitInput): Promise<Submission> {
      const textured = input.options.textured !== false;
      const res = await fetchImpl(BASE, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          image_url: input.imageUrl,
          ai_model: 'latest',
          should_texture: textured,
          enable_pbr: textured,
          should_remesh: true,
          target_polycount: input.options.quality === 'high' ? 100000 : 30000,
          target_formats: ['glb'],
        }),
      });
      if (!res.ok) throw httpError(res.status, await errorDetail(res), 'Meshy');
      const body = (await res.json()) as Record<string, unknown>;
      if (typeof body.result !== 'string' || !/^[\w-]{6,80}$/.test(body.result)) throw new ProviderError('Meshy did not return a task id');
      return { providerJobId: body.result, state: {} };
    },

    async poll(_m: ProviderModel, sub: Submission): Promise<PollResult> {
      const res = await fetchImpl(`${BASE}/${encodeURIComponent(sub.providerJobId)}`, { headers });
      if (!res.ok) throw httpError(res.status, await errorDetail(res), 'Meshy');
      const task = (await res.json()) as Record<string, unknown>;
      const progress = clampProgress(task.progress);
      switch (task.status) {
        case 'PENDING':
          return { state: 'queued', progress };
        case 'IN_PROGRESS':
          return { state: 'running', progress };
        case 'SUCCEEDED': {
          const urls = task.model_urls as Record<string, unknown> | undefined;
          const glb = typeof urls?.glb === 'string' ? urls.glb : undefined;
          return glb ? { state: 'succeeded', progress: 100, resultUrl: glb } : { state: 'failed', error: 'Meshy finished without a GLB file' };
        }
        case 'FAILED':
        case 'CANCELED':
        case 'EXPIRED': {
          const err = task.task_error as { message?: unknown } | undefined;
          return { state: 'failed', error: typeof err?.message === 'string' && err.message ? `Meshy: ${err.message}` : `Meshy task ${String(task.status).toLowerCase()}` };
        }
        default:
          return { state: 'running', progress };
      }
    },
  };
}
