-- SPIN3D Phase 3: AI generation jobs (image-to-3D, image-to-video) and rendered videos.
--
-- Jobs are created and updated ONLY by the `ai-generate` Edge Function (service role),
-- which holds the provider API keys. Clients can read their own jobs but cannot insert
-- or update them, so a client can never mark a generation as succeeded.

-- Storage: generated models (GLB) and videos (MP4) live in the same private bucket,
-- flat under `<user_id>/<project_id>/`, so deleting a project removes them too.
update storage.buckets
set file_size_limit = 104857600, -- 100 MB
    allowed_mime_types = array[
      'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
      'model/gltf-binary', 'model/gltf+json', 'video/mp4'
    ]
where id = 'project-media';

-- Generated / imported 3D models and exported videos, listed per project.
alter table public.projects add column if not exists assets jsonb not null default '{}'::jsonb;
alter table public.projects drop constraint if exists projects_assets_size;
alter table public.projects add constraint projects_assets_size
  check (jsonb_typeof(assets) = 'object' and pg_column_size(assets) <= 65536);

create table if not exists public.generation_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  kind text not null check (kind in ('model', 'video')),
  provider text not null check (char_length(provider) between 1 and 40),
  provider_model text not null check (char_length(provider_model) between 1 and 120),
  status text not null default 'queued'
    check (status in ('queued', 'running', 'finalizing', 'succeeded', 'failed', 'canceled')),
  progress smallint not null default 0 check (progress between 0 and 100),
  source_path text not null,
  options jsonb not null default '{}'::jsonb,
  provider_job_id text,
  provider_state jsonb not null default '{}'::jsonb,
  output_path text,
  output_bytes bigint,
  error text check (error is null or char_length(error) <= 2000),
  estimated_cost_usd numeric(8, 3),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists generation_jobs_project_idx on public.generation_jobs (project_id, created_at desc);
create index if not exists generation_jobs_user_active_idx on public.generation_jobs (user_id, status, created_at desc);

alter table public.generation_jobs enable row level security;

create policy "generation_jobs_select_own" on public.generation_jobs
  for select to authenticated
  using ((select auth.uid()) = user_id);
-- No insert/update/delete policies for clients: only the service role writes jobs.

create trigger generation_jobs_set_updated_at
  before update on public.generation_jobs
  for each row execute function public.set_updated_at();

grant select on public.generation_jobs to authenticated;
