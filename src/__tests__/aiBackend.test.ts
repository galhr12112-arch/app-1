import { ApiError, JobService, isGlb, isMp4, type JobRow, type JobStatus, type JobStore, type ObjectStore } from '../../supabase/functions/_shared/jobs.ts';
import { createFalProvider, FAL_MODELS } from '../../supabase/functions/_shared/providers/fal.ts';
import { createMeshyProvider, MESHY_MODELS } from '../../supabase/functions/_shared/providers/meshy.ts';
import { ProviderRegistry } from '../../supabase/functions/_shared/providers/registry.ts';
import type { FetchLike } from '../../supabase/functions/_shared/providers/types.ts';

// ---------------------------------------------------------------------------
// Fake HTTP: routes keyed by "METHOD url" returning JSON or bytes.
// ---------------------------------------------------------------------------
type Route = { status?: number; json?: unknown; bytes?: Uint8Array; headers?: Record<string, string> };
function fakeFetch(routes: Record<string, Route | (() => Route)>) {
  const calls: { method: string; url: string; headers?: Record<string, string>; body?: unknown }[] = [];
  const f: FetchLike = async (url, init) => {
    const method = init?.method ?? 'GET';
    calls.push({ method, url, headers: init?.headers, body: init?.body ? JSON.parse(init.body) : undefined });
    const r = routes[`${method} ${url}`];
    if (!r) throw new Error(`unexpected ${method} ${url}`);
    const route = typeof r === 'function' ? r() : r;
    const status = route.status ?? 200;
    const text = route.json !== undefined ? JSON.stringify(route.json) : '';
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (n: string) => route.headers?.[n.toLowerCase()] ?? null },
      json: async () => JSON.parse(text),
      text: async () => text,
      arrayBuffer: async () => (route.bytes ?? new Uint8Array()).buffer as ArrayBuffer,
    };
  };
  return { f, calls };
}

const GLB = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 20, 0, 0, 0, 0, 0, 0, 0]);
const MP4 = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]);

const Q = 'https://queue.fal.run';
const trellis = FAL_MODELS.find((m) => m.id === 'fal-ai/trellis-2')!;
const kling = FAL_MODELS.find((m) => m.kind === 'video')!;

describe('fal.ai provider', () => {
  it('submits to the queue with Key auth and polls to a GLB result', async () => {
    const { f, calls } = fakeFetch({
      [`POST ${Q}/fal-ai/trellis-2`]: {
        json: { request_id: 'req-1', status_url: `${Q}/fal-ai/trellis-2/requests/req-1/status`, response_url: `${Q}/fal-ai/trellis-2/requests/req-1`, cancel_url: `${Q}/fal-ai/trellis-2/requests/req-1/cancel` },
      },
      [`GET ${Q}/fal-ai/trellis-2/requests/req-1/status`]: { json: { status: 'COMPLETED' } },
      [`GET ${Q}/fal-ai/trellis-2/requests/req-1`]: { json: { model_glb: { url: 'https://v3.fal.media/files/out.glb' } } },
    });
    const p = createFalProvider('secret-key', f);
    const sub = await p.submit(trellis, { imageUrl: 'https://x.supabase.co/signed/img.jpg', options: { quality: 'standard' } });
    expect(sub.providerJobId).toBe('req-1');
    expect(calls[0].headers?.Authorization).toBe('Key secret-key');
    expect(calls[0].body).toMatchObject({ image_url: 'https://x.supabase.co/signed/img.jpg', resolution: 1024 });
    const res = await p.poll(trellis, sub);
    expect(res).toEqual({ state: 'succeeded', progress: 100, resultUrl: 'https://v3.fal.media/files/out.glb' });
  });

  it('maps queue states and model failures', async () => {
    let status: unknown = { status: 'IN_QUEUE', queue_position: 3 };
    const { f } = fakeFetch({
      [`GET ${Q}/s`]: () => ({ json: status }),
      [`GET ${Q}/r`]: { status: 422, json: { detail: [{ msg: 'image could not be processed' }] } },
    });
    const p = createFalProvider('k', f);
    const sub = { providerJobId: 'x', state: { status_url: `${Q}/s`, response_url: `${Q}/r` } };
    expect((await p.poll(trellis, sub)).state).toBe('queued');
    status = { status: 'IN_PROGRESS' };
    expect((await p.poll(trellis, sub)).state).toBe('running');
    status = { status: 'COMPLETED' };
    expect(await p.poll(trellis, sub)).toEqual({ state: 'failed', error: 'fal.ai: image could not be processed' });
  });

  it('refuses to send the key to a non-fal URL', async () => {
    const { f } = fakeFetch({ [`POST ${Q}/fal-ai/trellis-2`]: { json: { request_id: 'r', status_url: 'https://evil.example/s', response_url: `${Q}/r` } } });
    await expect(createFalProvider('k', f).submit(trellis, { imageUrl: 'https://a/b.jpg', options: {} })).rejects.toThrow(/Unexpected fal.ai queue URL/);
  });

  it('reports auth and credit errors clearly', async () => {
    const { f } = fakeFetch({ [`POST ${Q}/${kling.id}`]: { status: 401, json: { detail: 'Invalid key' } } });
    await expect(createFalProvider('bad', f).submit(kling, { imageUrl: 'https://a/b.jpg', options: { duration: 5 } })).rejects.toThrow('fal.ai rejected the API key: Invalid key');
  });

  it('builds Kling video input', async () => {
    const { f, calls } = fakeFetch({ [`POST ${Q}/${kling.id}`]: { json: { request_id: 'v', status_url: `${Q}/s`, response_url: `${Q}/r` } } });
    await createFalProvider('k', f).submit(kling, { imageUrl: 'https://a/frame.jpg', options: { prompt: 'orbit', duration: 10 } });
    expect(calls[0].body).toMatchObject({ start_image_url: 'https://a/frame.jpg', prompt: 'orbit', duration: '10', generate_audio: false });
    expect(kling.estimateUsd({ duration: 10 })).toBeCloseTo(0.7);
  });
});

describe('Meshy provider', () => {
  const M = 'https://api.meshy.ai/openapi/v1/image-to-3d';
  it('creates a task with Bearer auth and reads model_urls.glb', async () => {
    let task: unknown = { status: 'IN_PROGRESS', progress: 42 };
    const { f, calls } = fakeFetch({ [`POST ${M}`]: { json: { result: 'task-abc123' } }, [`GET ${M}/task-abc123`]: () => ({ json: task }) });
    const p = createMeshyProvider('msy', f);
    const sub = await p.submit(MESHY_MODELS[0], { imageUrl: 'https://a/b.jpg', options: { textured: true } });
    expect(calls[0].headers?.Authorization).toBe('Bearer msy');
    expect(calls[0].body).toMatchObject({ image_url: 'https://a/b.jpg', should_texture: true, enable_pbr: true, target_formats: ['glb'] });
    expect(await p.poll(MESHY_MODELS[0], sub)).toEqual({ state: 'running', progress: 42 });
    task = { status: 'SUCCEEDED', progress: 100, model_urls: { glb: 'https://assets.meshy.ai/x.glb' } };
    expect((await p.poll(MESHY_MODELS[0], sub)).resultUrl).toBe('https://assets.meshy.ai/x.glb');
    task = { status: 'FAILED', task_error: { message: 'Image has no object' } };
    expect(await p.poll(MESHY_MODELS[0], sub)).toEqual({ state: 'failed', error: 'Meshy: Image has no object' });
  });
});

describe('ProviderRegistry', () => {
  it('only exposes providers whose secret is set', () => {
    const none = new ProviderRegistry(() => undefined, fakeFetch({}).f);
    expect(none.resolve('model')).toBeNull();
    expect(none.describe().every((m) => !m.configured)).toBe(true);
    const meshyOnly = new ProviderRegistry((n) => (n === 'MESHY_API_KEY' ? 'k' : undefined), fakeFetch({}).f);
    expect(meshyOnly.resolve('model')?.model.id).toBe('meshy-latest');
    expect(meshyOnly.resolve('video')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// JobService with in-memory store
// ---------------------------------------------------------------------------
const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const PROJECT = '33333333-3333-4333-8333-333333333333';
const SOURCE = `${USER}/${PROJECT}/ai-source-1.jpg`;

function memoryStore() {
  const rows = new Map<string, JobRow>();
  let n = 0;
  const store: JobStore = {
    projectExists: async (u, p) => u === USER && p === PROJECT,
    insertJob: async (row) => {
      const id = `aaaaaaaa-aaaa-4aaa-8aaa-${String(++n).padStart(12, '0')}`;
      const full = { ...row, id, created_at: new Date().toISOString(), updated_at: new Date().toISOString() } as JobRow;
      rows.set(id, full);
      return { ...full };
    },
    getJob: async (u, id) => {
      const r = rows.get(id);
      return r && r.user_id === u ? { ...r } : null;
    },
    listJobs: async (u, p) => [...rows.values()].filter((r) => r.user_id === u && r.project_id === p).reverse(),
    updateJob: async (id, patch, onlyIf?: JobStatus[]) => {
      const r = rows.get(id);
      if (!r || (onlyIf && !onlyIf.includes(r.status))) return null;
      Object.assign(r, patch);
      return { ...r };
    },
    countJobs: async (u, f) => [...rows.values()].filter((r) => r.user_id === u && (!f.statuses || f.statuses.includes(r.status))).length,
  };
  return { store, rows };
}

function objectStore(existing: string[] = [SOURCE]) {
  const uploads = new Map<string, { bytes: Uint8Array; type: string }>();
  const objects: ObjectStore = {
    signedUrl: async (p) => `https://proj.supabase.co/storage/v1/object/sign/${p}?token=t`,
    upload: async (p, bytes, type) => void uploads.set(p, { bytes, type }),
    exists: async (p) => existing.includes(p) || uploads.has(p),
  };
  return { objects, uploads };
}

function falRoutes(result: Route) {
  let status = 'IN_PROGRESS';
  const routes: Record<string, Route | (() => Route)> = {
    [`POST ${Q}/fal-ai/trellis-2`]: { json: { request_id: 'req-9', status_url: `${Q}/st`, response_url: `${Q}/rs` } },
    [`GET ${Q}/st`]: () => ({ json: { status } }),
    [`GET ${Q}/rs`]: { json: { model_glb: { url: 'https://v3.fal.media/files/m.glb' } } },
    ['GET https://v3.fal.media/files/m.glb']: result,
  };
  return { routes, complete: () => (status = 'COMPLETED') };
}

describe('JobService', () => {
  const make = (routes: Record<string, Route | (() => Route)>, env: Record<string, string> = { FAL_KEY: 'k' }) => {
    const { f } = fakeFetch(routes);
    const mem = memoryStore();
    const obj = objectStore();
    const svc = new JobService({ store: mem.store, objects: obj.objects, registry: new ProviderRegistry((n) => env[n], f), fetch: f });
    return { svc, ...mem, ...obj };
  };

  it('runs a model job end to end and stores a validated GLB', async () => {
    const fal = falRoutes({ bytes: GLB, headers: { 'content-length': String(GLB.byteLength) } });
    const { svc, uploads } = make(fal.routes);
    const created = (await svc.handle(USER, { action: 'create', kind: 'model', projectId: PROJECT, sourcePath: SOURCE })) as { job: { id: string; status: string } };
    expect(created.job.status).toBe('running');
    let job = await svc.status(USER, created.job.id);
    expect(job.status).toBe('running');
    fal.complete();
    job = await svc.status(USER, created.job.id);
    expect(job.status).toBe('succeeded');
    expect(job.outputPath).toBe(`${USER}/${PROJECT}/model-${created.job.id}.glb`);
    expect(job.outputUrl).toContain('/sign/');
    expect(uploads.get(job.outputPath!)?.type).toBe('model/gltf-binary');
  });

  it('fails (and allows retry) when the provider returns a non-GLB file', async () => {
    const fal = falRoutes({ bytes: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) });
    const { svc } = make(fal.routes);
    const { id } = await svc.create(USER, { kind: 'model', projectId: PROJECT, sourcePath: SOURCE });
    fal.complete();
    const job = await svc.status(USER, id);
    expect(job.status).toBe('failed');
    expect(job.error).toMatch(/valid GLB/);
    const again = await svc.retry(USER, id);
    expect(again.id).not.toBe(id);
    expect(again.status).toBe('running');
  });

  it('records a failed job when submission is rejected', async () => {
    const { svc } = make({ [`POST ${Q}/fal-ai/trellis-2`]: { status: 402, json: { detail: 'Exhausted balance' } } });
    const job = await svc.create(USER, { kind: 'model', projectId: PROJECT, sourcePath: SOURCE });
    expect(job.status).toBe('failed');
    expect(job.error).toBe('fal.ai account has insufficient credit: Exhausted balance');
  });

  it('says clearly when no provider is configured', async () => {
    const { svc } = make({}, {});
    await expect(svc.create(USER, { kind: 'model', projectId: PROJECT, sourcePath: SOURCE })).rejects.toMatchObject({ status: 503, code: 'not_configured' });
  });

  it('rejects other users, foreign paths and bad input', async () => {
    const { svc } = make({});
    await expect(svc.create(OTHER, { kind: 'model', projectId: PROJECT, sourcePath: SOURCE })).rejects.toBeInstanceOf(ApiError);
    await expect(svc.create(USER, { kind: 'model', projectId: PROJECT, sourcePath: `${OTHER}/${PROJECT}/x.jpg` })).rejects.toMatchObject({ code: 'bad_source' });
    await expect(svc.create(USER, { kind: 'model', projectId: PROJECT, sourcePath: `${USER}/${PROJECT}/../x.jpg` })).rejects.toMatchObject({ code: 'bad_source' });
    await expect(svc.create(USER, { kind: 'banana', projectId: PROJECT, sourcePath: SOURCE })).rejects.toMatchObject({ code: 'bad_kind' });
    await expect(svc.handle(USER, { action: 'nope' })).rejects.toMatchObject({ code: 'bad_action' });
  });

  it('keeps transient poll errors as running and limits concurrent jobs', async () => {
    const { svc } = make({
      [`POST ${Q}/fal-ai/trellis-2`]: { json: { request_id: 'r', status_url: `${Q}/st`, response_url: `${Q}/rs` } },
      [`GET ${Q}/st`]: { status: 503, json: { detail: 'busy' } },
    });
    const a = await svc.create(USER, { kind: 'model', projectId: PROJECT, sourcePath: SOURCE });
    expect((await svc.status(USER, a.id)).status).toBe('running');
    await svc.create(USER, { kind: 'model', projectId: PROJECT, sourcePath: SOURCE });
    await svc.create(USER, { kind: 'model', projectId: PROJECT, sourcePath: SOURCE });
    await expect(svc.create(USER, { kind: 'model', projectId: PROJECT, sourcePath: SOURCE })).rejects.toMatchObject({ code: 'too_many_active' });
    const canceled = await svc.cancel(USER, a.id);
    expect(canceled.status).toBe('canceled');
  });

  it('checks file signatures', () => {
    expect(isGlb(GLB)).toBe(true);
    expect(isMp4(MP4)).toBe(true);
    expect(isGlb(MP4)).toBe(false);
  });
});
