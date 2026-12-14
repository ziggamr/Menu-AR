/**
 * Tier 1 Android: In-browser Three.js WebXR Hit-Test AR (`immersive-ar`).
 * Uses GLTFLoader + MeshoptDecoder so Meshopt-compressed .glb dishes place
 * directly onto the real tabletop without leaving Chrome or bouncing to Scene Viewer.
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

export async function startWebXRHitTestAR(opts: {
  glbPath: string;
  onStateChange?: (msg: string) => void;
  onError?: (err: Error) => void;
  onEnd?: () => void;
}): Promise<{ stop: () => Promise<void> }> {
  if (!navigator.xr) {
    throw new Error('WebXR not available');
  }

  // Build DOM overlay for WebXR
  const overlayEl = document.createElement('div');
  overlayEl.id = 'webxr-dom-overlay';
  overlayEl.style.cssText =
    'position:fixed;inset:0;z-index:2147483640;pointer-events:none;display:flex;flex-direction:column;justify-content:space-between;padding:max(14px,env(safe-area-inset-top)) 14px max(20px,env(safe-area-inset-bottom));';

  const topBar = document.createElement('div');
  topBar.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;';

  const statusPill = document.createElement('span');
  statusPill.textContent = 'Move phone slowly to detect table, then tap to place dish';
  statusPill.style.cssText =
    'background:rgba(15,12,9,0.82);color:#fff;padding:8px 14px;border-radius:999px;font-size:13px;';
  topBar.appendChild(statusPill);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = 'Close AR';
  closeBtn.style.cssText =
    'pointer-events:auto;background:rgba(15,12,9,0.9);color:#fff;border:1px solid rgba(255,255,255,0.3);padding:8px 14px;border-radius:999px;font-weight:700;cursor:pointer;';
  topBar.appendChild(closeBtn);
  overlayEl.appendChild(topBar);

  const bottomBar = document.createElement('div');
  bottomBar.style.cssText = 'display:flex;justify-content:center;gap:10px;';
  const lockBtn = document.createElement('button');
  lockBtn.type = 'button';
  lockBtn.textContent = 'Lock Position';
  lockBtn.hidden = true;
  lockBtn.style.cssText =
    'pointer-events:auto;background:rgba(15,12,9,0.88);color:#f3c68f;border:1px solid rgba(243,198,143,0.55);padding:10px 18px;border-radius:999px;font-weight:700;cursor:pointer;';
  bottomBar.appendChild(lockBtn);
  overlayEl.appendChild(bottomBar);

  document.body.appendChild(overlayEl);

  const setStatus = (msg: string) => {
    statusPill.textContent = msg;
    opts.onStateChange?.(msg);
  };

  let session: XRSession | null = null;
  let hitTestSource: XRHitTestSource | null = null;
  let renderer: THREE.WebGLRenderer | null = null;
  let stopped = false;

  const stop = async () => {
    if (stopped) return;
    stopped = true;
    try {
      hitTestSource?.cancel();
    } catch {}
    hitTestSource = null;
    if (renderer) {
      renderer.setAnimationLoop(null);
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

  try {
    logAR('Requesting immersive-ar session...');
    session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test'],
      optionalFeatures: ['dom-overlay'],
      domOverlay: { root: overlayEl },
    } as XRSessionInit);
    logAR('XRSession granted');

    session.addEventListener('end', () => {
      void stop();
    });

    const lowMem = ((navigator as any).deviceMemory ?? 4) <= 2;
    renderer = new THREE.WebGLRenderer({ antialias: !lowMem, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lowMem ? 1.25 : 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType('local');
    await renderer.xr.setSession(session);

    const scene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight(0xfff8ee, 0x3b2f26, 1.35);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(1.5, 2.8, 2.0);
    scene.add(key);

    // Glowing tabletop placement reticle
    const reticleGeo = new THREE.RingGeometry(0.08, 0.11, 32).rotateX(-Math.PI / 2);
    const reticleMat = new THREE.MeshBasicMaterial({ color: 0xf3c68f, side: THREE.DoubleSide });
    const reticle = new THREE.Mesh(reticleGeo, reticleMat);
    reticle.matrixAutoUpdate = false;
    reticle.visible = false;
    scene.add(reticle);

    // Load dish .glb with MeshoptDecoder
    const loader = new GLTFLoader();
    try {
      const decoder = await loadMeshoptDecoder();
      if (decoder && typeof loader.setMeshoptDecoder === 'function') {
        loader.setMeshoptDecoder(decoder as Parameters<GLTFLoader['setMeshoptDecoder']>[0]);
      }
    } catch {}
    const absGlb = new URL(opts.glbPath, window.location.href).href;
    const gltf = await loader.loadAsync(absGlb);
    const dishModel = gltf.scene;
    const box = new THREE.Box3().setFromObject(dishModel);
    const center = box.getCenter(new THREE.Vector3());
    dishModel.position.x -= center.x;
    dishModel.position.z -= center.z;
    dishModel.position.y -= box.min.y;

    const dishAnchor = new THREE.Group();
    dishAnchor.add(dishModel);
    dishAnchor.visible = false;
    scene.add(dishAnchor);

    const refSpace = await session.requestReferenceSpace('local');
    const viewerSpace = await session.requestReferenceSpace('viewer');
    hitTestSource = (await session.requestHitTestSource?.({ space: viewerSpace })) ?? null;
    logAR('Hit-test source ready');

    let surfaceLogged = false;
    let placed = false;
    let locked = false;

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
      if (locked || !reticle.visible) return;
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
      if (frame && hitTestSource && !locked) {
        const results = frame.getHitTestResults(hitTestSource);
        if (results.length > 0) {
          const pose = results[0].getPose(refSpace);
          if (pose) {
            if (!surfaceLogged) {
              surfaceLogged = true;
              logAR('Hit-test surface detected');
              if (!placed) setStatus('Table detected · Tap screen to place dish');
            }
            reticle.visible = true;
            reticle.matrix.fromArray(pose.transform.matrix);
          }
        } else {
          reticle.visible = false;
        }
      }
      renderer!.render(scene, renderer!.xr.getCamera());
    });

    return { stop };
  } catch (err: any) {
    const error = err instanceof Error ? err : new Error(String(err));
    logAR(`WebXR error: ${error.name}: ${error.message}`);
    opts.onError?.(error);
    await stop();
    throw error;
  }
}
