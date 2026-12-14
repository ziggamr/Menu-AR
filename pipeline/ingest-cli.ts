/**
 * Quarantine -> Publish ingestion CLI (`npm run ingest -- --restaurant demo-bistro --dish margherita-pizza --glb path.glb --usdz path.usdz`).
 * Used when bringing real photogrammetry exports from Blender/Meshroom into production.
 * Rejects any file that fails magic-byte sniffing, Khronos glTF validation, size caps, or DishSpec scale checks.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import validator from 'gltf-validator';
import { RestaurantSource } from '../src/shared/schema.js';
import { crossCheck, measureGlb, measureUsdz, verifyAgainstSpec } from './scale.js';
import { LIMITS, sniffGlb, sniffUsdz } from './validate.js';

function arg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 ? process.argv[idx + 1] : undefined;
}

async function main(): Promise<void> {
  const restSlug = arg('--restaurant');
  const dishSlug = arg('--dish');
  const glbPath = arg('--glb');
  const usdzPath = arg('--usdz');
  if (!restSlug || !dishSlug || !glbPath || !usdzPath) {
    console.error('Usage: npm run ingest -- --restaurant <slug> --dish <slug> --glb <file.glb> --usdz <file.usdz>');
    process.exit(2);
  }
  const restRaw = JSON.parse(await readFile(path.join(process.cwd(), 'data', 'restaurants', `${restSlug}.json`), 'utf8'));
  const rest = RestaurantSource.parse(restRaw);
  const dish = rest.dishes.find((d) => d.slug === dishSlug);
  if (!dish) throw new Error(`Dish "${dishSlug}" not found in ${restSlug}`);

  const glb = new Uint8Array(await readFile(glbPath));
  const usdz = new Uint8Array(await readFile(usdzPath));

  sniffGlb(glb, LIMITS.glbFull);
  sniffUsdz(usdz, LIMITS.usdzFull);
  const report = await validator.validateBytes(glb);
  if (report.issues.numErrors > 0) throw new Error(`glTF-Validator errors: ${report.issues.numErrors}`);

  const mGlb = await measureGlb(glb);
  const mUsdz = measureUsdz(usdz);
  const rGlb = verifyAgainstSpec(mGlb, dish.spec);
  const rUsdz = verifyAgainstSpec(mUsdz, dish.spec);
  const cross = crossCheck(mGlb, mUsdz);

  if (!rGlb.ok || !rUsdz.ok || cross.length) {
    console.error('Scale verification FAILED:', { glb: rGlb.failures, usdz: rUsdz.failures, cross });
    process.exit(1);
  }
  console.log('Quarantine validation + scale check PASSED:', rGlb.measured);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
