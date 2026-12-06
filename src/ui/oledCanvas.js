export const OLED_WIDTH = 128;
export const OLED_HEIGHT = 64;

// Pre-computed RGBA uint32 values (little-endian ABGR) for single-write pixel fills
const BG_R = 255, BG_G = 140, BG_B = 26;
const INK_R = 16, INK_G = 14, INK_B = 12;

const imageDataCache = new WeakMap();
let blankImageData = null;

function getBlankImageData() {
  if (!blankImageData) {
    const img = new ImageData(OLED_WIDTH, OLED_HEIGHT);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = BG_R;
      d[i + 1] = BG_G;
      d[i + 2] = BG_B;
      d[i + 3] = 255;
    }
    blankImageData = img;
  }
  return blankImageData;
}

export function bitmapToImageData(bitmap, width = 128, height = 64) {
  if (!bitmap || bitmap.length === 0) return getBlankImageData();
  const cached = imageDataCache.get(bitmap);
  if (cached) return cached;

  const img = new ImageData(OLED_WIDTH, OLED_HEIGHT);
  const d = img.data;
  const blank = getBlankImageData().data;
  d.set(blank);

  const stride = (width + 7) >> 3;
  const offsetX = Math.max(0, (OLED_WIDTH - width) >> 1);
  const offsetY = Math.max(0, OLED_HEIGHT - height);

  for (let y = 0; y < height && y + offsetY < OLED_HEIGHT; y++) {
    const rowStart = y * stride;
    const dstRow = (y + offsetY) * OLED_WIDTH + offsetX;
    for (let x = 0; x < width && x + offsetX < OLED_WIDTH; x++) {
      const byteIdx = rowStart + (x >> 3);
      if (byteIdx >= bitmap.length) break;
      if ((bitmap[byteIdx] >> (x & 7)) & 1) {
        const p = (dstRow + x) << 2;
        d[p] = INK_R;
        d[p + 1] = INK_G;
        d[p + 2] = INK_B;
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
  }

  start() {
    if (this._rafId) return;
    const loop = (now) => {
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
      this._rafId = requestAnimationFrame(loop);
    };
    this._rafId = requestAnimationFrame(loop);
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
  }

  setPaused(canvas, paused) {
    const item = this._targets.get(canvas);
    if (item) item.paused = paused;
  }

  unregister(canvas) {
    this._targets.delete(canvas);
  }
}
