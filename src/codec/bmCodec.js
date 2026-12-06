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

export function decodeBm(bmBytes, width = 128, height = 64) {
  if (!bmBytes || bmBytes.length === 0) return new Uint8Array(0);
  const expected = Math.ceil(width / 8) * height;
  const flag = bmBytes[0];

  if (flag === 0x00) {
    return bmBytes.subarray(1, Math.min(bmBytes.length, 1 + expected));
  }
  if (flag === 0x01) {
    if (bmBytes.length < 4) return new Uint8Array(0);
    const uncompLen = bmBytes[2] | (bmBytes[3] << 8);
    const targetLen = uncompLen > 0 ? Math.max(expected, uncompLen) : expected;
    return heatshrinkDecode(bmBytes.subarray(4), 8, 4, targetLen);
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
    const bm = new Uint8Array(1 + stride * height);
    bm[0] = 0x00; // uncompressed Flipper .bm header

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = (y * width + x) * 4;
        const alpha = rgba[p + 3];
        const luma = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
        if (alpha > 128 && luma < 128) {
          bm[1 + y * stride + (x >> 3)] |= 1 << (x & 7);
        }
      }
    }
    return { bm, width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}
