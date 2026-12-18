// Supabase Edge Function: AI generation (image-to-3D, image-to-video).
// Provider API keys are Edge Function secrets and never reach the app:
//   supabase secrets set FAL_KEY=... MESHY_API_KEY=...
//   supabase functions deploy ai-generate
import { createClient } from 'npm:@supabase/supabase-js@2';

import { ApiError, JobService, type JobRow, type JobStatus, type JobStore, type ObjectStore } from '../_shared/jobs.ts';
import { ProviderRegistry } from '../_shared/providers/registry.ts';
import type { FetchLike } from '../_shared/providers/types.ts';

const BUCKET = 'project-media';
const ALLOWED_ORIGIN = Deno.env.get('ALLOWED_ORIGIN') ?? '*';
const cors = {
  'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { error: { code: 'method', message: 'Use POST.' } });

  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anon || !service) {
    const missing = [!url && 'SUPABASE_URL', !anon && 'SUPABASE_ANON_KEY', !service && 'SUPABASE_SERVICE_ROLE_KEY'].filter(Boolean).join(', ');
    return json(500, { error: { code: 'server_config', message: `The ai-generate function is missing ${missing}. Set it with \`supabase secrets set\`.` } });
  }

  // Authenticate the caller from their JWT.
  const authHeader = req.headers.get('Authorization') ?? '';
  const userClient = createClient(url, anon, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
  const { data: auth, error: authError } = await userClient.auth.getUser();
  if (authError || !auth.user) return json(401, { error: { code: 'unauthorized', message: 'Sign in to use AI generation.' } });
  const userId = auth.user.id;

  // Service-role client: only used for rows/objects scoped to this user below.
  const admin = createClient(url, service, { auth: { persistSession: false } });

  const store: JobStore = {
    async projectExists(uid, projectId) {
      const { data, error } = await admin.from('projects').select('id').eq('id', projectId).eq('user_id', uid).maybeSingle();
      if (error) throw error;
      return !!data;
    },
    async insertJob(row) {
      const { data, error } = await admin.from('generation_jobs').insert(row).select('*').single();
      if (error) throw error;
      return data as JobRow;
    },
    async getJob(uid, jobId) {
      const { data, error } = await admin.from('generation_jobs').select('*').eq('id', jobId).eq('user_id', uid).maybeSingle();
      if (error) throw error;
      return (data as JobRow) ?? null;
    },
    async listJobs(uid, projectId, limit) {
      const { data, error } = await admin
        .from('generation_jobs')
        .select('*')
        .eq('user_id', uid)
        .eq('project_id', projectId)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw error;
      return (data ?? []) as JobRow[];
    },
    async updateJob(jobId, patch, onlyIf?: JobStatus[]) {
      let q = admin.from('generation_jobs').update(patch).eq('id', jobId);
      if (onlyIf?.length) q = q.in('status', onlyIf);
      const { data, error } = await q.select('*').maybeSingle();
      if (error) throw error;
      return (data as JobRow) ?? null;
    },
    async countJobs(uid, filter) {
      let q = admin.from('generation_jobs').select('id', { count: 'exact', head: true }).eq('user_id', uid);
      if (filter.statuses?.length) q = q.in('status', filter.statuses);
      if (filter.sinceIso) q = q.gte('created_at', filter.sinceIso);
      const { count, error } = await q;
      if (error) throw error;
      return count ?? 0;
    },
  };

  const objects: ObjectStore = {
    async signedUrl(path, ttl) {
      const { data, error } = await admin.storage.from(BUCKET).createSignedUrl(path, ttl);
      if (error || !data) throw error ?? new Error('Could not sign URL');
      return data.signedUrl;
    },
    async upload(path, bytes, contentType) {
      const { error } = await admin.storage.from(BUCKET).upload(path, bytes, { contentType, upsert: true });
      if (error) throw error;
    },
    async exists(path) {
      const dir = path.slice(0, path.lastIndexOf('/'));
      const name = path.slice(path.lastIndexOf('/') + 1);
      const { data, error } = await admin.storage.from(BUCKET).list(dir, { search: name, limit: 5 });
      if (error) throw error;
      return (data ?? []).some((f) => f.name === name);
    },
  };

  const fetchImpl = fetch as unknown as FetchLike;
  const service_ = new JobService({
    store,
    objects,
    registry: new ProviderRegistry((n) => Deno.env.get(n), fetchImpl),
    fetch: fetchImpl,
    limits: {
      maxActivePerUser: Number(Deno.env.get('AI_MAX_ACTIVE_JOBS') ?? 3),
      maxPerDay: Number(Deno.env.get('AI_MAX_JOBS_PER_DAY') ?? 40),
    },
  });

  try {
    const body = await req.json().catch(() => null);
    return json(200, await service_.handle(userId, body));
  } catch (e) {
    if (e instanceof ApiError) return json(e.status, { error: { code: e.code, message: e.message } });
    console.error('ai-generate failed', e);
    return json(500, { error: { code: 'internal', message: 'The generation service failed. Please try again.' } });
  }
});
