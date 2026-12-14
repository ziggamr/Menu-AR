/**
 * Photorealistic WebGL thumbnail, poster, & calibrated top-down ruler renderer for textured GLBs.
 * Boots a single headless Chromium page with Three.js + GLTFLoader + MeshoptDecoder to render each
 * real dish with studio lighting, tone-mapping, and contact shadows, then encodes crisp WebPs via sharp.
 */
import { build } from 'esbuild';
import { existsSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { chromium, type Browser } from 'playwright-core';
import sharp from 'sharp';

function findBrowserExecutable(): string {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean) as string[];
  for (const p of candidates) if (existsSync(p)) return p;
  throw new Error('No local Chrome/Edge executable found for WebGL asset rendering');
}

const HARNESS_ENTRY = `
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer/decoder';

window.__renderGlbViews = async function(glbUrl, width, height) {
  await MeshoptDecoder.ready;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(glbUrl);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
  renderer.setSize(width, height, false);
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf3eadc);
  scene.add(new THREE.HemisphereLight(0xfffaf0, 0x5c4f42, 1.35));
  const key = new THREE.DirectionalLight(0xfff6ea, 1.6);
  key.position.set(1.2, 2.4, 1.6);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xeef4ff, 0.65);
  fill.position.set(-1.4, 1.2, -1.0);
  scene.add(fill);

  const root = gltf.scene;
  scene.add(root);
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  // Soft contact shadow disc
  const maxFoot = Math.max(size.x, size.z);
  const shCanvas = document.createElement('canvas');
  shCanvas.width = 128; shCanvas.height = 128;
  const ctx = shCanvas.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  g.addColorStop(0, 'rgba(30,20,10,0.34)');
  g.addColorStop(1, 'rgba(30,20,10,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const shTex = new THREE.CanvasTexture(shCanvas);
  const shPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(maxFoot * 1.28, maxFoot * 1.28),
    new THREE.MeshBasicMaterial({ map: shTex, transparent: true, depthWrite: false }),
  );
  shPlane.rotation.x = -Math.PI / 2;
  shPlane.position.set(center.x, 0.0002, center.z);
  scene.add(shPlane);

  // 1. Hero 34-deg perspective render
  const fov = 34;
  const cam = new THREE.PerspectiveCamera(fov, width / height, 0.005, 20);
  const radius = Math.max(size.x, size.z, size.y * 1.3) * 0.56;
  const dist = (radius / Math.tan((fov * Math.PI) / 360)) * 1.18;
  const pitch = 34 * (Math.PI / 180);
  const yaw = 28 * (Math.PI / 180);
  cam.position.set(
    center.x + dist * Math.cos(pitch) * Math.sin(yaw),
    center.y + dist * Math.sin(pitch),
    center.z + dist * Math.cos(pitch) * Math.cos(yaw),
  );
  cam.lookAt(center.x, center.y * 0.85, center.z);
  renderer.render(scene, cam);
  const heroDataUrl = renderer.domElement.toDataURL('image/png');

  // 2. Calibrated orthographic top-down render (leaving room on right for bank card & bottom for ruler)
  const cardGap = 0.022, cardW = 0.0856, cardH = 0.05398;
  const minX = box.min.x;
  const maxX = box.max.x + cardGap + cardW;
  const spanX = maxX - minX;
  const spanZ = Math.max(size.z, cardH) + 0.065;
  const aspect = width / height;
  let viewW = spanX * 1.22;
  let viewH = viewW / aspect;
  if (viewH < spanZ * 1.26) {
    viewH = spanZ * 1.26;
    viewW = viewH * aspect;
  }
  const cx = (minX + maxX) / 2;
  const cz = center.z + 0.015;
  const ortho = new THREE.OrthographicCamera(-viewW / 2, viewW / 2, viewH / 2, -viewH / 2, 0.005, 10);
  ortho.position.set(cx, box.max.y + 1.0, cz);
  ortho.up.set(0, 0, -1);
  ortho.lookAt(cx, 0, cz);
  renderer.render(scene, ortho);
  const topDataUrl = renderer.domElement.toDataURL('image/png');

  const pxPerMm = width / (viewW * 1000);
  const cardLeftPx = ((box.max.x + cardGap - (cx - viewW / 2)) / viewW) * width;
  const cardTopPx = ((-cardH / 2 - (cz - viewH / 2)) / viewH) * height;

  renderer.dispose();
  return { heroDataUrl, topDataUrl, pxPerMm, cardLeftPx, cardTopPx };
};
`;

export class GlbStudioRenderer {
  private browser: Browser | null = null;
  private server: http.Server | null = null;
  private baseUrl = '';
  private currentGlb: Uint8Array = new Uint8Array();

  async init(): Promise<void> {
    const bundle = await build({
      stdin: { contents: HARNESS_ENTRY, resolveDir: process.cwd(), loader: 'js' },
      bundle: true,
      write: false,
      format: 'esm',
      target: 'es2022',
    });
    const jsCode = bundle.outputFiles[0].text;
    const html = `<!doctype html><html><body style="margin:0"><script type="module">${jsCode}</script></body></html>`;

    this.server = http.createServer((req, res) => {
      if (req.url?.startsWith('/current.glb')) {
        res.writeHead(200, { 'Content-Type': 'model/gltf-binary', 'Cache-Control': 'no-store' });
        res.end(Buffer.from(this.currentGlb));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    });
    await new Promise<void>((r) => this.server!.listen(0, '127.0.0.1', r));
    const port = (this.server.address() as AddressInfo).port;
    this.baseUrl = `http://127.0.0.1:${port}`;

    this.browser = await chromium.launch({
      executablePath: findBrowserExecutable(),
      headless: true,
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
    });
  }

  async renderAll(glbBytes: Uint8Array, footprintMm: number): Promise<{ thumb: Uint8Array; poster: Uint8Array; topDown: Uint8Array }> {
    if (!this.browser) await this.init();
    this.currentGlb = glbBytes;
    const page = await this.browser!.newPage({ viewport: { width: 640, height: 480 } });
    try {
      await page.goto(this.baseUrl, { waitUntil: 'networkidle' });
      const res: {
        heroDataUrl: string;
        topDataUrl: string;
        pxPerMm: number;
        cardLeftPx: number;
        cardTopPx: number;
      } = await page.evaluate(
        ({ url }) => (window as any).__renderGlbViews(url, 640, 480),
        { url: `${this.baseUrl}/current.glb?t=${Date.now()}` },
      );

      const heroPng = Buffer.from(res.heroDataUrl.split(',')[1], 'base64');
      const topPng = Buffer.from(res.topDataUrl.split(',')[1], 'base64');

      const [posterBuf, thumbBuf] = await Promise.all([
        sharp(heroPng).webp({ quality: 80, effort: 4 }).toBuffer(),
        sharp(heroPng).resize(480, 360).webp({ quality: 78, effort: 4 }).toBuffer(),
      ]);

      // Overlay calibrated SVG bank card + centimetre ruler onto orthographic top-down render
      const w = 640, h = 480;
      const cw = 85.6 * res.pxPerMm, ch = 53.98 * res.pxPerMm;
      const rulerMm = Math.min(500, Math.max(100, Math.ceil(footprintMm / 50) * 50));
      const rulerPx = rulerMm * res.pxPerMm;
      const rx0 = Math.max(20, (w - rulerPx) / 2);
      const ry0 = h - 42;
      const stepMm = rulerMm >= 350 ? 20 : 10;
      const majorMm = rulerMm >= 350 ? 100 : 50;
      const ticks: string[] = [];
      for (let mm = 0; mm <= rulerMm; mm += stepMm) {
        const tx = rx0 + mm * res.pxPerMm;
        const major = mm % majorMm === 0;
        ticks.push(`<line x1="${tx.toFixed(1)}" y1="${ry0}" x2="${tx.toFixed(1)}" y2="${ry0 + (major ? 14 : 8)}" stroke="#211d18" stroke-width="${major ? 1.5 : 1}"/>`);
        if (major) ticks.push(`<text x="${tx.toFixed(1)}" y="${ry0 + 27}" font-family="system-ui,sans-serif" font-size="11" fill="#211d18" text-anchor="middle">${mm / 10}cm</text>`);
      }
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
        <rect x="${res.cardLeftPx.toFixed(1)}" y="${res.cardTopPx.toFixed(1)}" width="${cw.toFixed(1)}" height="${ch.toFixed(1)}" rx="5" fill="#1f4fa3" fill-opacity="0.92" stroke="#ffffff" stroke-width="1.5"/>
        <text x="${(res.cardLeftPx + cw / 2).toFixed(1)}" y="${(res.cardTopPx + ch / 2 + 4).toFixed(1)}" font-family="system-ui,sans-serif" font-size="10.5" font-weight="700" fill="#ffffff" text-anchor="middle">Card 85.6×54mm</text>
        <rect x="${(rx0 - 8).toFixed(1)}" y="${ry0 - 4}" width="${(rulerPx + 16).toFixed(1)}" height="36" rx="4" fill="#ffffff" fill-opacity="0.9" stroke="#d5ccc0"/>
        <line x1="${rx0.toFixed(1)}" y1="${ry0}" x2="${(rx0 + rulerPx).toFixed(1)}" y2="${ry0}" stroke="#211d18" stroke-width="1.5"/>
        ${ticks.join('')}
      </svg>`;

      const topBuf = await sharp(topPng)
        .composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
        .webp({ quality: 80, effort: 4 })
        .toBuffer();

      return {
        thumb: new Uint8Array(thumbBuf),
        poster: new Uint8Array(posterBuf),
        topDown: new Uint8Array(topBuf),
      };
    } finally {
      await page.close();
    }
  }

  async close(): Promise<void> {
    await this.browser?.close();
    this.server?.close();
  }
}
