# SPIN3D

Premium 3D product-advertising studio. Expo SDK 58 · React Native 0.88 · TypeScript · Expo Router · React Three Fiber · Supabase.

## Run

```bash
npm install
npx expo start            # needs a development build (expo-gl): npx expo run:ios
```

Without Supabase keys the app runs in **on-device mode** (projects and photos are stored locally). To enable accounts and sync:

1. Create a Supabase project and run the migrations in `supabase/migrations/` in order (SQL editor or `supabase db push`). Phase 2 adds a `scene` jsonb column to `projects`; Phase 3 adds `projects.assets`, the `generation_jobs` table, and GLB/MP4 types on the storage bucket.
2. `cp .env.example .env` and fill `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`. Never use the service-role key in the app.

## Checks

```bash
npm run typecheck && npm run lint && npm test
npm run build:renderer   # after changing the 3D engine: rebuilds the mobile video-renderer page
```

## Structure

- `src/app` — routes (onboarding, auth, tabs: dashboard / library / profile, `studio/[id]`, `new-project`, `roadmap`)
- `src/features` — auth, preferences, projects (repository interface + local and Supabase implementations), roadmap
- `src/features/studio` — scene document (types, presets, validation), orbit camera controller, keyframe timeline, undo/redo history, per-studio engine runtime
- `src/components/studio/engine` — R3F viewport (gestures, quality profiles, GPU capability checks), product forms, materials, lights, depth of field (`*.native.tsx` variants for iOS/Android)
- `src/components/studio/controls`, `panels` — sliders, colour picker, and the Product / Material / Light / Camera / Animate panels
- `src/components` — UI kit, project components
- `src/features/ai`, `src/app/generate/[id].tsx` — AI client for the `ai-generate` function, job polling and syncing, photo cropping
- `src/features/video`, `src/app/video/[id].tsx` — offscreen 3D-to-video renderer (`renderScene.tsx`), camera shots, social formats, export; `webview/` holds the mobile renderer page
- `supabase/functions` — the `ai-generate` Edge Function and provider adapters (`_shared/providers`)
- `supabase/migrations` — tables, RLS and storage policies

## 3D studio (Phase 2)

- **Viewport:** real-time WebGL via React Three Fiber (`expo-gl` on iOS). Drag to orbit, pinch or scroll to zoom, two-finger drag to pan; damped, eased camera transitions. On-demand rendering, so an idle studio draws nothing.
- **Lighting:** key / fill / rim lights plus a hemisphere light, six studio presets, PCF soft shadows, exposure, and a procedural HDR studio environment for reflections when the GPU supports float render targets.
- **Materials:** metal, glass, plastic, fabric, glossy and matte presets (`MeshPhysicalMaterial`), with colour, roughness, metallic, clear coat, transmission and sheen controls.
- **Camera:** six showcase angles, field of view with a focal-length readout, and depth of field (web only for now; the setting is saved on iOS).
- **Animation:** 360° turntable with adjustable speed, a keyframe timeline (linear / ease / Catmull-Rom smooth), four cinematic moves, play / pause / scrub / loop.
- **Workspace:** undo / redo (a slider drag counts as one step), save to the project (local or Supabase), unsaved-changes guard, ⌘Z / ⇧⌘Z / ⌘S on web, Render quality in Profile.

Product shapes are parametric forms (card, box, bottle, can, orb) with the product photo applied, or a 3D model (Phase 3).

## AI generation & video (Phase 3)

Workflow: **Upload → Crop → Generate 3D → Customize → Look → Animate → Video → Preview → Export**, saved with the project.

- **AI image-to-3D** (`Generate 3D from photo`): pick the project photo, library or camera; crop a square; the photo is uploaded to the project's storage folder and a job is created on the backend. Providers: fal.ai **TRELLIS.2** (default), **Meshy** (image-to-3D, PBR), fal.ai **Hunyuan3D 2**. The finished GLB is checked (glTF magic), copied into project storage, added to the project and loaded into the studio. Jobs survive leaving the screen or closing the app; failures show the provider's reason with Retry.
- **GLB import:** any self-contained `.glb` up to 100 MB. Models are auto-fitted to the turntable; keep the scanned PBR materials or apply the studio material over the texture; adjust size, facing and height.
- **Creative presets** (Looks tab): Luxury Product, Fashion Commercial, Minimal Studio, Cinematic Dark, Futuristic Product, Beauty & Cosmetics, Premium Technology. Each sets the light rig, backdrop gradient, exposure, shadows, environment, material, lens / depth of field, camera move and pacing, plus an AI-video prompt.
- **3D-to-video:** a separate offscreen renderer (not a screen recording of the viewport) draws every frame of a deterministic camera program — 360° spin (seamless loop), orbit, cinematic reveal, push-in, crane, close-up, or your own keyframes — at 1080p or 720p, 30 fps, in 9:16, 1:1 or 16:9, and encodes H.264 MP4 with WebCodecs + [mediabunny](https://mediabunny.dev). Web renders in the page; iOS/Android render in a hidden WebView running the same bundle (`npm run build:renderer` regenerates it after engine changes). Needs Chrome/Edge/Safari 16.4+ or iOS 16.4+ / a current Android System WebView.
- **AI video:** renders the first frame of the chosen shot at the target aspect ratio, uploads it, and runs **Kling 2.6 Pro** image-to-video (fal.ai) with the look's prompt (editable), 5 or 10 s.
- **Preview & export:** in-app player; Download MP4 on web, the share sheet (TikTok, Instagram, Files…) and Save to Photos on mobile.

### Backend setup (required for AI; 3D-to-video works without it)

Provider keys live only in the Edge Function's secrets — never in the app or `.env`. Run these from the repository root on your machine ([Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) via `npx supabase`; no Docker needed with `--use-api`):

```bash
npx supabase login                                   # opens the browser
npx supabase link --project-ref <project-ref>        # Dashboard → Project Settings → General
npx supabase db push                                 # applies all migrations, incl. Phase 3
npx supabase secrets set FAL_KEY=<fal.ai key>        # fal.ai → Dashboard → API keys (TRELLIS.2, Hunyuan3D, Kling)
npx supabase secrets set MESHY_API_KEY=<meshy key>   # optional; Meshy API needs a Pro plan
npx supabase functions deploy ai-generate --use-api
```

If `link` reports that the folder is not a Supabase project, run `npx supabase init` once (keep the existing `supabase/` files). The function reads `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`, which Supabase provides to Edge Functions automatically; if a call reports one missing, set it with `npx supabase secrets set`.

Optional function settings: `ALLOWED_ORIGIN` (CORS origin of the web app, default `*`), `AI_MAX_ACTIVE_JOBS` (default 3 per user), `AI_MAX_JOBS_PER_DAY` (default 40 per user). These limit abuse; they are not billing. The app reports exactly what is missing (no cloud account, function not deployed, or no provider key) and never shows a placeholder model or video.

**Verify the deployment** with a normal SPIN3D account (sign up in the app first; the app needs `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` in `.env`):

```bash
npm run check:ai                                       # free: sign-in, function, which provider keys are set
npm run check:ai -- --generate path/to/product.jpg     # paid: one real image-to-3D job, GLB validated
npm run check:ai -- --generate path/to/product.jpg --video   # paid: + one 5 s Kling video
```

The script creates a temporary "AI backend check" project, uploads the photo, runs the job(s) through the deployed function, checks the stored GLB / MP4, saves a copy next to you, and deletes the temporary project (`--keep` keeps it).

## Phase 1 scope

Implemented: onboarding, email auth (Supabase) or on-device mode, project create / rename / delete / search / sort, photo upload (library or camera), and a 3D turntable preview of the photo.
Payments, subscriptions and pricing plans are out of scope until Phase 4.
