import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * App-side client for the `ai-generate` Supabase Edge Function. The app never sees a
 * provider API key: it only sends its own Supabase session, and the function calls
 * fal.ai / Meshy with server-side secrets.
 */
export type JobKind = 'model' | 'video';
export type JobStatus = 'queued' | 'running' | 'finalizing' | 'succeeded' | 'failed' | 'canceled';

export interface GenerationJob {
  id: string;
  projectId: string;
  kind: JobKind;
  provider: string;
  model: string;
  status: JobStatus;
  progress: number;
  error: string | null;
  outputPath: string | null;
  outputUrl: string | null;
  sourcePath: string;
  options: { prompt?: string; duration?: number; textured?: boolean; quality?: string };
  estimatedCostUsd: number | null;
  createdAt: string;
  completedAt: string | null;
}

export interface ProviderModelInfo {
  id: string;
  provider: string;
  providerLabel: string;
  label: string;
  kind: JobKind;
  description: string;
  configured: boolean;
  secretName: string;
  estimateUsd: number | null;
}

export interface CreateJobInput {
  kind: JobKind;
  projectId: string;
  sourcePath: string;
  model?: string;
  options?: { prompt?: string; duration?: 5 | 10; textured?: boolean; quality?: 'standard' | 'high'; seed?: number };
}

export const isActive = (s: JobStatus) => s === 'queued' || s === 'running' || s === 'finalizing';

export type AiErrorCode =
  | 'no_cloud'
  | 'function_unavailable'
  | 'not_configured'
  | 'unauthorized'
  | 'too_many_active'
  | 'daily_limit'
  | 'network'
  | 'server';

export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode | string,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'AiError';
  }
}

export const FUNCTION_NAME = 'ai-generate';

/** Turns a supabase-js functions error into a typed, user-presentable AiError. */
export async function toAiError(error: unknown): Promise<AiError> {
  const e = error as { name?: string; message?: string; context?: unknown };
  const ctx = e?.context as { status?: number; json?: () => Promise<unknown>; text?: () => Promise<string> } | undefined;
  if (e?.name === 'FunctionsHttpError' && ctx && typeof ctx.status === 'number') {
    let body: unknown = null;
    try {
      body = typeof ctx.json === 'function' ? await ctx.json() : null;
    } catch {
      body = null;
    }
    const err = (body as { error?: { code?: string; message?: string } } | null)?.error;
    if (err?.message) return new AiError(err.code ?? 'server', err.message, ctx.status);
    if (ctx.status === 404) return new AiError('function_unavailable', 'The AI service is not deployed on this Supabase project (ai-generate function not found).', 404);
    if (ctx.status === 401) return new AiError('unauthorized', 'Your session expired. Sign in again to use AI generation.', 401);
    return new AiError('server', `The AI service returned an error (HTTP ${ctx.status}).`, ctx.status);
  }
  if (e?.name === 'FunctionsRelayError') return new AiError('function_unavailable', 'The AI service could not be reached on this Supabase project. Is the ai-generate function deployed?');
  if (e?.name === 'FunctionsFetchError') return new AiError('network', 'Could not reach the AI service. Check your connection and try again.');
  return new AiError('server', e?.message || 'The AI service failed unexpectedly.');
}

export class AiClient {
  constructor(private readonly client: SupabaseClient | null) {}

  get available() {
    return !!this.client;
  }

  private async call<T>(body: Record<string, unknown>): Promise<T> {
    if (!this.client) throw new AiError('no_cloud', 'AI generation runs on the SPIN3D cloud backend. Sign in with a cloud account to use it.');
    const { data, error } = await this.client.functions.invoke(FUNCTION_NAME, { body });
    if (error) throw await toAiError(error);
    if (!data || typeof data !== 'object') throw new AiError('server', 'The AI service returned an empty response.');
    return data as T;
  }

  async providers(): Promise<ProviderModelInfo[]> {
    return (await this.call<{ models: ProviderModelInfo[] }>({ action: 'providers' })).models ?? [];
  }
  async create(input: CreateJobInput): Promise<GenerationJob> {
    return (await this.call<{ job: GenerationJob }>({ action: 'create', ...input })).job;
  }
  async status(jobId: string): Promise<GenerationJob> {
    return (await this.call<{ job: GenerationJob }>({ action: 'status', jobId })).job;
  }
  async list(projectId: string): Promise<GenerationJob[]> {
    return (await this.call<{ jobs: GenerationJob[] }>({ action: 'list', projectId })).jobs ?? [];
  }
  async cancel(jobId: string): Promise<GenerationJob> {
    return (await this.call<{ job: GenerationJob }>({ action: 'cancel', jobId })).job;
  }
  async retry(jobId: string): Promise<GenerationJob> {
    return (await this.call<{ job: GenerationJob }>({ action: 'retry', jobId })).job;
  }
}

/** Poll delay: quick at first, then backing off for long-running jobs. */
export function pollDelayMs(attempt: number, errorStreak = 0): number {
  const base = attempt < 5 ? 3000 : attempt < 20 ? 5000 : 8000;
  return Math.min(30000, base * 2 ** Math.min(errorStreak, 3));
}
