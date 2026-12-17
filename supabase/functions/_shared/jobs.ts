import { ProviderRegistry } from './providers/registry.ts';
import { ProviderError, type FetchLike, type GenerationOptions, type JobKind, type PollResult } from './providers/types.ts';

/**
 * AI generation job service. Pure logic with injected storage/database so it runs in the
 * Edge Function (Deno) and in unit tests (Node). The client never talks to providers.
 */

export type JobStatus = 'queued' | 'running' | 'finalizing' | 'succeeded' | 'failed' | 'canceled';
const ACTIVE: JobStatus[] = ['queued', 'running', 'finalizing'];

export interface JobRow {
  id: string;
  user_id: string;
  project_id: string;
  kind: JobKind;
  provider: string;
  provider_model: string;
  status: JobStatus;
  progress: number;
  source_path: string;
  options: GenerationOptions;
  provider_job_id: string | null;
  provider_state: Record<string, unknown>;
  output_path: string | null;
  output_bytes: number | null;
  error: string | null;
  estimated_cost_usd: number | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface JobStore {
  projectExists(userId: string, projectId: string): Promise<boolean>;
  insertJob(row: Omit<JobRow, 'id' | 'created_at' | 'updated_at'>): Promise<JobRow>;
  getJob(userId: string, jobId: string): Promise<JobRow | null>;
  listJobs(userId: string, projectId: string, limit: number): Promise<JobRow[]>;
  /** Updates only if the job's current status is in `onlyIf` (when given). Returns the row or null. */
  updateJob(jobId: string, patch: Partial<JobRow>, onlyIf?: JobStatus[]): Promise<JobRow | null>;
  countJobs(userId: string, filter: { statuses?: JobStatus[]; sinceIso?: string }): Promise<number>;
}

export interface ObjectStore {
  signedUrl(path: string, ttlSeconds: number): Promise<string>;
  upload(path: string, bytes: Uint8Array, contentType: string): Promise<void>;
  exists(path: string): Promise<boolean>;
}

export interface JobServiceDeps {
  store: JobStore;
  objects: ObjectStore;
  registry: ProviderRegistry;
  fetch: FetchLike;
  now?: () => Date;
  limits?: Partial<Limits>;
}

export interface Limits {
  maxActivePerUser: number;
  maxPerDay: number;
  maxOutputBytes: number;
  /** A job still not done after this long is failed as timed out. */
  timeoutMinutes: number;
}

const DEFAULT_LIMITS: Limits = { maxActivePerUser: 3, maxPerDay: 40, maxOutputBytes: 100 * 1024 * 1024, timeoutMinutes: 45 };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Public job shape returned to the app. */
export interface JobView {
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
  /** The uploaded input image (in the user's own project folder). */
  sourcePath: string;
  options: GenerationOptions;
  estimatedCostUsd: number | null;
  createdAt: string;
  completedAt: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SOURCE_FILE = /^[\w.-]{1,120}\.(jpe?g|png|webp)$/i;

function parseOptions(kind: JobKind, raw: unknown): GenerationOptions {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out: GenerationOptions = {};
  if (kind === 'video') {
    if (typeof o.prompt === 'string') out.prompt = o.prompt.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 1200);
    out.duration = o.duration === 10 ? 10 : 5;
  } else {
    out.textured = o.textured !== false;
    out.quality = o.quality === 'high' ? 'high' : 'standard';
  }
  if (typeof o.seed === 'number' && Number.isInteger(o.seed) && o.seed >= 0 && o.seed < 2 ** 31) out.seed = o.seed;
  return out;
}

export class JobService {
  private readonly limits: Limits;
  private readonly now: () => Date;

  constructor(private readonly deps: JobServiceDeps) {
    this.limits = { ...DEFAULT_LIMITS, ...deps.limits };
    this.now = deps.now ?? (() => new Date());
  }

  async handle(userId: string, body: unknown): Promise<unknown> {
    const b = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    switch (b.action) {
      case 'providers':
        return { models: this.deps.registry.describe() };
      case 'create':
        return { job: await this.create(userId, b) };
      case 'status':
        return { job: await this.status(userId, String(b.jobId ?? '')) };
      case 'list':
        return { jobs: await this.list(userId, String(b.projectId ?? '')) };
      case 'cancel':
        return { job: await this.cancel(userId, String(b.jobId ?? '')) };
      case 'retry':
        return { job: await this.retry(userId, String(b.jobId ?? '')) };
      default:
        throw new ApiError(400, 'bad_action', 'Unknown action.');
    }
  }

  async create(userId: string, b: Record<string, unknown>): Promise<JobView> {
    const kind = b.kind === 'video' ? 'video' : b.kind === 'model' ? 'model' : null;
    if (!kind) throw new ApiError(400, 'bad_kind', 'kind must be "model" or "video".');
    const projectId = String(b.projectId ?? '');
    if (!UUID.test(projectId)) throw new ApiError(400, 'bad_project', 'Invalid project id.');
    const sourcePath = String(b.sourcePath ?? '');
    const prefix = `${userId}/${projectId}/`;
    if (!sourcePath.startsWith(prefix) || !SOURCE_FILE.test(sourcePath.slice(prefix.length))) {
      throw new ApiError(400, 'bad_source', 'The source image must be an uploaded image in this project.');
    }
    if (!(await this.deps.store.projectExists(userId, projectId))) throw new ApiError(404, 'no_project', 'Project not found.');
    if (!(await this.deps.objects.exists(sourcePath))) throw new ApiError(400, 'no_source', 'The source image was not found in storage.');

    const resolved = this.deps.registry.resolve(kind, typeof b.model === 'string' ? b.model : undefined);
    if (!resolved) {
      throw new ApiError(
        503,
        'not_configured',
        kind === 'model'
          ? 'No image-to-3D provider is configured on the server. Set FAL_KEY or MESHY_API_KEY for the ai-generate function.'
          : 'No video provider is configured on the server. Set FAL_KEY for the ai-generate function.',
      );
    }
    return this.start(userId, projectId, kind, sourcePath, parseOptions(kind, b.options), resolved.provider.id, resolved.model.id);
  }

  private async start(userId: string, projectId: string, kind: JobKind, sourcePath: string, options: GenerationOptions, providerId: string, modelId: string): Promise<JobView> {
    const { store } = this.deps;
    const active = await store.countJobs(userId, { statuses: ACTIVE });
    if (active >= this.limits.maxActivePerUser) throw new ApiError(429, 'too_many_active', `You already have ${active} generations running. Wait for one to finish.`);
    const since = new Date(this.now().getTime() - 24 * 3600 * 1000).toISOString();
    if ((await store.countJobs(userId, { sinceIso: since })) >= this.limits.maxPerDay) {
      throw new ApiError(429, 'daily_limit', 'Daily generation limit reached. Try again tomorrow.');
    }
    const resolved = this.deps.registry.get(providerId, modelId);
    if (!resolved) throw new ApiError(503, 'not_configured', `Provider ${providerId} is not configured on the server.`);

    let job = await store.insertJob({
      user_id: userId,
      project_id: projectId,
      kind,
      provider: providerId,
      provider_model: modelId,
      status: 'queued',
      progress: 0,
      source_path: sourcePath,
      options,
      provider_job_id: null,
      provider_state: {},
      output_path: null,
      output_bytes: null,
      error: null,
      estimated_cost_usd: resolved.model.estimateUsd(options),
      completed_at: null,
    });

    try {
      const imageUrl = await this.deps.objects.signedUrl(sourcePath, 60 * 60);
      const sub = await resolved.provider.submit(resolved.model, { imageUrl, options });
      job = (await store.updateJob(job.id, { status: 'running', progress: 1, provider_job_id: sub.providerJobId, provider_state: sub.state })) ?? job;
    } catch (e) {
      job = (await store.updateJob(job.id, { status: 'failed', error: messageOf(e), completed_at: this.now().toISOString() })) ?? job;
    }
    return this.view(job);
  }

  async status(userId: string, jobId: string): Promise<JobView> {
    let job = await this.requireJob(userId, jobId);
    if (job.status !== 'running' && job.status !== 'queued') return this.view(job);
    const resolved = this.deps.registry.get(job.provider, job.provider_model);
    if (!resolved) return this.view((await this.fail(job, `Provider ${job.provider} is no longer configured on the server.`)) ?? job);
    if (!job.provider_job_id) return this.view(job);

    let result: PollResult;
    try {
      result = await resolved.provider.poll(resolved.model, { providerJobId: job.provider_job_id, state: job.provider_state });
    } catch (e) {
      if (this.timedOut(job)) return this.view((await this.fail(job, `Timed out: ${messageOf(e)}`)) ?? job);
      if (e instanceof ProviderError && !e.transient) return this.view((await this.fail(job, e.message)) ?? job);
      return this.view(job); // transient: try again on the next poll
    }

    if (result.state === 'failed') return this.view((await this.fail(job, result.error ?? 'Generation failed.')) ?? job);
    if (result.state !== 'succeeded' || !result.resultUrl) {
      if (this.timedOut(job)) return this.view((await this.fail(job, 'Generation timed out.')) ?? job);
      const progress = Math.max(job.progress, Math.min(97, result.progress ?? job.progress));
      if (progress !== job.progress) job = (await this.deps.store.updateJob(job.id, { progress }, ['running', 'queued'])) ?? job;
      return this.view(job);
    }

    // Claim finalization so concurrent polls don't download twice.
    const claimed = await this.deps.store.updateJob(job.id, { status: 'finalizing', progress: 98 }, ['running', 'queued']);
    if (!claimed) return this.view((await this.deps.store.getJob(userId, jobId)) ?? job);
    try {
      const { bytes, contentType } = await this.download(result.resultUrl, job.kind);
      const path = `${job.user_id}/${job.project_id}/${job.kind === 'model' ? 'model' : 'video'}-${job.id}.${job.kind === 'model' ? 'glb' : 'mp4'}`;
      await this.deps.objects.upload(path, bytes, contentType);
      job =
        (await this.deps.store.updateJob(job.id, {
          status: 'succeeded',
          progress: 100,
          output_path: path,
          output_bytes: bytes.byteLength,
          completed_at: this.now().toISOString(),
        })) ?? job;
    } catch (e) {
      // The provider finished, but storing failed: fail so the user can retry.
      job = (await this.deps.store.updateJob(job.id, { status: 'failed', error: `Saving the result failed: ${messageOf(e)}`, completed_at: this.now().toISOString() })) ?? job;
    }
    return this.view(job);
  }

  async list(userId: string, projectId: string): Promise<JobView[]> {
    if (!UUID.test(projectId)) throw new ApiError(400, 'bad_project', 'Invalid project id.');
    const rows = await this.deps.store.listJobs(userId, projectId, 30);
    return Promise.all(rows.map((r) => this.view(r)));
  }

  async cancel(userId: string, jobId: string): Promise<JobView> {
    const job = await this.requireJob(userId, jobId);
    if (!ACTIVE.includes(job.status) || job.status === 'finalizing') return this.view(job);
    const resolved = this.deps.registry.get(job.provider, job.provider_model);
    if (resolved?.provider.cancel && job.provider_job_id) {
      try {
        await resolved.provider.cancel(resolved.model, { providerJobId: job.provider_job_id, state: job.provider_state });
      } catch {
        // best effort; the job is canceled on our side either way
      }
    }
    const updated = await this.deps.store.updateJob(job.id, { status: 'canceled', completed_at: this.now().toISOString() }, ['queued', 'running']);
    return this.view(updated ?? job);
  }

  async retry(userId: string, jobId: string): Promise<JobView> {
    const job = await this.requireJob(userId, jobId);
    if (job.status !== 'failed' && job.status !== 'canceled') throw new ApiError(409, 'not_retryable', 'Only failed or canceled generations can be retried.');
    if (!(await this.deps.objects.exists(job.source_path))) throw new ApiError(400, 'no_source', 'The source image is gone; upload it again.');
    return this.start(userId, job.project_id, job.kind, job.source_path, job.options, job.provider, job.provider_model);
  }

  // -------------------------------------------------------------------------

  private async requireJob(userId: string, jobId: string): Promise<JobRow> {
    if (!UUID.test(jobId)) throw new ApiError(400, 'bad_job', 'Invalid job id.');
    const job = await this.deps.store.getJob(userId, jobId);
    if (!job) throw new ApiError(404, 'no_job', 'Generation not found.');
    return job;
  }

  private timedOut(job: JobRow) {
    return this.now().getTime() - new Date(job.created_at).getTime() > this.limits.timeoutMinutes * 60 * 1000;
  }

  private fail(job: JobRow, error: string) {
    return this.deps.store.updateJob(job.id, { status: 'failed', error: error.slice(0, 2000), completed_at: this.now().toISOString() }, ['queued', 'running']);
  }

  /** Downloads a provider result, enforcing HTTPS, size and file signature (GLB / MP4). */
  private async download(url: string, kind: JobKind): Promise<{ bytes: Uint8Array; contentType: string }> {
    const u = new URL(url);
    if (u.protocol !== 'https:') throw new Error('Result URL is not HTTPS.');
    const res = await this.deps.fetch(url);
    if (!res.ok) throw new Error(`Download failed (HTTP ${res.status}).`);
    const declared = Number(res.headers.get('content-length') ?? '0');
    if (declared > this.limits.maxOutputBytes) throw new Error('Result file is too large.');
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength === 0) throw new Error('Result file is empty.');
    if (bytes.byteLength > this.limits.maxOutputBytes) throw new Error('Result file is too large.');
    if (kind === 'model') {
      if (!isGlb(bytes)) throw new Error('The provider did not return a valid GLB file.');
      return { bytes, contentType: 'model/gltf-binary' };
    }
    if (!isMp4(bytes)) throw new Error('The provider did not return a valid MP4 video.');
    return { bytes, contentType: 'video/mp4' };
  }

  private async view(job: JobRow): Promise<JobView> {
    let outputUrl: string | null = null;
    if (job.status === 'succeeded' && job.output_path) {
      try {
        outputUrl = await this.deps.objects.signedUrl(job.output_path, 60 * 60);
      } catch {
        outputUrl = null;
      }
    }
    return {
      id: job.id,
      projectId: job.project_id,
      kind: job.kind,
      provider: job.provider,
      model: job.provider_model,
      status: job.status,
      progress: job.progress,
      error: job.error,
      outputPath: job.output_path,
      outputUrl,
      sourcePath: job.source_path,
      options: job.options ?? {},
      estimatedCostUsd: job.estimated_cost_usd,
      createdAt: job.created_at,
      completedAt: job.completed_at,
    };
  }
}

export const isGlb = (b: Uint8Array) => b.byteLength >= 12 && b[0] === 0x67 && b[1] === 0x6c && b[2] === 0x54 && b[3] === 0x46; // "glTF"
export const isMp4 = (b: Uint8Array) => b.byteLength >= 12 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70; // "ftyp"

function messageOf(e: unknown): string {
  if (e instanceof Error) return e.message.slice(0, 1000);
  return 'Unexpected error.';
}
