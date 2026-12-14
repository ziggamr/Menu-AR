/**
 * USDZ writer & inspector:
 *  - `partsToUsdz`: converts procedural MeshPart[] (mm) -> USDZ (`metersPerUnit = 1`, `upAxis = "Y"`).
 *  - `bakedDocToUsdz`: converts a transform-baked `@gltf-transform` Document (with embedded JPEG/PNG
 *    textures, UVs flipped `1 - v` for USD/ARKit, normals, and PBR materials) -> 64-byte-aligned USDZ!
 *  - `inspectUsdz`: inspects root USDA layer + entry alignment for the automated scale gate.
 */
import type { Document, Material, Texture } from '@gltf-transform/core';
import { MeshPart, computeNormals } from './geometry.js';
import type { ScaleMeta } from './glb.js';
import { readZipEntries, writeStoredZip, ZipError } from './zip.js';

const f = (v: number) => (Math.abs(v) < 5e-7 ? '0' : v.toFixed(5).replace(/\.?0+$/, ''));
const fUv = (v: number) => v.toFixed(4).replace(/\.?0+$/, '') || '0';
const safeIdent = (s: string) => s.replace(/[^A-Za-z0-9_]/g, '_').replace(/^([0-9])/, '_$1') || 'item';

function usdaHeader(meta: ScaleMeta): string[] {
  return [
    '#usda 1.0',
    '(',
    '    customLayerData = {',
    `        string dishId = "${safeIdent(meta.dishId)}"`,
    '        string unit = "m"',
    `        int specVersion = ${meta.specVersion | 0}`,
    `        double vesselFootprintMm = ${f(meta.vesselFootprintMm)}`,
    `        double overallHeightMm = ${f(meta.overallHeightMm)}`,
    '    }',
    '    defaultPrim = "Root"',
    '    metersPerUnit = 1',
    '    upAxis = "Y"',
    ')',
    '',
    'def Xform "Root" (',
    '    assetInfo = {',
    '        string name = "dish"',
    '    }',
    '    kind = "component"',
    ')',
    '{',
    '    token preliminary:anchoring:type = "plane"',
    '    token preliminary:planeAnchoring:alignment = "horizontal"',
    '',
  ];
}

export function partsToUsdz(parts: MeshPart[], meta: ScaleMeta): Uint8Array {
  const groups = new Map<string, MeshPart[]>();
  for (const p of parts) {
    if (!groups.has(p.group)) groups.set(p.group, []);
    groups.get(p.group)!.push(p);
  }
  const L = usdaHeader(meta);
  for (const [g, list] of groups) {
    L.push(`    def Xform "${safeIdent(g)}"`, '    {');
    for (const p of list) {
      const id = safeIdent(p.name);
      const n = computeNormals(p.positions, p.indices);
      const pts: string[] = [];
      const nrm: string[] = [];
      for (let i = 0; i < p.positions.length; i += 3) {
        pts.push(`(${f(p.positions[i] / 1000)}, ${f(p.positions[i + 1] / 1000)}, ${f(p.positions[i + 2] / 1000)})`);
        nrm.push(`(${f(n[i])}, ${f(n[i + 1])}, ${f(n[i + 2])})`);
      }
      L.push(`        def Mesh "${id}" (`, '            prepend apiSchemas = ["MaterialBindingAPI"]', '        )', '        {');
      L.push(`            int[] faceVertexCounts = [${new Array(p.indices.length / 3).fill(3).join(', ')}]`);
      L.push(`            int[] faceVertexIndices = [${p.indices.join(', ')}]`);
      L.push(`            rel material:binding = </Root/Materials/m_${id}>`);
      L.push(`            normal3f[] normals = [${nrm.join(', ')}] (`, '                interpolation = "vertex"', '            )');
      L.push(`            point3f[] points = [${pts.join(', ')}]`);
      L.push('            uniform token subdivisionScheme = "none"', '            uniform bool doubleSided = 1', '        }');
    }
    L.push('    }', '');
  }
  L.push('    def Scope "Materials"', '    {');
  for (const p of parts) {
    const id = safeIdent(p.name);
    L.push(
      `        def Material "m_${id}"`,
      '        {',
      `            token outputs:surface.connect = </Root/Materials/m_${id}/PreviewSurface.outputs:surface>`,
      '            def Shader "PreviewSurface"',
      '            {',
      '                uniform token info:id = "UsdPreviewSurface"',
      `                color3f inputs:diffuseColor = (${f(p.color[0])}, ${f(p.color[1])}, ${f(p.color[2])})`,
      `                float inputs:roughness = ${f(p.roughness)}`,
      `                float inputs:metallic = ${f(p.metalness)}`,
      `                float inputs:opacity = ${f(p.opacity ?? 1)}`,
      '                token outputs:surface',
      '            }',
      '        }',
    );
  }
  L.push('    }', '}', '');
  const usda = new TextEncoder().encode(L.join('\n'));
  return writeStoredZip([{ name: 'dish.usda', data: usda }]);
}

/**
 * Converts a transform-baked glTF Document (all meshes grouped under top-level group nodes
 * such as `vessel`, coordinates in metres, JPEG/PNG textures) into a textured USDZ archive.
 */
export function bakedDocToUsdz(doc: Document, meta: ScaleMeta): Uint8Array {
  const root = doc.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  if (!scene) throw new Error('Document has no scene');

  const texFiles: { name: string; data: Uint8Array }[] = [];
  const texPathMap = new Map<Texture, string>();
  const registerTex = (tex: Texture | null): string | null => {
    if (!tex) return null;
    if (texPathMap.has(tex)) return texPathMap.get(tex)!;
    const img = tex.getImage();
    if (!img) return null;
    const ext = tex.getMimeType() === 'image/png' ? 'png' : 'jpg';
    const fileName = `textures/tex_${texFiles.length}.${ext}`;
    texFiles.push({ name: fileName, data: img });
    texPathMap.set(tex, fileName);
    return fileName;
  };

  const materials = new Map<Material | null, string>();
  const getMatId = (mat: Material | null): string => {
    if (materials.has(mat)) return materials.get(mat)!;
    const id = `mat_${materials.size}`;
    materials.set(mat, id);
    if (mat) {
      registerTex(mat.getBaseColorTexture());
      registerTex(mat.getNormalTexture());
    }
    return id;
  };

  const L = usdaHeader(meta);
  let primSeq = 0;

  for (const groupNode of scene.listChildren()) {
    const groupName = safeIdent(groupNode.getName() || 'vessel');
    L.push(`    def Xform "${groupName}"`, '    {');
    const meshNodes = groupNode.getMesh() ? [groupNode] : groupNode.listChildren();
    for (const mn of meshNodes) {
      const mesh = mn.getMesh();
      if (!mesh) continue;
      for (const prim of mesh.listPrimitives()) {
        const posAcc = prim.getAttribute('POSITION');
        if (!posAcc) continue;
        const posArr = posAcc.getArray()!;
        const normArr = prim.getAttribute('NORMAL')?.getArray() ?? null;
        const uvArr = prim.getAttribute('TEXCOORD_0')?.getArray() ?? null;
        const idxAcc = prim.getIndices();
        const vertCount = posAcc.getCount();
        const idxArr = idxAcc?.getArray() ?? Uint32Array.from({ length: vertCount }, (_, i) => i);
        const matId = getMatId(prim.getMaterial());
        const meshId = `m_${primSeq++}_${safeIdent(mn.getName() || mesh.getName() || 'part')}`;

        const pts: string[] = new Array(vertCount);
        for (let i = 0; i < vertCount; i++) {
          pts[i] = `(${f(posArr[i * 3])}, ${f(posArr[i * 3 + 1])}, ${f(posArr[i * 3 + 2])})`;
        }

        L.push(`        def Mesh "${meshId}" (`, '            prepend apiSchemas = ["MaterialBindingAPI"]', '        )', '        {');
        L.push(`            int[] faceVertexCounts = [${new Array(Math.floor(idxArr.length / 3)).fill(3).join(', ')}]`);
        L.push(`            int[] faceVertexIndices = [${Array.from(idxArr).join(', ')}]`);
        L.push(`            rel material:binding = </Root/Materials/${matId}>`);

        if (normArr && normArr.length >= vertCount * 3) {
          const nrm: string[] = new Array(vertCount);
          for (let i = 0; i < vertCount; i++) {
            nrm[i] = `(${f(normArr[i * 3])}, ${f(normArr[i * 3 + 1])}, ${f(normArr[i * 3 + 2])})`;
          }
          L.push(`            normal3f[] normals = [${nrm.join(', ')}] (`, '                interpolation = "vertex"', '            )');
        }

        L.push(`            point3f[] points = [${pts.join(', ')}]`);

        if (uvArr && uvArr.length >= vertCount * 2) {
          const uvs: string[] = new Array(vertCount);
          for (let i = 0; i < vertCount; i++) {
            // glTF UV origin is top-left; USD/ARKit UV origin is bottom-left -> flip V (1 - v)
            uvs[i] = `(${fUv(uvArr[i * 2])}, ${fUv(1 - uvArr[i * 2 + 1])})`;
          }
          L.push(
            `            texCoord2f[] primvars:st = [${uvs.join(', ')}] (`,
            '                interpolation = "vertex"',
            '            )',
          );
        }

        L.push('            uniform token subdivisionScheme = "none"', '            uniform bool doubleSided = 1', '        }');
      }
    }
    L.push('    }', '');
  }

  L.push('    def Scope "Materials"', '    {');
  for (const [mat, matId] of materials) {
    const bc = mat ? mat.getBaseColorFactor() : [0.8, 0.8, 0.8, 1];
    const baseTexPath = mat ? registerTex(mat.getBaseColorTexture()) : null;
    const normTexPath = mat ? registerTex(mat.getNormalTexture()) : null;
    // When metallicRoughnessTexture was stripped for USDZ simplicity, default food surface to natural satin roughness (0.55, non-metallic)
    const hasOrigMrTex = Boolean(mat?.getMetallicRoughnessTexture());
    const rough = mat ? (baseTexPath && !hasOrigMrTex ? Math.min(mat.getRoughnessFactor(), 0.58) : mat.getRoughnessFactor()) : 0.6;
    const metal = mat ? (baseTexPath && !hasOrigMrTex ? 0.04 : mat.getMetallicFactor()) : 0;

    L.push(`        def Material "${matId}"`, '        {');
    L.push(`            token outputs:surface.connect = </Root/Materials/${matId}/PreviewSurface.outputs:surface>`);
    L.push('            def Shader "PreviewSurface"', '            {');
    L.push('                uniform token info:id = "UsdPreviewSurface"');
    if (baseTexPath) {
      L.push(`                color3f inputs:diffuseColor.connect = </Root/Materials/${matId}/BaseColorTex.outputs:rgb>`);
    } else {
      L.push(`                color3f inputs:diffuseColor = (${f(bc[0])}, ${f(bc[1])}, ${f(bc[2])})`);
    }
    if (normTexPath) {
      L.push(`                normal3f inputs:normal.connect = </Root/Materials/${matId}/NormalTex.outputs:rgb>`);
    }
    L.push(`                float inputs:roughness = ${f(rough)}`);
    L.push(`                float inputs:metallic = ${f(metal)}`);
    L.push(`                float inputs:opacity = ${f(bc[3] ?? 1)}`);
    L.push('                token outputs:surface', '            }');

    if (baseTexPath || normTexPath) {
      L.push(
        '            def Shader "PrimvarSt"',
        '            {',
        '                uniform token info:id = "UsdPrimvarReader_float2"',
        '                token inputs:varname = "st"',
        '                float2 outputs:result',
        '            }',
      );
    }
    if (baseTexPath) {
      L.push(
        '            def Shader "BaseColorTex"',
        '            {',
        '                uniform token info:id = "UsdUVTexture"',
        `                asset inputs:file = @${baseTexPath}@`,
        '                token inputs:sourceColorSpace = "sRGB"',
        '                token inputs:wrapS = "repeat"',
        '                token inputs:wrapT = "repeat"',
        `                float2 inputs:st.connect = </Root/Materials/${matId}/PrimvarSt.outputs:result>`,
        '                float3 outputs:rgb',
        '            }',
      );
    }
    if (normTexPath) {
      L.push(
        '            def Shader "NormalTex"',
        '            {',
        '                uniform token info:id = "UsdUVTexture"',
        `                asset inputs:file = @${normTexPath}@`,
        '                token inputs:sourceColorSpace = "raw"',
        '                float4 inputs:scale = (2, 2, 2, 1)',
        '                float4 inputs:bias = (-1, -1, -1, 0)',
        '                token inputs:wrapS = "repeat"',
        '                token inputs:wrapT = "repeat"',
        `                float2 inputs:st.connect = </Root/Materials/${matId}/PrimvarSt.outputs:result>`,
        '                float3 outputs:rgb',
        '            }',
      );
    }
    L.push('        }');
  }
  L.push('    }', '}', '');

  const usda = new TextEncoder().encode(L.join('\n'));
  return writeStoredZip([{ name: 'dish.usda', data: usda }, ...texFiles]);
}

export interface UsdzInspection {
  metersPerUnit: number;
  upAxis: string;
  customLayerData: Record<string, string>;
  groups: Record<string, { min: [number, number, number]; max: [number, number, number] }>; // metres
  scene: { min: [number, number, number]; max: [number, number, number] };
  hasXformOps: boolean;
  hasExternalRefs: boolean;
}

export function inspectUsdz(buf: Uint8Array): UsdzInspection {
  const entries = readZipEntries(buf);
  const entryNames = new Set(entries.map((e) => e.name));
  const first = entries[0];
  if (!/\.(usda|usdc)$/i.test(first.name)) throw new ZipError('first entry must be the root USD layer (.usda/.usdc)');
  for (const e of entries) {
    if (e.dataOffset % 64 !== 0) throw new ZipError(`entry not 64-byte aligned: ${e.name}`);
    if (!/\.(usda|usdc|usd|png|jpe?g|m4a|mp3|wav)$/i.test(e.name)) throw new ZipError(`disallowed file type in usdz: ${e.name}`);
  }
  if (/\.usdc$/i.test(first.name)) throw new ZipError('binary usdc root layer: validate with OpenUSD usdchecker');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(buf.subarray(first.dataOffset, first.dataOffset + first.size));
  if (!text.startsWith('#usda 1.0')) throw new ZipError('root layer is not a USDA file');
  const mpu = Number(/metersPerUnit\s*=\s*([0-9.eE+-]+)/.exec(text)?.[1] ?? NaN);
  const upAxis = /upAxis\s*=\s*"([XYZ])"/.exec(text)?.[1] ?? '';
  const customLayerData: Record<string, string> = {};
  const cld = /customLayerData\s*=\s*\{([\s\S]*?)\}/.exec(text)?.[1] ?? '';
  for (const m of cld.matchAll(/^\s*\w+\s+(\w+)\s*=\s*"?([^"\n]*)"?\s*$/gm)) customLayerData[m[1]] = m[2];

  // Every @asset@ reference inside the USDA MUST exist inside the USDZ zip (no external URLs/paths!)
  let hasExternalRefs = /(references|payload)\s*=\s*@/.test(text);
  for (const am of text.matchAll(/@([^@\n]+)@/g)) {
    const ref = am[1].trim();
    if (!entryNames.has(ref)) hasExternalRefs = true;
  }

  const groups: UsdzInspection['groups'] = {};
  const scene = {
    min: [Infinity, Infinity, Infinity] as [number, number, number],
    max: [-Infinity, -Infinity, -Infinity] as [number, number, number],
  };
  const stack: string[] = [];
  let pending: string | null = null;
  for (const line of text.split('\n')) {
    const def = /^\s*def\s+\w+\s+"([^"]+)"/.exec(line);
    if (def) pending = def[1];
    const t = line.trim();
    if (t === '{' || (t.endsWith('{') && !t.includes('='))) {
      stack.push(pending ?? '?');
      pending = null;
      continue;
    }
    if (t === '}') {
      stack.pop();
      continue;
    }
    const pm = /point3f\[\]\s+points\s*=\s*\[(.*)\]/.exec(line);
    if (pm && Number.isFinite(mpu)) {
      const group = stack[1] ?? '?';
      const nums = pm[1].match(/-?[0-9.]+(?:e[-+]?\d+)?/gi)?.map(Number) ?? [];
      const g = (groups[group] ??= {
        min: [Infinity, Infinity, Infinity],
        max: [-Infinity, -Infinity, -Infinity],
      });
      for (let i = 0; i + 2 < nums.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          const v = nums[i + k] * mpu;
          g.min[k] = Math.min(g.min[k], v);
          g.max[k] = Math.max(g.max[k], v);
          scene.min[k] = Math.min(scene.min[k], v);
          scene.max[k] = Math.max(scene.max[k], v);
        }
      }
    }
  }
  return {
    metersPerUnit: mpu,
    upAxis,
    customLayerData,
    groups,
    scene,
    hasXformOps: /xformOp:/.test(text),
    hasExternalRefs,
  };
}
