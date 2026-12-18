# SPIN3D: iOS release guide

This guide is for building SPIN3D for iOS and submitting it to the App Store. Payments, subscriptions and pricing are not part of this release: the app is free and has no in-app purchases.

## 1. What is already configured in the repository

| Item | Where | Value |
|---|---|---|
| App name / slug / version | `app.json` | SPIN3D · `spin3d` · 1.0.0 |
| Bundle identifier | `app.json` → `ios.bundleIdentifier` | `app.spin3d.studio` (change it before your first build if you prefer another; it cannot change after the first upload) |
| Minimum iOS | `ios.deploymentTarget` | 16.4 |
| iPhone only | `ios.supportsTablet` | `false` (no iPad screenshots needed) |
| Export compliance | `ios.infoPlist.ITSAppUsesNonExemptEncryption` | `false` (the app only uses HTTPS) |
| Privacy manifest | `ios.privacyManifests` | No tracking; required-reason APIs (UserDefaults CA92.1, file timestamp C617.1, disk space E174.1, boot time 35F9.1); collected data: email, photos/videos, other user content: all linked to the user, none used for tracking, purpose App Functionality |
| App icon / splash | `assets/icon.png` (1024×1024, no alpha), `assets/splash-icon.png` | SPIN3D mark on #07070B |
| Build numbers | `eas.json` | `appVersionSource: remote`, production `autoIncrement` |
| Account deletion (Guideline 5.1.1(v)) | Profile → Delete account | `supabase/functions/delete-account` removes storage files and the auth user (rows cascade) |
| Consent before sending data to third-party AI (5.1.2(i)) | `src/features/free/consent.tsx` | Asked once per recipient before any photo leaves the device; on-device relief needs no consent because nothing is uploaded |
| Privacy policy / support pages | `public/legal/privacy.html`, `public/legal/support.html` | Served by the web build at `https://galhr12112-arch.github.io/app-1/legal/privacy.html` and `.../support.html` once GitHub Pages is republished (see §4) |
| Screenshots | `store/screenshots/iphone-6.9/` | 7 PNGs at 1320×2868 (6.9-inch iPhone, the size App Store Connect requires) |

## 2. Requirements outside the repository

1. **Apple Developer Program membership.** Apple charges a yearly fee for it (US$99 in most regions), and you cannot publish to the App Store without it. This is the only cost of the release. No service SPIN3D uses needs a paid plan.
2. **Expo account.** Free. EAS Build's free tier includes a monthly allowance of iOS cloud builds, which run on Apple's current Xcode, so you don't need a Mac.
3. **Xcode 26 / iOS 26 SDK.** Since 28 April 2026 Apple only accepts uploads built with it. EAS uses a current image by default (`resourceClass: default`); if a build log shows an older Xcode, set `"image": "latest"` under `build.production.ios` in `eas.json`.
4. **Hosted privacy policy and support URLs.** Republish GitHub Pages so that `/legal/` is online (§4), or host `public/legal/` anywhere and update `LEGAL_URLS` in `src/lib/config.ts`.
5. **Optional cloud features** (accounts, sync, paid AI providers). The app works fully without them. If you enable Supabase (the free tier is enough), deploy the functions as in §5.

## 3. Build and submit

```bash
npm install
```

```bash
npm run typecheck && npm run lint && npm test
```

```bash
npx eas-cli@latest login
```

```bash
npx eas-cli@latest init
```

`init` creates the EAS project and writes its id into `app.json` (`extra.eas.projectId`). Commit that change.

If you use Supabase, add the public keys to EAS so the cloud build sees them (only the URL and the anon or publishable key, never the service-role key):

```bash
npx eas-cli@latest env:create --environment production --name EXPO_PUBLIC_SUPABASE_URL --value https://YOUR-PROJECT.supabase.co --visibility plaintext
```

```bash
npx eas-cli@latest env:create --environment production --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value YOUR-ANON-KEY --visibility plaintext
```

Then build. EAS asks to sign in to your Apple account and creates the certificates and provisioning profile:

```bash
npx eas-cli@latest build -p ios --profile production
```

Then submit. The first run asks for the App Store Connect app, or creates it:

```bash
npx eas-cli@latest submit -p ios --latest
```

Before sending it to review, install the TestFlight build on a real iPhone and run through §6.

## 4. Hosting the legal pages

The web export copies `public/legal/` into its output. The page currently live on GitHub Pages predates these files, so republish the `gh-pages` branch from the current `main`. For hosting under `/app-1/`, set `"experiments": { "baseUrl": "/app-1" }` in `app.json` for that build only, then run:

```bash
EXPO_OFFLINE=1 npx expo export -p web --output-dir dist
```

Push the contents of `dist/` (plus an empty `.nojekyll` file) to the `gh-pages` branch. Before you submit, check that both legal URLs open.

## 5. Supabase (optional cloud mode)

1. Run every migration in `supabase/migrations/` in order.
2. Deploy the functions:

```bash
npx supabase functions deploy ai-generate --use-api
```

```bash
npx supabase functions deploy delete-account --use-api
```

3. Set `ALLOWED_ORIGIN` for the functions if you serve the web build. `SUPABASE_SERVICE_ROLE_KEY` is provided to functions by Supabase. Keep it there and never in the app.

The app refuses to start cloud mode if the key in its environment is a service-role or `sb_secret_` key (`isPublicSupabaseKey` in `src/lib/config.ts`).

## 6. Manual checks on a real iPhone (TestFlight)

These paths run natively and could not be exercised in CI:

- [ ] Onboarding → new project → pick a photo from Photos and take one with the camera (permission prompts show the right text).
- [ ] Studio: orbit / pinch / pan, every panel, undo / redo, save, leave with unsaved changes.
- [ ] Generate 3D → "Free · On this device" (relief): finishes and opens in the studio.
- [ ] Generate 3D → "Free · AI GPU (360°)": consent dialog shows; after allowing, it either produces a model or shows the real "quota / busy" message (never a fake model).
- [ ] Video → Render from 3D → Download MP4 / Share sheet; AI video shows consent first.
- [ ] Studio → Video → Direct a commercial: the live preview plays (WebView), styles and shot edits update it, a 1080p render finishes with its QC report, plays, and shares / saves to Photos. With a photo card, the screen asks for a 3D model and "Use in commercial" returns to it.
- [ ] Library, Dashboard, Profile, Roadmap, Privacy policy and Help links open.
- [ ] Cloud mode only: sign up, sign in, sync, Delete account (the account and its files are gone, and the app returns to sign-in).

## 7. App Store Connect metadata (suggested)

- **Name:** SPIN3D
- **Subtitle (≤30):** 3D product ads from a photo
- **Category:** Graphics & Design (secondary: Photo & Video)
- **Price:** Free · no in-app purchases
- **Keywords (≤100):** `3d,product,mockup,ad,video,turntable,render,studio,ecommerce,photo,360,model,marketing,reels`
- **Promotional text:** Turn one product photo into a lit 3D scene and a ready-to-post video, free.
- **Description:**

  SPIN3D is a pocket 3D studio for product advertising. Start with one product photo, and SPIN3D builds a scene around it: a parametric product shape or an AI-generated 3D model, studio lighting, physically based materials and cinematic camera moves.

  • Creative looks: Luxury, Fashion, Minimal, Cinematic and more, one tap each
  • Real-time 3D: orbit, zoom, showcase angles, depth of field, keyframed camera moves
  • Free AI: a 2.5D relief made entirely on your iPhone, or a full 360° model on a free community GPU
  • Video: render 360° spins and camera moves to MP4 in 9:16, 1:1 or 16:9 for Reels, TikTok and Shorts
  • Private by design: no account needed; your projects stay on your device

- **Support URL:** `https://galhr12112-arch.github.io/app-1/legal/support.html`
- **Privacy Policy URL:** `https://galhr12112-arch.github.io/app-1/legal/privacy.html`
- **Age rating:** answer the questionnaire with "None" everywhere; the app has no user-to-user content, web browsing or gambling, so it should come out as 4+.
- **App Review notes:** "No account is needed: the app opens in on-device mode. To try AI quickly, use Generate 3D → Free · On this device (runs on the device, about 70 MB of models downloaded once). The 360° GPU engine uses free public Hugging Face Spaces; when their daily free quota is used up, the app says so and offers the on-device engine instead."

### App Privacy ("nutrition label")

| Data type | Collected? | Linked to user | Tracking | Purpose |
|---|---|---|---|---|
| Contact Info → Email Address | Only if you enable cloud accounts | Yes | No | App Functionality |
| User Content → Photos or Videos | Yes (sent to the AI engine the user picks, or synced in cloud mode) | Yes | No | App Functionality |
| User Content → Other User Content (3D scenes) | Only in cloud mode | Yes | No | App Functionality |
| Identifiers, Usage Data, Diagnostics, Location, etc. | No | | | |

If you ship without Supabase, you can drop the email row; keep "Photos or Videos", because the free GPU engines upload the photo to Hugging Face after consent.

## 8. Known limitations at release

- The free 360° GPU and AI video engines depend on Hugging Face ZeroGPU quotas per IP address and can be busy. The app reports this honestly, and the on-device 3D model always works.
- One photo cannot show a product's back. On-device models infer it (smooth, no text); TRELLIS generates it (text there is not readable). Commercials keep to the photographed side by default and QC reports this.
- Cinematic commercials render frame by frame on the device. On a phone GPU a 15 s 1080p Standard-quality render takes minutes; the live preview runs in real time at preview resolution without motion blur. The commercial preview and export on iOS/Android run in a WebView (WebGL 2 + WebCodecs, iOS 16.4+) and were not run on a physical device.
- The commercial "director" is a deterministic rule-based planner (style, category, product proportions), not a language model.
- Native-only paths (WebView AI page, camera, share sheet, `expo-gl` viewport) were type-checked and bundled for iOS but not run on a physical iPhone. See §6.
- `npm audit --omit=dev` reports 3 moderate advisories (`minimatch`, via Expo's build-time fingerprint tool). They are not shipped in the app bundle, and the suggested "fix" downgrades Expo, so it was not applied.
- Depth of field renders on web; on iOS the setting is saved but not rendered yet (shown as Planned on the Roadmap).
