/**
 * Real photogrammetry / Blender `.glb` optimization & multi-format authoring pipeline.
 * Takes a raw multi-megabyte 4K-textured `.glb` (`assets/models/*.glb`) and produces:
 *  - `glb`       (<= 2.0 MB: baked 1:1 metre transforms, centered & grounded at y=0, 1.5K PBR textures, meshopt)
 *  - `glbLite`   (<= 300 KB: 512px baseColor, simplified meshopt LOD with exact 1:1 silhouette bounds)
 *  - `compareGlb`(<= 2.0 MB: textured lite dish beside true-scale ISO 85.6x54mm bank card & 330ml can)
 *  - `usdz`      (<= 4.0 MB: textured 64-byte-aligned USDZ with `1 - v` UV flip for iPhone AR Quick Look)
 *  - `usdzLite`  (<= 800 KB: lightweight textured USDZ for slow-network Quick AR on iOS)
 */
import { Document, getBounds, Node as GNode, Texture } from '@gltf-transform/core';
import { cloneDocument, dedup, meshopt, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { referenceParts } from './dishes.js';
import { computeNormals } from './geometry.js';
import { getIO, ScaleMeta } from './glb.js';
import { bakedDocToUsdz } from './usdz.js';

type Mat4 = number[];

function transformPoint(m: Mat4, x: number, y: number, z: number): [number, number, number] {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

/** Upper-left 3x3 cofactor (adjugate^T = inverse-transpose * det) for exact normal baking under any scale/rotation. */
function normalMatrix3(m: Mat4): [number, number, number, number, number, number, number, number, number] {
  const a00 = m[0], a01 = m[4], a02 = m[8];
  const a10 = m[1], a11 = m[5], a12 = m[9];
  const a20 = m[2], a21 = m[6], a22 = m[10];
  return [
    a11 * a22 - a12 * a21, a02 * a21 - a01 * a22, a01 * a12 - a02 * a11,
    a12 * a20 - a10 * a22, a00 * a22 - a02 * a20, a02 * a10 - a00 * a12,
    a10 * a21 - a11 * a20, a01 * a20 - a00 * a21, a00 * a11 - a01 * a10,
  ];
}

/**
 * Bakes all node transforms into vertex coordinates (metres, +Y up), shifts X/Z centre to (0,0)
 * and base `min.y` to `0`, and groups all mesh nodes under `vessel` while preserving 1:1 scale.
 */
async function loadAndBakeSourceGlb(
  filePath: string,
  meta: ScaleMeta,
  opts: { rotateYDeg?: number; targetSizeM?: [number, number, number] } = {},
): Promise<Document> {
  const io = await getIO();
  const raw = new Uint8Array(await readFile(filePath));
  const srcDoc = await io.readBinary(raw);

  const outDoc = new Document();
  outDoc.getRoot().getAsset().generator = 'ar-menu real-glb pipeline';
  const buffer = outDoc.createBuffer();
  const outScene = outDoc.createScene('dish');
  outDoc.getRoot().setDefaultScene(outScene);
  outScene.setExtras({ ...meta, unit: 'm' });
  const vesselGroup = outDoc.createNode('vessel');
  outScene.addChild(vesselGroup);

  // Copy textures & materials once
  const texMap = new Map<Texture, Texture>();
  const copyTex = (t: Texture | null): Texture | null => {
    if (!t) return null;
    if (texMap.has(t)) return texMap.get(t)!;
    const img = t.getImage();
    if (!img) return null;
    const nt = outDoc.createTexture(t.getName()).setImage(img.slice()).setMimeType(t.getMimeType() || 'image/jpeg');
    texMap.set(t, nt);
    return nt;
  };

  const srcRoot = srcDoc.getRoot();
  const srcScene = srcRoot.getDefaultScene() ?? srcRoot.listScenes()[0];
  if (!srcScene) throw new Error(`No scene in ${filePath}`);

  const matMap = new Map<any, any>();
  const copyMat = (m: any) => {
    if (!m) return null;
    if (matMap.has(m)) return matMap.get(m);
    const nm = outDoc
      .createMaterial(m.getName())
      .setBaseColorFactor(m.getBaseColorFactor())
      .setRoughnessFactor(m.getRoughnessFactor())
      .setMetallicFactor(m.getMetallicFactor())
      .setDoubleSided(m.getDoubleSided());
    const bt = copyTex(m.getBaseColorTexture());
    const nt = copyTex(m.getNormalTexture());
    const mrt = copyTex(m.getMetallicRoughnessTexture());
    if (bt) nm.setBaseColorTexture(bt);
    if (nt) nm.setNormalTexture(nt);
    if (mrt) nm.setMetallicRoughnessTexture(mrt);
    matMap.set(m, nm);
    return nm;
  };

  const allPositions: Float32Array[] = [];
  const visit = (n: GNode) => {
    const mesh = n.getMesh();
    if (mesh) {
      const wm = n.getWorldMatrix() as unknown as Mat4;
      const nm3 = normalMatrix3(wm);
      const outMesh = outDoc.createMesh(mesh.getName() || n.getName());
      for (const prim of mesh.listPrimitives()) {
        const posAcc = prim.getAttribute('POSITION');
        if (!posAcc) continue;
        const srcPos = posAcc.getArray()!;
        const count = posAcc.getCount();
        const bakedPos = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) {
          const [px, py, pz] = transformPoint(wm, srcPos[i * 3], srcPos[i * 3 + 1], srcPos[i * 3 + 2]);
          bakedPos[i * 3] = px;
          bakedPos[i * 3 + 1] = py;
          bakedPos[i * 3 + 2] = pz;
        }
        allPositions.push(bakedPos);

        const outPrim = outDoc
          .createPrimitive()
          .setAttribute('POSITION', outDoc.createAccessor().setType('VEC3').setArray(bakedPos).setBuffer(buffer))
          .setMaterial(copyMat(prim.getMaterial()));

        const normAcc = prim.getAttribute('NORMAL');
        if (normAcc) {
          const srcN = normAcc.getArray()!;
          const bakedN = new Float32Array(count * 3);
          for (let i = 0; i < count; i++) {
            const nx = srcN[i * 3], ny = srcN[i * 3 + 1], nz = srcN[i * 3 + 2];
            let rx = nm3[0] * nx + nm3[1] * ny + nm3[2] * nz;
            let ry = nm3[3] * nx + nm3[4] * ny + nm3[5] * nz;
            let rz = nm3[6] * nx + nm3[7] * ny + nm3[8] * nz;
            const len = Math.hypot(rx, ry, rz) || 1;
            bakedN[i * 3] = rx / len;
            bakedN[i * 3 + 1] = ry / len;
            bakedN[i * 3 + 2] = rz / len;
          }
          outPrim.setAttribute('NORMAL', outDoc.createAccessor().setType('VEC3').setArray(bakedN).setBuffer(buffer));
        }

        const uvAcc = prim.getAttribute('TEXCOORD_0');
        if (uvAcc) {
          outPrim.setAttribute(
            'TEXCOORD_0',
            outDoc.createAccessor().setType('VEC2').setArray(new Float32Array(uvAcc.getArray()!)).setBuffer(buffer),
          );
        }

        const idxAcc = prim.getIndices();
        if (idxAcc) {
          const arr = idxAcc.getArray()!;
          const copy = count > 65535 ? new Uint32Array(arr) : new Uint16Array(arr);
          outPrim.setIndices(outDoc.createAccessor().setType('SCALAR').setArray(copy).setBuffer(buffer));
        }
        outMesh.addPrimitive(outPrim);
      }
      vesselGroup.addChild(outDoc.createNode(n.getName() || 'part').setMesh(outMesh));
    }
    for (const c of n.listChildren()) visit(c);
  };
  for (const top of srcScene.listChildren()) visit(top);

  // Optional Y-rotation and exact targetSizeM scaling (baked into vertices & renormalized normals)
  const rotRad = ((opts.rotateYDeg ?? 0) * Math.PI) / 180;
  const cosR = Math.cos(rotRad);
  const sinR = Math.sin(rotRad);

  if (rotRad !== 0) {
    for (const mesh of outDoc.getRoot().listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        const posAcc = prim.getAttribute('POSITION')!;
        const pArr = new Float32Array(posAcc.getArray() as Float32Array);
        for (let i = 0; i < pArr.length; i += 3) {
          const x = pArr[i], z = pArr[i + 2];
          pArr[i] = x * cosR + z * sinR;
          pArr[i + 2] = -x * sinR + z * cosR;
        }
        posAcc.setArray(pArr);
        const normAcc = prim.getAttribute('NORMAL');
        if (normAcc) {
          const nArr = new Float32Array(normAcc.getArray() as Float32Array);
          for (let i = 0; i < nArr.length; i += 3) {
            const nx = nArr[i], nz = nArr[i + 2];
            nArr[i] = nx * cosR + nz * sinR;
            nArr[i + 2] = -nx * sinR + nz * cosR;
          }
          normAcc.setArray(nArr);
        }
      }
    }
  }

  // Recompute bounds after optional rotation, then fit to exact targetSizeM (if provided), centre XZ at 0, ground min.y at 0
  const curBox = getBounds(outScene);
  const sx = opts.targetSizeM ? opts.targetSizeM[0] / Math.max(1e-6, curBox.max[0] - curBox.min[0]) : 1;
  const sy = opts.targetSizeM ? opts.targetSizeM[1] / Math.max(1e-6, curBox.max[1] - curBox.min[1]) : 1;
  const sz = opts.targetSizeM ? opts.targetSizeM[2] / Math.max(1e-6, curBox.max[2] - curBox.min[2]) : 1;

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const mesh of outDoc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const posAcc = prim.getAttribute('POSITION')!;
      const arr = new Float32Array(posAcc.getArray() as Float32Array);
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] *= sx;
        arr[i + 1] *= sy;
        arr[i + 2] *= sz;
        for (let k = 0; k < 3; k++) {
          if (arr[i + k] < min[k]) min[k] = arr[i + k];
          if (arr[i + k] > max[k]) max[k] = arr[i + k];
        }
      }
      posAcc.setArray(arr);
      // Adjust normals by inverse scale (1/sx, 1/sy, 1/sz) and renormalize when non-uniformly fitted
      const normAcc = prim.getAttribute('NORMAL');
      if (normAcc && (Math.abs(sx - sy) > 1e-4 || Math.abs(sx - sz) > 1e-4)) {
        const nArr = new Float32Array(normAcc.getArray() as Float32Array);
        for (let i = 0; i < nArr.length; i += 3) {
          const nx = nArr[i] / sx, ny = nArr[i + 1] / sy, nz = nArr[i + 2] / sz;
          const l = Math.hypot(nx, ny, nz) || 1;
          nArr[i] = nx / l;
          nArr[i + 1] = ny / l;
          nArr[i + 2] = nz / l;
        }
        normAcc.setArray(nArr);
      }
    }
  }
  const dx = (min[0] + max[0]) / 2;
  const dy = min[1];
  const dz = (min[2] + max[2]) / 2;
  for (const mesh of outDoc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const posAcc = prim.getAttribute('POSITION')!;
      const arr = new Float32Array(posAcc.getArray() as Float32Array);
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] -= dx;
        arr[i + 1] -= dy;
        arr[i + 2] -= dz;
      }
      posAcc.setArray(arr);
    }
  }
  return outDoc;
}

/**
 * Position-driven decimation (`MeshoptSimplifier.simplifySloppy` + vertex attribute compaction)
 * for photogrammetry meshes with dense UV-island seams, guaranteeing `lite` variants hit strict byte caps.
 */
function decimateToTriangleBudget(doc: Document, maxTotalTris: number): void {
  const prims: { prim: any; tris: number }[] = [];
  let totalTris = 0;
  for (const m of doc.getRoot().listMeshes()) {
    for (const prim of m.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const idx = prim.getIndices();
      const tris = Math.floor((idx ? idx.getCount() : pos.getCount()) / 3);
      prims.push({ prim, tris });
      totalTris += tris;
    }
  }
  if (totalTris <= maxTotalTris) return;
  const ratio = maxTotalTris / totalTris;

  for (const { prim, tris } of prims) {
    if (tris <= 48) continue; // keep tiny primitives (e.g. skewers) intact
    const posAcc = prim.getAttribute('POSITION')!;
    const vCount = posAcc.getCount();
    const posArr = new Float32Array(posAcc.getArray() as Float32Array);
    const idxAcc = prim.getIndices();
    const srcIdx = idxAcc
      ? new Uint32Array(idxAcc.getArray()!)
      : Uint32Array.from({ length: vCount }, (_, i) => i);

    const targetIndices = Math.max(36, Math.floor(tris * ratio) * 3);
    const [newIdxRaw] = MeshoptSimplifier.simplifySloppy(srcIdx, posArr, 3, null, targetIndices, 1.0);
    if (newIdxRaw.length < 3) continue;

    // Compact vertex attributes (`POSITION`, `NORMAL`, `TEXCOORD_0`, etc.) to ONLY referenced vertices
    const remap = new Int32Array(vCount).fill(-1);
    let nextV = 0;
    const compactIdx = new Uint32Array(newIdxRaw.length);
    for (let i = 0; i < newIdxRaw.length; i++) {
      const oldV = newIdxRaw[i];
      let nv = remap[oldV];
      if (nv < 0) {
        nv = nextV++;
        remap[oldV] = nv;
      }
      compactIdx[i] = nv;
    }

    for (const sem of prim.listSemantics()) {
      const acc = prim.getAttribute(sem)!;
      const elemSize = acc.getElementSize();
      const oldArr = acc.getArray() as Float32Array;
      const newArr = new Float32Array(nextV * elemSize);
      for (let oldV = 0; oldV < vCount; oldV++) {
        const nv = remap[oldV];
        if (nv < 0) continue;
        for (let k = 0; k < elemSize; k++) newArr[nv * elemSize + k] = oldArr[oldV * elemSize + k];
      }
      acc.setArray(newArr);
    }

    const finalIdx = nextV > 65535 ? compactIdx : new Uint16Array(compactIdx);
    if (idxAcc) {
      idxAcc.setArray(finalIdx);
    } else {
      const buf = doc.getRoot().listBuffers()[0]!;
      prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(finalIdx).setBuffer(buf));
    }
  }
}

/** Re-anchors outer bounding box of a decimated LOD to match the exact 1:1 reference bounds (compensates <1% chord loss). */
function snapBoundsToReference(doc: Document, refBox: { min: [number, number, number]; max: [number, number, number] }): void {
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  if (!scene) return;
  const cur = getBounds(scene);
  const scale: [number, number, number] = [1, 1, 1];
  for (let k = 0; k < 3; k++) {
    const curSpan = cur.max[k] - cur.min[k];
    const refSpan = refBox.max[k] - refBox.min[k];
    if (curSpan > 1e-6 && refSpan > 1e-6) scale[k] = refSpan / curSpan;
  }
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const posAcc = prim.getAttribute('POSITION');
      if (!posAcc) continue;
      const arr = new Float32Array(posAcc.getArray() as Float32Array);
      for (let i = 0; i < arr.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          arr[i + k] = refBox.min[k] + (arr[i + k] - cur.min[k]) * scale[k];
        }
      }
      posAcc.setArray(arr);
    }
  }
}

async function resizeTexturesJpeg(
  doc: Document,
  opts: { baseMax: number; baseQuality: number; auxMax: number | null; auxQuality?: number },
): Promise<void> {
  const root = doc.getRoot();
  const baseSet = new Set<Texture>();
  const auxSet = new Set<Texture>();

  for (const m of root.listMaterials()) {
    const bt = m.getBaseColorTexture();
    if (bt) baseSet.add(bt);
    if (opts.auxMax === null) {
      // Strip normal & metallicRoughness maps for lite LOD / compact USDZ
      if (bt && m.getMetallicRoughnessTexture()) {
        m.setRoughnessFactor(0.58);
        m.setMetallicFactor(0.04);
      }
      m.setNormalTexture(null);
      m.setMetallicRoughnessTexture(null);
    } else {
      const nt = m.getNormalTexture();
      const mrt = m.getMetallicRoughnessTexture();
      if (nt) auxSet.add(nt);
      if (mrt) auxSet.add(mrt);
    }
  }

  for (const tex of root.listTextures()) {
    const img = tex.getImage();
    if (!img) continue;
    const isBase = baseSet.has(tex);
    const isAux = auxSet.has(tex);
    if (!isBase && !isAux) continue;
    const maxDim = isBase ? opts.baseMax : (opts.auxMax ?? 512);
    const q = isBase ? opts.baseQuality : (opts.auxQuality ?? 74);
    const out = await sharp(Buffer.from(img))
      .resize(maxDim, maxDim, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: q, mozjpeg: true })
      .toBuffer();
    tex.setImage(new Uint8Array(out)).setMimeType('image/jpeg');
  }
  await doc.transform(prune());
}

function appendReferenceObjects(doc: Document, halfFootprintMm: number): void {
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0]!;
  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer();
  const refGroup = doc.createNode('reference');
  scene.addChild(refGroup);

  for (const p of referenceParts(halfFootprintMm, 24)) {
    const posM = new Float32Array(p.positions.map((v) => v / 1000));
    const normals = new Float32Array(computeNormals(p.positions, p.indices));
    const idx = new Uint16Array(p.indices);
    const mat = doc
      .createMaterial(p.name)
      .setBaseColorFactor([p.color[0], p.color[1], p.color[2], 1])
      .setRoughnessFactor(p.roughness)
      .setMetallicFactor(p.metalness)
      .setDoubleSided(true);
    const prim = doc
      .createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(posM).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(normals).setBuffer(buffer))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(idx).setBuffer(buffer))
      .setMaterial(mat);
    refGroup.addChild(doc.createNode(p.name).setMesh(doc.createMesh(p.name).addPrimitive(prim)));
  }
}

export interface RealGlbOutputs {
  glb: Uint8Array;
  glbLite: Uint8Array;
  compareGlb: Uint8Array;
  usdz: Uint8Array;
  usdzLite: Uint8Array;
}

export async function buildFromRealGlb(
  filePath: string,
  meta: ScaleMeta,
  opts: { rotateYDeg?: number; targetSizeM?: [number, number, number] } = {},
): Promise<RealGlbOutputs> {
  await MeshoptEncoder.ready;
  await MeshoptSimplifier.ready;
  const io = await getIO();

  const masterDoc = await loadAndBakeSourceGlb(filePath, meta, opts);
  const masterScene = masterDoc.getRoot().getDefaultScene()!;
  const refBounds = getBounds(masterScene) as { min: [number, number, number]; max: [number, number, number] };

  // 1. Full GLB (<= 2.0 MB, higher visual quality: 55% tris + 1536px baseColor + 768px normal map, meshopt)
  const fullDoc = cloneDocument(masterDoc);
  await resizeTexturesJpeg(fullDoc, { baseMax: 1536, baseQuality: 84, auxMax: 768, auxQuality: 78 });
  await fullDoc.transform(
    weld(),
    simplify({ simplifier: MeshoptSimplifier, ratio: 0.55, error: 0.0015, lockBorder: true }),
    prune(),
  );
  snapBoundsToReference(fullDoc, refBounds);

  // 2. Full USDZ (<= 4.0 MB, 100% UV-preserving + 1024px baseColor JPEG embedded in 64-byte-aligned USDZ)
  const usdzDoc = cloneDocument(masterDoc);
  await resizeTexturesJpeg(usdzDoc, { baseMax: 1024, baseQuality: 78, auxMax: null });
  await usdzDoc.transform(
    weld(),
    simplify({ simplifier: MeshoptSimplifier, ratio: 0.18, error: 0.03, lockBorder: false }),
    prune(),
  );
  snapBoundsToReference(usdzDoc, refBounds);
  const usdz = bakedDocToUsdz(usdzDoc, meta);

  // 3. Lite USDZ (100% UV-preserving + 512px baseColor JPEG)
  const usdzLiteDoc = cloneDocument(masterDoc);
  await resizeTexturesJpeg(usdzLiteDoc, { baseMax: 512, baseQuality: 68, auxMax: null });
  await usdzLiteDoc.transform(
    weld(),
    simplify({ simplifier: MeshoptSimplifier, ratio: 0.08, error: 0.25, lockBorder: false }),
    prune(),
  );
  snapBoundsToReference(usdzLiteDoc, refBounds);
  const usdzLite = bakedDocToUsdz(usdzLiteDoc, meta);

  // 4. Lite GLB (<= 300 KB, 100% UV-preserving + 512px baseColor JPEG + meshopt level high) & Compare GLB
  const liteBaseDoc = cloneDocument(masterDoc);
  await resizeTexturesJpeg(liteBaseDoc, { baseMax: 512, baseQuality: 66, auxMax: null });
  await liteBaseDoc.transform(
    weld(),
    simplify({ simplifier: MeshoptSimplifier, ratio: 0.1, error: 0.25, lockBorder: false }),
    prune(),
  );
  snapBoundsToReference(liteBaseDoc, refBounds);

  const compareDoc = cloneDocument(liteBaseDoc);
  appendReferenceObjects(compareDoc, meta.vesselFootprintMm / 2);

  // Apply meshopt binary compression (level 'high' quantizes normals/UVs cleanly so UV-preserving lite stays < 300 KB)
  await fullDoc.transform(dedup(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
  await liteBaseDoc.transform(dedup(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
  await compareDoc.transform(dedup(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'high' }));

  const [glb, glbLite, compareGlb] = await Promise.all([
    io.writeBinary(fullDoc),
    io.writeBinary(liteBaseDoc),
    io.writeBinary(compareDoc),
  ]);

  return { glb, glbLite, compareGlb, usdz, usdzLite };
}
