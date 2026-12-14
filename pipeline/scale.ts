/**
 * Scale gate: measures GLB/USDZ geometry and compares it to the measured DishSpec.
 * Tolerances follow the technical spec §4.5.
 */
import { getBounds } from '@gltf-transform/core';
import type { DishSpec } from '../src/shared/schema.js';
import { getIO } from './glb.js';
import { inspectUsdz } from './usdz.js';

export type V3 = [number, number, number];
export interface Box { min: V3; max: V3 }
export interface Measurement {
  format: 'glb' | 'usdz';
  vessel: Box | null; // metres
  scene: Box;
  animations: number;
  skins: number;
  externalUris: number;
  extras: Record<string, unknown>;
  unitsOk: boolean;
}

export const TOL = {
  footprintPct: 0.015, footprintAbsMm: 2,
  vesselHeightAbsMm: 2,
  overallPct: 0.05, overallAbsMm: 5,
  baseAbsMm: 1,
  centreAbsMm: 5,
  crossFormatPct: 0.005,
};

export async function measureGlb(bytes: Uint8Array): Promise<Measurement> {
  const io = await getIO();
  const json = await io.binaryToJSON(bytes);
  const externalUris = [...(json.json.buffers ?? []), ...(json.json.images ?? [])].filter((b: { uri?: string }) => typeof b.uri === 'string').length;
  const doc = await io.readBinary(bytes);
  const root = doc.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  if (!scene) throw new Error('GLB has no scene');
  const vesselNode = root.listNodes().find((n) => n.getName() === 'vessel');
  const sb = getBounds(scene);
  const vb = vesselNode ? getBounds(vesselNode) : null;
  return {
    format: 'glb',
    vessel: vb ? { min: vb.min as V3, max: vb.max as V3 } : null,
    scene: { min: sb.min as V3, max: sb.max as V3 },
    animations: root.listAnimations().length,
    skins: root.listSkins().length,
    externalUris,
    extras: (scene.getExtras() ?? {}) as Record<string, unknown>,
    unitsOk: true, // glTF is metres + Y-up by specification
  };
}

export function measureUsdz(bytes: Uint8Array): Measurement {
  const r = inspectUsdz(bytes);
  return {
    format: 'usdz',
    vessel: r.groups['vessel'] ?? null,
    scene: r.scene,
    animations: 0,
    skins: 0,
    externalUris: r.hasExternalRefs ? 1 : 0,
    extras: r.customLayerData,
    unitsOk: r.upAxis === 'Y' && Number.isFinite(r.metersPerUnit) && r.metersPerUnit > 0 && !r.hasXformOps,
  };
}

const mm = (m: number) => m * 1000;

export interface ScaleReport { ok: boolean; failures: string[]; measured: { footprintMm: number; vesselHeightMm: number; overallHeightMm: number } }

export function verifyAgainstSpec(m: Measurement, spec: DishSpec): ScaleReport {
  const failures: string[] = [];
  if (!m.unitsOk) failures.push('units/up-axis invalid or unbaked transforms present');
  if (!m.vessel) failures.push('missing "vessel" node/prim (vessel is the scale reference)');
  if (m.animations) failures.push(`animations not allowed (${m.animations})`);
  if (m.skins) failures.push(`skins not allowed (${m.skins})`);
  if (m.externalUris) failures.push('external URIs/references not allowed');
  const v = m.vessel ?? m.scene;
  const footprint = mm(Math.max(v.max[0] - v.min[0], v.max[2] - v.min[2]));
  const vesselHeight = mm(v.max[1] - v.min[1]);
  const overall = mm(m.scene.max[1] - m.scene.min[1]);
  const tolF = Math.max(spec.vessel.maxFootprintMm * TOL.footprintPct, TOL.footprintAbsMm);
  if (Math.abs(footprint - spec.vessel.maxFootprintMm) > tolF) failures.push(`vessel footprint ${footprint.toFixed(1)} mm vs spec ${spec.vessel.maxFootprintMm} mm (±${tolF.toFixed(1)})`);
  if (Math.abs(vesselHeight - spec.vessel.heightMm) > TOL.vesselHeightAbsMm) failures.push(`vessel height ${vesselHeight.toFixed(1)} mm vs spec ${spec.vessel.heightMm} mm (±${TOL.vesselHeightAbsMm})`);
  const tolO = Math.max(spec.overallHeightMm * TOL.overallPct, TOL.overallAbsMm);
  if (Math.abs(overall - spec.overallHeightMm) > tolO) failures.push(`overall height ${overall.toFixed(1)} mm vs spec ${spec.overallHeightMm} mm (±${tolO.toFixed(1)})`);
  if (Math.abs(mm(m.scene.min[1])) > TOL.baseAbsMm) failures.push(`base not on surface: min.y = ${mm(m.scene.min[1]).toFixed(2)} mm`);
  const cx = mm((v.min[0] + v.max[0]) / 2), cz = mm((v.min[2] + v.max[2]) / 2);
  if (Math.hypot(cx, cz) > TOL.centreAbsMm) failures.push(`vessel not centred on origin (${cx.toFixed(1)}, ${cz.toFixed(1)}) mm`);
  return { ok: failures.length === 0, failures, measured: { footprintMm: round1(footprint), vesselHeightMm: round1(vesselHeight), overallHeightMm: round1(overall) } };
}

export function crossCheck(a: Measurement, b: Measurement): string[] {
  const out: string[] = [];
  const ext = (bx: Box) => [0, 1, 2].map((k) => bx.max[k] - bx.min[k]);
  const ea = ext(a.vessel ?? a.scene), eb = ext(b.vessel ?? b.scene);
  const sa = ext(a.scene), sb = ext(b.scene);
  for (let k = 0; k < 3; k++) {
    for (const [x, y, label] of [[ea[k], eb[k], 'vessel'], [sa[k], sb[k], 'scene']] as const) {
      const ref = Math.max(Math.abs(x), 1e-6);
      if (Math.abs(x - y) / ref > TOL.crossFormatPct) out.push(`${label} axis ${'XYZ'[k]}: ${a.format}=${mm(x).toFixed(2)}mm vs ${b.format}=${mm(y).toFixed(2)}mm (>${TOL.crossFormatPct * 100}%)`);
    }
  }
  return out;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
