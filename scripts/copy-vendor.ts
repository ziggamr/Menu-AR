/**
 * Post-Vite client step:
 * 1. Compiles `src/client/sw.ts` -> `dist/public/sw.js` (ES2018).
 * 2. Builds self-hosted `/vendor/meshopt_decoder.js` with BOTH fast WASM MeshoptDecoder
 *    AND pure-JS fallback (`meshopt_decoder_reference.js`) so older Huawei / Android / iOS
 *    browsers without WASM SIMD or Bulk-Memory still decode `.glb` models 100% reliably.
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
    target: 'es2018',
  });

  const universalDecoderEntry = `
import { MeshoptDecoder as WasmDecoder } from 'meshoptimizer/decoder';
import { MeshoptDecoder as RefDecoder } from './node_modules/meshoptimizer/meshopt_decoder_reference.js';

function wrapJsFallback() {
  RefDecoder.decodeGltfBufferAsync = function(count, size, source, mode, filter) {
    return Promise.resolve().then(function() {
      var target = new Uint8Array(count * size);
      if (mode === 'ATTRIBUTES') RefDecoder.decodeVertexBuffer(target, count, size, source, filter);
      else if (mode === 'TRIANGLES') RefDecoder.decodeIndexBuffer(target, count, size, source);
      else if (mode === 'INDICES') RefDecoder.decodeIndexSequence(target, count, size, source);
      return target;
    });
  };
  RefDecoder.decodeGltfBuffer = function(target, count, size, source, mode, filter) {
    if (mode === 'ATTRIBUTES') RefDecoder.decodeVertexBuffer(target, count, size, source, filter);
    else if (mode === 'TRIANGLES') RefDecoder.decodeIndexBuffer(target, count, size, source);
    else if (mode === 'INDICES') RefDecoder.decodeIndexSequence(target, count, size, source);
  };
  return RefDecoder;
}

(function() {
  var g = typeof window !== 'undefined' ? window : typeof self !== 'undefined' ? self : {};
  if (!WasmDecoder || !WasmDecoder.supported || !WasmDecoder.ready) {
    g.MeshoptDecoder = wrapJsFallback();
    return;
  }
  var active = WasmDecoder;
  var safeReady = Promise.resolve(WasmDecoder.ready).catch(function() {
    active = wrapJsFallback();
  });
  g.MeshoptDecoder = {
    supported: true,
    ready: safeReady,
    decodeGltfBufferAsync: function(count, size, source, mode, filter) {
      return safeReady.then(function() {
        return active.decodeGltfBufferAsync(count, size, source, mode, filter);
      });
    },
    decodeGltfBuffer: function(target, count, size, source, mode, filter) {
      return active.decodeGltfBuffer(target, count, size, source, mode, filter);
    }
  };
})();
`;

  await build({
    stdin: {
      contents: universalDecoderEntry,
      resolveDir: process.cwd(),
      loader: 'js',
    },
    outfile: path.join(pub, 'vendor', 'meshopt_decoder.js'),
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'es2018',
  });

  console.log('Built ES2018 dist/public/sw.js and universal dist/public/vendor/meshopt_decoder.js (WASM + JS fallback)');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
