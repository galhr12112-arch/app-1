# SPIN3D

Premium 3D product-advertising studio. Expo SDK 58 · React Native 0.88 · TypeScript · Expo Router · React Three Fiber · Supabase.

## Run

```bash
npm install
npx expo start            # needs a development build (expo-gl): npx expo run:ios
```

Without Supabase keys the app runs in **on-device mode** (projects and photos are stored locally). To enable accounts and sync:

1. Create a Supabase project and run `supabase/migrations/20261217000000_phase1_foundation.sql` (SQL editor or `supabase db push`).
2. `cp .env.example .env` and fill `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`. Never use the service-role key in the app.

## Checks

```bash
npm run typecheck && npm run lint && npm test
```

## Structure

- `src/app` — routes (onboarding, auth, tabs: dashboard / library / profile, `studio/[id]`, `new-project`, `roadmap`)
- `src/features` — auth, preferences, projects (repository interface + local and Supabase implementations), roadmap
- `src/components` — UI kit, project components, 3D stage (`stage/fiber.ts` vs `fiber.native.ts`)
- `supabase/migrations` — tables, RLS and storage policies

## Phase 1 scope

Implemented: onboarding, email auth (Supabase) or on-device mode, project create / rename / delete / search / sort, photo upload (library or camera), and a 3D turntable preview of the photo.
Planned: AI 3D model generation, cinematic animation, ad video export. These are labelled "Planned" in the app. Payments and subscriptions are out of scope until Phase 4.
