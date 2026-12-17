-- SPIN3D · Phase 2: persist the 3D studio scene (materials, lighting, camera, keyframes) per project.
-- The document is validated client-side (src/features/studio/scene.ts); the size cap stops abuse.
alter table public.projects
  add column if not exists scene jsonb;

alter table public.projects
  drop constraint if exists projects_scene_size;

alter table public.projects
  add constraint projects_scene_size
  check (scene is null or (jsonb_typeof(scene) = 'object' and pg_column_size(scene) <= 65536));
