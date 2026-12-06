/**
 * Decode an animated GIF into RGBA frames.
 * Uses the native WebCodecs ImageDecoder when available, with a pure-JS
 * GIF87a/GIF89a fallback for browsers or environments without ImageDecoder.
 */

export async function decodeGifFrames(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  if (bytes.length < 6) {
    throw new Error("File is too small to be a valid GIF");
  }
  const sig = String.fromCharCode(...bytes.subarray(0, 6));
  if (sig !== "GIF87a" && sig !== "GIF89a") {
    throw new Error("Invalid GIF header (expected GIF87a or GIF89a)");
  }

  if (typeof ImageDecoder !== "undefined") {
    try {
      return await decodeWithImageDecoder(bytes);
    } catch {
      // Fall through to pure-JS decoder
    }
  }

  return decodeGifPureJs(bytes);
}

async function decodeWithImageDecoder(bytes) {
  const decoder = new ImageDecoder({
    data: bytes,
    type: "image/gif",
  });

  try {
    await decoder.tracks.ready;
    const track = decoder.tracks.selectedTrack;
    const frameCount = Math.max(1, track?.frameCount || 1);

    let width = 0;
    let height = 0;
    let canvas = null;
    let ctx = null;
    const frames = [];

    for (let i = 0; i < frameCount; i++) {
      const { image } = await decoder.decode({ frameIndex: i });
      try {
        if (!canvas) {
          width = image.displayWidth || image.codedWidth;
          height = image.displayHeight || image.codedHeight;
          canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          ctx = canvas.getContext("2d", { willReadFrequently: true });
        }
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(image, 0, 0, width, height);
        const rgba = new Uint8ClampedArray(ctx.getImageData(0, 0, width, height).data);
        const delayMs = image.duration ? Math.max(10, Math.round(image.duration / 1000)) : 100;
        frames.push({ rgba, delayMs });
      } finally {
        image.close();
      }
    }

    return { width, height, frames };
  } finally {
    decoder.close();
  }
}

/**
 * Pure-JS GIF87a/GIF89a decoder supporting LZW, local/global color tables,
 * interlacing, transparency, and all 4 disposal methods.
 */
export function decodeGifPureJs(bytes) {
  let pos = 6; // Skip GIF87a / GIF89a
  const readU16 = () => {
    const v = bytes[pos] | (bytes[pos + 1] << 8);
    pos += 2;
    return v;
  };

  const width = readU16();
  const height = readU16();
  const packed = bytes[pos++];
  const hasGct = (packed & 0x80) !== 0;
  const gctSize = hasGct ? 1 << ((packed & 0x07) + 1) : 0;
  pos += 2; // bgColorIndex, pixelAspectRatio

  const gct = hasGct ? readColorTable(bytes, pos, gctSize) : null;
  if (hasGct) pos += gctSize * 3;

  const canvas = new Uint8ClampedArray(width * height * 4);
  let previousCanvas = null;
  const frames = [];

  let gce = {
    disposal: 0,
    hasTransparent: false,
    transparentIndex: 0,
    delayMs: 100,
  };

  while (pos < bytes.length) {
    const blockId = bytes[pos++];
    if (blockId === 0x3b) {
      // Trailer
      break;
    } else if (blockId === 0x21) {
      // Extension
      const label = bytes[pos++];
      if (label === 0xf9) {
        // Graphic Control Extension
        const blockSize = bytes[pos++];
        if (blockSize === 4) {
          const flags = bytes[pos++];
          const delay = readU16();
          const transIdx = bytes[pos++];
          pos++; // block terminator (0)
          gce = {
            disposal: (flags >> 2) & 0x07,
            hasTransparent: (flags & 0x01) !== 0,
            transparentIndex: transIdx,
            delayMs: delay > 0 ? delay * 10 : 100,
          };
        } else {
          pos += blockSize;
          pos = skipSubBlocks(bytes, pos);
        }
      } else {
        pos = skipSubBlocks(bytes, pos);
      }
    } else if (blockId === 0x2c) {
      // Image Descriptor
      const left = readU16();
      const top = readU16();
      const imgW = readU16();
      const imgH = readU16();
      const imgPacked = bytes[pos++];
      const hasLct = (imgPacked & 0x80) !== 0;
      const interlaced = (imgPacked & 0x40) !== 0;
      const lctSize = hasLct ? 1 << ((imgPacked & 0x07) + 1) : 0;

      const colorTable = hasLct ? readColorTable(bytes, pos, lctSize) : gct;
      if (hasLct) pos += lctSize * 3;

      const minCodeSize = bytes[pos++];
      const lzwData = readSubBlocks(bytes, pos);
      pos = lzwData.nextPos;

      const indices = lzwDecode(minCodeSize, lzwData.data, imgW * imgH);

      if (gce.disposal === 3) {
        previousCanvas = new Uint8ClampedArray(canvas);
      }

      drawFramePixels({
        canvas,
        canvasW: width,
        canvasH: height,
        left,
        top,
        imgW,
        imgH,
        indices,
        colorTable,
        interlaced,
        hasTransparent: gce.hasTransparent,
        transparentIndex: gce.transparentIndex,
      });

      frames.push({
        rgba: new Uint8ClampedArray(canvas),
        delayMs: gce.delayMs,
      });

      // Apply disposal for next frame
      if (gce.disposal === 2) {
        for (let y = top; y < top + imgH && y < height; y++) {
          for (let x = left; x < left + imgW && x < width; x++) {
            const p = (y * width + x) * 4;
            canvas[p] = 0;
            canvas[p + 1] = 0;
            canvas[p + 2] = 0;
            canvas[p + 3] = 0;
          }
        }
      } else if (gce.disposal === 3 && previousCanvas) {
        canvas.set(previousCanvas);
      }

      // Reset GCE for next image
      gce = { disposal: 0, hasTransparent: false, transparentIndex: 0, delayMs: 100 };
    } else {
      break;
    }
  }

  if (frames.length === 0) {
    throw new Error("No frames found in GIF");
  }

  return { width, height, frames };
}

function readColorTable(bytes, start, count) {
  return bytes.subarray(start, start + count * 3);
}

function skipSubBlocks(bytes, pos) {
  while (pos < bytes.length) {
    const size = bytes[pos++];
    if (size === 0) break;
    pos += size;
  }
  return pos;
}

function readSubBlocks(bytes, pos) {
  const chunks = [];
  let totalLen = 0;
  while (pos < bytes.length) {
    const size = bytes[pos++];
    if (size === 0) break;
    const end = Math.min(bytes.length, pos + size);
    chunks.push(bytes.subarray(pos, end));
    totalLen += end - pos;
    pos = end;
  }
  const data = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    data.set(c, offset);
    offset += c.length;
  }
  return { data, nextPos: pos };
}

function lzwDecode(minCodeSize, data, pixelCount) {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  const out = new Uint8Array(pixelCount);

  let codeSize = minCodeSize + 1;
  let codeMask = (1 << codeSize) - 1;
  let nextCode = eoiCode + 1;

  const prefix = new Int32Array(4096);
  const suffix = new Uint8Array(4096);
  const stack = new Uint8Array(4096);

  const resetTable = () => {
    codeSize = minCodeSize + 1;
    codeMask = (1 << codeSize) - 1;
    nextCode = eoiCode + 1;
    for (let i = 0; i < clearCode; i++) {
      prefix[i] = -1;
      suffix[i] = i;
    }
  };

  resetTable();

  let bitBuf = 0;
  let bitCount = 0;
  let bytePos = 0;
  let outPos = 0;
  let prevCode = -1;
  let firstChar = 0;

  function nextLzwCode() {
    while (bitCount < codeSize && bytePos < data.length) {
      bitBuf |= data[bytePos++] << bitCount;
      bitCount += 8;
    }
    if (bitCount < codeSize) return -1;
    const code = bitBuf & codeMask;
    bitBuf >>= codeSize;
    bitCount -= codeSize;
    return code;
  }

  while (outPos < pixelCount) {
    const code = nextLzwCode();
    if (code < 0 || code === eoiCode) break;

    if (code === clearCode) {
      resetTable();
      prevCode = -1;
      continue;
    }

    let cur = code;
    let stackTop = 0;

    if (cur >= nextCode) {
      if (prevCode < 0) break;
      stack[stackTop++] = firstChar;
      cur = prevCode;
    }

    while (cur >= clearCode && stackTop < 4096) {
      stack[stackTop++] = suffix[cur];
      cur = prefix[cur];
    }

    firstChar = suffix[cur];
    stack[stackTop++] = firstChar;

    for (let i = stackTop - 1; i >= 0 && outPos < pixelCount; i--) {
      out[outPos++] = stack[i];
    }

    if (prevCode >= 0 && nextCode < 4096) {
      prefix[nextCode] = prevCode;
      suffix[nextCode] = firstChar;
      nextCode++;
      if (nextCode > codeMask && codeSize < 12) {
        codeSize++;
        codeMask = (1 << codeSize) - 1;
      }
    }

    prevCode = code;
  }

  return out;
}

function drawFramePixels({
  canvas,
  canvasW,
  canvasH,
  left,
  top,
  imgW,
  imgH,
  indices,
  colorTable,
  interlaced,
  hasTransparent,
  transparentIndex,
}) {
  if (!colorTable) return;
  const passStart = [0, 4, 2, 1];
  const passStep = [8, 8, 4, 2];

  let srcRow = 0;
  const passes = interlaced ? 4 : 1;

  for (let pass = 0; pass < passes; pass++) {
    const startY = interlaced ? passStart[pass] : 0;
    const stepY = interlaced ? passStep[pass] : 1;

    for (let y = startY; y < imgH; y += stepY) {
      const dstY = top + y;
      if (dstY >= 0 && dstY < canvasH) {
        for (let x = 0; x < imgW; x++) {
          const dstX = left + x;
          if (dstX < 0 || dstX >= canvasW) continue;
          const idx = indices[srcRow * imgW + x];
          if (hasTransparent && idx === transparentIndex) continue;

          const cOff = idx * 3;
          const p = (dstY * canvasW + dstX) * 4;
          canvas[p] = colorTable[cOff];
          canvas[p + 1] = colorTable[cOff + 1];
          canvas[p + 2] = colorTable[cOff + 2];
          canvas[p + 3] = 255;
        }
      }
      srcRow++;
    }
  }
}
