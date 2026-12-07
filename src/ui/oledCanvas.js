export const OLED_WIDTH = 128;
export const OLED_HEIGHT = 64;

const BG_R = 255, BG_G = 140, BG_B = 26;
const INK_R = 16, INK_G = 14, INK_B = 12;

// Pre-computed 32-bit pixel values using native endianness
const _u8 = new Uint8Array(4);
const _u32 = new Uint32Array(_u8.buffer);
_u8[0] = BG_R; _u8[1] = BG_G; _u8[2] = BG_B; _u8[3] = 255;
const BG_U32 = _u32[0];
_u8[0] = INK_R; _u8[1] = INK_G; _u8[2] = INK_B; _u8[3] = 255;
const INK_U32 = _u32[0];

const imageDataCache = new WeakMap();
let blankImageData = null;
let blankU32 = null;

function getBlankImageData() {
  if (!blankImageData) {
    const img = new ImageData(OLED_WIDTH, OLED_HEIGHT);
    const d32 = new Uint32Array(img.data.buffer);
    d32.fill(BG_U32);
    blankImageData = img;
    blankU32 = d32;
  }
  return blankImageData;
}

export function bitmapToImageData(bitmap, width = 128, height = 64) {
  if (!bitmap || bitmap.length === 0) return getBlankImageData();
  const cached = imageDataCache.get(bitmap);
  if (cached) return cached;

  getBlankImageData();
  const img = new ImageData(OLED_WIDTH, OLED_HEIGHT);
  const d32 = new Uint32Array(img.data.buffer);
  d32.set(blankU32);

  const stride = (width + 7) >> 3;
  const offsetX = Math.max(0, (OLED_WIDTH - width) >> 1);
  const offsetY = Math.max(0, OLED_HEIGHT - height);
  const maxY = Math.min(height, OLED_HEIGHT - offsetY);
  const maxX = Math.min(width, OLED_WIDTH - offsetX);

  for (let y = 0; y < maxY; y++) {
    const rowStart = y * stride;
    const dstRow = (y + offsetY) * OLED_WIDTH + offsetX;
    for (let x = 0; x < maxX; x++) {
      const byteIdx = rowStart + (x >> 3);
      if (byteIdx >= bitmap.length) break;
      if ((bitmap[byteIdx] >> (x & 7)) & 1) {
        d32[dstRow + x] = INK_U32;
      }
    }
  }

  imageDataCache.set(bitmap, img);
  return img;
}

export function drawBitmapToCanvas(canvas, bitmap, width = 128, height = 64) {
  if (canvas.width !== OLED_WIDTH || canvas.height !== OLED_HEIGHT) {
    canvas.width = OLED_WIDTH;
    canvas.height = OLED_HEIGHT;
  }
  let ctx = canvas._ctx2d;
  if (!ctx) {
    ctx = canvas.getContext("2d", { alpha: false });
    canvas._ctx2d = ctx;
  }
  ctx.putImageData(bitmapToImageData(bitmap, width, height), 0, 0);
}

/**
 * Draw a 1-bit Flipper bitmap at its exact native dimensions (e.g., 46x49 for PFP or 128x64 for BG).
 */
export function drawExactBitmapToCanvas(canvas, bitmap, width, height) {
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  let ctx = canvas._ctx2d;
  if (!ctx) {
    ctx = canvas.getContext("2d", { alpha: false });
    canvas._ctx2d = ctx;
  }
  const img = new ImageData(width, height);
  const d32 = new Uint32Array(img.data.buffer);
  d32.fill(BG_U32);
  if (bitmap && bitmap.length > 0) {
    const stride = (width + 7) >> 3;
    for (let y = 0; y < height; y++) {
      const rowStart = y * stride;
      const dstRow = y * width;
      for (let x = 0; x < width; x++) {
        const byteIdx = rowStart + (x >> 3);
        if (byteIdx >= bitmap.length) break;
        if ((bitmap[byteIdx] >> (x & 7)) & 1) {
          d32[dstRow + x] = INK_U32;
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * Render a live Flipper Zero Momentum Passport preview (128x64):
 * - Background (128x64) at (0, 0)
 * - Profile Picture (46x49) at (11, 2)
 * - Simulated Flipper Name, Mood, Level & XP text
 */
export function drawPassportComposite(
  canvas,
  { bgBitmap = null, pfpBitmap = null, isEmptyBg = false, name = "Flipper", mood = "Happy", level = 3 } = {}
) {
  const SCALE = 3;
  const W = OLED_WIDTH * SCALE;
  const H = OLED_HEIGHT * SCALE;
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
  }
  let ctx = canvas._ctx2d;
  if (!ctx) {
    ctx = canvas.getContext("2d", { alpha: false });
    canvas._ctx2d = ctx;
  }

  const grid = new Uint32Array(OLED_WIDTH * OLED_HEIGHT);
  grid.fill(BG_U32);

  const blit = (bmp, w, h, ox, oy, opaque = false) => {
    if (!bmp || bmp.length === 0) return;
    const stride = (w + 7) >> 3;
    for (let y = 0; y < h; y++) {
      const dy = oy + y;
      if (dy < 0 || dy >= OLED_HEIGHT) continue;
      const rowStart = y * stride;
      const dstRow = dy * OLED_WIDTH;
      for (let x = 0; x < w; x++) {
        const dx = ox + x;
        if (dx < 0 || dx >= OLED_WIDTH) continue;
        const byteIdx = rowStart + (x >> 3);
        if (byteIdx >= bmp.length) break;
        const isInk = (bmp[byteIdx] >> (x & 7)) & 1;
        if (isInk) {
          grid[dstRow + dx] = INK_U32;
        } else if (opaque) {
          grid[dstRow + dx] = BG_U32;
        }
      }
    }
  };

  if (bgBitmap && bgBitmap.length > 0) {
    blit(bgBitmap, 128, 64, 0, 0);
  } else {
    // Crisp fallback Flipper Passport frame
    for (let x = 2; x < 126; x++) {
      grid[x] = INK_U32;
      grid[63 * OLED_WIDTH + x] = INK_U32;
    }
    for (let y = 2; y < 62; y++) {
      grid[y * OLED_WIDTH] = INK_U32;
      grid[y * OLED_WIDTH + 127] = INK_U32;
    }
    for (let x = 59; x < 124; x++) {
      grid[13 * OLED_WIDTH + x] = INK_U32;
      grid[25 * OLED_WIDTH + x] = INK_U32;
      grid[37 * OLED_WIDTH + x] = INK_U32;
    }
    // XP bar outline
    for (let x = 58; x <= 124; x++) {
      grid[44 * OLED_WIDTH + x] = INK_U32;
      grid[50 * OLED_WIDTH + x] = INK_U32;
    }
    for (let y = 44; y <= 50; y++) {
      grid[y * OLED_WIDTH + 58] = INK_U32;
      grid[y * OLED_WIDTH + 124] = INK_U32;
    }
    for (let y = 46; y <= 48; y++) {
      for (let x = 60; x <= 102; x++) grid[y * OLED_WIDTH + x] = INK_U32;
    }
  }

  if (pfpBitmap && pfpBitmap.length > 0) {
    blit(pfpBitmap, 46, 49, 11, 2, true);
  } else if (!isEmptyBg) {
    // Subtle placeholder box at (11, 2, 46, 49)
    for (let x = 11; x < 57; x += 2) {
      grid[2 * OLED_WIDTH + x] = INK_U32;
      grid[50 * OLED_WIDTH + x] = INK_U32;
    }
    for (let y = 2; y < 51; y += 2) {
      grid[y * OLED_WIDTH + 11] = INK_U32;
      grid[y * OLED_WIDTH + 56] = INK_U32;
    }
  }

  // Upscale 128x64 -> 384x192 with exact 3x3 integer pixels (no fractional distortion)
  const img = new ImageData(W, H);
  const d32 = new Uint32Array(img.data.buffer);
  for (let y = 0; y < OLED_HEIGHT; y++) {
    const srcRow = y * OLED_WIDTH;
    const dstY = y * SCALE;
    for (let x = 0; x < OLED_WIDTH; x++) {
      const px = grid[srcRow + x];
      const dstX = x * SCALE;
      for (let sy = 0; sy < SCALE; sy++) {
        const row = (dstY + sy) * W + dstX;
        d32[row] = px;
        d32[row + 1] = px;
        d32[row + 2] = px;
      }
    }
  }

  ctx.putImageData(img, 0, 0);

  if (!isEmptyBg) {
    // Draw crisp simulated Flipper Passport text at exact Momentum coordinates (scaled 3x)
    ctx.fillStyle = `rgb(${INK_R},${INK_G},${INK_B})`;
    ctx.textBaseline = "alphabetic";
    ctx.font = "bold 21px monospace";
    ctx.fillText(String(name || "Flipper").slice(0, 10), 59 * SCALE, 10 * SCALE);
    ctx.font = "19px monospace";
    ctx.fillText(`Mood: ${mood}`, 59 * SCALE, 22 * SCALE);
    ctx.fillText(`Level: ${level}`, 59 * SCALE, 34 * SCALE);
    ctx.font = "17px monospace";
    ctx.fillText("1250/2000", 59 * SCALE, 42 * SCALE);
  }
}

export class OledAnimator {
  constructor() {
    this._targets = new Map();
    this._rafId = 0;
    this._started = false;
    this._loop = this._tick.bind(this);

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
          this._stopLoop();
        } else if (this._started && this._targets.size > 0) {
          this._ensureLoop();
        }
      });
    }
  }

  _ensureLoop() {
    if (this._rafId || !this._started || this._targets.size === 0) return;
    if (typeof document !== "undefined" && document.hidden) return;
    this._rafId = requestAnimationFrame(this._loop);
  }

  _stopLoop() {
    if (this._rafId) {
      cancelAnimationFrame(this._rafId);
      this._rafId = 0;
    }
  }

  _tick(now) {
    this._rafId = 0;
    if (typeof document !== "undefined" && document.hidden) return;

    for (const [canvas, item] of this._targets.entries()) {
      if (!canvas.isConnected) {
        this._targets.delete(canvas);
        continue;
      }
      if (item.paused) continue;
      const bundle = item.getBundle();
      if (!bundle || !bundle.framesOrder || bundle.framesOrder.length === 0) continue;

      const total = bundle.framesOrder.length;
      const interval = 1000 / Math.max(1, bundle.frameRate || 4);

      if (item.lastTick === 0 || (total > 1 && now - item.lastTick >= interval)) {
        if (item.lastTick !== 0 && total > 1) {
          item.framePos = (item.framePos + 1) % total;
        }
        item.lastTick = now;
        const idx = bundle.framesOrder[item.framePos] ?? 0;
        const bmp = bundle.bitmaps?.get(idx);
        if (bmp && bmp !== item.lastBitmap) {
          item.lastBitmap = bmp;
          drawBitmapToCanvas(canvas, bmp, bundle.width, bundle.height);
          item.onFrame?.(item.framePos, total);
        }
      }
    }

    if (this._targets.size > 0) {
      this._rafId = requestAnimationFrame(this._loop);
    }
  }

  start() {
    this._started = true;
    this._ensureLoop();
  }

  register(canvas, getBundle, opts = {}) {
    this._targets.set(canvas, {
      getBundle,
      framePos: 0,
      lastTick: 0,
      lastBitmap: null,
      paused: false,
      onFrame: opts.onFrame,
    });
    this._ensureLoop();
  }

  setPaused(canvas, paused) {
    const item = this._targets.get(canvas);
    if (item) item.paused = paused;
  }

  unregister(canvas) {
    this._targets.delete(canvas);
    if (this._targets.size === 0) {
      this._stopLoop();
    }
  }
}
