# Project Audit: `ar-menu`

## 1. File Tree & Tech Stack

### Workspace File Tree
- `.github/workflows/ci.yml` — GitHub Actions CI workflow running typecheck, build, unit tests, budget checks, and E2E tests.
- `.gitignore` — Excludes `node_modules/`, build outputs, and temporary files from Git tracking.
- `Dockerfile` — Multi-stage Docker build for running the Node.js Fastify server in production.
- `package.json` — Project manifest defining scripts (`dev`, `build`, `assets`, `verify`, etc.) and dependencies.
- `package-lock.json` — Locked npm dependency tree.
- `README.md` — Project documentation covering deployment, local development, routes, and the 5-tier AR architecture.
- `tsconfig.json` — TypeScript compiler configuration.
- `vite.config.ts` — Vite bundler configuration for the client app (`src/client/main.ts` -> `dist/public/assets/`).
- `vitest.config.ts` — Vitest unit test runner configuration.
- `assets/models/burger.glb` — Source 3D GLB model for the Signature Burger dish.
- `assets/models/karahi-platter.glb` — Source 3D GLB model for the Karahi Platter dish.
- `assets/models/seekh-kabab.glb` — Source 3D GLB model for the Seekh Kabab dish.
- `data/published-manifest.json` — Generated asset manifest mapping dish slugs to hashed `.glb`, `.usdz`, and `.webp` paths, byte sizes, SHA-256 hashes, and verified dimensions.
- `data/restaurants/demo-bistro.json` — Restaurant menu data (categories, table QR tokens, dishes, prices, allergens, and physical dimension specs).
- `dist/public/a/m/...` — Pre-built, content-hashed `.glb` (full, lite, compare) and `.usdz` (full, lite) 3D assets per dish.
- `dist/public/a/p/...` — Pre-built, content-hashed `.webp` poster, thumbnail, and top-down orthographic renders per dish.
- `pipeline/dishes.ts` — Dish definitions and procedural/asset dish metadata helpers for the asset pipeline.
- `pipeline/generate.ts` — Main asset pipeline script generating optimized GLB, USDZ, and WebP renders and writing `data/published-manifest.json`.
- `pipeline/geometry.ts` — 3D geometry utilities used by the asset generation pipeline.
- `pipeline/glb.ts` — GLB export and meshopt compression helpers.
- `pipeline/importRealGlb.ts` — Imports, normalizes, scales, and optimizes real `.glb` source models.
- `pipeline/ingest-cli.ts` — CLI tool for ingesting new dish models into the pipeline.
- `pipeline/render.ts` — Renders dish thumbnails, posters, and top-down views.
- `pipeline/renderGlbWebgl.ts` — Headless WebGL renderer for generating `.webp` previews from `.glb` files.
- `pipeline/scale.ts` — Enforces 1:1 physical scale verification (`1 unit = 1 m`) against `DishSpec`.
- `pipeline/usdz.ts` — Converts/packages `.usdz` files with 64-byte alignment, `metersPerUnit = 1`, and `upAxis = Y`.
- `pipeline/validate.ts` — Runs Khronos `gltf-validator` and scale-gate checks on generated assets.
- `pipeline/zip.ts` — Uncompressed ZIP packaging utility used for USDZ archive creation.
- `scripts/build-server.ts` — Bundles `src/server/index.ts` into `dist/server/index.mjs` using `esbuild`.
- `scripts/copy-vendor.ts` — Copies vendor assets (such as `@google/model-viewer` if needed) into `dist/public/`.
- `scripts/new-token.ts` — Generates 128-bit cryptographic table QR tokens.
- `src/types.d.ts` — Shared TypeScript ambient type declarations.
- `src/client/arRuntime.ts` — Lazy-loaded 3D/AR runtime implementing `<model-viewer>` mounting, Three.js WebXR `immersive-ar` sessions, Apple AR Quick Look, and Google Scene Viewer intent handoff.
- `src/client/arStateMachine.ts` — Finite state machine managing WebXR placement states (`Idle`, `Scanning`, `Placed`, `Locked`, etc.).
- `src/client/detectTier.ts` — Feature-detection module classifying the browser into AR Tiers `A` through `E`.
- `src/client/main.ts` — Main client entry point handling menu UI, dish detail sheet, pre-permission camera gating, and AR launch orchestration.
- `src/client/networkProfile.ts` — Detects slow/save-data connections to choose between `glbLite`/`usdzLite` and full models.
- `src/client/sceneViewerIntent.ts` — Builds Android `intent://` URLs for Google Scene Viewer with `resizable=false` and `mode=ar_only`.
- `src/client/sw.ts` — Service worker for offline caching of static assets and menu shell.
- `src/server/html.ts` — Server-side HTML renderer generating the full page, inline CSS, dish cards, and embedded JSON payload.
- `src/server/index.ts` — Fastify HTTP server serving SSR routes (`/`, `/m/:slug`, `/t/:slug/:token`, `/healthz`) and static assets.
- `src/server/security.ts` — Security headers (CSP, CORS/same-origin), token validation, and path sanitization.
- `src/server/store.ts` — Loads and validates restaurant JSON and `published-manifest.json` using Zod schemas.
- `src/shared/assetUrl.ts` — Validates and constructs safe `/a/m/...` and `/a/p/...` asset URLs.
- `src/shared/constants.ts` — Shared regexes (`HASH_RE`, `SLUG_RE`, `TOKEN_RE`) and constants.
- `src/shared/format.ts` — Currency and physical dimension formatting helpers.
- `src/shared/schema.ts` — Zod schemas (`RestaurantSource`, `DishSource`, `DishSpec`, `PublishedManifest`, `AssetRef`) as the single source of truth.
- `tests/e2e/run-e2e.mjs` — Playwright end-to-end test suite.
- `tests/perf/budgets.mjs` — Performance budget checker for HTML, CSS, JS, GLB, USDZ, and WebP byte sizes.
- `tests/unit/arLogic.test.ts` — Unit tests for AR tier detection and state machine logic.
- `tests/unit/scaleGate.test.ts` — Unit tests for 1:1 physical scale verification.
- `tests/unit/securityAndPrivacy.test.ts` — Unit tests for security headers, CSP, and privacy guarantees.

### Tech Stack & Exact Versions
- **Runtime / Server:** Node.js (`>=20`), Fastify `^5.12.9` (`@fastify/compress` `^9.3.1`, `@fastify/rate-limit` `^11.3.0`, `@fastify/static` `^11.0.0`), `zod` `^4.6.7`.
- **3D & WebAR:**
  - `@google/model-viewer` `^4.4.0` (bundled via Vite, used for inline 3D inspection and native AR fallback attributes).
  - `three` `^0.183.2` (used for custom WebXR `immersive-ar` sessions with `hit-test`, `anchors`, `dom-overlay`, and `depth-sensing`).
- **Build & Tooling:** Vite `^8.4.2`, TypeScript `^7.0.2`, `esbuild` `^0.28.2`, `tsx` `^4.23.15`, `vitest` `^5.1.2`, `playwright-core` `^1.66.0`.
- **Asset Pipeline:** `@gltf-transform/core` `^4.5.1`, `@gltf-transform/extensions` `^4.5.1`, `@gltf-transform/functions` `^4.5.1`, `meshoptimizer` `^1.3.0`, `gltf-validator` `^2.0.0-dev.3.10`, `sharp` `^0.35.6`, `fflate` `^0.8.4`.
- **CDNs:** None. All libraries (`three`, `@google/model-viewer`) are bundled locally via npm/Vite.

---

## 2. AR & Camera Compatibility Audit (Critical)

### How AR Mode is Triggered & Configured
AR capability is feature-detected in `src/client/detectTier.ts` (`detectARTier()`), which assigns one of five tiers (`A`–`E`):
- **Tier A (WebXR):** `navigator.xr.isSessionSupported('immersive-ar')` + WebGL. Launches a custom Three.js WebXR session (`runWebXRSession` in `src/client/arRuntime.ts`) with `requiredFeatures: ['hit-test', 'local']` and `optionalFeatures: ['anchors', 'dom-overlay', 'depth-sensing']`. Before starting WebXR, `main.ts` probes `navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })` only to verify/request camera permission, then immediately stops all tracks.
- **Tier B (Google Scene Viewer):** Android user-agent without WebXR (and not in an in-app WebView). Calls `buildSceneViewerIntentUrl()` + `launchSceneViewer()` in `src/client/arRuntime.ts`, redirecting `window.location.href` to an Android `intent://arvr.google.com/scene-viewer/1.0...` URL with `mode=ar_only` and `resizable=false`.
- **Tier C (Apple AR Quick Look):** `document.createElement('a').relList.supports('ar')` (iOS/iPadOS Safari) and not an in-app WebView. Calls `launchQuickLook(usdzUrl)` which creates a temporary `<a rel="ar" href="...usdz#allowsContentScaling=0"><img></a>` and programmatically clicks it.
- **Tier D (Inline 3D Fallback):** WebGL available, no camera AR. Renders `<model-viewer>` inline with `ar`, `ar-modes="scene-viewer quick-look"`, `ar-scale="fixed"`, `ar-placement="floor"`, `camera-controls`, and `ios-src` set to the `.usdz#allowsContentScaling=0` URL.
- **Tier E (Static Fallback):** No WebGL or JS disabled. Server-rendered HTML with static `.webp` top-down photo and dimensions table.

### Explicit Compatibility Answers
- **What does it rely on?** It uses a **tiered hybrid**:
  1. **Native WebXR (`immersive-ar`)** via custom Three.js on supported Android Chrome browsers (Tier A).
  2. **Google Scene Viewer / ARCore** via Android `intent://` on Android browsers without WebXR (Tier B), or if WebXR fails with `unsupported` on Android.
  3. **Apple AR Quick Look** via `<a rel="ar">` + `.usdz` on iOS/iPadOS Safari (Tier C).
  4. **No custom `getUserMedia` camera-feed AR fallback exists.** (`getUserMedia` is only used as a transient permission probe before WebXR and is immediately stopped; zero frames are rendered onto a `<video>` element).
- **Behavior by Device:**
  - **(a) Android phone with ARCore:**
    - In Chrome: `detectARTier()` selects **Tier A** (WebXR `immersive-ar`). Tapping "View in your space" prompts for camera permission, destroys the inline `<model-viewer>` WebGL context to prevent OOM, and starts the custom Three.js WebXR session.
    - In Firefox/Samsung Internet (no WebXR): selects **Tier B** and launches Google Scene Viewer via `intent://`.
  - **(b) Android phone *without* ARCore / Google Play Services for AR:**
    - `navigator.xr.isSessionSupported('immersive-ar')` returns `false` (or fails). `detectARTier()` falls back to **Tier B** (`/Android/i.test(ua)`).
    - Tapping AR triggers `launchSceneViewer()`. Because Google Play Services for AR / Scene Viewer is missing, the intent fails to background the browser; after a `2500ms` timeout, `onUnhandledFallback` fires and displays the banner: *"Google's AR viewer isn't installed on this phone. Rotate & zoom the 3D dish above."* The user remains on the interactive `<model-viewer>` 3D view.
  - **(c) iPhone (Safari / Chrome):**
    - In Safari: `a.relList.supports('ar')` is `true`, selecting **Tier C**. Tapping AR triggers `launchQuickLook()` with the `.usdz#allowsContentScaling=0` file in Apple AR Quick Look.
    - In iOS Chrome / in-app WebViews: `relList.supports('ar')` is `false` (or `inAppBrowser` is `true`), so it falls back to **Tier D** (inline `<model-viewer>` 3D) with a banner/copy-link prompt for in-app browsers.
  - **(d) Desktop browser:**
    - WebXR `immersive-ar` is `false`, `relList.supports('ar')` is `false`, and UA is not Android. `detectARTier()` selects **Tier D** (inline `<model-viewer>` 3D with optional bank-card/can scale comparison mode).
- **iOS `.usdz` (`ios-src`) & Non-ARCore Camera Fallback:**
  - **iOS `.usdz` support IS present:** Both `ios-src` on `<model-viewer>` (`src/client/arRuntime.ts:70`) and direct `<a rel="ar">` Quick Look (`launchQuickLook` at `src/client/arRuntime.ts:133`) are implemented, backed by generated `.usdz` and `.usdzLite` assets.
  - **Non-ARCore camera fallback:** **Does NOT exist.** There is no `getUserMedia` + `<video>` passthrough overlay; devices without ARCore/WebXR/Quick Look fall back to the 3D `<model-viewer>` stage.

---

## 3. 3D Models & Menu Data Architecture

- **Menu Data (`data/restaurants/demo-bistro.json`):** Validated by `RestaurantSource` in `src/shared/schema.ts`. Defines `categories`, `tables` (with 22-char base64url tokens), and `dishes`. Each dish has `slug`, `name`, `description`, `category`, `priceMinor` (integer minor units), `allergens`, `vegetarian`, `available`, `sourceGlb` (`assets/models/<slug>.glb`), optional `targetSizeM`, and `spec` (`DishSpec` with `vessel.kind`, `maxFootprintMm`, `heightMm`, `overallHeightMm`).
- **Asset Pipeline (`pipeline/generate.ts`):** Reads `assets/models/*.glb`, normalizes/scales them to `1 unit = 1 meter` (`pipeline/scale.ts`), generates:
  - `glb` & `glbLite` (meshopt-compressed `.glb`)
  - `compareGlb` (dish alongside an ISO/IEC 7810 ID-1 bank card and 330 ml can)
  - `usdz` & `usdzLite` (64-byte aligned `.usdz` with `metersPerUnit = 1`)
  - `poster`, `thumb`, and `topDown` (`.webp` renders)
- **Published Manifest (`data/published-manifest.json`):** Maps each dish slug to its content-hashed `/a/m/<slug>/<hash>.(glb|usdz)` and `/a/p/<slug>/<hash>.webp` paths, byte sizes, SHA-256 checksums, and `scaleVerified: true`.
- **Runtime Loading:** `src/server/store.ts` joins `RestaurantSource` with `PublishedManifest` and embeds the `PublicMenu` JSON into the SSR HTML. `src/client/arRuntime.ts` loads `glbLite` first on `<model-viewer>` and upgrades to `glb` on fast networks (`!netProfile.isSlow`).

---

## 4. Deployment & Path Check

> [!WARNING]
> **This application is a Node.js Fastify SSR server, NOT a static site.** Deploying it directly to **GitHub Pages** will **not work** as-is without a static build adapter.

Specific blockers for GitHub Pages:
1. **No Root `index.html`:** The HTML is dynamically generated per-request by `src/server/html.ts` via Fastify routes (`/`, `/m/:slug`, `/t/:slug/:token`). GitHub Pages only serves static files.
2. **Root-Absolute Asset Paths (`/a/m/...`, `/a/p/...`, `/assets/...`):** `src/shared/schema.ts` (`AssetRef`) and `src/shared/assetUrl.ts` enforce root-relative `/a/...` paths. On GitHub Pages project sites (`https://<user>.github.io/<repo>/`), root-relative `/a/...` paths will 404 because they omit the `/<repo>/` base path.
3. **Server-Side Security & Headers:** CSP headers, rate limiting, and table token validation (`src/server/security.ts`) run in Fastify and are not available on GitHub Pages.
4. **Supported Hosting:** As documented in `README.md`, the app is designed for Node.js/Docker hosts (Render, Railway, Koyeb, Fly.io, Cloud Run) that run `npm start` (`node dist/server/index.mjs`) behind HTTPS.

---

## 5. Key Code Snippets

### `<model-viewer>` & AR Configuration (`src/client/arRuntime.ts`, lines 67–88)
```ts
  const mv = document.createElement('model-viewer') as any;

  mv.setAttribute('src', opts.compare ? compare : glbLite);
  mv.setAttribute('ios-src', `${opts.useLiteForAR ? usdzLite : usdz}#allowsContentScaling=0`);
  if (dish.media?.poster) mv.setAttribute('poster', dish.media.poster);
  mv.setAttribute(
    'alt',
    opts.compare
      ? `3D model of ${dish.name} (${dimensionLabel(dish.dims)}) beside a true-scale bank card and 330 ml drinks can`
      : `3D model of ${dish.name} (${dimensionLabel(dish.dims)})`,
  );
  mv.setAttribute('ar', '');
  mv.setAttribute('ar-modes', 'scene-viewer quick-look');
  mv.setAttribute('ar-scale', 'fixed');
  mv.setAttribute('ar-placement', 'floor');
  mv.setAttribute('camera-controls', '');
  mv.setAttribute('touch-action', 'pan-y');
  mv.setAttribute('interaction-prompt', 'none');
  // Mobile GPU optimization: lightweight contact shadow, no continuous 60fps auto-rotate idle drain
  mv.setAttribute('shadow-intensity', '0.65');
  mv.setAttribute('shadow-softness', '0.2');
```

### AR Tier Detection (`src/client/detectTier.ts`, lines 53–74)
```ts
export async function detectARTier(env: DetectEnv = {}): Promise<CapabilityResult> {
  const ua = env.userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const inAppBrowser = isInAppWebView(ua);
  const webgl = (env.hasWebGL ?? defaultHasWebGL)();
  const webxr = await (env.hasXrSessionSupported ?? defaultHasXr)();
  const quickLook = (env.supportsAnchorRelAr ?? defaultSupportsRelAr)();

  if (webxr && webgl) {
    return { tier: 'A', inAppBrowser, webgl, quickLook, webxr };
  }
  if (quickLook && !inAppBrowser) {
    return { tier: 'C', inAppBrowser, webgl, quickLook, webxr };
  }
  // Android browsers without WebXR (e.g. Firefox Android / Samsung fallback) can still hand off to Scene Viewer
  if (/Android/i.test(ua) && !inAppBrowser) {
    return { tier: 'B', inAppBrowser, webgl, quickLook, webxr };
  }
  if (webgl) {
    return { tier: 'D', inAppBrowser, webgl, quickLook, webxr };
  }
  return { tier: 'E', inAppBrowser, webgl, quickLook, webxr };
}
```

### Main AR Launch & WebXR / Quick Look / Scene Viewer Routing (`src/client/main.ts`, lines 242–342)
```ts
  async function handleLaunchAR(dish: PublicDish, useLite: boolean, tierOverride?: ARTier): Promise<void> {
    if (!dish.model) return;
    if (!navigator.onLine) {
      setBanner('You appear to be offline. Reconnect to launch AR.', true);
      return;
    }

    const tier = tierOverride ?? capability.tier;
    const rt = await loadRuntime();

    if (tier === 'A') {
      const camState = await queryCameraPermissionState();
      if (camState === 'granted') {
        try { sessionStorage.removeItem(PERM_DENIED_SESSION_KEY); } catch {}
      }
      const sessionDenied = (() => {
        try { return sessionStorage.getItem(PERM_DENIED_SESSION_KEY) === '1'; } catch { return false; }
      })();
      if (camState === 'denied' || (sessionDenied && camState !== 'granted')) {
        showCameraDenialUI(dish);
        return;
      }

      // Ask permission FIRST and ONLY open the AR camera view if explicitly allowed
      if (camState !== 'granted') {
        const gateChoice = await askPrePermissionOnce();
        if (gateChoice === '3d') return;

        if (navigator.mediaDevices?.getUserMedia) {
          try {
            const probeStream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: 'environment' },
              audio: false,
            });
            // Immediately release the camera probe stream — zero frames are ever read or stored
            probeStream.getTracks().forEach((t) => t.stop());
          } catch (err: any) {
            if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError' || err?.name === 'SecurityError') {
              showCameraDenialUI(dish);
              return;
            }
          }
        }
      }

      // Release `<model-viewer>` WebGL context completely before WebXR starts (prevents dual-WebGL "Aw, Snap!" OOM on mobile Chrome)
      const wasCompareOn = sheetActions.querySelector('#btn-compare-scale')?.getAttribute('aria-pressed') === 'true';
      inlineHandle?.destroy();
      inlineHandle = null;

      let res: import('./arRuntime.js').WebXRRunResult;
      try {
        res = await rt.runWebXRSession({ dish, useLite, hudRoot: arHud });
      } finally {
        // Wait one frame after WebXR DOM-overlay teardown before re-mounting inline `<model-viewer>`
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
        if (activeDish?.slug === dish.slug && !sheetBackdrop.hidden) {
          inlineHandle = rt.mountInline3D(sheetStage, dish, { compare: wasCompareOn });
          if (!netProfile.isSlow) inlineHandle?.upgradeToFull();
        }
      }
      if (res.outcome === 'denied') {
        showCameraDenialUI(dish);
      } else if (res.outcome === 'unsupported') {
        if (/Android/i.test(navigator.userAgent)) {
          await handleLaunchAR(dish, useLite, 'B');
        } else {
          setBanner("Camera AR isn't supported in this browser. Rotate & inspect the 3D dish above.", false);
        }
      } else if (res.outcome === 'error') {
        setBanner('Could not load AR session. Use the interactive 3D view above.', true);
      }
      sheetDialog.focus();
      return;
    }

    if (tier === 'C') {
      const targetUsdz = useLite ? dish.model.usdzLite : dish.model.usdz;
      const ok = rt.launchQuickLook(targetUsdz);
      if (!ok) setBanner('Could not open AR Quick Look.', true);
      return;
    }

    if (tier === 'B') {
      const targetGlb = useLite ? dish.model.glbLite : dish.model.glb;
      const intentUrl = buildSceneViewerIntentUrl({
        glbPath: targetGlb,
        title: `${dish.name} (${dimensionLabel(dish.dims)})`,
        restaurantSlug: menu.restaurant.slug,
        dishSlug: dish.slug,
        pageOrigin: window.location.origin,
      });
      if (!intentUrl) {
        setBanner("Camera AR isn't available on this device. Rotate & zoom the 3D dish above.", false);
        return;
      }
      rt.launchSceneViewer(intentUrl, () => {
        setBanner("Google's AR viewer isn't installed on this phone. Rotate & zoom the 3D dish above.", false);
      });
    }
  }
```
