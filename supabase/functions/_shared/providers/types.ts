/**
 * Provider contract for AI generation. Each provider turns a source image (signed URL)
 * into an asynchronous remote job; the backend polls it and stores the result.
 * Providers are plain fetch-based modules so they run in Deno (Edge Functions) and Node (tests).
 */
export type JobKind = 'model' | 'video';

export type PollState = 'queued' | 'running' | 'succeeded' | 'failed';

export interface SubmitInput {
  /** Short-lived HTTPS URL of the source image (signed storage URL). */
  imageUrl: string;
  /** Validated generation options (see options.ts). */
  options: GenerationOptions;
}

export interface Submission {
  providerJobId: string;
  /** Opaque data the provider needs to poll / cancel later (stored as jsonb). */
  state: Record<string, unknown>;
}

export interface PollResult {
  state: PollState;
  progress?: number;
  /** URL of the generated asset once succeeded (GLB for models, MP4 for videos). */
  resultUrl?: string;
  error?: string;
}

export interface GenerationOptions {
  /** Video: text prompt describing the motion / style. */
  prompt?: string;
  /** Video: seconds. */
  duration?: 5 | 10;
  /** Model: request PBR textures where the model supports it. */
  textured?: boolean;
  /** Model: detail level. */
  quality?: 'standard' | 'high';
  seed?: number;
}

export interface ProviderModel {
  id: string;
  label: string;
  kind: JobKind;
  description: string;
  /** Best-effort USD estimate for one job with these options (from the provider's public pricing). */
  estimateUsd: (o: GenerationOptions) => number | null;
}

export type FetchLike = (input: string, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

export interface Provider {
  id: string;
  label: string;
  /** Name of the secret this provider needs, e.g. FAL_KEY. */
  secretName: string;
  models: ProviderModel[];
  submit(model: ProviderModel, input: SubmitInput): Promise<Submission>;
  poll(model: ProviderModel, submission: Submission): Promise<PollResult>;
  cancel?(model: ProviderModel, submission: Submission): Promise<void>;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    /** True when retrying the same request later may succeed (rate limit, 5xx, network). */
    readonly transient = false,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export const clampProgress = (p: unknown): number | undefined =>
  typeof p === 'number' && Number.isFinite(p) ? Math.max(0, Math.min(100, Math.round(p))) : undefined;

/** Extracts a human-readable message from a provider error body. */
export async function errorDetail(res: Awaited<ReturnType<FetchLike>>): Promise<string> {
  let text = '';
  try {
    text = await res.text();
    const body = JSON.parse(text) as Record<string, unknown>;
    const d = body.detail ?? body.message ?? body.error;
    if (typeof d === 'string') return d.slice(0, 500);
    if (Array.isArray(d)) return d.map((x) => (typeof x === 'object' && x && 'msg' in x ? String((x as { msg: unknown }).msg) : String(x))).join('; ').slice(0, 500);
    if (d && typeof d === 'object' && 'message' in d) return String((d as { message: unknown }).message).slice(0, 500);
  } catch {
    // not JSON
  }
  return (text || `HTTP ${res.status}`).slice(0, 500);
}

export function httpError(status: number, detail: string, provider: string): ProviderError {
  const transient = status === 408 || status === 429 || status >= 500;
  const prefix =
    status === 401 || status === 403
      ? `${provider} rejected the API key`
      : status === 402
        ? `${provider} account has insufficient credit`
        : status === 429
          ? `${provider} rate limit reached`
          : `${provider} error ${status}`;
  return new ProviderError(`${prefix}: ${detail}`, status, transient);
}
