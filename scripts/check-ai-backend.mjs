// Verifies a deployed `ai-generate` backend from your own machine, using a normal app
// account (never a service-role key).
//
//   npm run check:ai                                  # sign in, list providers and whether keys are set
//   npm run check:ai -- --generate photo.jpg          # + one real image-to-3D job (paid)
//   npm run check:ai -- --generate photo.jpg --video  # + one real 5 s image-to-video job (paid)
//   add --keep to keep the temporary "AI backend check" project afterwards
//
// Reads EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY from the environment or .env,
// and SPIN3D_TEST_EMAIL / SPIN3D_TEST_PASSWORD from the environment (or asks).
import { createClient } from '@supabase/supabase-js';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';

const BUCKET = 'project-media';
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const imagePath = args.includes('--generate') ? args[args.indexOf('--generate') + 1] : null;
const ok = (m) => console.log(`\u2713 ${m}`);
const fail = (m) => {
  console.error(`\u2717 ${m}`);
  process.exit(1);
};

function loadEnv() {
  const file = resolve(process.cwd(), '.env');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

async function ask(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(question);
  rl.close();
  return answer.trim();
}

async function invoke(supabase, body) {
  const { data, error } = await supabase.functions.invoke('ai-generate', { body });
  if (!error) return data;
  let detail = error.message;
  try {
    const parsed = await error.context?.json?.();
    if (parsed?.error?.message) detail = `${parsed.error.code}: ${parsed.error.message}`;
  } catch {
    /* keep the generic message */
  }
  if (error.context?.status === 404) detail = 'the ai-generate function is not deployed on this project';
  throw new Error(`${detail} (HTTP ${error.context?.status ?? '?'})`);
}

async function waitFor(supabase, job, label) {
  const started = Date.now();
  let last = '';
  while (['queued', 'running', 'finalizing'].includes(job.status)) {
    await new Promise((r) => setTimeout(r, 5000));
    job = (await invoke(supabase, { action: 'status', jobId: job.id })).job;
    const line = `${label}: ${job.status} ${Math.round(job.progress)}% (${Math.round((Date.now() - started) / 1000)}s)`;
    if (line !== last) console.log(`  ${line}`);
    last = line;
  }
  return job;
}

async function checkOutput(job, magic, offset, ext) {
  if (job.status !== 'succeeded') throw new Error(`${job.kind} job ${job.status}: ${job.error ?? 'no error message'}`);
  const res = await fetch(job.outputUrl);
  if (!res.ok) throw new Error(`could not download the stored ${ext} (HTTP ${res.status})`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const tag = new TextDecoder('latin1').decode(bytes.subarray(offset, offset + 4));
  if (tag !== magic) throw new Error(`stored file is not a valid ${ext} (found "${tag}")`);
  const out = resolve(process.cwd(), `ai-check-${job.id.slice(0, 8)}.${ext}`);
  writeFileSync(out, bytes);
  const size = bytes.length < 1048576 ? `${Math.ceil(bytes.length / 1024)} KB` : `${(bytes.length / 1048576).toFixed(1)} MB`;
  ok(`${ext.toUpperCase()} stored in your bucket and valid: ${size}, saved a copy to ${out}`);
}

/** Deletes the temporary test project and its files (only that project's own folder). */
async function cleanUp(supabase, folder, projectId) {
  const { data: files } = await supabase.storage.from(BUCKET).list(folder);
  if (files?.length) await supabase.storage.from(BUCKET).remove(files.map((f) => `${folder}/${f.name}`));
  await supabase.from('projects').delete().eq('id', projectId);
  console.log('  (temporary project deleted; use --keep to keep it)');
}

loadEnv();
const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anon = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !anon) fail('Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY (in .env or the environment).');
if (imagePath && !existsSync(imagePath)) fail(`Image not found: ${imagePath}`);

const supabase = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const email = process.env.SPIN3D_TEST_EMAIL || (await ask('SPIN3D account email: '));
const password = process.env.SPIN3D_TEST_PASSWORD || (await ask('Password (input is visible; or set SPIN3D_TEST_PASSWORD): '));
const { data: auth, error: authError } = await supabase.auth.signInWithPassword({ email, password });
if (authError || !auth.user) fail(`Sign-in failed: ${authError?.message ?? 'unknown error'}`);
ok('signed in');

let providers;
try {
  providers = (await invoke(supabase, { action: 'providers' })).models;
} catch (e) {
  fail(`ai-generate: ${e.message}`);
}
ok('ai-generate function is deployed and authenticates app users');
for (const m of providers) {
  const cost = m.estimateUsd == null ? 'see provider pricing' : `~$${m.estimateUsd.toFixed(2)}`;
  console.log(`  ${m.configured ? '\u2713' : '\u2717'} ${m.kind.padEnd(5)} ${m.label.padEnd(24)} ${m.configured ? 'ready' : `set ${m.secretName}`}  (${cost})`);
}
if (!providers.some((m) => m.configured && m.kind === 'model')) fail('No image-to-3D provider key is set. Run: supabase secrets set FAL_KEY=...');
if (!imagePath) {
  console.log('\nBackend looks ready. Add --generate <photo.jpg> to run one real generation.');
  process.exit(0);
}

// --- One real generation in a temporary project ---------------------------------------------
const ext = extname(imagePath).toLowerCase().replace('.jpeg', '.jpg');
const mime = { '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }[ext];
if (!mime) fail('Use a .jpg, .png or .webp photo.');
const uid = auth.user.id;
const { data: project, error: projectError } = await supabase.from('projects').insert({ name: 'AI backend check', user_id: uid, status: 'draft' }).select('id').single();
if (projectError) fail(`Could not create a test project (did you run the migrations?): ${projectError.message}`);
const folder = `${uid}/${project.id}`;
const sourcePath = `${folder}/ai-source-check${ext}`;

try {
  const { error: upError } = await supabase.storage.from(BUCKET).upload(sourcePath, readFileSync(imagePath), { contentType: mime, upsert: true });
  if (upError) throw new Error(`upload failed: ${upError.message}`);
  ok('photo uploaded to project storage');

  let job = (await invoke(supabase, { action: 'create', kind: 'model', projectId: project.id, sourcePath, options: { textured: true } })).job;
  ok(`3D job submitted to ${job.provider} (${job.model}), estimated cost ${job.estimatedCostUsd == null ? 'n/a' : `$${job.estimatedCostUsd}`}`);
  job = await waitFor(supabase, job, '3D');
  await checkOutput(job, 'glTF', 0, 'glb');

  if (flag('--video')) {
    const prompt = 'Premium product commercial: slow smooth camera orbit around the product, clean studio lighting, no text';
    let video = (await invoke(supabase, { action: 'create', kind: 'video', projectId: project.id, sourcePath, options: { prompt, duration: 5 } })).job;
    ok(`video job submitted to ${video.provider} (${video.model}), estimated cost $${video.estimatedCostUsd}`);
    video = await waitFor(supabase, video, 'video');
    await checkOutput(video, 'ftyp', 4, 'mp4');
  }
  console.log('\nEnd-to-end AI generation works.');
} catch (e) {
  console.error(`\u2717 ${e.message}`);
  process.exitCode = 1;
} finally {
  if (!flag('--keep')) await cleanUp(supabase, folder, project.id);
}
