/**
 * Upload / asset validation (magic bytes, size caps, structure). Runs before any parser
 * touches the content and again at publish time.
 */
import { readZipEntries, ZipError } from './zip.js';

export const LIMITS = {
  glbUpload: 5 * 1024 * 1024,
  usdzUpload: 10 * 1024 * 1024,
  imageUpload: 8 * 1024 * 1024,
  // published budgets (CI caps from the spec §6.2)
  glbFull: 2 * 1024 * 1024,
  glbLite: 300 * 1024,
  usdzFull: 4 * 1024 * 1024,
  usdzLite: 2400 * 1024,
  poster: 50 * 1024,
  thumb: 35 * 1024,
};

export class ValidationError extends Error {}

export function sniffGlb(buf: Uint8Array, maxBytes = LIMITS.glbUpload): { json: any } {
  if (buf.length > maxBytes) throw new ValidationError(`GLB exceeds ${maxBytes} bytes`);
  if (buf.length < 20) throw new ValidationError('GLB too small');
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new ValidationError('not a GLB (bad magic)');
  if (dv.getUint32(4, true) !== 2) throw new ValidationError('unsupported glTF version');
  if (dv.getUint32(8, true) !== buf.length) throw new ValidationError('GLB length header mismatch (truncated or polyglot file)');
  const jsonLen = dv.getUint32(12, true);
  if (dv.getUint32(16, true) !== 0x4e4f534a) throw new ValidationError('first GLB chunk must be JSON');
  if (20 + jsonLen > buf.length) throw new ValidationError('JSON chunk exceeds file');
  let json: any;
  try { json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buf.subarray(20, 20 + jsonLen))); } catch { throw new ValidationError('invalid JSON chunk'); }
  for (const b of json.buffers ?? []) if (b.uri !== undefined) throw new ValidationError('external buffer URIs are not allowed');
  for (const im of json.images ?? []) {
    if (im.uri !== undefined) throw new ValidationError('external/data image URIs are not allowed; embed via bufferView');
    if (im.mimeType && !['image/png', 'image/jpeg', 'image/webp', 'image/ktx2'].includes(im.mimeType)) throw new ValidationError(`image mime ${im.mimeType} not allowed`);
  }
  if ((json.animations ?? []).length) throw new ValidationError('animations are not allowed');
  if ((json.skins ?? []).length) throw new ValidationError('skins are not allowed');
  const allowedExt = new Set(['EXT_meshopt_compression', 'KHR_mesh_quantization', 'EXT_texture_webp', 'KHR_texture_basisu', 'KHR_materials_emissive_strength', 'KHR_texture_transform']);
  for (const e of json.extensionsUsed ?? []) if (!allowedExt.has(e)) throw new ValidationError(`extension ${e} not allowed`);
  return { json };
}

export function sniffUsdz(buf: Uint8Array, maxBytes = LIMITS.usdzUpload): void {
  if (buf.length > maxBytes) throw new ValidationError(`USDZ exceeds ${maxBytes} bytes`);
  if (!(buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04)) throw new ValidationError('not a USDZ (bad zip magic)');
  try {
    const entries = readZipEntries(buf, { maxEntries: 64, maxTotal: maxBytes * 3 });
    if (!/\.(usda|usdc)$/i.test(entries[0].name)) throw new ValidationError('first entry must be a .usda/.usdc layer');
    for (const e of entries) if (e.dataOffset % 64 !== 0) throw new ValidationError(`entry ${e.name} not 64-byte aligned`);
  } catch (e) {
    if (e instanceof ZipError) throw new ValidationError(e.message);
    throw e;
  }
}

export function sniffImage(buf: Uint8Array, maxBytes = LIMITS.imageUpload): 'webp' | 'png' | 'jpeg' {
  if (buf.length > maxBytes) throw new ValidationError(`image exceeds ${maxBytes} bytes`);
  const head = new TextDecoder('latin1').decode(buf.subarray(0, 64)).toLowerCase();
  if (head.includes('<svg') || head.includes('<?xml') || head.includes('<html') || head.includes('<script')) throw new ValidationError('SVG/HTML content is not allowed');
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (head.startsWith('riff') && head.slice(8, 12) === 'webp') return 'webp';
  throw new ValidationError('unsupported image type');
}
