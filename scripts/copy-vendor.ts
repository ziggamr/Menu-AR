/**
 * Post-Vite client step:
 * 1. Compiles `src/client/sw.ts` -> `dist/public/sw.js`.
 * 2. Builds self-hosted `/vendor/meshopt_decoder.js` exposing `globalThis.MeshoptDecoder`
 *    so `<model-viewer>` never requests any external CDN script (§6.5 & §8.5).
 */
import { build } from 'esbuild';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

async function main(): Promise<void> {
  const pub = path.join(process.cwd(), 'dist', 'public');
  await mkdir(path.join(pub, 'vendor'), { recursive: true });

  await build({
    entryPoints: [path.join(process.cwd(), 'src', 'client', 'sw.ts')],
    outfile: path.join(pub, 'sw.js'),
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'es2022',
  });

  await build({
    stdin: {
      contents: `import { MeshoptDecoder } from 'meshoptimizer/decoder'; globalThis.MeshoptDecoder = MeshoptDecoder;`,
      resolveDir: process.cwd(),
      loader: 'js',
    },
    outfile: path.join(pub, 'vendor', 'meshopt_decoder.js'),
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'es2022',
  });

  console.log('Built dist/public/sw.js and dist/public/vendor/meshopt_decoder.js');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
