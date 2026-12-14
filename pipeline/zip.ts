/**
 * Minimal store-only ZIP writer/reader for USDZ.
 * USDZ rules (Pixar spec): entries must be STORED (no compression) and each file's data
 * must start at a 64-byte aligned offset. The reader enforces the upload safety rules.
 */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function writeStoredZip(files: { name: string; data: Uint8Array }[], align = 64): Uint8Array {
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const enc = new TextEncoder();
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    let extraLen = 0;
    const dataStart = offset + 30 + name.length;
    const mis = dataStart % align;
    if (mis !== 0) { extraLen = align - mis; if (extraLen < 4) extraLen += align; }
    const lh = new DataView(new ArrayBuffer(30 + name.length + extraLen));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true); lh.setUint32(14, crc, true);
    lh.setUint32(18, f.data.length, true); lh.setUint32(22, f.data.length, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, extraLen, true);
    const lhBytes = new Uint8Array(lh.buffer);
    lhBytes.set(name, 30);
    if (extraLen) { lh.setUint16(30 + name.length, 0x1986, true); lh.setUint16(32 + name.length, extraLen - 4, true); }
    chunks.push(lhBytes, f.data);
    const ch = new DataView(new ArrayBuffer(46 + name.length));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0, true);
    ch.setUint16(10, 0, true); ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true); ch.setUint32(16, crc, true);
    ch.setUint32(20, f.data.length, true); ch.setUint32(24, f.data.length, true); ch.setUint16(28, name.length, true);
    ch.setUint32(42, offset, true);
    new Uint8Array(ch.buffer).set(name, 46);
    central.push(new Uint8Array(ch.buffer));
    offset += lhBytes.length + f.data.length;
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
  let p = 0; for (const c of all) { out.set(c, p); p += c.length; }
  return out;
}

export interface ZipEntry { name: string; method: number; compSize: number; size: number; dataOffset: number; crc: number }

export class ZipError extends Error {}

/** Parses the central directory and validates every entry against USDZ + safety rules. */
export function readZipEntries(buf: Uint8Array, limits = { maxEntries: 64, maxTotal: 30 * 1024 * 1024 }): ZipEntry[] {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new ZipError('not a zip (no end of central directory)');
  const count = dv.getUint16(eocd + 10, true);
  const cdOffset = dv.getUint32(eocd + 16, true);
  if (count === 0) throw new ZipError('empty archive');
  if (count > limits.maxEntries) throw new ZipError(`too many entries (${count})`);
  const entries: ZipEntry[] = [];
  let p = cdOffset; let total = 0;
  const dec = new TextDecoder('utf-8', { fatal: true });
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || dv.getUint32(p, true) !== 0x02014b50) throw new ZipError('corrupt central directory');
    const flags = dv.getUint16(p + 8, true);
    const method = dv.getUint16(p + 10, true);
    const crc = dv.getUint32(p + 16, true);
    const compSize = dv.getUint32(p + 20, true);
    const size = dv.getUint32(p + 24, true);
    const nLen = dv.getUint16(p + 28, true), eLen = dv.getUint16(p + 30, true), cLen = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nLen));
    if (flags & 1) throw new ZipError('encrypted entries not allowed');
    if (name.includes('..') || name.startsWith('/') || name.includes('\\') || /^[a-zA-Z]:/.test(name) || name.includes('\0')) throw new ZipError(`unsafe entry path: ${name}`);
    if (method !== 0 || compSize !== size) throw new ZipError(`entry not stored uncompressed: ${name}`);
    total += size;
    if (total > limits.maxTotal) throw new ZipError('archive expands beyond size limit');
    if (lho + 30 > buf.length || dv.getUint32(lho, true) !== 0x04034b50) throw new ZipError('corrupt local header');
    const dataOffset = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
    if (dataOffset + size > buf.length) throw new ZipError('entry exceeds archive bounds');
    entries.push({ name, method, compSize, size, dataOffset, crc });
    p += 46 + nLen + eLen + cLen;
  }
  return entries;
}
