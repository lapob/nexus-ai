/**
 * @module web/zip
 * @description Archivi ZIP dei documenti d'ufficio, senza librerie: si leggono le parti che servono e si riscrive il file
 * copiando le altre byte per byte, così immagini, caratteri e tutto ciò che non si tocca restano identici.
 */

// #region Lettura

export interface Entry { name: string; method: number; flags: number; crc: number; size: number; raw: Uint8Array<ArrayBuffer>; time: number }
export type Archive = Entry[];

/** Una parte di testo che si espande oltre questo limite è un archivio costruito male, non un documento. */
const MAX_PART = 80 * 1024 * 1024;
const broken = () => new Error('Il file è danneggiato o protetto da password.');

export function readZip(bytes: Uint8Array<ArrayBuffer>): Archive {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw broken();
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const entries: Archive = [];
  try {
    for (let index = 0; index < count; index += 1) {
      if (view.getUint32(at, true) !== 0x02014b50) throw broken();
      const flags = view.getUint16(at + 8, true);
      const packed = view.getUint32(at + 20, true);
      const nameLength = view.getUint16(at + 28, true);
      const local = view.getUint32(at + 42, true);
      if (flags & 1 || packed === 0xffffffff || view.getUint32(local, true) !== 0x04034b50) throw broken();
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      if (start + packed > bytes.length) throw broken();
      entries.push({ name: new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)), method: view.getUint16(at + 10, true), flags: flags & 0x800,
        time: view.getUint32(at + 12, true), crc: view.getUint32(at + 16, true), size: view.getUint32(at + 24, true), raw: bytes.subarray(start, start + packed) });
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
  } catch { throw broken(); }
  return entries;
}

async function pump(bytes: Uint8Array<ArrayBuffer>, through: GenericTransformStream, limit = Infinity): Promise<Uint8Array<ArrayBuffer>> {
  const reader = (new Blob([bytes]).stream().pipeThrough(through) as ReadableStream<Uint8Array<ArrayBuffer>>).getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { void reader.cancel(); throw broken(); }
    chunks.push(value);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

export async function readPart(archive: Archive, name: string): Promise<string> {
  const entry = archive.find((item) => item.name === name);
  if (!entry || (entry.method !== 0 && entry.method !== 8)) throw broken();
  const bytes = entry.method ? await pump(entry.raw, new DecompressionStream('deflate-raw'), MAX_PART) : entry.raw;
  return new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : 'utf-8').decode(bytes);
}

// #endregion
// #region Scrittura

let table: Uint32Array | null = null;
function crc32(bytes: Uint8Array): number {
  table ??= Uint32Array.from({ length: 256 }, (_, n) => { let value = n; for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1; return value; });
  let crc = 0xffffffff;
  for (const byte of bytes) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Stesso archivio, stesso ordine: cambiano solo le parti indicate. */
export async function writeZip(archive: Archive, changed: Map<string, string>, type: string): Promise<Blob> {
  const pieces: Uint8Array<ArrayBuffer>[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  for (const original of archive) {
    let entry = original;
    const text = changed.get(original.name);
    if (text !== undefined) {
      const bytes = new TextEncoder().encode(text);
      entry = { ...original, method: 8, size: bytes.length, crc: crc32(bytes), raw: await pump(bytes, new CompressionStream('deflate-raw')) };
    }
    const name = new TextEncoder().encode(entry.name);
    // Intestazioni locale e centrale: stessi campi, la seconda ne ha qualcuno in più.
    const head = (central: boolean) => {
      const block = new Uint8Array((central ? 46 : 30) + name.length);
      const view = new DataView(block.buffer);
      const shift = central ? 2 : 0;
      view.setUint32(0, central ? 0x02014b50 : 0x04034b50, true);
      if (central) { view.setUint16(4, 20, true); view.setUint32(42, offset, true); }
      view.setUint16(4 + shift, 20, true);
      view.setUint16(6 + shift, entry.flags, true);
      view.setUint16(8 + shift, entry.method, true);
      view.setUint32(10 + shift, entry.time, true);
      view.setUint32(14 + shift, entry.crc, true);
      view.setUint32(18 + shift, entry.raw.length, true);
      view.setUint32(22 + shift, entry.size, true);
      view.setUint16(26 + shift, name.length, true);
      block.set(name, central ? 46 : 30);
      return block;
    };
    directory.push(head(true));
    const local = head(false);
    pieces.push(local, entry.raw);
    offset += local.length + entry.raw.length;
  }
  const end = new Uint8Array(22);
  const view = new DataView(end.buffer);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(8, archive.length, true);
  view.setUint16(10, archive.length, true);
  view.setUint32(12, directory.reduce((sum, item) => sum + item.length, 0), true);
  view.setUint32(16, offset, true);
  return new Blob([...pieces, ...directory, end], { type });
}

// #endregion