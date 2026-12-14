/**
 * MeshPart[] (mm) -> glTF 2.0 binary (metres, +Y up), meshopt-compressed.
 */
import { Document, NodeIO, Node as GNode } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt, dedup, prune } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import { MeshPart, computeNormals } from './geometry.js';

export interface ScaleMeta { dishId: string; vesselFootprintMm: number; overallHeightMm: number; specVersion: number }

let ioPromise: Promise<NodeIO> | null = null;
export function getIO(): Promise<NodeIO> {
  ioPromise ??= (async () => {
    await MeshoptEncoder.ready;
    await MeshoptDecoder.ready;
    return new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
      'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder,
    });
  })();
  return ioPromise;
}

export async function partsToGlb(parts: MeshPart[], meta: ScaleMeta, opts: { compress?: boolean } = {}): Promise<Uint8Array> {
  const doc = new Document();
  doc.getRoot().getAsset().generator = 'ar-menu asset pipeline';
  const buffer = doc.createBuffer();
  const scene = doc.createScene('dish');
  scene.setExtras({ ...meta, unit: 'm' });
  const groups = new Map<string, GNode>();

  for (const p of parts) {
    let g = groups.get(p.group);
    if (!g) { g = doc.createNode(p.group); scene.addChild(g); groups.set(p.group, g); }
    const posM = new Float32Array(p.positions.map((v) => v / 1000));
    const normals = new Float32Array(computeNormals(p.positions, p.indices));
    const idx = p.positions.length / 3 > 65535 ? new Uint32Array(p.indices) : new Uint16Array(p.indices);
    const mat = doc.createMaterial(p.name)
      .setBaseColorFactor([p.color[0], p.color[1], p.color[2], p.opacity ?? 1])
      .setRoughnessFactor(p.roughness).setMetallicFactor(p.metalness)
      .setDoubleSided(true);
    if (p.opacity !== undefined && p.opacity < 1) mat.setAlphaMode('BLEND');
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(posM).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(normals).setBuffer(buffer))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(idx).setBuffer(buffer))
      .setMaterial(mat);
    const mesh = doc.createMesh(p.name).addPrimitive(prim);
    g.addChild(doc.createNode(p.name).setMesh(mesh));
  }
  const io = await getIO();
  if (opts.compress !== false) {
    await doc.transform(dedup(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  }
  return io.writeBinary(doc);
}
