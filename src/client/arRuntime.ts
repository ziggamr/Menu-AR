/**
 * Photorealistic 3D Dish Preview & Universal Camera AR Runtime.
 * - Full PBR quality: RoomEnvironment studio IBL + ACESFilmicToneMapping + Anisotropy + full-detail GLBs
 * - Universal browser/device support: WebGL1 + WebGL2 (Three r160), WASM + pure-JS Meshopt fallback,
 *   Huawei / EMUI / Xiaomi / Vivo / Oppo / X5 inline camera video attributes, 4-stage getUserMedia fallback,
 *   TouchEvent + MouseEvent universal controls (no PointerEvent or ResizeObserver dependency).
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { logAR } from './debugLog.js';
import { startOpenCVSurfaceAR } from './opencvTracker.js';

declare global {
  interface Window {
    MeshoptDecoder?: {
      ready?: Promise<void>;
      supported?: boolean;
      [key: string]: unknown;
    };
  }
}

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
  const sheet = document.getElementById('dish-sheet-backdrop');
  const main = document.querySelector('main') as HTMLElement | null;
  const hdr = document.querySelector('header') as HTMLElement | null;
  if (sheet) sheet.style.visibility = hide ? 'hidden' : '';
  if (main) main.style.visibility = hide ? 'hidden' : '';
  if (hdr) hdr.style.visibility = hide ? 'hidden' : '';
}

let meshoptPromise: Promise<any> | null = null;
export async function loadMeshoptDecoder(): Promise<any> {
  if (window.MeshoptDecoder) {
    if (window.MeshoptDecoder.ready) await window.MeshoptDecoder.ready.catch(() => {});
    return window.MeshoptDecoder;
  }
  if (!meshoptPromise) {
    meshoptPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = new URL('./vendor/meshopt_decoder.js', window.location.href).href;
      s.onload = () => {
        const dec = window.MeshoptDecoder;
        if (dec && dec.ready) {
          dec.ready.then(() => resolve(dec)).catch(() => resolve(dec));
        } else {
          resolve(dec);
        }
      };
      s.onerror = () => reject(new Error('Failed to load meshopt_decoder.js'));
      document.head.appendChild(s);
    });
  }
  return meshoptPromise;
}

export function resolveAssetHref(relPath: string): string {
  return new URL(relPath, window.location.href).href;
}

function applyStudioEnvironment(renderer: THREE.WebGLRenderer, scene: THREE.Scene): THREE.Texture | null {
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new RoomEnvironment();
    const envRT = pmrem.fromScene(envScene, 0.04);
    scene.environment = envRT.texture;
    envScene.dispose();
    pmrem.dispose();
    return envRT.texture;
  } catch {
    return null;
  }
}

function enhanceMaterials(root: THREE.Object3D, renderer: THREE.WebGLRenderer): void {
  const maxAniso = Math.min(renderer.capabilities.getMaxAnisotropy?.() || 1, 4);
  root.traverse((obj: any) => {
    if (!obj.isMesh) return;
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    for (const m of mats) {
      if (!m) continue;
      for (const texKey of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
        const tex = m[texKey];
        if (tex && tex.isTexture) {
          tex.anisotropy = maxAniso;
          tex.needsUpdate = true;
        }
      }
      if (typeof m.envMapIntensity === 'number') {
        m.envMapIntensity = 0.95;
      }
    }
  });
}

async function loadGlbModel(relPath: string, renderer?: THREE.WebGLRenderer): Promise<THREE.Group> {
  const loader = new GLTFLoader();
  try {
    const decoder = await loadMeshoptDecoder();
    if (decoder && typeof loader.setMeshoptDecoder === 'function') {
      loader.setMeshoptDecoder(decoder);
    }
  } catch (e) {
    logAR(`MeshoptDecoder warning: ${String(e)}`);
  }
  const url = resolveAssetHref(relPath);
  const gltf = await loader.loadAsync(url);
  const root = gltf.scene;
  if (renderer) enhanceMaterials(root, renderer);

  const box = new THREE.Box3().setFromObject(root);
  const center = box.getCenter(new THREE.Vector3());
  root.position.x -= center.x;
  root.position.z -= center.z;
  root.position.y -= box.min.y;
  return root;
}

function addStudioLights(scene: THREE.Scene): void {
  const hemi = new THREE.HemisphereLight(0xf7f7f5, 0x2a2933, 1.15);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xfffdf9, 1.45);
  key.position.set(1.5, 2.8, 2.0);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xf0f0f5, 0.65);
  rim.position.set(-2.0, 1.5, -1.5);
  scene.add(rim);
}

function createSafeWebGLRenderer(opts: { antialias: boolean; maxPixelRatio: number }): THREE.WebGLRenderer {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: opts.antialias,
      alpha: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
  } catch {
    // Fallback for strict older mobile WebGL1 drivers (e.g. older Huawei Kirin / Mali / Adreno)
    renderer = new THREE.WebGLRenderer({
      antialias: false,
      alpha: true,
    });
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.maxPixelRatio));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  return renderer;
}

export interface PreviewHandle {
  dispose: () => void;
  setCompare: (compareRelPath: string | null) => Promise<void>;
}

export async function mountPreview(opts: {
  stage: HTMLElement;
  glbPath: string;
  onProgress?: (pct: number) => void;
  onReady?: () => void;
  onError?: (err: unknown) => void;
}): Promise<PreviewHandle> {
  const { stage } = opts;
  stage.textContent = '';

  const width = stage.clientWidth || 320;
  const height = stage.clientHeight || 280;

  const renderer = createSafeWebGLRenderer({ antialias: true, maxPixelRatio: 2 });
  renderer.setSize(width, height);
  stage.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const envTex = applyStudioEnvironment(renderer, scene);
  addStudioLights(scene);

  const camera = new THREE.PerspectiveCamera(40, width / height, 0.02, 20);
  camera.position.set(0.28, 0.24, 0.34);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.autoRotate = false;
  controls.minDistance = 0.12;
  controls.maxDistance = 1.25;
  controls.target.set(0, 0.04, 0);
  controls.update();

  let currentModel: THREE.Group | null = null;
  let disposed = false;
  let rafId = 0;
  let needsRender = true;
  let activeFramesLeft = 40;

  const wakeRender = () => {
    needsRender = true;
    activeFramesLeft = 45;
  };
  controls.addEventListener('change', () => {
    needsRender = true;
  });
  renderer.domElement.addEventListener('touchstart', wakeRender, { passive: true });
  renderer.domElement.addEventListener('touchmove', wakeRender, { passive: true });
  renderer.domElement.addEventListener('mousedown', wakeRender);
  renderer.domElement.addEventListener('mousemove', wakeRender);
  renderer.domElement.addEventListener('wheel', wakeRender, { passive: true });

  const handleResize = () => {
    if (disposed) return;
    const w = stage.clientWidth || 320;
    const h = stage.clientHeight || 280;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    wakeRender();
  };

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(stage);
  } else {
    window.addEventListener('resize', handleResize);
  }

  const animate = () => {
    if (disposed) return;
    rafId = requestAnimationFrame(animate);
    if (activeFramesLeft > 0 || needsRender) {
      const changed = controls.update();
      renderer.render(scene, camera);
      needsRender = changed;
      if (activeFramesLeft > 0) activeFramesLeft--;
    }
  };
  animate();

  const loadIntoScene = async (relPath: string) => {
    if (opts.onProgress) opts.onProgress(25);
    const model = await loadGlbModel(relPath, renderer);
    if (disposed) {
      disposeObject3D(model);
      return;
    }
    if (currentModel) {
      scene.remove(currentModel);
      disposeObject3D(currentModel);
    }
    currentModel = model;
    scene.add(model);

    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 0.12);
    controls.target.set(0, size.y * 0.45, 0);
    camera.position.set(maxDim * 1.35, maxDim * 1.05, maxDim * 1.55);
    controls.update();
    wakeRender();
    if (opts.onProgress) opts.onProgress(100);
    if (opts.onReady) opts.onReady();
  };

  try {
    await loadIntoScene(opts.glbPath);
  } catch (err) {
    logAR(`3D preview load error: ${String(err)}`);
    if (opts.onError) opts.onError(err);
  }

  return {
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      if (resizeObserver) resizeObserver.disconnect();
      else window.removeEventListener('resize', handleResize);
      controls.dispose();
      disposeObject3D(currentModel);
      currentModel = null;
      if (envTex) envTex.dispose();
      scene.environment = null;
      try { renderer.forceContextLoss(); } catch {}
      renderer.dispose();
      renderer.domElement.remove();
    },
    setCompare: async (compareRelPath: string | null) => {
      await loadIntoScene(compareRelPath || opts.glbPath);
    },
  };
}

export interface ARSessionHandle {
  stop: () => void;
}

export async function startARSession(opts: {
  container: HTMLElement;
  glbPath: string;
  forceFreeCamera?: boolean;
  onStateChange?: (state: 'scanning' | 'tracking' | 'free-camera', message: string) => void;
  onPermissionDenied?: () => void;
  onError?: (msg: string) => void;
}): Promise<ARSessionHandle> {
  const { container, glbPath } = opts;
  container.textContent = '';

  const targetUrl = resolveAssetHref('./a/targets/menu-target.mind');
  const allowMarker = new URLSearchParams(window.location.search).get('marker') === '1';
  let useMindAR = !opts.forceFreeCamera && allowMarker;

  if (useMindAR) {
    try {
      const head = await fetch(targetUrl, { method: 'HEAD' });
      const ct = head.headers.get('content-type') || '';
      if (!head.ok || ct.indexOf('text/html') !== -1) useMindAR = false;
    } catch {
      useMindAR = false;
    }
  }

  if (useMindAR) {
    let mindarThree: any = null;
    try {
      setBackgroundDomHidden(true);
      if (opts.onStateChange) opts.onStateChange('scanning', 'Point camera at the table target');
      // @ts-expect-error mind-ar/dist/mindar-image-three.prod.js has no bundled TS declarations
      const { MindARThree } = await import('mind-ar/dist/mindar-image-three.prod.js');
      mindarThree = new MindARThree({
        container,
        imageTargetSrc: targetUrl,
      });
      const { renderer, scene, camera } = mindarThree;
      const envTex = applyStudioEnvironment(renderer, scene);
      addStudioLights(scene);

      const anchor = mindarThree.addAnchor(0);
      const model = await loadGlbModel(glbPath, renderer);
      anchor.group.add(model);

      anchor.onTargetFound = () => {
        if (opts.onStateChange) opts.onStateChange('tracking', 'Target locked · Pinch to scale, drag to rotate');
      };
      anchor.onTargetLost = () => {
        if (opts.onStateChange) opts.onStateChange('scanning', 'Point camera at the table target');
      };

      const cleanupTouch = attachUniversalTransform(container, model);

      await Promise.race([
        mindarThree.start(),
        new Promise((_, reject) => window.setTimeout(() => reject(new Error('MindAR startup timed out')), 8000)),
      ]);
      renderer.setAnimationLoop(() => {
        renderer.render(scene, camera);
      });

      return {
        stop: () => {
          setBackgroundDomHidden(false);
          cleanupTouch();
          renderer.setAnimationLoop(null);
          mindarThree.stop();
          disposeObject3D(model);
          if (envTex) envTex.dispose();
          container.textContent = '';
        },
      };
    } catch (err: any) {
      setBackgroundDomHidden(false);
      logAR(`Tier 2 MindAR error: ${err?.name || 'Error'}: ${err?.message || String(err)}`);
      try { if (mindarThree) mindarThree.stop(); } catch {}
      container.querySelectorAll('video').forEach((v) => {
        const ms = v.srcObject as MediaStream | null;
        if (ms) ms.getTracks().forEach((t) => t.stop());
      });
      container.textContent = '';
    }
  }

  // Tier 3: OpenCV.js markerless optical flow surface tracking (opt-in via ?opencv=1)
  const useOpenCV = new URLSearchParams(window.location.search).get('opencv') === '1';
  if (!opts.forceFreeCamera && useOpenCV && typeof navigator.mediaDevices?.getUserMedia === 'function') {
    try {
      setBackgroundDomHidden(true);
      if (opts.onStateChange) opts.onStateChange('scanning', 'Loading surface tracker…');
      const handle = await startOpenCVSurfaceAR({
        container,
        loadModel: () => loadGlbModel(glbPath),
        addLights: addStudioLights,
        attachTouch: attachUniversalTransform,
        onStateChange: opts.onStateChange,
        onError: opts.onError,
      });
      return {
        stop: () => {
          setBackgroundDomHidden(false);
          handle.stop();
        },
      };
    } catch (err: any) {
      setBackgroundDomHidden(false);
      logAR(`Tier 3 OpenCV error: ${err?.name || 'Error'}: ${err?.message || String(err)}`);
    }
  }

  // Universal Live Camera AR (works on Huawei, Honor, Samsung, Xiaomi, Oppo, Vivo, iOS WebViews, & older phones)
  return startFreeCameraAR({
    container,
    glbPath,
    onStateChange: opts.onStateChange,
    onPermissionDenied: opts.onPermissionDenied,
    onError: opts.onError,
  });
}

function legacyGetUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream> {
  const nav = navigator as any;
  if (nav.mediaDevices && typeof nav.mediaDevices.getUserMedia === 'function') {
    return nav.mediaDevices.getUserMedia(constraints);
  }
  const fn = nav.getUserMedia || nav.webkitGetUserMedia || nav.mozGetUserMedia || nav.msGetUserMedia;
  if (!fn) return Promise.reject(new Error('Camera API unavailable'));
  return new Promise((resolve, reject) => {
    fn.call(navigator, constraints, resolve, reject);
  });
}

async function openCameraStream(): Promise<{ stream: MediaStream | null; denied: boolean }> {
  const attempts: MediaStreamConstraints[] = [
    {
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    },
    {
      video: { facingMode: 'environment' },
      audio: false,
    },
    {
      video: true,
      audio: false,
    },
  ];

  for (let i = 0; i < attempts.length; i++) {
    try {
      const stream = await legacyGetUserMedia(attempts[i]);
      return { stream, denied: false };
    } catch (err: any) {
      const name = err?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
        return { stream: null, denied: true };
      }
      logAR(`Camera attempt ${i + 1} fallback (${name || 'Error'}): ${err?.message || ''}`);
    }
  }
  return { stream: null, denied: false };
}

async function startFreeCameraAR(opts: {
  container: HTMLElement;
  glbPath: string;
  onStateChange?: (state: 'scanning' | 'tracking' | 'free-camera', message: string) => void;
  onPermissionDenied?: () => void;
  onError?: (msg: string) => void;
}): Promise<ARSessionHandle> {
  const { container, glbPath } = opts;
  container.textContent = '';

  const { stream, denied } = await openCameraStream();
  if (denied) {
    if (opts.onPermissionDenied) opts.onPermissionDenied();
    return { stop: () => {} };
  }

  setBackgroundDomHidden(true);

  if (stream) {
    if (opts.onStateChange) opts.onStateChange('free-camera', 'Loading high-detail 3D dish…');
    const video = document.createElement('video');
    // Inline video attributes required by Safari, Huawei Browser (EMUI/HarmonyOS), Xiaomi, Oppo, Vivo, & Tencent X5
    video.muted = true;
    video.defaultMuted = true;
    video.autoplay = true;
    (video as any).playsInline = true;
    video.setAttribute('muted', '');
    video.setAttribute('autoplay', '');
    video.setAttribute('playsinline', 'true');
    video.setAttribute('webkit-playsinline', 'true');
    video.setAttribute('x5-playsinline', 'true');
    video.setAttribute('x5-video-player-type', 'h5-page');
    video.setAttribute('t7-video-player-type', 'inline');
    video.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:1;transform:translateZ(0);';
    video.srcObject = stream;
    container.appendChild(video);
    try {
      await video.play();
    } catch {
      // Retry play on first user touch if OEM browser blocked autoplay
      const retryPlay = () => {
        video.play().catch(() => {});
        window.removeEventListener('touchstart', retryPlay);
      };
      window.addEventListener('touchstart', retryPlay, { passive: true });
    }
  } else {
    container.style.background = 'radial-gradient(circle at 50% 44%, #2c2b36 0%, #141318 75%)';
    if (opts.onStateChange) opts.onStateChange('free-camera', 'Drag & pinch to inspect 3D dish');
  }

  const w0 = container.clientWidth || window.innerWidth;
  const h0 = container.clientHeight || window.innerHeight;
  let currentPr = Math.min(window.devicePixelRatio || 1, 1.75);

  const renderer = createSafeWebGLRenderer({ antialias: true, maxPixelRatio: currentPr });
  renderer.setSize(w0, h0);
  renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:2;touch-action:none;';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const envTex = applyStudioEnvironment(renderer, scene);
  addStudioLights(scene);

  const camera = new THREE.PerspectiveCamera(45, w0 / h0, 0.02, 20);
  camera.position.set(0, 0.25, 0.65);
  camera.lookAt(0, 0, 0);

  const dishGroup = new THREE.Group();
  scene.add(dishGroup);

  let disposed = false;
  let dirty = true;

  // Load full PBR 3D dish asynchronously so camera feed opens smoothly immediately
  void (async () => {
    try {
      const model = await loadGlbModel(glbPath, renderer);
      if (disposed) {
        disposeObject3D(model);
        return;
      }
      dishGroup.add(model);

      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const shadowRadius = Math.max(size.x, size.z, 0.16) * 0.56;
      const shadowMesh = new THREE.Mesh(
        new THREE.CircleGeometry(shadowRadius, 28).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.26, depthWrite: false }),
      );
      shadowMesh.position.y = 0.001;
      dishGroup.add(shadowMesh);
      dirty = true;
      if (stream && opts.onStateChange) {
        opts.onStateChange('free-camera', 'Drag to place on table · Pinch to scale');
      }
    } catch (e) {
      logAR(`FreeCamera model load failed: ${String(e)}`);
      if (opts.onError) opts.onError('Could not load 3D dish model.');
    }
  })();

  let isLocked = false;
  const lockBtn = document.getElementById('mindar-lock-btn');
  if (lockBtn) {
    lockBtn.hidden = false;
    lockBtn.textContent = 'Lock on Table';
  }
  const onLockToggle = (e: Event) => {
    e.stopPropagation();
    isLocked = !isLocked;
    if (lockBtn) {
      lockBtn.textContent = isLocked ? 'Locked ✓ (Tap to Move)' : 'Lock on Table';
    }
    if (opts.onStateChange) {
      opts.onStateChange(
        'free-camera',
        isLocked ? 'Dish locked · Drag to spin, pinch to resize' : 'Drag to place on table · Pinch to scale',
      );
    }
  };
  if (lockBtn) lockBtn.addEventListener('click', onLockToggle);

  let lastX = 0;
  let lastY = 0;
  let lastDist = 0;
  let dragging = false;

  const applyDragDelta = (dx: number, dy: number) => {
    if (isLocked) {
      dishGroup.rotation.y += dx * 0.012;
    } else {
      dishGroup.position.x = THREE.MathUtils.clamp(dishGroup.position.x + dx * 0.0015, -0.45, 0.45);
      dishGroup.position.y = THREE.MathUtils.clamp(dishGroup.position.y - dy * 0.0015, -0.35, 0.35);
    }
    dirty = true;
  };

  // Universal Touch + Mouse listeners (works on all old Android / Huawei / iOS browsers without PointerEvent)
  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length === 1) {
      dragging = true;
      lastX = e.touches[0].clientX;
      lastY = e.touches[0].clientY;
    } else if (e.touches.length === 2) {
      dragging = false;
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      lastDist = Math.hypot(dx, dy);
    }
  };
  const onTouchMove = (e: TouchEvent) => {
    if (e.touches.length === 1 && dragging) {
      const x = e.touches[0].clientX;
      const y = e.touches[0].clientY;
      applyDragDelta(x - lastX, y - lastY);
      lastX = x;
      lastY = y;
    } else if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      if (lastDist > 0) {
        const factor = dist / lastDist;
        const nextScale = THREE.MathUtils.clamp(dishGroup.scale.x * factor, 0.4, 2.5);
        dishGroup.scale.setScalar(nextScale);
        dirty = true;
      }
      lastDist = dist;
    }
  };
  const onTouchEnd = () => {
    dragging = false;
    lastDist = 0;
  };

  const onMouseDown = (e: MouseEvent) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
  };
  const onMouseMove = (e: MouseEvent) => {
    if (!dragging) return;
    applyDragDelta(e.clientX - lastX, e.clientY - lastY);
    lastX = e.clientX;
    lastY = e.clientY;
  };
  const onMouseUp = () => {
    dragging = false;
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.06 : 0.94;
    const nextScale = THREE.MathUtils.clamp(dishGroup.scale.x * factor, 0.4, 2.5);
    dishGroup.scale.setScalar(nextScale);
    dirty = true;
  };

  const dom = renderer.domElement;
  dom.addEventListener('touchstart', onTouchStart, { passive: true });
  dom.addEventListener('touchmove', onTouchMove, { passive: true });
  dom.addEventListener('touchend', onTouchEnd, { passive: true });
  dom.addEventListener('touchcancel', onTouchEnd, { passive: true });
  dom.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  dom.addEventListener('wheel', onWheel, { passive: false });

  const cleanupInput = () => {
    if (lockBtn) {
      lockBtn.removeEventListener('click', onLockToggle);
      lockBtn.hidden = true;
    }
    dom.removeEventListener('touchstart', onTouchStart);
    dom.removeEventListener('touchmove', onTouchMove);
    dom.removeEventListener('touchend', onTouchEnd);
    dom.removeEventListener('touchcancel', onTouchEnd);
    dom.removeEventListener('mousedown', onMouseDown);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    dom.removeEventListener('wheel', onWheel);
  };

  let rafId = 0;
  let lastFrameTs = performance.now();
  let slowFrames = 0;

  const onResize = () => {
    if (disposed) return;
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    dirty = true;
  };
  window.addEventListener('resize', onResize);

  const animate = (now: number) => {
    if (disposed) return;
    rafId = requestAnimationFrame(animate);
    const dt = now - lastFrameTs;
    lastFrameTs = now;

    if (dirty) {
      if (dt > 45 && currentPr > 1.15) {
        slowFrames++;
        if (slowFrames >= 10) {
          currentPr = 1.15;
          renderer.setPixelRatio(currentPr);
          logAR('Adaptive scaler lowered pixelRatio to 1.15 for older GPU');
        }
      }
      renderer.render(scene, camera);
      dirty = false;
    }
  };
  rafId = requestAnimationFrame(animate);

  return {
    stop: () => {
      disposed = true;
      setBackgroundDomHidden(false);
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      cleanupInput();
      disposeObject3D(dishGroup);
      if (envTex) envTex.dispose();
      scene.environment = null;
      if (stream) stream.getTracks().forEach((t) => t.stop());
      try { renderer.forceContextLoss(); } catch {}
      renderer.dispose();
      container.style.background = '';
      container.textContent = '';
    },
  };
}

function attachUniversalTransform(el: HTMLElement, target: THREE.Object3D): () => void {
  let lastX = 0;
  let lastY = 0;
  let lastDist = 0;
  let dragging = false;

  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length === 1) {
      dragging = true;
      lastX = e.touches[0].clientX;
      lastY = e.touches[0].clientY;
    } else if (e.touches.length === 2) {
      dragging = false;
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      lastDist = Math.hypot(dx, dy);
    }
  };
  const onTouchMove = (e: TouchEvent) => {
    if (e.touches.length === 1 && dragging) {
      const dx = e.touches[0].clientX - lastX;
      const dy = e.touches[0].clientY - lastY;
      lastX = e.touches[0].clientX;
      lastY = e.touches[0].clientY;
      target.rotation.y += dx * 0.01;
      target.position.y -= dy * 0.0012;
    } else if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      if (lastDist > 0) {
        const factor = dist / lastDist;
        const nextScale = THREE.MathUtils.clamp(target.scale.x * factor, 0.35, 3.0);
        target.scale.setScalar(nextScale);
      }
      lastDist = dist;
    }
  };
  const onTouchEnd = () => {
    dragging = false;
    lastDist = 0;
  };
  const onMouseDown = (e: MouseEvent) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
  };
  const onMouseMove = (e: MouseEvent) => {
    if (!dragging) return;
    target.rotation.y += (e.clientX - lastX) * 0.01;
    target.position.y -= (e.clientY - lastY) * 0.0012;
    lastX = e.clientX;
    lastY = e.clientY;
  };
  const onMouseUp = () => {
    dragging = false;
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.06 : 0.94;
    const nextScale = THREE.MathUtils.clamp(target.scale.x * factor, 0.35, 3.0);
    target.scale.setScalar(nextScale);
  };

  el.addEventListener('touchstart', onTouchStart, { passive: true });
  el.addEventListener('touchmove', onTouchMove, { passive: true });
  el.addEventListener('touchend', onTouchEnd, { passive: true });
  el.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  el.addEventListener('wheel', onWheel, { passive: false });

  return () => {
    el.removeEventListener('touchstart', onTouchStart);
    el.removeEventListener('touchmove', onTouchMove);
    el.removeEventListener('touchend', onTouchEnd);
    el.removeEventListener('mousedown', onMouseDown);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    el.removeEventListener('wheel', onWheel);
  };
}
