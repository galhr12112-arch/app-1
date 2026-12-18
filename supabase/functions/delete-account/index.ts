// Supabase Edge Function: permanently deletes the calling user's account and all their data
// (App Store Review Guideline 5.1.1(v): apps that support account creation must let people
// delete their account in the app).
//   supabase functions deploy delete-account
// Order: storage objects under `<user_id>/` first (they are not removed by foreign keys), then the
// auth user, which cascades to profiles, projects and generation_jobs.
import { createClient } from 'npm:@supabase/supabase-js@2';

const BUCKET = 'project-media';
const ALLOWED_ORIGIN = Deno.env.get('ALLOWED_ORIGIN') ?? '*';
const cors = {
  'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { error: { code: 'method', message: 'Use POST.' } });

  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anon || !service) return json(500, { error: { code: 'server_config', message: 'The delete-account function is not configured.' } });

  const userClient = createClient(url, anon, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false } });
  const { data: auth, error: authError } = await userClient.auth.getUser();
  if (authError || !auth.user) return json(401, { error: { code: 'unauthorized', message: 'Sign in again to delete your account.' } });
  const userId = auth.user.id;

  let body: { confirm?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    // handled below
  }
  if (body.confirm !== 'DELETE') return json(400, { error: { code: 'confirm', message: 'Missing confirmation.' } });

  const admin = createClient(url, service, { auth: { persistSession: false } });
  try {
    // Every object of this user lives under `<user_id>/<project_id>/<file>`.
    const { data: folders, error: listError } = await admin.storage.from(BUCKET).list(userId, { limit: 1000 });
    if (listError) throw listError;
    for (const folder of folders ?? []) {
      for (;;) {
        const { data: files, error } = await admin.storage.from(BUCKET).list(`${userId}/${folder.name}`, { limit: 1000 });
        if (error) throw error;
        if (!files?.length) break;
        const { error: rmError } = await admin.storage.from(BUCKET).remove(files.map((f) => `${userId}/${folder.name}/${f.name}`));
        if (rmError) throw rmError;
        if (files.length < 1000) break;
      }
    }
    const { error: delError } = await admin.auth.admin.deleteUser(userId);
    if (delError) throw delError;
    return json(200, { deleted: true });
  } catch (e) {
    console.error('delete-account failed', userId, e);
    return json(500, { error: { code: 'failed', message: 'Your account could not be deleted right now. Please try again.' } });
  }
});
