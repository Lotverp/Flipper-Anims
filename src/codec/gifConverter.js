import { encodeBm } from "./bmCodec.js";

export const FLIPPER_WIDTH = 128;
export const FLIPPER_HEIGHT = 64;

/**
 * Resize an RGBA frame onto a 128x64 white canvas using the requested fit mode,
 * apply sharpness/contrast/brightness/invert, and dither to a 1-bit Flipper bitmap.
 */
export function convertRgbaFrameToBitmap(
  rgba,
  srcWidth,
  srcHeight,
  {
    targetWidth = FLIPPER_WIDTH,
    targetHeight = FLIPPER_HEIGHT,
    resizeMode = "contain",
    zoom = 1,
    offsetX = 0,
    offsetY = 0,
    contrast = 1.5,
    brightness = 1.1,
    sharpness = 1.8,
    dither = "floyd-steinberg",
    invert = false,
  } = {}
) {
  const w = targetWidth;
  const h = targetHeight;

  // Step 1: Composite onto white background and resize to target dimensions
  const resized = resizeRgbaToSize(rgba, srcWidth, srcHeight, w, h, resizeMode, zoom, offsetX, offsetY);

  // Step 2: Convert to linear luminance (0..255) before sharpness/contrast so edges aren't pre-clipped
  const baseLuma = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    let y = 0.299 * resized[p] + 0.587 * resized[p + 1] + 0.114 * resized[p + 2];
    if (invert) y = 255 - y;
    baseLuma[i] = y;
  }

  // Step 3: Apply sharpness (3x3 unsharp mask matching PIL ImageEnhance.Sharpness)
  const sharpened = sharpness !== 1 ? applySharpness(baseLuma, w, h, sharpness) : baseLuma;

  // Step 4: Apply brightness & contrast, then clamp to [0, 255]
  const luma = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    let y = sharpened[i] * brightness;
    y = (y - 128) * contrast + 128;
    luma[i] = Math.max(0, Math.min(255, y));
  }

  // Step 5: Dither to 1-bit Flipper bitmap (1 = dark/ink pixel, 0 = light/OLED bg)
  const stride = Math.ceil(w / 8);
  const bitmap = new Uint8Array(stride * h);

  if (dither === "threshold") {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (luma[y * w + x] < 128) {
          bitmap[y * stride + (x >> 3)] |= 1 << (x & 7);
        }
      }
    }
  } else if (dither === "bayer") {
    // Ordered 4x4 Bayer dithering (clean halftone texture without worm artifacts)
    const BAYER_4X4 = [
      [0, 8, 2, 10],
      [12, 4, 14, 6],
      [3, 11, 1, 9],
      [15, 7, 13, 5],
    ];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const threshold = ((BAYER_4X4[y & 3][x & 3] + 0.5) / 16) * 255;
        if (luma[y * w + x] < threshold) {
          bitmap[y * stride + (x >> 3)] |= 1 << (x & 7);
        }
      }
    }
  } else if (dither === "atkinson") {
    const buf = new Float32Array(luma);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        const oldVal = buf[idx];
        const newVal = oldVal < 128 ? 0 : 255;
        if (newVal === 0) {
          bitmap[y * stride + (x >> 3)] |= 1 << (x & 7);
        }
        const err = (oldVal - newVal) / 8;
        if (x + 1 < w) buf[idx + 1] += err;
        if (x + 2 < w) buf[idx + 2] += err;
        if (y + 1 < h) {
          if (x - 1 >= 0) buf[idx + w - 1] += err;
          buf[idx + w] += err;
          if (x + 1 < w) buf[idx + w + 1] += err;
        }
        if (y + 2 < h) buf[idx + w * 2] += err;
      }
    }
  } else {
    // Floyd-Steinberg (default, matching script.py)
    const buf = new Float32Array(luma);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        const oldVal = buf[idx];
        const newVal = oldVal < 128 ? 0 : 255;
        if (newVal === 0) {
          bitmap[y * stride + (x >> 3)] |= 1 << (x & 7);
        }
        const err = oldVal - newVal;
        if (x + 1 < w) buf[idx + 1] += err * (7 / 16);
        if (y + 1 < h) {
          if (x - 1 >= 0) buf[idx + w - 1] += err * (3 / 16);
          buf[idx + w] += err * (5 / 16);
          if (x + 1 < w) buf[idx + w + 1] += err * (1 / 16);
        }
      }
    }
  }

  return bitmap;
}

export function encodeBitmapFrame(bitmap) {
  return encodeBm(bitmap);
}

function resizeRgbaToSize(rgba, srcW, srcH, dstW, dstH, mode, zoom = 1, offsetX = 0, offsetY = 0) {
  const rect = computeDrawRect(srcW, srcH, dstW, dstH, mode, zoom, offsetX, offsetY);

  // Use Canvas 2D progressive 2x downsampling when in a browser DOM environment
  if (typeof document !== "undefined") {
    let curCanvas = document.createElement("canvas");
    curCanvas.width = srcW;
    curCanvas.height = srcH;
    const srcCtx = curCanvas.getContext("2d");
    srcCtx.putImageData(new ImageData(new Uint8ClampedArray(rgba), srcW, srcH), 0, 0);

    let curW = srcW;
    let curH = srcH;
    while (curW * 0.5 >= Math.max(dstW, rect.dw) && curH * 0.5 >= Math.max(dstH, rect.dh)) {
      const nextW = Math.max(1, Math.floor(curW * 0.5));
      const nextH = Math.max(1, Math.floor(curH * 0.5));
      const nextCanvas = document.createElement("canvas");
      nextCanvas.width = nextW;
      nextCanvas.height = nextH;
      const nextCtx = nextCanvas.getContext("2d");
      nextCtx.imageSmoothingEnabled = true;
      nextCtx.imageSmoothingQuality = "high";
      nextCtx.drawImage(curCanvas, 0, 0, nextW, nextH);
      curCanvas = nextCanvas;
      curW = nextW;
      curH = nextH;
    }

    const dstCanvas = document.createElement("canvas");
    dstCanvas.width = dstW;
    dstCanvas.height = dstH;
    const dstCtx = dstCanvas.getContext("2d", { willReadFrequently: true });
    dstCtx.fillStyle = "#ffffff";
    dstCtx.fillRect(0, 0, dstW, dstH);
    dstCtx.imageSmoothingEnabled = true;
    dstCtx.imageSmoothingQuality = "high";

    dstCtx.drawImage(curCanvas, rect.dx, rect.dy, rect.dw, rect.dh);
    return dstCtx.getImageData(0, 0, dstW, dstH).data;
  }

  // Bilinear fallback for non-DOM environments
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  out.fill(255);
  for (let y = 0; y < dstH; y++) {
    for (let x = 0; x < dstW; x++) {
      const u = (x - rect.dx + 0.5) / rect.dw;
      const v = (y - rect.dy + 0.5) / rect.dh;
      if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
      const sx = Math.min(srcW - 1, Math.floor(u * srcW));
      const sy = Math.min(srcH - 1, Math.floor(v * srcH));
      const sp = (sy * srcW + sx) * 4;
      const dp = (y * dstW + x) * 4;
      const a = rgba[sp + 3] / 255;
      out[dp] = Math.round(rgba[sp] * a + 255 * (1 - a));
      out[dp + 1] = Math.round(rgba[sp + 1] * a + 255 * (1 - a));
      out[dp + 2] = Math.round(rgba[sp + 2] * a + 255 * (1 - a));
      out[dp + 3] = 255;
    }
  }
  return out;
}

/**
 * Compute destination draw rectangle (dx, dy, dw, dh) and pan range for a given
 * source/target size, fit mode, zoom factor, and normalized (-1..1) pan offsets.
 */
export function computeDrawRect(srcW, srcH, dstW, dstH, mode, zoom = 1, offsetX = 0, offsetY = 0) {
  const safeZoom = Math.max(0.1, Number(zoom) || 1);
  let baseW;
  let baseH;
  if (mode === "stretch") {
    baseW = dstW;
    baseH = dstH;
  } else {
    const scale =
      mode === "cover"
        ? Math.max(dstW / srcW, dstH / srcH)
        : Math.min(dstW / srcW, dstH / srcH);
    baseW = srcW * scale;
    baseH = srcH * scale;
  }
  const dw = baseW * safeZoom;
  const dh = baseH * safeZoom;
  const maxPanX = Math.max(dstW * 0.5, Math.abs(dw - dstW) / 2);
  const maxPanY = Math.max(dstH * 0.5, Math.abs(dh - dstH) / 2);
  const ox = Math.max(-1, Math.min(1, Number(offsetX) || 0));
  const oy = Math.max(-1, Math.min(1, Number(offsetY) || 0));
  return {
    dx: (dstW - dw) / 2 + ox * maxPanX,
    dy: (dstH - dh) / 2 + oy * maxPanY,
    dw,
    dh,
    maxPanX,
    maxPanY,
  };
}

function applySharpness(luma, w, h, factor) {
  const out = new Float32Array(w * h);
  const amount = factor - 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (x === 0 || x === w - 1 || y === 0 || y === h - 1) {
        out[idx] = luma[idx];
        continue;
      }
      const blur =
        (luma[idx - w - 1] +
          luma[idx - w] +
          luma[idx - w + 1] +
          luma[idx - 1] +
          luma[idx] +
          luma[idx + 1] +
          luma[idx + w - 1] +
          luma[idx + w] +
          luma[idx + w + 1]) /
        9;
      const val = luma[idx] + amount * (luma[idx] - blur);
      out[idx] = Math.max(0, Math.min(255, val));
    }
  }
  return out;
}

export function sanitizeAnimName(raw) {
  const base = String(raw || "custom_gif")
    .replace(/\.gif$/i, "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return (base || "custom_gif").slice(0, 48);
}
