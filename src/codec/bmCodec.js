export const FLIPPER_ICON_DECOMPRESSOR_LIMIT = 1028; // 128*64/8 + 4 (canvas_i.h + compress.c)

export function heatshrinkDecode(data, windowSz2 = 8, lookaheadSz2 = 4, maxOut = 4096) {
  const winSize = 1 << windowSz2;
  const winMask = winSize - 1;
  const window = new Uint8Array(winSize);
  const out = new Uint8Array(maxOut);

  let head = 0;
  let outLen = 0;
  let bitPos = 0;
  const totalBits = data.length * 8;

  function getBits(count) {
    if (bitPos + count > totalBits) return -1;
    let val = 0;
    for (let i = 0; i < count; i++) {
      const byteIdx = bitPos >> 3;
      const bitInByte = 7 - (bitPos & 7);
      val = (val << 1) | ((data[byteIdx] >> bitInByte) & 1);
      bitPos++;
    }
    return val;
  }

  while (outLen < maxOut) {
    const tag = getBits(1);
    if (tag < 0) break;

    if (tag === 1) {
      const lit = getBits(8);
      if (lit < 0) break;
      window[head & winMask] = lit;
      head++;
      out[outLen++] = lit;
    } else {
      const idx = getBits(windowSz2);
      if (idx < 0) break;
      const cnt = getBits(lookaheadSz2);
      if (cnt < 0) break;
      const dist = idx + 1;
      const len = cnt + 1;
      for (let i = 0; i < len && outLen < maxOut; i++) {
        const b = window[(head - dist) & winMask];
        window[head & winMask] = b;
        head++;
        out[outLen++] = b;
      }
    }
  }

  return out.subarray(0, outLen);
}

export function heatshrinkEncode(input, windowSz2 = 8, lookaheadSz2 = 4) {
  const winSize = 1 << windowSz2;
  const maxMatch = 1 << lookaheadSz2;
  const out = [];
  let curByte = 0;
  let bitsUsed = 0;

  function pushBits(val, count) {
    for (let i = count - 1; i >= 0; i--) {
      curByte = (curByte << 1) | ((val >> i) & 1);
      bitsUsed++;
      if (bitsUsed === 8) {
        out.push(curByte);
        curByte = 0;
        bitsUsed = 0;
      }
    }
  }

  const len = input.length;
  let pos = 0;
  while (pos < len) {
    let bestDist = 0;
    let bestLen = 1;
    const maxDist = Math.min(pos, winSize);
    const limit = Math.min(maxMatch, len - pos);

    if (limit >= 2) {
      for (let dist = 1; dist <= maxDist; dist++) {
        if (input[pos - dist] !== input[pos]) continue;
        let mLen = 1;
        while (mLen < limit && input[pos - dist + mLen] === input[pos + mLen]) {
          mLen++;
        }
        if (mLen > bestLen) {
          bestLen = mLen;
          bestDist = dist;
          if (bestLen === limit) break;
        }
      }
    }

    if (bestLen >= 2) {
      pushBits(0, 1);
      pushBits(bestDist - 1, windowSz2);
      pushBits(bestLen - 1, lookaheadSz2);
      pos += bestLen;
    } else {
      pushBits(1, 1);
      pushBits(input[pos], 8);
      pos++;
    }
  }

  if (bitsUsed > 0) {
    out.push(curByte << (8 - bitsUsed));
  }
  return new Uint8Array(out);
}

export function encodeBm(bitmapBytes) {
  const compressed = heatshrinkEncode(bitmapBytes, 8, 4);
  if (4 + compressed.length < 1 + bitmapBytes.length) {
    const out = new Uint8Array(4 + compressed.length);
    out[0] = 0x01;
    out[1] = 0x00;
    out[2] = compressed.length & 0xff;
    out[3] = (compressed.length >> 8) & 0xff;
    out.set(compressed, 4);
    return out;
  }
  const raw = new Uint8Array(1 + bitmapBytes.length);
  raw[0] = 0x00;
  raw.set(bitmapBytes, 1);
  return raw;
}

/**
 * Encode a 1-bit Flipper bitmap into Momentum/Xtreme/RogueMaster .bmx format:
 * uint32LE(width) + uint32LE(height) + standard .bm frame payload.
 */
export function encodeBmx(bitmapBytes, width, height) {
  const bm = encodeBm(bitmapBytes);
  const out = new Uint8Array(8 + bm.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, width, true);
  dv.setUint32(4, height, true);
  out.set(bm, 8);
  return out;
}

/**
 * Decode a Flipper .bmx static icon into { width, height, bitmap }.
 */
export function decodeBmx(bmxBytes) {
  if (!bmxBytes || bmxBytes.length < 9) {
    return { width: 0, height: 0, bitmap: new Uint8Array(0) };
  }
  const dv = new DataView(bmxBytes.buffer, bmxBytes.byteOffset, bmxBytes.byteLength);
  const width = dv.getUint32(0, true);
  const height = dv.getUint32(4, true);
  if (width === 0 || height === 0 || width > 256 || height > 256) {
    return { width: 0, height: 0, bitmap: new Uint8Array(0) };
  }
  const bitmap = decodeBm(bmxBytes.subarray(8), width, height);
  return { width, height, bitmap };
}

export function inspectBm(bmBytes, width = 128, height = 64) {
  const expected = Math.ceil(width / 8) * height;
  if (!bmBytes || bmBytes.length === 0) {
    return { ok: false, severity: "crash", reason: "empty", decodedLength: 0, expected, bitmap: new Uint8Array(0) };
  }

  const flag = bmBytes[0];
  if (flag === 0x00) {
    const bitmap = bmBytes.subarray(1);
    const decodedLength = bitmap.length;
    if (decodedLength !== expected) {
      return {
        ok: false,
        severity: decodedLength > FLIPPER_ICON_DECOMPRESSOR_LIMIT ? "crash" : "warn",
        reason: "size_mismatch",
        decodedLength,
        expected,
        bitmap,
      };
    }
    return { ok: true, severity: null, reason: null, decodedLength, expected, bitmap };
  }

  if (flag === 0x01) {
    if (bmBytes.length < 4) {
      return { ok: false, severity: "crash", reason: "truncated_header", decodedLength: 0, expected, bitmap: new Uint8Array(0) };
    }
    const reserved = bmBytes[1];
    const compLen = bmBytes[2] | (bmBytes[3] << 8);
    const payloadEnd = compLen > 0 ? Math.min(bmBytes.length, 4 + compLen) : bmBytes.length;
    const bitmap = heatshrinkDecode(bmBytes.subarray(4, payloadEnd), 8, 4, 2048);
    const decodedLength = bitmap.length;

    if (decodedLength > FLIPPER_ICON_DECOMPRESSOR_LIMIT) {
      return { ok: false, severity: "crash", reason: "buffer_overflow", decodedLength, expected, bitmap };
    }
    if (reserved !== 0 || compLen === 0 || bmBytes.length !== 4 + compLen) {
      return { ok: false, severity: "crash", reason: "header_mismatch", decodedLength, expected, bitmap };
    }
    if (decodedLength !== expected) {
      return { ok: false, severity: "warn", reason: "size_mismatch", decodedLength, expected, bitmap };
    }
    return { ok: true, severity: null, reason: null, decodedLength, expected, bitmap };
  }

  return { ok: false, severity: "crash", reason: "invalid_header", decodedLength: 0, expected, bitmap: new Uint8Array(0) };
}

export function sanitizeBmForFlipper(bmBytes, width = 128, height = 64) {
  const info = inspectBm(bmBytes, width, height);
  if (info.ok) {
    return { bytes: bmBytes, repaired: false, info };
  }
  const fixed = new Uint8Array(info.expected);
  if (info.bitmap.length > 0) {
    fixed.set(info.bitmap.subarray(0, Math.min(info.bitmap.length, info.expected)), 0);
  }
  return { bytes: encodeBm(fixed), repaired: true, info };
}

export function decodeBm(bmBytes, width = 128, height = 64) {
  if (!bmBytes || bmBytes.length === 0) return new Uint8Array(0);
  const expected = Math.ceil(width / 8) * height;
  const flag = bmBytes[0];

  if (flag === 0x00) {
    return bmBytes.subarray(1, Math.min(bmBytes.length, 1 + expected));
  }
  if (flag === 0x01) {
    if (bmBytes.length < 4) return new Uint8Array(0);
    const compLen = bmBytes[2] | (bmBytes[3] << 8);
    const payload = compLen > 0
      ? bmBytes.subarray(4, Math.min(bmBytes.length, 4 + compLen))
      : bmBytes.subarray(4);
    return heatshrinkDecode(payload, 8, 4, expected);
  }
  return new Uint8Array(0);
}

export async function imageBlobToBm(blob, maxWidth = 128, maxHeight = 64) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("Failed to decode PNG image"));
      i.src = url;
    });

    const width = Math.min(maxWidth, img.naturalWidth || maxWidth);
    const height = Math.min(maxHeight, img.naturalHeight || maxHeight);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const rgba = ctx.getImageData(0, 0, width, height).data;
    const stride = Math.ceil(width / 8);
    const bitmap = new Uint8Array(stride * height);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = (y * width + x) * 4;
        const alpha = rgba[p + 3];
        const luma = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
        if (alpha > 128 && luma < 128) {
          bitmap[y * stride + (x >> 3)] |= 1 << (x & 7);
        }
      }
    }
    return { bm: encodeBm(bitmap), width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}
