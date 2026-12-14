/**
 * Deterministic software 3D renderer (z-buffered triangle rasterizer + sharp WebP encoder).
 * Renders each dish's actual 3D MeshPart[] into:
 *  - thumb (480x360, 35 deg hero angle)
 *  - poster (640x480, 35 deg hero angle)
 *  - topDown (640x480, orthographic top-down next to a 1:1 mm ruler & ISO/IEC 7810 ID-1 bank card for Tier E)
 */
import sharp from 'sharp';
import { MeshPart, computeNormals, boundsOf } from './geometry.js';

const toSrgbByte = (lin: number): number => {
  const c = Math.max(0, Math.min(1, lin));
  const s = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.round(s * 255);
};

interface Camera {
  project(x: number, y: number, z: number): [number, number, number]; // screenX, screenY, depth
}

function makeIsoCamera(w: number, h: number, pitchDeg: number, yawDeg: number, spanMm: number, centerY: number): Camera {
  const pitch = (pitchDeg * Math.PI) / 180;
  const yaw = (yawDeg * Math.PI) / 180;
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const scale = (Math.min(w, h) * 0.76) / Math.max(spanMm, 80);
  return {
    project(x, y, z) {
      const yc = y - centerY;
      const rx = x * cy - z * sy;
      const rz = x * sy + z * cy;
      const ry = yc * cp - rz * sp;
      const depth = -(yc * sp + rz * cp);
      return [w * 0.5 + rx * scale, h * 0.54 - ry * scale, depth];
    },
  };
}

function makeTopDownCamera(w: number, h: number, spanX: number, spanZ: number, cx: number, cz: number): { cam: Camera; pxPerMm: number } {
  const pxPerMm = Math.min((w * 0.82) / Math.max(spanX, 120), (h * 0.76) / Math.max(spanZ, 120));
  return {
    pxPerMm,
    cam: {
      project(x, y, z) {
        return [w * 0.5 + (x - cx) * pxPerMm, h * 0.46 + (z - cz) * pxPerMm, -y];
      },
    },
  };
}

function rasterize(parts: MeshPart[], w: number, h: number, cam: Camera, bgTop: [number, number, number], bgBot: [number, number, number]): Uint8Array {
  const rgba = new Uint8Array(w * h * 4);
  const zbuf = new Float32Array(w * h);
  zbuf.fill(Infinity);

  // Subtle warm table-top gradient background
  for (let y = 0; y < h; y++) {
    const t = y / Math.max(1, h - 1);
    const r = Math.round(bgTop[0] * (1 - t) + bgBot[0] * t);
    const g = Math.round(bgTop[1] * (1 - t) + bgBot[1] * t);
    const b = Math.round(bgTop[2] * (1 - t) + bgBot[2] * t);
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = 255;
    }
  }

  // Soft contact shadow ellipse under vessel footprint
  const b = boundsOf(parts);
  const rxMm = (b.max[0] - b.min[0]) * 0.54;
  const rzMm = (b.max[2] - b.min[2]) * 0.54;
  const c0 = cam.project(0, 0, 0);
  const cx1 = cam.project(rxMm, 0, 0);
  const cz1 = cam.project(0, 0, rzMm);
  const srx = Math.max(12, Math.hypot(cx1[0] - c0[0], cx1[1] - c0[1]));
  const sry = Math.max(8, Math.hypot(cz1[0] - c0[0], cz1[1] - c0[1]));
  for (let y = Math.max(0, Math.floor(c0[1] - sry * 1.25)); y <= Math.min(h - 1, Math.ceil(c0[1] + sry * 1.25)); y++) {
    for (let x = Math.max(0, Math.floor(c0[0] - srx * 1.25)); x <= Math.min(w - 1, Math.ceil(c0[0] + srx * 1.25)); x++) {
      const dx = (x - c0[0]) / (srx * 1.15);
      const dy = (y - (c0[1] + 4)) / (sry * 1.15);
      const d2 = dx * dx + dy * dy;
      if (d2 < 1) {
        const a = 0.22 * (1 - d2) * (1 - d2);
        const o = (y * w + x) * 4;
        rgba[o] = Math.round(rgba[o] * (1 - a));
        rgba[o + 1] = Math.round(rgba[o + 1] * (1 - a));
        rgba[o + 2] = Math.round(rgba[o + 2] * (1 - a));
      }
    }
  }

  const L1 = norm3([-0.45, 0.78, -0.43]);
  const L2 = norm3([0.6, 0.45, 0.66]);

  for (const part of parts) {
    const normals = computeNormals(part.positions, part.indices);
    const vCount = part.positions.length / 3;
    const sx = new Float32Array(vCount);
    const sy = new Float32Array(vCount);
    const sz = new Float32Array(vCount);
    const shade = new Float32Array(vCount);

    for (let i = 0; i < vCount; i++) {
      const px = part.positions[i * 3], py = part.positions[i * 3 + 1], pz = part.positions[i * 3 + 2];
      const [X, Y, Z] = cam.project(px, py, pz);
      sx[i] = X; sy[i] = Y; sz[i] = Z;
      const nx = normals[i * 3], ny = normals[i * 3 + 1], nz = normals[i * 3 + 2];
      const d1 = Math.max(0, nx * L1[0] + ny * L1[1] + nz * L1[2]);
      const d2 = Math.max(0, nx * L2[0] + ny * L2[1] + nz * L2[2]);
      const spec = Math.pow(d1, 14) * (1 - part.roughness) * 0.35;
      shade[i] = 0.30 + 0.62 * d1 + 0.22 * d2 + spec;
    }

    const alpha = part.opacity ?? 1;
    for (let t = 0; t < part.indices.length; t += 3) {
      const i0 = part.indices[t], i1 = part.indices[t + 1], i2 = part.indices[t + 2];
      const x0 = sx[i0], y0 = sy[i0], x1 = sx[i1], y1 = sy[i1], x2 = sx[i2], y2 = sy[i2];
      const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
      if (Math.abs(area) < 1e-5) continue;
      const invA = 1 / area;
      const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
      const maxX = Math.min(w - 1, Math.ceil(Math.max(x0, x1, x2)));
      const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
      const maxY = Math.min(h - 1, Math.ceil(Math.max(y0, y1, y2)));

      for (let py = minY; py <= maxY; py++) {
        const fy = py + 0.5;
        for (let px = minX; px <= maxX; px++) {
          const fx = px + 0.5;
          const w0 = ((x1 - fx) * (y2 - fy) - (x2 - fx) * (y1 - fy)) * invA;
          const w1 = ((x2 - fx) * (y0 - fy) - (x0 - fx) * (y2 - fy)) * invA;
          const w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          const z = w0 * sz[i0] + w1 * sz[i1] + w2 * sz[i2];
          const idx = py * w + px;
          if (z >= zbuf[idx]) continue;
          if (alpha >= 0.99) zbuf[idx] = z;
          const sh = w0 * shade[i0] + w1 * shade[i1] + w2 * shade[i2];
          const cr = toSrgbByte(part.color[0] * sh);
          const cg = toSrgbByte(part.color[1] * sh);
          const cb = toSrgbByte(part.color[2] * sh);
          const o = idx * 4;
          if (alpha >= 0.99) {
            rgba[o] = cr; rgba[o + 1] = cg; rgba[o + 2] = cb;
          } else {
            rgba[o] = Math.round(cr * alpha + rgba[o] * (1 - alpha));
            rgba[o + 1] = Math.round(cg * alpha + rgba[o + 1] * (1 - alpha));
            rgba[o + 2] = Math.round(cb * alpha + rgba[o + 2] * (1 - alpha));
          }
        }
      }
    }
  }
  return rgba;
}

function norm3(v: [number, number, number]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

export async function renderHeroWebp(parts: MeshPart[], w: number, h: number, quality = 80): Promise<Uint8Array> {
  const b = boundsOf(parts);
  const span = Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2], (b.max[1] - b.min[1]) * 1.35);
  const cam = makeIsoCamera(w, h, 34, 28, span, (b.max[1] + b.min[1]) * 0.42);
  const rgba = rasterize(parts, w, h, cam, [249, 245, 238], [233, 226, 214]);
  const buf = await sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).webp({ quality, effort: 4 }).toBuffer();
  return new Uint8Array(buf);
}

/** Top-down view with a calibrated millimetre ruler bar + ISO bank-card outline for Tier E static fallback. */
export async function renderTopDownWebp(parts: MeshPart[], footprintMm: number, w = 640, h = 480): Promise<Uint8Array> {
  const b = boundsOf(parts);
  const cardGap = 22;
  const cardW = 85.6, cardH = 53.98;
  const minX = b.min[0];
  const maxX = b.max[0] + cardGap + cardW;
  const spanX = maxX - minX;
  const spanZ = Math.max(b.max[2] - b.min[2], cardH) + 55;
  const { cam, pxPerMm } = makeTopDownCamera(w, h, spanX, spanZ, (minX + maxX) / 2, (b.min[2] + b.max[2]) / 2);
  const rgba = rasterize(parts, w, h, cam, [247, 244, 238], [236, 230, 220]);

  // Overlay crisp SVG ruler + ISO bank card at exact pxPerMm scale
  const cardTopLeft = cam.project(b.max[0] + cardGap, 0, -cardH / 2);
  const cw = cardW * pxPerMm, ch = cardH * pxPerMm;
  const rulerMm = Math.min(300, Math.max(100, Math.ceil(footprintMm / 50) * 50));
  const rulerPx = rulerMm * pxPerMm;
  const rx0 = Math.max(24, (w - rulerPx) / 2);
  const ry0 = h - 42;
  const ticks: string[] = [];
  for (let mm = 0; mm <= rulerMm; mm += 10) {
    const tx = rx0 + mm * pxPerMm;
    const major = mm % 50 === 0;
    ticks.push(`<line x1="${tx.toFixed(1)}" y1="${ry0}" x2="${tx.toFixed(1)}" y2="${ry0 + (major ? 14 : 8)}" stroke="#1e242b" stroke-width="${major ? 1.5 : 1}"/>`);
    if (major) ticks.push(`<text x="${tx.toFixed(1)}" y="${ry0 + 27}" font-family="system-ui,sans-serif" font-size="11" fill="#1e242b" text-anchor="middle">${mm / 10}cm</text>`);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <rect x="${cardTopLeft[0].toFixed(1)}" y="${cardTopLeft[1].toFixed(1)}" width="${cw.toFixed(1)}" height="${ch.toFixed(1)}" rx="5" fill="#1f4fa3" fill-opacity="0.9" stroke="#ffffff" stroke-width="1.5"/>
    <text x="${(cardTopLeft[0] + cw / 2).toFixed(1)}" y="${(cardTopLeft[1] + ch / 2 + 4).toFixed(1)}" font-family="system-ui,sans-serif" font-size="11" font-weight="600" fill="#ffffff" text-anchor="middle">Card 85.6×54mm</text>
    <rect x="${(rx0 - 8).toFixed(1)}" y="${ry0 - 4}" width="${(rulerPx + 16).toFixed(1)}" height="36" rx="4" fill="#ffffff" fill-opacity="0.88" stroke="#cbd2d9"/>
    <line x1="${rx0.toFixed(1)}" y1="${ry0}" x2="${(rx0 + rulerPx).toFixed(1)}" y2="${ry0}" stroke="#1e242b" stroke-width="1.5"/>
    ${ticks.join('')}
  </svg>`;

  const buf = await sharp(rgba, { raw: { width: w, height: h, channels: 4 } })
    .composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
    .webp({ quality: 80, effort: 4 })
    .toBuffer();
  return new Uint8Array(buf);
}
