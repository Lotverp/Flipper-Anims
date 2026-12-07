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
  const resized = resizeRgbaToSize(rgba, srcWidth, srcHeight, w, h, resizeMode);

  // Step 2: Convert to luminance (0..255) with brightness & contrast
  const luma = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    let r = resized[p] * brightness;
    let g = resized[p + 1] * brightness;
    let b = resized[p + 2] * brightness;

    r = (r - 128) * contrast + 128;
    g = (g - 128) * contrast + 128;
    b = (b - 128) * contrast + 128;

    let y = 0.299 * r + 0.587 * g + 0.114 * b;
    if (invert) y = 255 - y;
    luma[i] = Math.max(0, Math.min(255, y));
  }

  // Step 3: Apply sharpness (3x3 unsharp mask matching PIL ImageEnhance.Sharpness)
  const sharpened = sharpness !== 1 ? applySharpness(luma, w, h, sharpness) : luma;

  // Step 4: Dither to 1-bit Flipper bitmap (1 = dark/ink pixel, 0 = light/OLED bg)
  const stride = Math.ceil(w / 8);
  const bitmap = new Uint8Array(stride * h);

  if (dither === "threshold") {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (sharpened[y * w + x] < 128) {
          bitmap[y * stride + (x >> 3)] |= 1 << (x & 7);
        }
      }
    }
  } else if (dither === "atkinson") {
    const buf = new Float32Array(sharpened);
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
    const buf = new Float32Array(sharpened);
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

function resizeRgbaToSize(rgba, srcW, srcH, dstW, dstH, mode) {

  // Use Canvas 2D high-quality downsampling when in a browser DOM environment
  if (typeof document !== "undefined") {
    const srcCanvas = document.createElement("canvas");
    srcCanvas.width = srcW;
    srcCanvas.height = srcH;
    const srcCtx = srcCanvas.getContext("2d");
    srcCtx.putImageData(new ImageData(new Uint8ClampedArray(rgba), srcW, srcH), 0, 0);

    const dstCanvas = document.createElement("canvas");
    dstCanvas.width = dstW;
    dstCanvas.height = dstH;
    const dstCtx = dstCanvas.getContext("2d", { willReadFrequently: true });
    dstCtx.fillStyle = "#ffffff";
    dstCtx.fillRect(0, 0, dstW, dstH);
    dstCtx.imageSmoothingEnabled = true;
    dstCtx.imageSmoothingQuality = "high";

    const rect = computeDrawRect(srcW, srcH, dstW, dstH, mode);
    dstCtx.drawImage(srcCanvas, rect.dx, rect.dy, rect.dw, rect.dh);
    return dstCtx.getImageData(0, 0, dstW, dstH).data;
  }

  // Bilinear fallback for non-DOM environments
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  out.fill(255);
  const rect = computeDrawRect(srcW, srcH, dstW, dstH, mode);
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

function computeDrawRect(srcW, srcH, dstW, dstH, mode) {
  if (mode === "stretch") {
    return { dx: 0, dy: 0, dw: dstW, dh: dstH };
  }
  const scale =
    mode === "cover"
      ? Math.max(dstW / srcW, dstH / srcH)
      : Math.min(dstW / srcW, dstH / srcH);
  const dw = srcW * scale;
  const dh = srcH * scale;
  return {
    dx: (dstW - dw) / 2,
    dy: (dstH - dh) / 2,
    dw,
    dh,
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
