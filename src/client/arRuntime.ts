/**
 * High-FPS 3D Dish Preview & Universal Camera AR Runtime.
 * Optimized for old, low-end, and mid-range phones:
 * - Zero MSAA & capped pixelRatio on mobile touch GPUs
 * - On-demand / idle-throttled 3D preview rendering
 * - Single-open 30fps 540p rear camera stream (zero double-getUserMedia HAL stall)
 * - Adaptive resolution scaling if FPS dips below 28
 * - Background DOM hidden while camera overlay is active
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { logAR } from './debugLog.js';
import { startOpenCVSurfaceAR } from './opencvTracker.js';

declare global {
  interface Window {
    MeshoptDecoder?: unknown;
  }
}

export function isMobileOrLowEnd(): boolean {
  if (typeof navigator === 'undefined') return false;
  if ((navigator.maxTouchPoints || 0) > 0) return true;
  const mem = (navigator as any).deviceMemory as number | undefined;
  const cores = navigator.hardwareConcurrency;
  return (typeof mem === 'number' && mem <= 4) || (typeof cores === 'number' && cores > 0 && cores <= 4);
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
  const sheet = document.getElementById('dish-sheet-backdrop');
  const main = document.querySelector('main') as HTMLElement | null;
  const hdr = document.querySelector('header') as HTMLElement | null;
  if (sheet) sheet.style.visibility = hide ? 'hidden' : '';
  if (main) main.style.visibility = hide ? 'hidden' : '';
  if (hdr) hdr.style.visibility = hide ? 'hidden' : '';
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

export function resolveAssetHref(relPath: string): string {
  return new URL(relPath, window.location.href).href;
}

async function loadGlbModel(relPath: string): Promise<THREE.Group> {
  const loader = new GLTFLoader();
  try {
    const decoder = await loadMeshoptDecoder();
    if (decoder && typeof loader.setMeshoptDecoder === 'function') {
      loader.setMeshoptDecoder(decoder as Parameters<GLTFLoader['setMeshoptDecoder']>[0]);
    }
  } catch {
    // Proceed without meshopt if decoder failed
  }
  const url = resolveAssetHref(relPath);
  const gltf = await loader.loadAsync(url);
  const root = gltf.scene;
  const box = new THREE.Box3().setFromObject(root);
  const center = box.getCenter(new THREE.Vector3());
  root.position.x -= center.x;
  root.position.z -= center.z;
  root.position.y -= box.min.y;
  return root;
}

function addStudioLights(scene: THREE.Scene): void {
  const hemi = new THREE.HemisphereLight(0xfff8ee, 0x3b2f26, 1.45);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffffff, 1.5);
  key.position.set(1.4, 2.6, 1.8);
  scene.add(key);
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
  const mobile = isMobileOrLowEnd();

  const renderer = new THREE.WebGLRenderer({
    antialias: !mobile,
    alpha: true,
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.35 : 2));
  renderer.setSize(width, height);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  stage.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  addStudioLights(scene);

  const camera = new THREE.PerspectiveCamera(40, width / height, 0.02, 20);
  camera.position.set(0.28, 0.24, 0.34);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.autoRotate = !mobile;
  controls.autoRotateSpeed = 1.2;
  controls.minDistance = 0.14;
  controls.maxDistance = 1.2;
  controls.target.set(0, 0.04, 0);
  controls.update();

  let currentModel: THREE.Group | null = null;
  let disposed = false;
  let rafId = 0;
  let needsRender = true;
  let activeFramesLeft = 30;

  const wakeRender = () => {
    needsRender = true;
    activeFramesLeft = 45;
  };
  controls.addEventListener('change', () => {
    needsRender = true;
  });
  renderer.domElement.addEventListener('pointerdown', wakeRender, { passive: true });
  renderer.domElement.addEventListener('pointermove', wakeRender, { passive: true });
  renderer.domElement.addEventListener('wheel', wakeRender, { passive: true });

  const resizeObserver = new ResizeObserver(() => {
    if (disposed) return;
    const w = stage.clientWidth || 320;
    const h = stage.clientHeight || 280;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    wakeRender();
  });
  resizeObserver.observe(stage);

  const animate = () => {
    if (disposed) return;
    rafId = requestAnimationFrame(animate);
    if (controls.autoRotate || activeFramesLeft > 0 || needsRender) {
      const changed = controls.update();
      renderer.render(scene, camera);
      needsRender = changed;
      if (activeFramesLeft > 0) activeFramesLeft--;
    }
  };
  animate();

  const loadIntoScene = async (relPath: string) => {
    opts.onProgress?.(25);
    const model = await loadGlbModel(relPath);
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
    opts.onProgress?.(100);
    opts.onReady?.();
  };

  try {
    await loadIntoScene(opts.glbPath);
  } catch (err) {
    opts.onError?.(err);
  }

  return {
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.dispose();
      disposeObject3D(currentModel);
      currentModel = null;
      try { renderer.forceContextLoss(); } catch {}
      renderer.dispose();
      renderer.domElement.remove();
    },
    setCompare: async (compareRelPath: string | null) => {
      await loadIntoScene(compareRelPath ?? opts.glbPath);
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
  // Skip heavy MindAR TensorFlow tracking on mobile unless explicitly requested via ?marker=1
  const allowMarker = new URLSearchParams(window.location.search).get('marker') === '1';
  let useMindAR = !opts.forceFreeCamera && allowMarker;

  if (useMindAR) {
    try {
      const head = await fetch(targetUrl, { method: 'HEAD' });
      const ct = head.headers.get('content-type') || '';
      if (!head.ok || ct.includes('text/html')) useMindAR = false;
    } catch {
      useMindAR = false;
    }
  }

  if (useMindAR) {
    let mindarThree: any = null;
    try {
      setBackgroundDomHidden(true);
      opts.onStateChange?.('scanning', 'Point camera at the table target');
      // @ts-expect-error mind-ar/dist/mindar-image-three.prod.js has no bundled TS declarations
      const { MindARThree } = await import('mind-ar/dist/mindar-image-three.prod.js');
      mindarThree = new MindARThree({
        container,
        imageTargetSrc: targetUrl,
      });
      const { renderer, scene, camera } = mindarThree;
      addStudioLights(scene);

      const anchor = mindarThree.addAnchor(0);
      const model = await loadGlbModel(glbPath);
      anchor.group.add(model);

      anchor.onTargetFound = () => {
        opts.onStateChange?.('tracking', 'Target locked · Pinch to scale, drag to rotate');
      };
      anchor.onTargetLost = () => {
        opts.onStateChange?.('scanning', 'Point camera at the table target');
      };

      const cleanupTouch = attachTouchTransform(container, model);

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
          container.textContent = '';
        },
      };
    } catch (err: any) {
      setBackgroundDomHidden(false);
      logAR(`Tier 2 MindAR error: ${err?.name ?? 'Error'}: ${err?.message ?? String(err)}`);
      try { mindarThree?.stop(); } catch {}
      container.querySelectorAll('video').forEach((v) => {
        const ms = v.srcObject as MediaStream | null;
        ms?.getTracks().forEach((t) => t.stop());
      });
      container.textContent = '';
    }
  }

  // Tier 3: OpenCV.js markerless optical flow surface tracking (opt-in via ?opencv=1)
  const useOpenCV = new URLSearchParams(window.location.search).get('opencv') === '1';
  if (!opts.forceFreeCamera && useOpenCV && typeof navigator.mediaDevices?.getUserMedia === 'function') {
    try {
      setBackgroundDomHidden(true);
      opts.onStateChange?.('scanning', 'Loading surface tracker…');
      const handle = await startOpenCVSurfaceAR({
        container,
        loadModel: () => loadGlbModel(glbPath),
        addLights: addStudioLights,
        attachTouch: attachTouchTransform,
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
      logAR(`Tier 3 OpenCV error: ${err?.name ?? 'Error'}: ${err?.message ?? String(err)}`);
    }
  }

  // Tier 4: Ultra-fast 60 FPS live rear camera + transparent Three.js overlay
  return startFreeCameraAR({
    container,
    glbPath,
    onStateChange: opts.onStateChange,
    onPermissionDenied: opts.onPermissionDenied,
    onError: opts.onError,
  });
}

async function openCameraStream(): Promise<{ stream: MediaStream | null; denied: boolean }> {
  if (!navigator.mediaDevices?.getUserMedia) return { stream: null, denied: false };
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 960, max: 1280 },
        height: { ideal: 540, max: 720 },
        frameRate: { ideal: 30, max: 30 },
      },
      audio: false,
    });
    return { stream, denied: false };
  } catch (err: any) {
    if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError' || err?.name === 'SecurityError') {
      return { stream: null, denied: true };
    }
    logAR(`Rear camera fallback (${err?.name ?? 'Error'}): retrying basic video constraint`);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false,
      });
      return { stream, denied: false };
    } catch (err2: any) {
      const denied = err2?.name === 'NotAllowedError' || err2?.name === 'PermissionDeniedError' || err2?.name === 'SecurityError';
      logAR(`Tier 4 getUserMedia error: ${err2?.name ?? 'Error'}: ${err2?.message ?? String(err2)}`);
      return { stream: null, denied };
    }
  }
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
    opts.onPermissionDenied?.();
    return { stop: () => {} };
  }

  setBackgroundDomHidden(true);

  if (stream) {
    opts.onStateChange?.('free-camera', 'Loading 3D dish…');
    const video = document.createElement('video');
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.setAttribute('autoplay', '');
    video.muted = true;
    video.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:1;transform:translateZ(0);';
    video.srcObject = stream;
    container.appendChild(video);
    await video.play().catch(() => {});
  } else {
    container.style.background = '#17130f';
    opts.onStateChange?.('free-camera', 'No camera detected — drag & pinch to inspect 3D dish');
  }

  const w0 = container.clientWidth || window.innerWidth;
  const h0 = container.clientHeight || window.innerHeight;
  let currentPr = Math.min(window.devicePixelRatio || 1, 1.2);

  const renderer = new THREE.WebGLRenderer({
    antialias: false,
    alpha: true,
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  });
  renderer.setPixelRatio(currentPr);
  renderer.setSize(w0, h0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:2;touch-action:none;';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  addStudioLights(scene);

  const camera = new THREE.PerspectiveCamera(45, w0 / h0, 0.02, 20);
  camera.position.set(0, 0.25, 0.65);
  camera.lookAt(0, 0, 0);

  const dishGroup = new THREE.Group();
  scene.add(dishGroup);

  let disposed = false;
  let dirty = true;

  // Load 3D dish asynchronously so camera feed runs at full FPS immediately
  void (async () => {
    try {
      const model = await loadGlbModel(glbPath);
      if (disposed) {
        disposeObject3D(model);
        return;
      }
      dishGroup.add(model);

      // Lightweight 24-segment contact shadow circle (zero Canvas2D texture allocation)
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const shadowRadius = Math.max(size.x, size.z, 0.16) * 0.56;
      const shadowMesh = new THREE.Mesh(
        new THREE.CircleGeometry(shadowRadius, 24).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.24, depthWrite: false }),
      );
      shadowMesh.position.y = 0.001;
      dishGroup.add(shadowMesh);
      dirty = true;
      if (stream) {
        opts.onStateChange?.('free-camera', 'Drag to place on table · Pinch to scale');
      }
    } catch {
      opts.onError?.('Could not load 3D dish model.');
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
    opts.onStateChange?.(
      'free-camera',
      isLocked ? 'Dish locked · Drag to spin, pinch to resize' : 'Drag to place on table · Pinch to scale',
    );
  };
  lockBtn?.addEventListener('click', onLockToggle);

  let lastX = 0;
  let lastY = 0;
  let lastDist = 0;
  let dragging = false;

  const onPointerDown = (e: PointerEvent) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    dirty = true;
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    if (isLocked) {
      dishGroup.rotation.y += dx * 0.012;
    } else {
      dishGroup.position.x = THREE.MathUtils.clamp(dishGroup.position.x + dx * 0.0015, -0.45, 0.45);
      dishGroup.position.y = THREE.MathUtils.clamp(dishGroup.position.y - dy * 0.0015, -0.35, 0.35);
    }
    dirty = true;
  };
  const onPointerUp = () => {
    dragging = false;
  };
  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length === 2) {
      dragging = false;
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      lastDist = Math.hypot(dx, dy);
    }
  };
  const onTouchMove = (e: TouchEvent) => {
    if (e.touches.length === 2) {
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
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.06 : 0.94;
    const nextScale = THREE.MathUtils.clamp(dishGroup.scale.x * factor, 0.4, 2.5);
    dishGroup.scale.setScalar(nextScale);
    dirty = true;
  };

  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  renderer.domElement.addEventListener('touchstart', onTouchStart, { passive: true });
  renderer.domElement.addEventListener('touchmove', onTouchMove, { passive: true });
  renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

  const cleanupTouch = () => {
    lockBtn?.removeEventListener('click', onLockToggle);
    if (lockBtn) lockBtn.hidden = true;
    renderer.domElement.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    renderer.domElement.removeEventListener('touchstart', onTouchStart);
    renderer.domElement.removeEventListener('touchmove', onTouchMove);
    renderer.domElement.removeEventListener('wheel', onWheel);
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

    // Only re-render WebGL when the 3D dish actually moved/loaded!
    // When stationary, the OS composites the <video> camera stream at native 30-60 FPS with 0% WebGL GPU load!
    if (dirty) {
      if (dt > 40 && currentPr > 0.85) {
        slowFrames++;
        if (slowFrames >= 8) {
          currentPr = 0.85;
          renderer.setPixelRatio(currentPr);
          logAR('Adaptive scaler lowered pixelRatio to 0.85 for low-end GPU');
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
      cleanupTouch();
      disposeObject3D(dishGroup);
      stream?.getTracks().forEach((t) => t.stop());
      try { renderer.forceContextLoss(); } catch {}
      renderer.dispose();
      container.style.background = '';
      container.textContent = '';
    },
  };
}

function attachTouchTransform(el: HTMLElement, target: THREE.Object3D): () => void {
  let lastX = 0;
  let lastY = 0;
  let lastDist = 0;
  let dragging = false;

  const onPointerDown = (e: PointerEvent) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    target.rotation.y += dx * 0.01;
    target.position.y -= dy * 0.0012;
  };
  const onPointerUp = () => {
    dragging = false;
  };
  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length === 2) {
      dragging = false;
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      lastDist = Math.hypot(dx, dy);
    }
  };
  const onTouchMove = (e: TouchEvent) => {
    if (e.touches.length === 2) {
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
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.06 : 0.94;
    const nextScale = THREE.MathUtils.clamp(target.scale.x * factor, 0.35, 3.0);
    target.scale.setScalar(nextScale);
  };

  el.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  el.addEventListener('touchstart', onTouchStart, { passive: true });
  el.addEventListener('touchmove', onTouchMove, { passive: true });
  el.addEventListener('wheel', onWheel, { passive: false });

  return () => {
    el.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    el.removeEventListener('touchstart', onTouchStart);
    el.removeEventListener('touchmove', onTouchMove);
    el.removeEventListener('wheel', onWheel);
  };
}
