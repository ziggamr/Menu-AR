/**
 * Tier 3: OpenCV.js Markerless Optical Flow Surface Tracking.
 * - Lazy-loads opencv.js WASM (10s timeout)
 * - Runs 480p max offscreen CV (goodFeaturesToTrack + calcOpticalFlowPyrLK + findHomography)
 * - Renders full-res transparent Three.js overlay with touch pinch-scale & rotate
 */
import * as THREE from 'three';

declare global {
  interface Window {
    cv?: any;
  }
}

let cvPromise: Promise<any> | null = null;

export function loadOpenCV(): Promise<any> {
  if (window.cv && typeof window.cv.Mat === 'function') {
    return Promise.resolve(window.cv);
  }
  if (cvPromise) return cvPromise;

  cvPromise = new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error('OpenCV.js load timed out'));
    }, 10_000);

    const finish = () => {
      window.clearTimeout(timer);
      resolve(window.cv);
    };

    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://docs.opencv.org/4.10.0/opencv.js';
    script.onload = () => {
      const cv = window.cv;
      if (!cv) {
        window.clearTimeout(timer);
        reject(new Error('OpenCV.js failed to initialize'));
        return;
      }
      if (typeof cv.Mat === 'function') {
        finish();
      } else {
        cv.onRuntimeInitialized = finish;
      }
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error('Failed to load OpenCV.js'));
    };
    document.head.appendChild(script);
  });

  return cvPromise;
}

export async function startOpenCVSurfaceAR(opts: {
  container: HTMLElement;
  loadModel: () => Promise<THREE.Group>;
  addLights: (scene: THREE.Scene) => void;
  attachTouch: (el: HTMLElement, target: THREE.Object3D) => () => void;
  onStateChange?: (state: 'scanning' | 'tracking' | 'free-camera', message: string) => void;
  onError?: (msg: string) => void;
}): Promise<{ stop: () => void }> {
  const cv = await loadOpenCV();
  const { container } = opts;
  container.textContent = '';

  const video = document.createElement('video');
  video.setAttribute('playsinline', '');
  video.setAttribute('autoplay', '');
  video.muted = true;
  video.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:1;';
  container.appendChild(video);

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' },
      audio: false,
    });
  } catch {
    stream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: false,
    });
  }
  video.srcObject = stream;
  await video.play();

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:2;touch-action:none;';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  opts.addLights(scene);

  const camera = new THREE.PerspectiveCamera(
    45,
    (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
    0.02,
    20,
  );
  camera.position.set(0, 0.25, 0.65);
  camera.lookAt(0, 0, 0);

  const model = await opts.loadModel();
  scene.add(model);
  const cleanupTouch = opts.attachTouch(renderer.domElement, model);

  // Offscreen 480p CV canvas
  const cvW = 640;
  const cvH = 480;
  const offscreen = document.createElement('canvas');
  offscreen.width = cvW;
  offscreen.height = cvH;
  const ctx = offscreen.getContext('2d', { willReadFrequently: true })!;

  let prevGray = new cv.Mat();
  let currGray = new cv.Mat();
  let prevPts = new cv.Mat();
  let currPts = new cv.Mat();
  let statusMat = new cv.Mat();
  let errMat = new cv.Mat();
  const mask = new cv.Mat();
  let locked = false;

  const seedFeatures = () => {
    ctx.drawImage(video, 0, 0, cvW, cvH);
    const imgData = ctx.getImageData(0, 0, cvW, cvH);
    const rgba = cv.matFromImageData(imgData);
    cv.cvtColor(rgba, prevGray, cv.COLOR_RGBA2GRAY);
    rgba.delete();
    cv.goodFeaturesToTrack(prevGray, prevPts, 80, 0.02, 10, mask, 3, false, 0.04);
    locked = prevPts.rows >= 15;
    if (locked) {
      opts.onStateChange?.('tracking', 'Surface locked · Pinch to scale, tap to re-lock');
    }
  };

  opts.onStateChange?.('scanning', 'Point at tabletop & tap to lock dish');
  const autoSeedTimer = window.setTimeout(() => {
    if (!locked && !disposed) seedFeatures();
  }, 1000);

  const onTap = () => {
    if (!disposed) seedFeatures();
  };
  renderer.domElement.addEventListener('click', onTap);

  let disposed = false;
  let rafId = 0;

  const onResize = () => {
    if (disposed) return;
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  window.addEventListener('resize', onResize);

  const loop = () => {
    if (disposed) return;
    rafId = requestAnimationFrame(loop);

    if (locked && video.readyState >= 2) {
      ctx.drawImage(video, 0, 0, cvW, cvH);
      const imgData = ctx.getImageData(0, 0, cvW, cvH);
      const rgba = cv.matFromImageData(imgData);
      cv.cvtColor(rgba, currGray, cv.COLOR_RGBA2GRAY);
      rgba.delete();

      if (prevPts.rows >= 15) {
        cv.calcOpticalFlowPyrLK(prevGray, currGray, prevPts, currPts, statusMat, errMat);
        const goodPrev: number[] = [];
        const goodCurr: number[] = [];
        for (let i = 0; i < statusMat.rows; i++) {
          if (statusMat.data[i] === 1) {
            goodPrev.push(prevPts.data32F[i * 2], prevPts.data32F[i * 2 + 1]);
            goodCurr.push(currPts.data32F[i * 2], currPts.data32F[i * 2 + 1]);
          }
        }

        if (goodCurr.length / 2 >= 15) {
          const srcMat = cv.matFromArray(goodPrev.length / 2, 1, cv.CV_32FC2, goodPrev);
          const dstMat = cv.matFromArray(goodCurr.length / 2, 1, cv.CV_32FC2, goodCurr);
          const H = cv.findHomography(srcMat, dstMat, cv.RANSAC, 3.0);
          if (!H.empty()) {
            const dx = (H.data64F[2] || 0) / cvW;
            const dy = (H.data64F[5] || 0) / cvH;
            model.position.x = THREE.MathUtils.clamp(model.position.x + dx * 0.45, -0.35, 0.35);
            model.position.y = THREE.MathUtils.clamp(model.position.y - dy * 0.45, -0.25, 0.25);
          }
          H.delete();
          srcMat.delete();
          dstMat.delete();

          currGray.copyTo(prevGray);
          prevPts.delete();
          prevPts = cv.matFromArray(goodCurr.length / 2, 1, cv.CV_32FC2, goodCurr);
        } else {
          seedFeatures();
        }
      } else {
        seedFeatures();
      }
    }

    renderer.render(scene, camera);
  };
  loop();

  return {
    stop: () => {
      disposed = true;
      window.clearTimeout(autoSeedTimer);
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('click', onTap);
      cleanupTouch();
      stream.getTracks().forEach((t) => t.stop());
      renderer.dispose();
      prevGray.delete();
      currGray.delete();
      prevPts.delete();
      currPts.delete();
      statusMat.delete();
      errMat.delete();
      mask.delete();
      container.textContent = '';
    },
  };
}
