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
- `src/features/commercial`, `src/app/commercial/[id].tsx`, `src/components/commercial` — cinematic commercial engine (director, evaluator, stage sets, frame pipeline, quality control, live preview player)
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

## Free AI (no API keys, no subscriptions)

Every AI feature has a free path that needs no SPIN3D backend, no account, no paid key and works in on-device mode. Costs: $0 to you and to users.

| Feature | Free engine | Where it runs | Licence |
|---|---|---|---|
| 3D model, 360° | **TRELLIS** (Microsoft, community Space: works without an account); then **TRELLIS.2**, **Hunyuan3D 2**, **Stable Fast 3D** when their Spaces accept the request. The generated texture is then re-projected from the original photo for a sharp front (`page/reproject.ts`) | Public Hugging Face Spaces on free ZeroGPU, called directly from the user's device (`@gradio/client`) | MIT · Tencent Hunyuan Community (excludes EU/UK/South Korea) · Stability AI Community |
| 3D model, on device | **ORMBG** background removal + **Depth Anything V2 Small** depth, turned into a closed volumetric GLB by `src/features/free/relief.ts` | Entirely on the device (transformers.js + ONNX Runtime WebAssembly); ~70 MB of models downloaded once from huggingface.co and cached | Apache-2.0 (both models) |
| AI video | **LTX-Video** (Lightricks, distilled) image-to-video from a frame rendered from the 3D scene | Public Hugging Face Space on free ZeroGPU | LTX-Video Open Weights License |
| 3D-to-video MP4 | SPIN3D's own renderer (unchanged) | On the device | — |

How it is built: one self-contained page (`src/features/free/page/entry.ts`, built automatically on `npm install`, or by `npm run build:free-ai`; the build output is not committed) runs in a hidden same-origin iframe on web (`public/ai/index.html`, with the ONNX Runtime WebAssembly served next to it) and in a hidden WebView on iOS/Android (`freeAiHtml.generated.ts`; there the ONNX Runtime files come from the jsDelivr CDN, pinned to the bundled version). Results are validated (glTF / MP4 headers) and stored like any other model or video.

**Limitations you should know about:**
- **Free GPU allowance.** Hugging Face gives each visitor a small daily ZeroGPU allowance per IP (anonymous) or per account. When it is used up, SPIN3D says so and offers the on-device relief instead. A free Hugging Face token (Profile → Free AI; "Read" access) raises the allowance; it is stored only on the device and sent only to Hugging Face. No payment is involved, but HF Pro would raise it further — SPIN3D never asks for that.
- **Community-hosted.** These Spaces are run by their owners, not by SPIN3D: they can queue, sleep, change their API or be removed. Errors are reported per model, with automatic fallback to the next free model.
- **Relief is 2.5D.** A single photo shows one side, so the relief's back is a mirror of the front (mirrored label text). It looks right from the front and at angles up to about 60°; use TRELLIS.2 for a full 360° model.
- **AI video is generated.** LTX-Video is 512–704 px, 2–5 s, and can alter details such as label text. For exact, full-resolution product videos use Render from 3D (free, unlimited, on-device).
- **Tested here:** relief generation end-to-end in the web app (GLB built, saved, loaded in the studio) and the Space calls up to the Space's quota answer. This build machine's shared IP has no free GPU allowance left, so a finished TRELLIS.2 model was not produced here (an LTX-Video clip was, earlier, from the same Space API). The iOS/Android WebView path builds but was not run on a device.

The paid fal.ai / Meshy backend below stays optional; its engines only appear in the app once it is deployed and configured.

### Why products used to look flat, and what changed

The studio's default product for a photo is the **card** form: a 5 mm slab with the photo printed on it. Every video before this change was that card with the camera moving around it (edge-on it all but disappears), and the old on-device relief was a constant-thickness extrusion with a mirrored back. Now:

- **TRELLIS (free GPU)** returns a full 360° textured mesh. Its own preprocessing (background removal and crop) is used, since raw photos produce a background slab. The front of its blurry generated texture is then replaced by the photo itself: the model's silhouette is aligned to the photo (IoU ≥ 0.82 required, otherwise skipped with a reason) and the photo is baked into the texture where the surface faces the camera.
- **On device:** the cut-out is cleaned (holes filled, plain backdrops keyed); the silhouette is inflated into a body with round cross-sections (a Poisson solve), shaped as round / soft / boxy / flat (auto-chosen from how well the depth estimate agrees) and detailed by Depth Anything V2. The photo goes on the front; the back is **inferred** (smooth volume, the product's colours, no text). The GLB records what was observed and what was inferred (`asset.extras.spin3d`).
- A single photo cannot show the back. Neither engine pretends otherwise: the app labels on-device models "3D · inferred back", the commercial QC reports hidden sides, and commercials keep to the photographed side unless "Show generated back" is turned on.

## Cinematic commercials

`src/features/commercial` renders planned, multi-shot product adverts from the 3D product, frame by frame, to H.264 MP4 (mediabunny / WebCodecs; FFmpeg is not needed because the browser and WebView encode H.264 themselves).

- **Director** (`director.ts`): a deterministic, rule-based planner (not a language model). It builds the story from beats (6 s: opening, reveal, detail, hero; 15 s: opening 0–3 s, reveal 3–6 s, two detail close-ups 6–10 s, showcase 10–13 s, hero 13–15 s; up to 30 s) and chooses camera moves, product animation, lighting cues and transitions from the style, the product category and the product's measured proportions (tall / wide / flat / compact decide where the close-ups go). A seed gives variations.
- **Independent layers per shot:** camera (keyframed start and end poses: orbit angle, height, distance, lens, focus point, roll; moves: orbit, dolly in/out, crane, macro, track, push, locked-off), product animation (turn, float, tilt, rise, spin, settle to front), lighting cues (fade up, light sweep, rim reveal, pulse, flash hits), environment (backdrop level, reflections, tech scan ring), effects (particles, light streaks), material (reflection boost on close-ups) and transitions (cut, crossfade, dip to black, flash, whip pan). Slow motion is a per-shot speed ramp.
- **Five sets** (`stage.ts`), each its own composition: Luxury (black podium with gold ring, light shaft, mirror floor, dust), Technology (mirror floor, scanning grid, light streaks, cool rims), Cosmetic (pastel cove, three podiums, floating pearls, bokeh), Fashion (colour-blocked panels, hard key light, Dutch angles), Minimal (white cove and plinth, soft shadows).
- **Frame pipeline** (`pipeline.ts`): HDR scene with 4× MSAA and depth → depth-aware depth of field → motion blur by sub-frame accumulation (180° shutter) and crossfades → bloom → filmic tone mapping, grade, vignette, grain, dips and flashes. The live preview uses the same pipeline without sub-frames.
- **Quality control** (`qc.ts`): before rendering, product depth (a photo card or paper-thin model blocks the render with a "Build 3D model" action), textures, proportions, hidden sides, camera clipping and framing along the whole path; after encoding, the MP4 is decoded again and checked for size and aspect ratio, frame count, duration, black frames, frozen motion and exposure.
- **Formats:** 9:16, 1:1, 16:9 at 720p or 1080p, 30 or 60 fps, Draft / Standard / High motion blur. On iOS/Android the preview and the export run in a WebView with the same code (`webview/entry.tsx`; rebuild with `npm run build:renderer`).

## AI generation & video (Phase 3)

Workflow: **Upload → Crop → Generate 3D → Customize → Look → Animate → Video → Preview → Export**, saved with the project.

- **AI image-to-3D** (`Generate 3D from photo`): pick the project photo, library or camera; crop a square; the photo is uploaded to the project's storage folder and a job is created on the backend. Providers: fal.ai **TRELLIS.2** (default), **Meshy** (image-to-3D, PBR), fal.ai **Hunyuan3D 2**. The finished GLB is checked (glTF magic), copied into project storage, added to the project and loaded into the studio. Jobs survive leaving the screen or closing the app; failures show the provider's reason with Retry.
- **GLB import:** any self-contained `.glb` up to 100 MB. Models are auto-fitted to the turntable; keep the scanned PBR materials or apply the studio material over the texture; adjust size, facing and height.
- **Creative presets** (Looks tab): Luxury Product, Fashion Commercial, Minimal Studio, Cinematic Dark, Futuristic Product, Beauty & Cosmetics, Premium Technology. Each sets the light rig, backdrop gradient, exposure, shadows, environment, material, lens / depth of field, camera move and pacing, plus an AI-video prompt.
- **3D-to-video:** a separate offscreen renderer (not a screen recording of the viewport) draws every frame of a deterministic camera program — 360° spin (seamless loop), orbit, cinematic reveal, push-in, crane, close-up, or your own keyframes — at 1080p or 720p, 30 fps, in 9:16, 1:1 or 16:9, and encodes H.264 MP4 with WebCodecs + [mediabunny](https://mediabunny.dev). Web renders in the page; iOS/Android render in a hidden WebView running the same bundle (`npm run build:renderer` regenerates it after engine changes). Needs Chrome/Edge/Safari 16.4+ or iOS 16.4+ / a current Android System WebView.
- **AI video:** renders the first frame of the chosen shot at the target aspect ratio, uploads it, and runs **Kling 2.6 Pro** image-to-video (fal.ai) with the look's prompt (editable), 5 or 10 s.
- **Preview & export:** in-app player; Download MP4 on web, the share sheet (TikTok, Instagram, Files…) and Save to Photos on mobile.

### Optional paid backend setup (the free engines above need none of this)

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

## Production readiness (Phase 4)

- **App Store compliance:** in-app account deletion (Profile → Delete account, `supabase/functions/delete-account`), consent before any photo is sent to a third-party AI (`src/features/free/consent.tsx`), privacy manifest, export-compliance key, privacy policy and support pages in `public/legal/`.
- **Security:** the app refuses service-role / `sb_secret_` keys (`isPublicSupabaseKey`), RLS on every table and on storage, and functions verify the JWT and project ownership.
- **Resilience:** a root error boundary (`src/components/feedback/AppErrorScreen.tsx`) replaces a crash with a recovery screen.
- **Release:** real app icons and splash, `eas.json` with remote build numbers, 6.9-inch screenshots in `store/screenshots/`. See **[RELEASE.md](RELEASE.md)** for the build, submit and metadata steps.
