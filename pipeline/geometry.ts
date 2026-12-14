/**
 * Procedural mesh primitives (millimetres, +Y up, origin at vessel base centre).
 * Used to author the demo dishes deterministically so that geometry matches the
 * measured DishSpec exactly. Real photogrammetry assets enter via `npm run ingest`
 * and go through the same validation + scale gate.
 */
export type RGB = [number, number, number];

export interface MeshPart {
  name: string;
  group: 'vessel' | 'food' | 'reference';
  positions: number[]; // mm
  indices: number[];
  color: RGB; // linear
  roughness: number;
  metalness: number;
  opacity?: number;
}

export function srgb(hex: string): RGB {
  const n = parseInt(hex.replace('#', ''), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return [c[0], c[1], c[2]];
}

interface Mat { color: RGB; roughness?: number; metalness?: number; opacity?: number }

/**
 * Surface of revolution around +Y. Profile points are [r, y] ordered so the outward
 * side is on the right of travel (bottom-centre -> out -> up -> back to top-centre).
 * `segments` must be a multiple of 4 so X/Z extents equal exactly 2*maxR.
 */
export function lathe(
  name: string, group: MeshPart['group'], profile: [number, number][], segments: number, mat: Mat,
  offset: [number, number, number] = [0, 0, 0], scaleY = 1,
): MeshPart {
  if (segments % 4 !== 0) throw new Error('segments must be a multiple of 4');
  const positions: number[] = [];
  const indices: number[] = [];
  const P = profile.length;
  for (let i = 0; i < segments; i++) {
    const t = (2 * Math.PI * i) / segments;
    const c = Math.cos(t), s = Math.sin(t);
    for (const [r, y] of profile) positions.push(offset[0] + r * c, offset[1] + y * scaleY, offset[2] + r * s);
  }
  for (let i = 0; i < segments; i++) {
    const i2 = (i + 1) % segments;
    for (let j = 0; j < P - 1; j++) {
      const a = i * P + j, b = i * P + j + 1, c = i2 * P + j + 1, d = i2 * P + j;
      indices.push(a, b, c, a, c, d);
    }
  }
  return { name, group, positions, indices, color: mat.color, roughness: mat.roughness ?? 0.6, metalness: mat.metalness ?? 0, opacity: mat.opacity };
}

/** Elliptical dome profile from (a, y0) up to (0, y0 + b), preceded by the base centre. */
export function domeProfile(a: number, b: number, y0: number, steps: number): [number, number][] {
  const pts: [number, number][] = [[0, y0], [a, y0]];
  for (let k = 1; k <= steps; k++) {
    const phi = (k / steps) * (Math.PI / 2);
    pts.push([a * Math.cos(phi), y0 + b * Math.sin(phi)]);
  }
  pts[pts.length - 1] = [0, y0 + b];
  return pts;
}

/** Ellipsoid (full) profile centred at y = cy. */
export function ellipsoidProfile(a: number, b: number, cy: number, steps: number): [number, number][] {
  const pts: [number, number][] = [];
  for (let k = 0; k <= steps; k++) {
    const phi = -Math.PI / 2 + (k / steps) * Math.PI;
    pts.push([Math.abs(a * Math.cos(phi)) < 1e-9 ? 0 : a * Math.cos(phi), cy + b * Math.sin(phi)]);
  }
  return pts;
}

/** Torus cross-section circle (counter-clockwise => outward normals). */
export function torusProfile(R: number, a: number, cy: number, steps: number): [number, number][] {
  const pts: [number, number][] = [];
  for (let k = 0; k <= steps; k++) {
    const phi = (k / steps) * 2 * Math.PI;
    pts.push([R + a * Math.cos(phi), cy + a * Math.sin(phi)]);
  }
  return pts;
}

/** Axis-aligned box (min corner y = y0), optionally rotated about Y. */
export function box(
  name: string, group: MeshPart['group'], size: [number, number, number], center: [number, number], y0: number, mat: Mat, rotY = 0,
): MeshPart {
  const [sx, sy, sz] = size.map((v) => v / 2) as [number, number, number];
  const faces: { n: [number, number, number]; v: [number, number, number][] }[] = [
    { n: [1, 0, 0], v: [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]] },
    { n: [-1, 0, 0], v: [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]] },
    { n: [0, 1, 0], v: [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]] },
    { n: [0, -1, 0], v: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]] },
    { n: [0, 0, 1], v: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
    { n: [0, 0, -1], v: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]] },
  ];
  const positions: number[] = [];
  const indices: number[] = [];
  const c = Math.cos(rotY), s = Math.sin(rotY);
  for (const f of faces) {
    const base = positions.length / 3;
    for (const [x, y, z] of f.v) {
      const lx = x * sx, lz = z * sz;
      positions.push(center[0] + lx * c - lz * s, y0 + sy + y * sy, center[1] + lx * s + lz * c);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { name, group, positions, indices, color: mat.color, roughness: mat.roughness ?? 0.6, metalness: mat.metalness ?? 0, opacity: mat.opacity };
}

/** Area-weighted smooth vertex normals. */
export function computeNormals(positions: number[], indices: number[]): number[] {
  const n = new Array(positions.length).fill(0);
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3];
    const e1 = [positions[b] - positions[a], positions[b + 1] - positions[a + 1], positions[b + 2] - positions[a + 2]];
    const e2 = [positions[c] - positions[a], positions[c + 1] - positions[a + 1], positions[c + 2] - positions[a + 2]];
    const cx = e1[1] * e2[2] - e1[2] * e2[1], cy = e1[2] * e2[0] - e1[0] * e2[2], cz = e1[0] * e2[1] - e1[1] * e2[0];
    for (const v of [a, b, c]) { n[v] += cx; n[v + 1] += cy; n[v + 2] += cz; }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]);
    if (l < 1e-12) { n[i] = 0; n[i + 1] = 1; n[i + 2] = 0; } else { n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  }
  return n;
}

export function boundsOf(parts: MeshPart[]): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) for (let i = 0; i < p.positions.length; i += 3) {
    for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p.positions[i + k]); max[k] = Math.max(max[k], p.positions[i + k]); }
  }
  return { min, max };
}
