/**
 * Minimal, zero-dependency ZIP archive reader (STORE method 0 & DEFLATE method 8)
 * using the browser's native DecompressionStream("deflate-raw").
 */

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;
const MAX_CACHED_ZIPS = 24;

const textDecoder = new TextDecoder("utf-8");

/**
 * Parse a ZIP archive's Central Directory synchronously into an index of raw entries.
 * Supports archives that use data descriptors (general purpose bit 3).
 *
 * @param {Uint8Array | ArrayBuffer} input
 * @returns {Map<string, { method: number, compressed: Uint8Array, uncompressedSize: number, decoded: Uint8Array | null }>}
 */
export function parseZipEntries(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Locate End of Central Directory (EOCD) scanning backwards
  const minPos = Math.max(0, bytes.length - 65557);
  let eocdPos = -1;
  for (let p = bytes.length - 22; p >= minPos; p--) {
    if (dv.getUint32(p, true) === EOCD_SIG) {
      const commentLen = dv.getUint16(p + 20, true);
      if (p + 22 + commentLen === bytes.length) {
        eocdPos = p;
        break;
      }
    }
  }
  if (eocdPos < 0) throw new Error("Invalid ZIP: EOCD signature not found");

  const cdSize = dv.getUint32(eocdPos + 12, true);
  const cdOffset = dv.getUint32(eocdPos + 16, true);
  const cdEnd = cdOffset + cdSize;
  if (cdEnd > bytes.length) throw new Error("Invalid ZIP: Central Directory out of bounds");

  const entries = new Map();
  let p = cdOffset;
  while (p + 46 <= cdEnd) {
    if (dv.getUint32(p, true) !== CD_SIG) break;

    const method = dv.getUint16(p + 10, true);
    const compressedSize = dv.getUint32(p + 20, true);
    const uncompressedSize = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOffset = dv.getUint32(p + 42, true);

    const name = textDecoder
      .decode(bytes.subarray(p + 46, p + 46 + nameLen))
      .replace(/\\/g, "/");
    p += 46 + nameLen + extraLen + commentLen;

    if (!name || name.endsWith("/")) continue;
    if (localOffset + 30 > bytes.length || dv.getUint32(localOffset, true) !== LOCAL_SIG) {
      continue;
    }

    const localNameLen = dv.getUint16(localOffset + 26, true);
    const localExtraLen = dv.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.length) continue;

    entries.set(name, {
      method,
      compressed: bytes.subarray(dataStart, dataEnd),
      uncompressedSize,
      decoded: null,
    });
  }

  return entries;
}

async function inflateRaw(compressed) {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("DecompressionStream is not supported in this browser");
  }
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  writer.write(compressed).catch(() => {});
  writer.close().catch(() => {});

  const chunks = [];
  let total = 0;
  const reader = ds.readable.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }

  if (chunks.length === 1) return chunks[0];
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/**
 * Extract (and cache) the uncompressed bytes for a parsed ZIP entry.
 *
 * @param {{ method: number, compressed: Uint8Array, uncompressedSize: number, decoded: Uint8Array | null }} entry
 * @returns {Promise<Uint8Array>}
 */
export async function extractZipEntry(entry) {
  if (entry.decoded) return entry.decoded;
  if (entry.method === 0) {
    entry.decoded = entry.compressed;
    return entry.decoded;
  }
  if (entry.method === 8) {
    entry.decoded = await inflateRaw(entry.compressed);
    return entry.decoded;
  }
  throw new Error(`Unsupported ZIP compression method: ${entry.method}`);
}

/**
 * Extract all files from a ZIP buffer into a Map<path, Uint8Array>.
 *
 * @param {Uint8Array | ArrayBuffer} input
 * @returns {Promise<Map<string, Uint8Array>>}
 */
export async function readZip(input) {
  const entries = parseZipEntries(input);
  const out = new Map();
  for (const [name, entry] of entries.entries()) {
    out.set(name, await extractZipEntry(entry));
  }
  return out;
}

// In-memory cache of fetched ZIP archives keyed by zipUrl
const zipArchiveCache = new Map();

async function getRemoteZipEntries(zipUrl) {
  if (zipArchiveCache.has(zipUrl)) {
    const promise = zipArchiveCache.get(zipUrl);
    // Refresh LRU position
    zipArchiveCache.delete(zipUrl);
    zipArchiveCache.set(zipUrl, promise);
    return promise;
  }

  const promise = (async () => {
    const res = await fetch(zipUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status} fetching archive`);
    const buf = await res.arrayBuffer();
    return parseZipEntries(buf);
  })();

  zipArchiveCache.set(zipUrl, promise);
  if (zipArchiveCache.size > MAX_CACHED_ZIPS) {
    const oldestKey = zipArchiveCache.keys().next().value;
    zipArchiveCache.delete(oldestKey);
  }

  try {
    return await promise;
  } catch (err) {
    zipArchiveCache.delete(zipUrl);
    throw err;
  }
}

/**
 * Fetch a single animation file from a store catalog item, transparently supporting
 * both direct GitHub raw folders (item.rawBase) and ZIP-packaged animations (item.zipUrl + item.zipDir).
 *
 * @param {{ rawBase?: string, zipUrl?: string, zipDir?: string }} item
 * @param {string} filename
 * @returns {Promise<Uint8Array | null>}
 */
export async function fetchStoreItemFile(item, filename) {
  if (item.zipUrl) {
    const entries = await getRemoteZipEntries(item.zipUrl);
    const fullPath = item.zipDir ? `${item.zipDir}/${filename}` : filename;
    const entry = entries.get(fullPath);
    if (!entry) return null;
    return extractZipEntry(entry);
  }
  const res = await fetch(`${item.rawBase}/${filename}`);
  if (!res.ok) return null;
  return new Uint8Array(await res.arrayBuffer());
}
