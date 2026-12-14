# True-Scale WebAR Food Menu (`ar-menu`)

Production-ready cross-platform Augmented Reality restaurant menu web application. Diners scan a QR code, browse a card-based vertical menu, tap any dish once to open its **interactive 3D model**, and inspect it at **verified 1:1 physical scale** on their table in mobile Safari (iOS) or Chrome (Android) — with **no native app install**, **no login**, and **no camera frames ever leaving the device**.

---

## Deploying 24/7 via GitHub

WebXR (`immersive-ar`) and camera permissions require HTTPS. Any cloud platform that terminates HTTPS in front of Node.js or Docker works out of the box (`trustProxy: true`, `HOST=0.0.0.0`, `PORT` from environment, `/healthz` health check):

### Option 1: Render / Railway / Koyeb (Node.js)
1. Push this project to a GitHub repository.
2. Connect the repository to **Render**, **Railway**, or **Koyeb** as a Web Service.
3. Configure:
   - **Build Command:** `npm install && npm run build:app`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/healthz`
   - **Environment (optional):** `NODE_ENV=production`

### Option 2: Fly.io / Cloud Run / Any Docker Host
A multi-stage [`Dockerfile`](Dockerfile) is included:

```bash
docker build -t ar-menu .
docker run -p 3000:3000 ar-menu
```

> **Note on 3D dish assets:** Pre-verified `.glb`, `.usdz`, and `.webp` assets in `dist/public/a/` and `data/published-manifest.json` are included so cloud servers deploy cleanly without needing headless Chrome. Whenever you add or edit `.glb` source models in `assets/models/` or `data/restaurants/*.json`, run `npm run assets` locally and commit the updated `dist/public/a/` and `data/published-manifest.json`.

---

## Local Development (Node >= 20)

```bash
npm install
npm run build:app  # Builds client, service worker, and Fastify server
npm start          # Starts production server on http://127.0.0.1:3000
```

If you change source `.glb` files in `assets/models/` or dish dimensions in `data/restaurants/*.json`:

```bash
npm run build      # Re-runs asset pipeline (GLB/USDZ/WebP + scale gate) + build:app
```

### Routes once running

- **Default Menu:** `/` or `/m/demo-bistro`
- **Direct Dish 3D View:** `/m/demo-bistro/seekh-kabab`
- **Table QR Route:** `/t/demo-bistro/q7Xv2LmN9pRtY4wZbC8dKe`
- **Health Check:** `/healthz`

---

## Architecture & Five-Tier Runtime

| Tier | Detection (feature-detected) | Runtime | Scale Lock Mechanism |
|---|---|---|---|
| **A** | `navigator.xr.isSessionSupported('immersive-ar')` | Custom Three.js WebXR (`hit-test`, `depth-sensing`, `anchors`, `dom-overlay`) | Metres (`1 unit = 1 m`), per-frame `scale === (1,1,1)` assertion, world-locked `XRAnchor` |
| **B** | Android without WebXR | Google **Scene Viewer** intent | `resizable=false&mode=ar_only`, same-origin fallback |
| **C** | `a.relList.supports('ar')` (iOS/iPadOS Safari) | Apple **AR Quick Look** | Authored `.usdz` (`metersPerUnit = 1`, `upAxis = Y`) + `#allowsContentScaling=0` |
| **D** | WebGL available, no camera AR | Inline `<model-viewer>` 3D | True-scale comparison mode with ISO/IEC 7810 ID-1 bank card (85.60 × 53.98 mm) |
| **E** | No WebGL or JavaScript disabled | Server-rendered HTML + static top-down photo | Orthographic top-down render with calibrated centimetre ruler & dimensions table |

---

## Scripts Reference

| Command | Purpose |
|---|---|
| `npm run build:app` | Builds client bundle, service worker, and Fastify server (used for cloud deploys) |
| `npm run assets` | Builds GLB (meshopt), USDZ (64-byte aligned), WebP renders; runs Khronos `gltf-validator` & 1:1 scale gate |
| `npm run build` | Full local rebuild (`assets` + `build:client` + `build:server`) |
| `npm start` | Runs production Fastify server (`dist/server/index.mjs`) |
| `npm run typecheck` | Runs TypeScript typechecking (`tsc --noEmit`) |
| `npm test` | Runs Vitest unit, scale-gate, security, upload-sniffer, and privacy tests |
| `npm run budgets` | Verifies Brotli/raw byte budgets across HTML, CSS, JS, GLB, USDZ, and images |
| `npm run tokens 10` | Generates 128-bit cryptographic table QR tokens |


## MindAR Image Target Setup

To enable marker-based table tracking with MindAR:
1. Open the official MindAR Image Target Compiler: https://hiukim.github.io/mind-ar-js-doc/tools/compile
2. Upload a high-contrast restaurant coaster, table tent, or logo image.
3. Download the compiled `targets.mind` file and save it as:
   `dist/public/a/targets/menu-target.mind`

If `menu-target.mind` is not present (or if the diner taps **No Target / Free Camera**), the app automatically falls back to a live `getUserMedia` camera feed with touch-interactive 3D dish placement.
