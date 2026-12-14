/**
 * Tier 1 Android: Crisp, High-FPS In-browser Three.js WebXR Hit-Test AR (`immersive-ar`).
 * - Full PBR quality: RoomEnvironment studio IBL + ACESFilmicToneMapping + Anisotropy + native 1.0x XR layer
 * - Smooth 60 FPS: zero MSAA on XR layer, background DOM hidden, async GLB load after camera starts
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadMeshoptDecoder } from './arRuntime.js';
import { logAR } from './debugLog.js';

function disposeObject3D(root: THREE.Object3D | null): void {
  if (!root) return;
  root.traverse((obj: any) => {
    if (obj.geometry && typeof obj.geometry.dispose === 'function') obj.geometry.dispose();
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    for (const m of mats) {
      if (!m) continue;
      for (const key of Object.keys(m)) {
        const val = m[key];
        if (val && val.isTexture && typeof val.dispose === 'function') val.dispose();
      }
      if (typeof m.dispose === 'function') m.dispose();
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

  const overlayEl = document.createElement('div');
  overlayEl.id = 'webxr-dom-overlay';
  overlayEl.style.cssText =
    'position:fixed;inset:0;z-index:2147483640;pointer-events:none;display:flex;flex-direction:column;justify-content:space-between;padding:max(14px,env(safe-area-inset-top)) 14px max(20px,env(safe-area-inset-bottom));';

  const topBar = document.createElement('div');
  topBar.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;';

  const statusWrap = document.createElement('div');
  statusWrap.style.cssText =
    'display:inline-flex;align-items:center;gap:8px;background:rgba(20,19,24,0.92);color:#f5f4ef;border:1px solid rgba(245,244,239,0.2);padding:7px 13px;border-radius:999px;font-size:12.5px;font-weight:650;';
  const markImg = document.createElement('img');
  markImg.src = new URL('./a/brand/mark-light.png', window.location.href).href;
  markImg.alt = '';
  markImg.width = 16;
  markImg.height = 18;
  markImg.style.objectFit = 'contain';
  statusWrap.appendChild(markImg);

  const statusPill = document.createElement('span');
  statusPill.textContent = 'Move phone slowly over table…';
  statusWrap.appendChild(statusPill);
  topBar.appendChild(statusWrap);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = 'Close AR';
  closeBtn.style.cssText =
    'pointer-events:auto;background:rgba(20,19,24,0.94);color:#f5f4ef;border:1px solid rgba(245,244,239,0.28);padding:8px 15px;border-radius:999px;font-weight:750;font-size:12.5px;cursor:pointer;';
  topBar.appendChild(closeBtn);
  overlayEl.appendChild(topBar);

  const bottomBar = document.createElement('div');
  bottomBar.style.cssText = 'display:flex;justify-content:center;gap:10px;';
  const lockBtn = document.createElement('button');
  lockBtn.type = 'button';
  lockBtn.textContent = 'Lock Position';
  lockBtn.hidden = true;
  lockBtn.style.cssText =
    'pointer-events:auto;background:#f5f4ef;color:#141318;border:1px solid #f5f4ef;padding:11px 20px;border-radius:999px;font-weight:800;font-size:12.5px;letter-spacing:0.4px;text-transform:uppercase;cursor:pointer;';
  bottomBar.appendChild(lockBtn);
  overlayEl.appendChild(bottomBar);

  document.body.appendChild(overlayEl);

  const setStatus = (msg: string) => {
    if (statusPill.textContent !== msg) {
      statusPill.textContent = msg;
      if (opts.onStateChange) opts.onStateChange(msg);
    }
  };

  let session: XRSession | null = null;
  let hitTestSource: XRHitTestSource | null = null;
  let renderer: THREE.WebGLRenderer | null = null;
  let sceneRoot: THREE.Scene | null = null;
  let envTex: THREE.Texture | null = null;
  let stopped = false;

  const stop = async () => {
    if (stopped) return;
    stopped = true;
    setBackgroundDomHidden(false);
    try {
      if (hitTestSource) hitTestSource.cancel();
    } catch {}
    hitTestSource = null;
    if (renderer) {
      renderer.setAnimationLoop(null);
    }
    if (sceneRoot) {
      sceneRoot.environment = null;
      disposeObject3D(sceneRoot);
      sceneRoot = null;
    }
    if (envTex) {
      envTex.dispose();
      envTex = null;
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
    if (opts.onEnd) opts.onEnd();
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

    renderer = new THREE.WebGLRenderer({
      antialias: false,
      alpha: true,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType('local');
    await renderer.xr.setSession(session);

    const scene = new THREE.Scene();
    sceneRoot = scene;
    const camera = new THREE.PerspectiveCamera();

    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new RoomEnvironment();
      const rt = pmrem.fromScene(envScene, 0.04);
      envTex = rt.texture;
      scene.environment = envTex;
      envScene.dispose();
      pmrem.dispose();
    } catch {}

    scene.add(new THREE.HemisphereLight(0xf7f7f5, 0x2a2933, 1.2));
    const key = new THREE.DirectionalLight(0xfffdf9, 1.45);
    key.position.set(1.2, 2.4, 1.5);
    scene.add(key);

    const reticleGeo = new THREE.RingGeometry(0.075, 0.1, 28).rotateX(-Math.PI / 2);
    const reticleMat = new THREE.MeshBasicMaterial({ color: 0xf5f4ef, side: THREE.DoubleSide });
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

    void (async () => {
      try {
        const loader = new GLTFLoader();
        try {
          const decoder = await loadMeshoptDecoder();
          if (decoder && typeof loader.setMeshoptDecoder === 'function') {
            loader.setMeshoptDecoder(decoder);
          }
        } catch {}
        const absGlb = new URL(opts.glbPath, window.location.href).href;
        const gltf = await loader.loadAsync(absGlb);
        if (stopped || !renderer) {
          disposeObject3D(gltf.scene);
          return;
        }
        const dishModel = gltf.scene;
        const maxAniso = Math.min(renderer.capabilities.getMaxAnisotropy?.() || 1, 4);
        dishModel.traverse((obj: any) => {
          if (!obj.isMesh) return;
          const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
          for (const m of mats) {
            if (!m) continue;
            for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap']) {
              if (m[k] && m[k].isTexture) {
                m[k].anisotropy = maxAniso;
                m[k].needsUpdate = true;
              }
            }
          }
        });
        const box = new THREE.Box3().setFromObject(dishModel);
        const center = box.getCenter(new THREE.Vector3());
        dishModel.position.x -= center.x;
        dishModel.position.z -= center.z;
        dishModel.position.y -= box.min.y;

        const size = box.getSize(new THREE.Vector3());
        const shadowRadius = Math.max(size.x, size.z, 0.12) * 0.54;
        const shadow = new THREE.Mesh(
          new THREE.CircleGeometry(shadowRadius, 24).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.24, depthWrite: false }),
        );
        shadow.position.y = 0.0005;
        dishAnchor.add(shadow);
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
