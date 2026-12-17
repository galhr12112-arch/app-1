# SPIN3D

Premium 3D product-advertising studio. Expo SDK 58 · React Native 0.88 · TypeScript · Expo Router · React Three Fiber · Supabase.

## Run

```bash
npm install
npx expo start            # needs a development build (expo-gl): npx expo run:ios
```

Without Supabase keys the app runs in **on-device mode** (projects and photos are stored locally). To enable accounts and sync:

1. Create a Supabase project and run the migrations in `supabase/migrations/` in order (SQL editor or `supabase db push`). Phase 2 adds a `scene` jsonb column to `projects`.
2. `cp .env.example .env` and fill `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`. Never use the service-role key in the app.

## Checks

```bash
npm run typecheck && npm run lint && npm test
```

## Structure

- `src/app` — routes (onboarding, auth, tabs: dashboard / library / profile, `studio/[id]`, `new-project`, `roadmap`)
- `src/features` — auth, preferences, projects (repository interface + local and Supabase implementations), roadmap
- `src/features/studio` — scene document (types, presets, validation), orbit camera controller, keyframe timeline, undo/redo history, per-studio engine runtime
- `src/components/studio/engine` — R3F viewport (gestures, quality profiles, GPU capability checks), product forms, materials, lights, depth of field (`*.native.tsx` variants for iOS/Android)
- `src/components/studio/controls`, `panels` — sliders, colour picker, and the Product / Material / Light / Camera / Animate panels
- `src/components` — UI kit, project components
- `supabase/migrations` — tables, RLS and storage policies

## 3D studio (Phase 2)

- **Viewport:** real-time WebGL via React Three Fiber (`expo-gl` on iOS). Drag to orbit, pinch or scroll to zoom, two-finger drag to pan; damped, eased camera transitions. On-demand rendering, so an idle studio draws nothing.
- **Lighting:** key / fill / rim lights plus a hemisphere light, six studio presets, PCF soft shadows, exposure, and a procedural HDR studio environment for reflections when the GPU supports float render targets.
- **Materials:** metal, glass, plastic, fabric, glossy and matte presets (`MeshPhysicalMaterial`), with colour, roughness, metallic, clear coat, transmission and sheen controls.
- **Camera:** six showcase angles, field of view with a focal-length readout, and depth of field (web only for now; the setting is saved on iOS).
- **Animation:** 360° turntable with adjustable speed, a keyframe timeline (linear / ease / Catmull-Rom smooth), four cinematic moves, play / pause / scrub / loop.
- **Workspace:** undo / redo (a slider drag counts as one step), save to the project (local or Supabase), unsaved-changes guard, ⌘Z / ⇧⌘Z / ⌘S on web, Render quality in Profile.

Product shapes are parametric forms (card, box, bottle, can, orb) with the product photo applied. AI image-to-3D is Phase 3.

## Phase 1 scope

Implemented: onboarding, email auth (Supabase) or on-device mode, project create / rename / delete / search / sort, photo upload (library or camera), and a 3D turntable preview of the photo.
Planned: AI 3D model generation (Phase 3) and ad video export. These are labelled "Planned" in the app. Payments and subscriptions are out of scope until Phase 4.
