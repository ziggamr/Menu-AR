# Architecture & Roadmap: 4-Tier Device-Aware Progressive AR

This document defines the target **4-Tier Device-Aware Progressive AR Architecture** for the static 3D Restaurant Menu (`https://umarlego0.github.io/3d-Restaurant/`) and details the exact remaining implementation tasks.

---

## 1. Current Repository Audit (What Is Working vs. What Needs Wiring)

### Currently Implemented & Working
- **Static GitHub Pages Build (`scripts/build-static.ts`, `vite.config.ts`, `.github/workflows/pages.yml`):**
  - `vite.config.ts` uses `base: './'` and `build.emptyOutDir: false` so `dist/public/a/` (models, posters, thumbnails) is preserved across builds.
  - `scripts/build-static.ts` generates `dist/public/index.html` with `#ar-menu-boot` JSON, responsive dish cards, `#dish-sheet` (with pinned bottom `.actions` bar for mobile), and `#mindar-overlay`.
  - `.github/workflows/pages.yml` builds and deploys `dist/public` on push to `main`.
- **Three.js 3D Preview (`src/client/arRuntime.ts` -> `mountPreview`):**
  - Renders `.glb` models in a Three.js `OrbitControls` canvas with studio lighting, auto-rotate, and `MeshoptDecoder` resolved via `new URL('./vendor/meshopt_decoder.js', window.location.href).href`.
- **MindAR + Free Camera Fallback (`src/client/arRuntime.ts` -> `startARSession`):**
  - Attempts `MindARThree` (`mind-ar/dist/mindar-image-three.prod.js`) against `./a/targets/menu-target.mind`.
  - Falls back to `navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } })` behind a transparent Three.js canvas (`startFreeCameraAR`) with touch drag/pinch-scale.
- **Compatibility Shim (`src/client/three-shim.ts`):**
  - Exports `LinearEncoding = 3000` and `sRGBEncoding = 3001` for `mind-ar@1.2.5` compatibility with `three@^0.183.2`.

### Removed / Needs Re-Wiring
- **Native OS AR (Tier 1):** `@google/model-viewer` was removed from `package.json` and `sceneViewerUrl.ts` was disconnected from `src/client/main.ts`. iOS AR Quick Look (`.usdz`) and Android WebXR / Google Scene Viewer (`intent://`) are not currently triggered.
- **Markerless CV Surface Tracking (Tier 3):** `OpenCV.js` WASM lazy-loading and planar homography tracking (`opencvTracker.ts`) are not yet implemented.
- **4-Tier Boot Probe:** `detectTier.ts` needs to be aligned with the 4-tier progressive waterfall (`Tier 1: Native AR` -> `Tier 2: MindAR Marker` -> `Tier 3: OpenCV.js Surface` -> `Tier 4: Free Camera`).

---

## 2. The 4-Tier Device Capability Detection & Waterfall Specification

On page boot, `detectDeviceARTier()` probes the browser and device capabilities without blocking initial render, updating `#ar-tier-pill` with the active tier:

### Priority 1 — Native OS AR (iOS AR Quick Look + Android WebXR / Scene Viewer)
- **iOS Safari:** Check `document.createElement('a').relList.supports('ar')` and verify a `.usdz` asset exists for the dish. Launches native AR Quick Look (`<a rel="ar" href="...usdz">` with `<img>` child).
- **Android Chrome (ARCore):** Check `navigator.xr?.isSessionSupported('immersive-ar')` for WebXR; if unavailable or if WebXR fails, launch Google Scene Viewer via `intent://arvr.google.com/scene-viewer/1.2?file=<absGlbUrl>&mode=ar_only&resizable=false#Intent;scheme=https;action=android.intent.action.VIEW;S.browser_fallback_url=<fallback>;end;`.
- **In-App Browser (WebView) Detection:** Detect `Instagram`, `FBAN/FBAV`, `WhatsApp`, `Line`, or `wv` in `navigator.userAgent`. If detected, warn the user that in-app browsers block `intent://` and prompt them to open in Safari/Chrome, or automatically fall back to Tier 2/3/4.

### Priority 2 — Universal Marker WebAR (`MindARThree` + Three.js)
- **Trigger:** Used when Tier 1 is unsupported (older/non-ARCore Androids, desktop, or in-app WebViews) **and** `HEAD ./a/targets/menu-target.mind` returns `200 OK`.
- **Behavior:** Anchors the dish `.glb` onto the printed restaurant coaster/table tent target with smooth damping and touch scale/rotation.

### Priority 3 — Markerless Computer Vision Surface Tracking (`OpenCV.js` + WebRTC + Three.js)
- **Trigger:** Used when Tier 1 is unsupported and `menu-target.mind` is absent or fails to lock.
- **Architecture:**
  1. Lazy-load `opencv.js` WASM (only when Tier 3 is entered, keeping initial bundle < 150 KB).
  2. Capture rear camera frames via `getUserMedia({ video: { facingMode: { ideal: 'environment' } } })`.
  3. **Performance Budget:** Downscale the CV processing frame to **480p** (e.g., `640x480` offscreen canvas) while keeping the Three.js `WebGLRenderer` at full native `devicePixelRatio` (capped at `2`).
  4. Run FAST/ORB feature detection (`cv.FastFeatureDetector` / `cv.ORB`) on the initial tabletop frame, track features across frames with Lucas-Kanade optical flow (`cv.calcOpticalFlowPyrLK`), and compute planar homography (`cv.findHomography` with `cv.RANSAC`) to update the Three.js dish pose.

### Priority 4 — Guaranteed Backup (`Three.js` Live Camera Passthrough)
- **Trigger:** Automatic fallback if Tier 3 `opencv.js` WASM fails to load, loses tracking, or device CPU is constrained.
- **Behavior:** Rear camera `getUserMedia` video behind a transparent Three.js `WebGLRenderer({ alpha: true })` canvas with 1-finger drag-to-move, pinch-to-scale, and twist/drag-to-rotate. Works on 100% of smartphones with a camera.

---

## 3. File-by-File Implementation Plan (Exact Remaining Tasks)

| File | Action | Key Functions & Responsibilities |
| :--- | :--- | :--- |
| `src/client/deviceCapabilities.ts` | **Create** | `detectDeviceARTier(): Promise<DeviceARProfile>` — Probes `relList.supports('ar')`, `navigator.xr.isSessionSupported('immersive-ar')`, Android/iOS UA, WebView detection, and `HEAD ./a/targets/menu-target.mind`. |
| `src/client/nativeAr.ts` | **Create** | `launchIOSQuickLook(usdzRelPath: string): void` and `launchAndroidSceneViewer(opts: { glbRelPath: string; title: string; dishSlug: string }): boolean` using `new URL(relPath, window.location.href).href`. |
| `src/client/opencvTracker.ts` | **Create** | `loadOpenCV(): Promise<void>` (lazy WASM loader) and `startOpenCVSurfaceAR(opts: { container: HTMLElement; glbPath: string; onStateChange; onError }): Promise<ARSessionHandle>` implementing 480p `calcOpticalFlowPyrLK` + `findHomography`. |
| `src/client/arRuntime.ts` | **Update** | Integrate `startOpenCVSurfaceAR` as Tier 3 between `MindARThree` (Tier 2) and `startFreeCameraAR` (Tier 4), with automatic fallback on error. |
| `src/client/main.ts` | **Update** | Call `detectDeviceARTier()` on boot, update `#ar-tier-pill`, and route `launchDirectAR()` through Tier 1 -> Tier 2 -> Tier 3 -> Tier 4. |
| `scripts/build-static.ts` | **Update** | Ensure `#ar-tier-pill` reflects the detected tier and `#mindar-overlay` includes a mode indicator + fallback toggle. |

---

## 4. Asset & Target Checklist (Non-Code Tasks)

1. **Compile `menu-target.mind` for Tier 2:**
   - Open `https://hiukim.github.io/mind-ar-js-doc/tools/compile`.
   - Upload a high-contrast restaurant coaster, table tent, or logo image.
   - Save the compiled output to `dist/public/a/targets/menu-target.mind` and commit it.
2. **Verify Dual-Format 3D Models in `dist/public/a/m/`:**
   - Every dish in `data/restaurants/demo-bistro.json` (and `data/published-manifest.json`) must have both:
     - A Meshopt-compressed `.glb` (for Android Scene Viewer, MindAR, OpenCV, and Three.js preview).
     - A `.usdz` (for iPhone Safari AR Quick Look).
3. **Host `opencv.js` WASM Lazily:**
   - Place `opencv.js` in `dist/public/vendor/opencv.js` (or load from a pinned CDN with SRI) and only fetch it when Tier 3 is triggered so initial page load stays under 150 KB.

---

## 5. Device Testing Matrix

| Device / Browser | Expected Tier | Pass Criteria |
| :--- | :--- | :--- |
| **iPhone (iOS Safari)** | **Tier 1** (AR Quick Look) | Tapping "VIEW IN AR" opens native iOS Quick Look with `.usdz` at 1:1 scale; 3D preview works in `#dish-sheet`. |
| **ARCore Android (Chrome)** | **Tier 1** (WebXR / Scene Viewer) | Tapping "VIEW IN AR" launches WebXR or Google Scene Viewer `intent://` with absolute `https://.../a/m/*.glb` URL. |
| **Non-ARCore / Older Android (Chrome)** | **Tier 2** (MindAR) or **Tier 3/4** | Opens `#mindar-overlay`; locks onto `menu-target.mind` if present, or falls back to OpenCV/Free Camera overlay. |
| **In-App QR Scanner (Instagram / WhatsApp)** | **Tier 2 / 3 / 4** + Warning | Detects WebView UA, warns that native `intent://` is blocked, and runs in-browser MindAR or Free Camera overlay. |
