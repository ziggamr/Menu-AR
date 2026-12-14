/**
 * Tier 1 Android: High-FPS In-browser Three.js WebXR Hit-Test AR (`immersive-ar`).
 * Mobile-GPU optimized:
 * - Zero MSAA / zero full-screen tone-mapping shader over transparent pixels
 * - 0.8x WebGL layer framebuffer scale (OS camera feed stays native resolution)
 * - Background DOM hidden during DOM-overlay compositing
 * - Async model loading after session start so camera opens at 60 FPS immediately
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { logAR } from './debugLog.js';

declare global {
  interface Window {
    MeshoptDecoder?: unknown;
  }
}

let meshoptPromise: Promise<unknown> | null = null;
function loadMeshoptDecoder(): Promise<unknown> {
  if (window.MeshoptDecoder) return Promise.resolve(window.MeshoptDecoder);
  meshoptPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('./vendor/meshopt_decoder.js', window.location.href).href;
    s.onload = () => resolve(window.MeshoptDecoder);
    s.onerror = () => reject(new Error('Failed to load meshopt_decoder.js'));
    document.head.appendChild(s);
  });
  return meshoptPromise;
}

function disposeObject3D(root: THREE.Object3D | null): void {
  if (!root) return;
  root.traverse((obj: any) => {
    if (obj.geometry) obj.geometry.dispose?.();
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    for (const m of mats) {
      if (!m) continue;
      for (const key of Object.keys(m)) {
        const val = m[key];
        if (val && typeof val.dispose === 'function' && val.isTexture) val.dispose();
      }
      m.dispose?.();
    }
  });
}

function setBackgroundDomHidden(hide: boolean): void {
  const ids = ['dish-sheet-backdrop', 'menu-list'];
  for (const id of ids) {
    const node = document.getElementById(id);
    if (node) node.style.visibility = hide ? 'hidden' : '';
  }
  const main = document.querySelector('main') as HTMLElement | null;
  const hdr = document.querySelector('header') as HTMLElement | null;
  if (main) main.style.visibility = hide ? 'hidden' : '';
  if (hdr) hdr.style.visibility = hide ? 'hidden' : '';
}

export type WebXROutcome = 'started' | 'denied' | 'unsupported';

export async function startWebXRHitTestAR(opts: {
  glbPath: string;
  onStateChange?: (msg: string) => void;
  onEnd?: () => void;
}): Promise<{ outcome: WebXROutcome; stop?: () => Promise<void> }> {
  if (!navigator.xr) {
    return { outcome: 'unsupported' };
  }

  // Lightweight DOM overlay (zero backdrop-filter blur)
  const overlayEl = document.createElement('div');
  overlayEl.id = 'webxr-dom-overlay';
  overlayEl.style.cssText =
    'position:fixed;inset:0;z-index:2147483640;pointer-events:none;display:flex;flex-direction:column;justify-content:space-between;padding:max(14px,env(safe-area-inset-top)) 14px max(20px,env(safe-area-inset-bottom));';

  const topBar = document.createElement('div');
  topBar.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;';

  const statusPill = document.createElement('span');
  statusPill.textContent = 'Move phone slowly over table…';
  statusPill.style.cssText =
    'background:rgba(15,12,9,0.9);color:#fff;padding:8px 14px;border-radius:999px;font-size:13px;';
  topBar.appendChild(statusPill);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = 'Close AR';
  closeBtn.style.cssText =
    'pointer-events:auto;background:rgba(15,12,9,0.92);color:#fff;border:1px solid rgba(255,255,255,0.3);padding:8px 14px;border-radius:999px;font-weight:700;cursor:pointer;';
  topBar.appendChild(closeBtn);
  overlayEl.appendChild(topBar);

  const bottomBar = document.createElement('div');
  bottomBar.style.cssText = 'display:flex;justify-content:center;gap:10px;';
  const lockBtn = document.createElement('button');
  lockBtn.type = 'button';
  lockBtn.textContent = 'Lock Position';
  lockBtn.hidden = true;
  lockBtn.style.cssText =
    'pointer-events:auto;background:rgba(15,12,9,0.92);color:#f3c68f;border:1px solid rgba(243,198,143,0.55);padding:10px 18px;border-radius:999px;font-weight:700;cursor:pointer;';
  bottomBar.appendChild(lockBtn);
  overlayEl.appendChild(bottomBar);

  document.body.appendChild(overlayEl);

  const setStatus = (msg: string) => {
    if (statusPill.textContent !== msg) {
      statusPill.textContent = msg;
      opts.onStateChange?.(msg);
    }
  };

  let session: XRSession | null = null;
  let hitTestSource: XRHitTestSource | null = null;
  let renderer: THREE.WebGLRenderer | null = null;
  let sceneRoot: THREE.Scene | null = null;
  let stopped = false;

  const stop = async () => {
    if (stopped) return;
    stopped = true;
    setBackgroundDomHidden(false);
    try {
      hitTestSource?.cancel();
    } catch {}
    hitTestSource = null;
    if (renderer) {
      renderer.setAnimationLoop(null);
    }
    if (sceneRoot) {
      disposeObject3D(sceneRoot);
      sceneRoot = null;
    }
    if (renderer) {
      try {
        renderer.forceContextLoss();
      } catch {}
      renderer.dispose();
      renderer.domElement.remove();
      renderer = null;
    }
    if (session) {
      try {
        await session.end();
      } catch {}
      session = null;
    }
    overlayEl.remove();
    opts.onEnd?.();
  };

  const stopProp = (e: Event) => e.stopPropagation();
  closeBtn.addEventListener('beforexrselect', stopProp);
  lockBtn.addEventListener('beforexrselect', stopProp);
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    void stop();
  });

  // Request XRSession IMMEDIATELY while still inside user gesture (no prior getUserMedia contention!)
  try {
    logAR('Requesting immersive-ar session...');
    session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test'],
      optionalFeatures: ['dom-overlay'],
      domOverlay: { root: overlayEl },
    } as XRSessionInit);
    logAR('XRSession granted');
  } catch (err: any) {
    overlayEl.remove();
    logAR(`XR requestSession rejected: ${err?.name}: ${err?.message}`);
    if (err?.name === 'NotAllowedError') {
      return { outcome: 'denied' };
    }
    return { outcome: 'unsupported' };
  }

  try {
    setBackgroundDomHidden(true);
    session.addEventListener('end', () => {
      void stop();
    });

    // Ultra-lightweight WebXR renderer: zero MSAA, 0.8x XR framebuffer scale, no full-screen filmic shader
    renderer = new THREE.WebGLRenderer({
      antialias: false,
      alpha: true,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType('local');
    if (typeof (renderer.xr as any).setFramebufferScaleFactor === 'function') {
      (renderer.xr as any).setFramebufferScaleFactor(0.8);
    }
    await renderer.xr.setSession(session);

    const scene = new THREE.Scene();
    sceneRoot = scene;
    const camera = new THREE.PerspectiveCamera();

    scene.add(new THREE.HemisphereLight(0xfff8ee, 0x3b2f26, 1.45));
    const key = new THREE.DirectionalLight(0xffffff, 1.4);
    key.position.set(1.2, 2.4, 1.5);
    scene.add(key);

    // Lightweight 24-segment placement ring
    const reticleGeo = new THREE.RingGeometry(0.075, 0.1, 24).rotateX(-Math.PI / 2);
    const reticleMat = new THREE.MeshBasicMaterial({ color: 0xf3c68f, side: THREE.DoubleSide });
    const reticle = new THREE.Mesh(reticleGeo, reticleMat);
    reticle.matrixAutoUpdate = false;
    reticle.visible = false;
    scene.add(reticle);

    const dishAnchor = new THREE.Group();
    dishAnchor.visible = false;
    scene.add(dishAnchor);

    const refSpace = await session.requestReferenceSpace('local');
    const viewerSpace = await session.requestReferenceSpace('viewer');
    try {
      hitTestSource =
        (await session.requestHitTestSource?.({
          space: viewerSpace,
          entityTypes: ['plane'],
        } as XRHitTestOptionsInit)) ?? null;
    } catch {
      hitTestSource = (await session.requestHitTestSource?.({ space: viewerSpace })) ?? null;
    }
    logAR('Hit-test source ready');

    let modelReady = false;
    let surfaceDetected = false;
    let placed = false;
    let locked = false;

    // Load dish asynchronously AFTER session loop starts so camera runs at 60 FPS immediately
    void (async () => {
      try {
        const loader = new GLTFLoader();
        try {
          const decoder = await loadMeshoptDecoder();
          if (decoder && typeof loader.setMeshoptDecoder === 'function') {
            loader.setMeshoptDecoder(decoder as Parameters<GLTFLoader['setMeshoptDecoder']>[0]);
          }
        } catch {}
        const absGlb = new URL(opts.glbPath, window.location.href).href;
        const gltf = await loader.loadAsync(absGlb);
        if (stopped) {
          disposeObject3D(gltf.scene);
          return;
        }
        const dishModel = gltf.scene;
        const box = new THREE.Box3().setFromObject(dishModel);
        const center = box.getCenter(new THREE.Vector3());
        dishModel.position.x -= center.x;
        dishModel.position.z -= center.z;
        dishModel.position.y -= box.min.y;
        dishAnchor.add(dishModel);
        modelReady = true;
        if (surfaceDetected && !placed) {
          setStatus('Table detected · Tap screen to place dish');
        }
      } catch (e) {
        logAR(`Model load failed in WebXR: ${String(e)}`);
        setStatus('Failed to load 3D model');
      }
    })();

    lockBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      locked = !locked;
      lockBtn.textContent = locked ? 'Move Dish' : 'Lock Position';
      if (locked) {
        reticle.visible = false;
        setStatus('Dish locked · Tap "Move Dish" to reposition');
      } else {
        setStatus('Aim at table & tap anywhere to move dish');
      }
    });

    const controller = renderer.xr.getController(0);
    controller.addEventListener('select', () => {
      if (locked || !reticle.visible || !modelReady) return;
      dishAnchor.position.setFromMatrixPosition(reticle.matrix);
      dishAnchor.quaternion.setFromRotationMatrix(reticle.matrix);
      dishAnchor.visible = true;
      placed = true;
      lockBtn.hidden = false;
      logAR('Dish placed on tabletop');
      setStatus('Dish placed · Tap another spot to move or Lock');
    });
    scene.add(controller);

    renderer.setAnimationLoop((_time, frame) => {
      if (!renderer) return;
      if (frame && hitTestSource && !locked) {
        const results = frame.getHitTestResults(hitTestSource);
        if (results.length > 0) {
          const pose = results[0].getPose(refSpace);
          if (pose) {
            if (!surfaceDetected) {
              surfaceDetected = true;
              logAR('Hit-test surface detected');
              setStatus(modelReady ? 'Table detected · Tap screen to place dish' : 'Loading 3D dish…');
            }
            reticle.visible = true;
            reticle.matrix.fromArray(pose.transform.matrix);
          }
        } else {
          reticle.visible = false;
        }
      }
      renderer.render(scene, camera);
    });

    return { outcome: 'started', stop };
  } catch (err: any) {
    logAR(`WebXR setup error: ${err?.name}: ${err?.message}`);
    await stop();
    return { outcome: 'unsupported' };
  }
}
