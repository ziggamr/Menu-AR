/**
 * Full asset generation + verification + publishing pipeline (`npm run assets`).
 * Supports BOTH real textured photogrammetry/Blender `.glb` models (`dish.sourceGlb`)
 * AND procedural fallback builders (`pipeline/dishes.ts`).
 * Every generated variant (`glb`, `glbLite`, `compareGlb`, `usdz`, `usdzLite`, `thumb`, `poster`, `topDown`)
 * must pass magic-byte sniffing, Khronos `gltf-validator`, hard byte budgets, and the 1:1 `DishSpec` scale gate.
 */
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import validator from 'gltf-validator';
import {
  AssetRef, PublishedDishAssets, PublishedManifest, RestaurantSource,
} from '../src/shared/schema.js';
import { buildDish, referenceParts } from './dishes.js';
import { partsToGlb, ScaleMeta } from './glb.js';
import { buildFromRealGlb } from './importRealGlb.js';
import { renderHeroWebp, renderTopDownWebp } from './render.js';
import { GlbStudioRenderer } from './renderGlbWebgl.js';
import { crossCheck, measureGlb, measureUsdz, verifyAgainstSpec } from './scale.js';
import { partsToUsdz } from './usdz.js';
import { LIMITS, sniffGlb, sniffImage, sniffUsdz } from './validate.js';

const ROOT = process.cwd();
const DATA_DIR = path.join(ROOT, 'data', 'restaurants');
const OUT_PUBLIC = path.join(ROOT, 'dist', 'public');
const MANIFEST_PATH = path.join(ROOT, 'data', 'published-manifest.json');

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

async function writeAsset(kind: 'm' | 'p', slug: string, suffix: string, ext: 'glb' | 'usdz' | 'webp', bytes: Uint8Array): Promise<AssetRef> {
  const fullHash = sha256(bytes);
  const h12 = fullHash.slice(0, 12);
  const file = `${h12}${suffix}.${ext}`;
  const rel = `/a/${kind}/${slug}/${file}`;
  const disk = path.join(OUT_PUBLIC, 'a', kind, slug, file);
  await mkdir(path.dirname(disk), { recursive: true });
  await writeFile(disk, bytes);
  return AssetRef.parse({ path: rel, bytes: bytes.length, sha256: fullHash });
}

async function validateKhronosGlb(label: string, bytes: Uint8Array): Promise<void> {
  const report = await validator.validateBytes(bytes);
  if (report.issues.numErrors > 0) {
    const msgs = report.issues.messages.filter((m: any) => m.severity === 0).map((m: any) => m.message).join('; ');
    throw new Error(`Khronos glTF-Validator failed on ${label}: ${msgs}`);
  }
}

async function main(): Promise<void> {
  await rm(path.join(OUT_PUBLIC, 'a'), { recursive: true, force: true });
  const files = (await readdir(DATA_DIR)).filter((f) => f.endsWith('.json'));
  const publishedDishes: Record<string, PublishedDishAssets> = {};
  const studio = new GlbStudioRenderer();

  try {
    for (const file of files) {
      const raw = JSON.parse(await readFile(path.join(DATA_DIR, file), 'utf8'));
      const restaurant = RestaurantSource.parse(raw);

      for (const dish of restaurant.dishes) {
        if (publishedDishes[dish.slug]) continue;
        const meta: ScaleMeta = {
          dishId: dish.slug,
          vesselFootprintMm: dish.spec.vessel.maxFootprintMm,
          overallHeightMm: dish.spec.overallHeightMm,
          specVersion: 1,
        };

        let glb: Uint8Array;
        let glbLite: Uint8Array;
        let compareGlb: Uint8Array;
        let usdz: Uint8Array;
        let usdzLite: Uint8Array;
        let thumb: Uint8Array;
        let poster: Uint8Array;
        let topDown: Uint8Array;

        if (dish.sourceGlb) {
          const srcPath = path.join(ROOT, dish.sourceGlb);
          const built = await buildFromRealGlb(srcPath, meta, {
            rotateYDeg: dish.rotateYDeg,
            targetSizeM: dish.targetSizeM,
          });
          glb = built.glb;
          glbLite = built.glbLite;
          compareGlb = built.compareGlb;
          usdz = built.usdz;
          usdzLite = built.usdzLite;
          const renders = await studio.renderAll(glb, dish.spec.vessel.maxFootprintMm);
          thumb = renders.thumb;
          poster = renders.poster;
          topDown = renders.topDown;
        } else {
          const fullParts = buildDish(dish.slug, 64);
          const liteParts = buildDish(dish.slug, 24);
          const compareParts = [...liteParts, ...referenceParts(dish.spec.vessel.maxFootprintMm / 2, 24)];
          [glb, glbLite, compareGlb] = await Promise.all([
            partsToGlb(fullParts, meta),
            partsToGlb(liteParts, meta),
            partsToGlb(compareParts, meta),
          ]);
          usdz = partsToUsdz(fullParts, meta);
          usdzLite = partsToUsdz(liteParts, meta);
          [thumb, poster, topDown] = await Promise.all([
            renderHeroWebp(fullParts, 480, 360, 78),
            renderHeroWebp(fullParts, 640, 480, 80),
            renderTopDownWebp(fullParts, dish.spec.vessel.maxFootprintMm, 640, 480),
          ]);
        }

        // 1. Sniff & structural validation + hard budget checks
        sniffGlb(glb, LIMITS.glbFull);
        sniffGlb(glbLite, LIMITS.glbLite);
        sniffGlb(compareGlb, LIMITS.glbFull);
        sniffUsdz(usdz, LIMITS.usdzFull);
        sniffUsdz(usdzLite, LIMITS.usdzLite);
        sniffImage(thumb, LIMITS.thumb);
        sniffImage(poster, LIMITS.poster);
        sniffImage(topDown, LIMITS.poster * 2);

        await Promise.all([
          validateKhronosGlb(`${dish.slug} full`, glb),
          validateKhronosGlb(`${dish.slug} lite`, glbLite),
          validateKhronosGlb(`${dish.slug} compare`, compareGlb),
        ]);

        // 2. Automated scale gate across all 4 variants + cross-format consistency
        const [mGlb, mGlbLite] = await Promise.all([measureGlb(glb), measureGlb(glbLite)]);
        const mUsdz = measureUsdz(usdz);
        const mUsdzLite = measureUsdz(usdzLite);

        for (const [label, m] of [['glb-full', mGlb], ['glb-lite', mGlbLite], ['usdz-full', mUsdz], ['usdz-lite', mUsdzLite]] as const) {
          const rep = verifyAgainstSpec(m, dish.spec);
          if (!rep.ok) throw new Error(`Scale gate FAILED for ${dish.slug} (${label}): ${rep.failures.join('; ')}`);
        }
        const crossErrors = [
          ...crossCheck(mGlb, mUsdz),
          ...crossCheck(mGlb, mGlbLite),
          ...crossCheck(mUsdz, mUsdzLite),
        ];
        if (crossErrors.length) throw new Error(`Cross-format scale mismatch for ${dish.slug}: ${crossErrors.join('; ')}`);

        const repFull = verifyAgainstSpec(mGlb, dish.spec);

        // 3. Publish under content-hashed keys
        const [refGlb, refGlbLite, refCompare, refUsdz, refUsdzLite, refPoster, refThumb, refTop] = await Promise.all([
          writeAsset('m', dish.slug, '', 'glb', glb),
          writeAsset('m', dish.slug, '-lite', 'glb', glbLite),
          writeAsset('m', dish.slug, '-compare', 'glb', compareGlb),
          writeAsset('m', dish.slug, '', 'usdz', usdz),
          writeAsset('m', dish.slug, '-lite', 'usdz', usdzLite),
          writeAsset('p', dish.slug, '-poster', 'webp', poster),
          writeAsset('p', dish.slug, '-thumb', 'webp', thumb),
          writeAsset('p', dish.slug, '-top', 'webp', topDown),
        ]);

        publishedDishes[dish.slug] = PublishedDishAssets.parse({
          glb: refGlb, glbLite: refGlbLite, usdz: refUsdz, usdzLite: refUsdzLite,
          compareGlb: refCompare, poster: refPoster, thumb: refThumb, topDown: refTop,
          scaleVerified: true,
          verifiedAt: new Date().toISOString(),
          measured: repFull.measured,
        });

        console.log(
          `[ok] ${dish.slug.padEnd(18)} footprint=${repFull.measured.footprintMm}mm height=${repFull.measured.overallHeightMm}mm | ` +
            `glb=${(glb.length / 1024).toFixed(1)}KB lite=${(glbLite.length / 1024).toFixed(1)}KB usdz=${(usdz.length / 1024).toFixed(1)}KB thumb=${(thumb.length / 1024).toFixed(1)}KB`,
        );
      }
    }
  } finally {
    await studio.close();
  }

  const manifest = PublishedManifest.parse({
    version: 1,
    generatedAt: new Date().toISOString(),
    dishes: publishedDishes,
  });
  await writeFile(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Published ${Object.keys(publishedDishes).length} scale-verified dishes -> ${MANIFEST_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
