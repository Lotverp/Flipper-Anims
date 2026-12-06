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
