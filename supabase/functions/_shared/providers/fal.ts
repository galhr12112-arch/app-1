import {
  clampProgress,
  errorDetail,
  httpError,
  ProviderError,
  type FetchLike,
  type GenerationOptions,
  type PollResult,
  type Provider,
  type ProviderModel,
  type Submission,
  type SubmitInput,
} from './types.ts';

/**
 * fal.ai queue API (https://queue.fal.run). Auth: `Authorization: Key <FAL_KEY>`.
 * Submit returns { request_id, status_url, response_url, cancel_url }; status is
 * IN_QUEUE | IN_PROGRESS | COMPLETED; the result is fetched from response_url.
 */
const QUEUE = 'https://queue.fal.run';

interface FalModel extends ProviderModel {
  endpoint: string;
  buildInput: (imageUrl: string, o: GenerationOptions) => Record<string, unknown>;
  /** Picks the asset URL out of the model's output JSON. */
  resultUrl: (output: Record<string, unknown>) => string | undefined;
}

const fileUrl = (v: unknown): string | undefined =>
  v && typeof v === 'object' && typeof (v as { url?: unknown }).url === 'string' ? (v as { url: string }).url : undefined;

export const FAL_MODELS: FalModel[] = [
  {
    id: 'fal-ai/trellis-2',
    endpoint: 'fal-ai/trellis-2',
    label: 'TRELLIS.2',
    kind: 'model',
    description: 'Microsoft TRELLIS.2 — textured GLB with PBR materials; strong shape fidelity for products.',
    buildInput: (image_url, o) => ({
      image_url,
      resolution: o.quality === 'high' ? 1536 : 1024,
      texture_size: o.quality === 'high' ? 4096 : 2048,
      remesh: true,
      decimation_target: o.quality === 'high' ? 300000 : 150000,
      ...(o.seed !== undefined ? { seed: o.seed } : {}),
    }),
    resultUrl: (out) => fileUrl(out.model_glb) ?? fileUrl(out.model_mesh),
    estimateUsd: () => null, // see fal.ai/pricing — not published in the API schema
  },
  {
    id: 'fal-ai/hunyuan3d/v2',
    endpoint: 'fal-ai/hunyuan3d/v2',
    label: 'Hunyuan3D 2.0',
    kind: 'model',
    description: 'Tencent Hunyuan3D 2.0 — GLB mesh, optional texture. License excludes EU, UK and South Korea.',
    buildInput: (input_image_url, o) => ({
      input_image_url,
      textured_mesh: o.textured !== false,
      octree_resolution: o.quality === 'high' ? 380 : 256,
      num_inference_steps: 50,
      ...(o.seed !== undefined ? { seed: o.seed } : {}),
    }),
    resultUrl: (out) => fileUrl(out.model_mesh),
    // fal lists $0.16 per generation; textured meshes are charged 3×.
    estimateUsd: (o) => (o.textured === false ? 0.16 : 0.48),
  },
  {
    id: 'fal-ai/kling-video/v2.6/pro/image-to-video',
    endpoint: 'fal-ai/kling-video/v2.6/pro/image-to-video',
    label: 'Kling 2.6 Pro',
    kind: 'video',
    description: 'Kling 2.6 Pro image-to-video, 1080p, 5 or 10 s. Output follows the start frame’s aspect ratio.',
    buildInput: (start_image_url, o) => ({
      start_image_url,
      prompt: (o.prompt ?? 'Slow cinematic camera move around the product, studio lighting').slice(0, 2400),
      duration: String(o.duration ?? 5),
      negative_prompt: 'blur, distort, low quality, warped product, extra objects, text artifacts',
      generate_audio: false,
    }),
    resultUrl: (out) => fileUrl(out.video),
    // fal lists $0.07 per second without audio.
    estimateUsd: (o) => 0.07 * (o.duration ?? 5),
  },
];

interface FalState {
  status_url: string;
  response_url: string;
  cancel_url?: string;
}

/** Queue URLs must stay on fal's queue host; never follow anything else with our key. */
function assertFalUrl(u: unknown): string {
  if (typeof u !== 'string') throw new ProviderError('fal.ai returned no queue URL');
  const url = new URL(u);
  if (url.protocol !== 'https:' || !(url.hostname === 'queue.fal.run' || url.hostname.endsWith('.fal.run'))) {
    throw new ProviderError(`Unexpected fal.ai queue URL host: ${url.hostname}`);
  }
  return u;
}

export function createFalProvider(apiKey: string, fetchImpl: FetchLike): Provider {
  const headers = { Authorization: `Key ${apiKey}`, 'Content-Type': 'application/json', Accept: 'application/json' };
  const asFal = (m: ProviderModel) => {
    const model = FAL_MODELS.find((x) => x.id === m.id);
    if (!model) throw new ProviderError(`Unknown fal.ai model ${m.id}`);
    return model;
  };

  return {
    id: 'fal',
    label: 'fal.ai',
    secretName: 'FAL_KEY',
    models: FAL_MODELS,

    async submit(m: ProviderModel, input: SubmitInput): Promise<Submission> {
      const model = asFal(m);
      const res = await fetchImpl(`${QUEUE}/${model.endpoint}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(model.buildInput(input.imageUrl, input.options)),
      });
      if (!res.ok) throw httpError(res.status, await errorDetail(res), 'fal.ai');
      const body = (await res.json()) as Record<string, unknown>;
      if (typeof body.request_id !== 'string') throw new ProviderError('fal.ai did not return a request id');
      const state: FalState = {
        status_url: assertFalUrl(body.status_url),
        response_url: assertFalUrl(body.response_url),
        ...(typeof body.cancel_url === 'string' ? { cancel_url: assertFalUrl(body.cancel_url) } : {}),
      };
      return { providerJobId: body.request_id, state: { ...state } };
    },

    async poll(m: ProviderModel, sub: Submission): Promise<PollResult> {
      const model = asFal(m);
      const st = sub.state as unknown as FalState;
      const res = await fetchImpl(assertFalUrl(st.status_url), { headers });
      if (!res.ok) throw httpError(res.status, await errorDetail(res), 'fal.ai');
      const status = (await res.json()) as Record<string, unknown>;
      if (status.status === 'IN_QUEUE') return { state: 'queued', progress: 2 };
      if (status.status === 'IN_PROGRESS') return { state: 'running', progress: clampProgress(status.progress) };
      if (status.status !== 'COMPLETED') return { state: 'running' };
      if (typeof status.error === 'string' && status.error) return { state: 'failed', error: status.error.slice(0, 500) };

      const out = await fetchImpl(assertFalUrl(st.response_url), { headers });
      if (!out.ok) {
        const detail = await errorDetail(out);
        // 4xx on the result means the model run itself failed (validation, safety filter…).
        if (out.status < 500) return { state: 'failed', error: `fal.ai: ${detail}` };
        throw httpError(out.status, detail, 'fal.ai');
      }
      const output = (await out.json()) as Record<string, unknown>;
      const url = model.resultUrl(output);
      if (!url) return { state: 'failed', error: 'fal.ai finished without returning a file' };
      return { state: 'succeeded', progress: 100, resultUrl: url };
    },

    async cancel(_m: ProviderModel, sub: Submission) {
      const st = sub.state as unknown as FalState;
      if (!st.cancel_url) return;
      await fetchImpl(assertFalUrl(st.cancel_url), { method: 'PUT', headers });
    },
  };
}
