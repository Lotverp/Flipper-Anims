import {
  convertRgbaFrameToBitmap,
  encodeBitmapFrame,
  FLIPPER_HEIGHT,
  FLIPPER_WIDTH,
  sanitizeAnimName,
} from "../codec/gifConverter.js";
import { decodeGifFrames } from "../codec/gifDecoder.js";
import { buildAnimsAssetPackZip, sanitizePackName } from "../codec/assetPack.js";
import { buildMetaTxt, MAX_ANIMATION_DURATION } from "../codec/manifest.js";
import { buildZip } from "../codec/zipBuilder.js";
import { stringToBytes } from "../protocol/protobuf.js";
import { escapeHtml, formatBytes, triggerDownload } from "../utils/format.js";

const DEFAULTS = {
  fps: 6,
  duration: 30,
  resizeMode: "contain",
  dither: "floyd-steinberg",
  contrast: 1.5,
  brightness: 1.1,
  sharpness: 1.8,
  invert: false,
};

export class GifStudioController {
  constructor(deps) {
    this.el = deps.elements;
    this.animator = deps.animator;
    this.toast = deps.toast;
    this.isConnected = deps.isConnected;
    this.onInstallAnimation = deps.onInstallAnimation;
    this.onInstallPack = deps.onInstallPack;
    this.onRequestConnect = deps.onRequestConnect;

    this.sourceGif = null; // { filename, width, height, frames, suggestedFps }
    this.bitmaps = new Map(); // idx -> Uint8Array (1024B)
    this.previewBundle = null;
    this.paused = false;
    this.installing = false;
    this.installingPack = false;
    this.packQueue = [];
    this._reconvertTimer = 0;

    this._wireEvents();
  }

  _wireEvents() {
    const {
      dropZone,
      fileInput,
      btnBrowse,
      btnChangeFile,
      nameInput,
      fpsInput,
      durationInput,
      resizeMode,
      ditherSelect,
      contrastInput,
      brightnessInput,
      sharpnessInput,
      invertInput,
      btnReset,
      btnPlayPause,
      btnDownloadZip,
      btnInstall,
      btnAddToPack,
      packSelect,
      btnPackClear,
      btnPackDownload,
      btnPackInstall,
    } = this.el;

    btnBrowse.addEventListener("click", () => fileInput.click());
    btnChangeFile.addEventListener("click", () => fileInput.click());

    fileInput.addEventListener("change", async () => {
      const file = fileInput.files?.[0];
      fileInput.value = "";
      if (file) await this.loadGifFile(file);
    });

    dropZone.addEventListener("dragover", (e) => {
      e.preventDefault();
      dropZone.classList.add("dragover");
    });
    dropZone.addEventListener("dragleave", () => {
      dropZone.classList.remove("dragover");
    });
    dropZone.addEventListener("drop", async (e) => {
      e.preventDefault();
      dropZone.classList.remove("dragover");
      const file = [...(e.dataTransfer?.files || [])].find((f) =>
        f.name.toLowerCase().endsWith(".gif") || f.type === "image/gif"
      );
      if (!file) {
        this.toast.show("Please drop a .gif file.", "warn");
        return;
      }
      await this.loadGifFile(file);
    });

    const scheduleReconvert = () => {
      this._syncValueLabels();
      clearTimeout(this._reconvertTimer);
      this._reconvertTimer = setTimeout(() => this._convertAllFrames(), 40);
    };

    fpsInput.addEventListener("input", () => {
      this._syncValueLabels();
      if (this.previewBundle) {
        this.previewBundle.frameRate = this._getSettings().fps;
      }
    });

    durationInput.addEventListener("input", () => this._syncValueLabels());
    nameInput.addEventListener("input", () => this._syncValueLabels());
    resizeMode.addEventListener("change", scheduleReconvert);
    ditherSelect.addEventListener("change", scheduleReconvert);
    contrastInput.addEventListener("input", scheduleReconvert);
    brightnessInput.addEventListener("input", scheduleReconvert);
    sharpnessInput.addEventListener("input", scheduleReconvert);
    invertInput.addEventListener("change", scheduleReconvert);

    btnReset.addEventListener("click", () => {
      this._applyDefaults();
      if (this.sourceGif) {
        this.el.fpsInput.value = String(this.sourceGif.suggestedFps || DEFAULTS.fps);
      }
      this._syncValueLabels();
      this._convertAllFrames();
    });

    btnPlayPause.addEventListener("click", () => {
      this.paused = !this.paused;
      this.animator.setPaused(this.el.previewCanvas, this.paused);
      btnPlayPause.textContent = this.paused ? "Play" : "Pause";
    });

    btnDownloadZip.addEventListener("click", () => this._downloadZip());
    btnInstall.addEventListener("click", () => this._installToFlipper());
    btnAddToPack?.addEventListener("click", () => this._addToPack());
    btnPackClear?.addEventListener("click", () => this._clearPack());
    btnPackDownload?.addEventListener("click", () => this._downloadPackZip());
    btnPackInstall?.addEventListener("click", () => this._installPackToFlipper());
    packSelect?.addEventListener("change", () => this._syncPackInputVisibility());
  }

  _applyDefaults() {
    this.el.fpsInput.value = String(DEFAULTS.fps);
    this.el.durationInput.value = String(DEFAULTS.duration);
    this.el.resizeMode.value = DEFAULTS.resizeMode;
    this.el.ditherSelect.value = DEFAULTS.dither;
    this.el.contrastInput.value = String(DEFAULTS.contrast);
    this.el.brightnessInput.value = String(DEFAULTS.brightness);
    this.el.sharpnessInput.value = String(DEFAULTS.sharpness);
    this.el.invertInput.checked = DEFAULTS.invert;
  }

  _getSettings() {
    const fps = Math.max(1, Math.min(30, parseInt(this.el.fpsInput.value, 10) || DEFAULTS.fps));
    const duration = Math.max(15, Math.min(MAX_ANIMATION_DURATION, parseInt(this.el.durationInput.value, 10) || DEFAULTS.duration));
    return {
      name: sanitizeAnimName(this.el.nameInput.value),
      fps,
      duration,
      resizeMode: this.el.resizeMode.value || DEFAULTS.resizeMode,
      dither: this.el.ditherSelect.value || DEFAULTS.dither,
      contrast: parseFloat(this.el.contrastInput.value) || DEFAULTS.contrast,
      brightness: parseFloat(this.el.brightnessInput.value) || DEFAULTS.brightness,
      sharpness: parseFloat(this.el.sharpnessInput.value) || DEFAULTS.sharpness,
      invert: Boolean(this.el.invertInput.checked),
    };
  }

  _syncValueLabels() {
    this.el.contrastVal.textContent = `${parseFloat(this.el.contrastInput.value).toFixed(2)}×`;
    this.el.brightnessVal.textContent = `${parseFloat(this.el.brightnessInput.value).toFixed(2)}×`;
    this.el.sharpnessVal.textContent = `${parseFloat(this.el.sharpnessInput.value).toFixed(2)}×`;
    this.el.fpsVal.textContent = `${this.el.fpsInput.value} FPS`;
  }

  async loadGifFile(file) {
    try {
      const buf = await file.arrayBuffer();
      const decoded = await decodeGifFrames(buf);

      const avgDelay =
        decoded.frames.reduce((acc, f) => acc + (f.delayMs || 100), 0) / decoded.frames.length;
      const suggestedFps = Math.max(1, Math.min(20, Math.round(1000 / Math.max(50, avgDelay))));

      this.sourceGif = {
        filename: file.name,
        width: decoded.width,
        height: decoded.height,
        frames: decoded.frames,
        suggestedFps,
      };

      this.el.nameInput.value = sanitizeAnimName(file.name);
      this.el.fpsInput.value = String(suggestedFps);
      this._syncValueLabels();

      this.el.dropZone.hidden = true;
      this.el.workspace.hidden = false;

      this.paused = false;
      this.el.btnPlayPause.textContent = "Pause";

      this._convertAllFrames();
      this.toast.show(`Loaded ${file.name} (${decoded.frames.length} frames)`, "info");
    } catch (err) {
      this.toast.show(`Failed to decode GIF: ${err.message}`, "error", 5000);
    }
  }

  _convertAllFrames() {
    if (!this.sourceGif) return;
    const settings = this._getSettings();
    const { width, height, frames } = this.sourceGif;

    const bitmaps = new Map();
    const framesOrder = [];
    for (let i = 0; i < frames.length; i++) {
      const bmp = convertRgbaFrameToBitmap(frames[i].rgba, width, height, settings);
      bitmaps.set(i, bmp);
      framesOrder.push(i);
    }

    this.bitmaps = bitmaps;
    this.previewBundle = {
      width: FLIPPER_WIDTH,
      height: FLIPPER_HEIGHT,
      frameRate: settings.fps,
      framesOrder,
      bitmaps,
    };

    this.animator.register(this.el.previewCanvas, () => this.previewBundle, {
      onFrame: (pos, total) => {
        this.el.frameInfo.textContent = `Frame ${pos + 1}/${total}`;
      },
    });
    this.animator.setPaused(this.el.previewCanvas, this.paused);

    // Estimate Flipper output size
    const estBytes = frames.length * 600 + 250;
    this.el.sourceMeta.textContent = `${this.sourceGif.filename} • ${width}×${height} → 128×64 • ${frames.length} frames (~${formatBytes(estBytes)})`;
    this.el.frameInfo.textContent = `Frame 1/${frames.length}`;
    this.refreshConnectionState();
  }

  _buildFlipperPackage() {
    if (!this.sourceGif || this.bitmaps.size === 0) return null;
    const settings = this._getSettings();
    const frameCount = this.sourceGif.frames.length;

    const files = [];
    let totalBytes = 0;

    for (let i = 0; i < frameCount; i++) {
      const bitmap = this.bitmaps.get(i);
      const bmBytes = encodeBitmapFrame(bitmap);
      totalBytes += bmBytes.length;
      files.push({ filename: `frame_${i}.bm`, bytes: bmBytes });
    }

    const metaText = buildMetaTxt({
      width: FLIPPER_WIDTH,
      height: FLIPPER_HEIGHT,
      frameCount,
      frameRate: settings.fps,
      duration: settings.duration,
    });
    const metaBytes = stringToBytes(metaText);
    totalBytes += metaBytes.length;
    files.push({ filename: "meta.txt", bytes: metaBytes });

    return {
      name: settings.name,
      metaText,
      meta: {
        width: FLIPPER_WIDTH,
        height: FLIPPER_HEIGHT,
        frameRate: settings.fps,
        framesOrder: Array.from({ length: frameCount }, (_, i) => i),
        duration: settings.duration,
      },
      files,
      totalBytes,
      previewBundle: this.previewBundle,
      activate: Boolean(this.el.activateNow.checked),
    };
  }

  _downloadZip() {
    const pkg = this._buildFlipperPackage();
    if (!pkg) return;

    const entries = pkg.files.map((f) => ({
      path: `${pkg.name}/${f.filename}`,
      bytes: f.bytes,
    }));
    const zipBytes = buildZip(entries);
    triggerDownload(zipBytes, `${pkg.name}.zip`, "application/zip");

    this.toast.show(
      `Downloaded ${pkg.name}.zip (${pkg.files.length - 1} .bm frames + meta.txt, ${formatBytes(pkg.totalBytes)})`,
      "success"
    );
  }

  refreshAssetPacks(packs = [], selectName = null) {
    const sel = this.el.packSelect;
    if (!sel) return;
    const prev = selectName || sel.value;
    sel.innerHTML = "";

    const sorted = [...new Set(packs)].sort((a, b) => a.localeCompare(b));
    for (const pack of sorted) {
      const opt = document.createElement("option");
      opt.value = pack;
      opt.textContent = `/ext/asset_packs/${pack}`;
      sel.appendChild(opt);
    }

    const newOpt = document.createElement("option");
    newOpt.value = "__new__";
    newOpt.textContent = sorted.length > 0 ? "+ Create new pack..." : "New Asset Pack (specify name)";
    sel.appendChild(newOpt);

    if (prev && sorted.includes(prev)) {
      sel.value = prev;
    } else if (sorted.length > 0 && !prev) {
      sel.value = sorted[0];
    } else {
      sel.value = "__new__";
    }
    this._syncPackInputVisibility();
  }

  _syncPackInputVisibility() {
    if (!this.el.packSelect || !this.el.newPackWrap) return;
    this.el.newPackWrap.hidden = this.el.packSelect.value !== "__new__";
  }

  getTargetPackName() {
    const sel = this.el.packSelect?.value;
    if (sel && sel !== "__new__") return sanitizePackName(sel);
    return sanitizePackName(this.el.newPackInput?.value, "Custom_Anims");
  }

  _addToPack() {
    const pkg = this._buildFlipperPackage();
    if (!pkg) return;

    const existingIdx = this.packQueue.findIndex((p) => p.name === pkg.name);
    if (existingIdx >= 0) {
      this.packQueue[existingIdx] = pkg;
      this.toast.show(`Updated "${pkg.name}" in Asset Pack queue.`, "info");
    } else {
      this.packQueue.push(pkg);
      this.toast.show(`Added "${pkg.name}" to Asset Pack (${this.packQueue.length} total).`, "success");
    }
    this._renderPackQueue();
  }

  _removeFromPack(name) {
    this.packQueue = this.packQueue.filter((p) => p.name !== name);
    this._renderPackQueue();
  }

  _clearPack() {
    this.packQueue = [];
    this._renderPackQueue();
  }

  _renderPackQueue() {
    const { packPanel, packCount, packList } = this.el;
    if (!packPanel || !packList) return;

    packPanel.hidden = this.packQueue.length === 0;
    if (packCount) {
      packCount.textContent = `${this.packQueue.length} animation${this.packQueue.length === 1 ? "" : "s"}`;
    }

    packList.innerHTML = "";
    for (const pkg of this.packQueue) {
      const row = document.createElement("div");
      row.className = "gif-pack-item";
      const frameCount = pkg.meta.framesOrder.length;
      row.innerHTML = `
        <div class="gif-pack-item-info">
          <span class="gif-pack-item-name mono">${escapeHtml(pkg.name)}</span>
          <span class="gif-pack-item-meta">${frameCount} frame${frameCount === 1 ? "" : "s"} • ${pkg.meta.frameRate} FPS • ${formatBytes(pkg.totalBytes)}</span>
        </div>
        <button type="button" class="btn btn-sm btn-ghost js-pack-remove" title="Remove from pack">Remove</button>
      `;
      row.querySelector(".js-pack-remove").addEventListener("click", () => this._removeFromPack(pkg.name));
      packList.appendChild(row);
    }

    this.refreshConnectionState();
  }

  _downloadPackZip() {
    if (this.packQueue.length === 0) return;
    const packName = this.getTargetPackName();
    const result = buildAnimsAssetPackZip(packName, this.packQueue);
    triggerDownload(result.zipBytes, result.filename, "application/zip");
    this.toast.show(
      `Downloaded ${result.filename} (${this.packQueue.length} animation${this.packQueue.length === 1 ? "" : "s"}, ${formatBytes(result.totalBytes)})`,
      "success",
      4500
    );
  }

  async _installPackToFlipper() {
    if (this.installingPack || this.packQueue.length === 0) return;
    if (!this.isConnected()) {
      this.onRequestConnect();
      return;
    }

    const packName = this.getTargetPackName();
    this.installingPack = true;
    this.refreshConnectionState();
    if (this.el.btnPackInstall) this.el.btnPackInstall.textContent = "Installing Pack...";

    try {
      await this.onInstallPack(packName, this.packQueue);
      this.packQueue = [];
      this._renderPackQueue();
    } catch (err) {
      this.toast.show(`Pack install failed: ${err.message || err}`, "error", 5000);
    } finally {
      this.installingPack = false;
      this.refreshConnectionState();
    }
  }

  async _installToFlipper() {
    if (this.installing) return;
    if (!this.isConnected()) {
      this.onRequestConnect();
      return;
    }

    const pkg = this._buildFlipperPackage();
    if (!pkg) return;

    this.installing = true;
    this.el.btnInstall.disabled = true;
    this.el.btnInstall.textContent = "Installing...";

    try {
      await this.onInstallAnimation(pkg);
    } catch (err) {
      this.toast.show(`Install failed: ${err.message || err}`, "error", 5000);
    } finally {
      this.installing = false;
      this.refreshConnectionState();
    }
  }

  refreshConnectionState() {
    const connected = this.isConnected();
    const hasGif = Boolean(this.sourceGif);
    this.el.btnDownloadZip.disabled = !hasGif;
    this.el.btnInstall.disabled = !hasGif || this.installing;
    if (this.el.btnAddToPack) this.el.btnAddToPack.disabled = !hasGif;
    if (!this.installing) {
      this.el.btnInstall.textContent = connected
        ? "Install to Flipper"
        : "Connect USB to install";
    }

    const hasPackItems = this.packQueue.length > 0;
    if (this.el.btnPackDownload) this.el.btnPackDownload.disabled = !hasPackItems || this.installingPack;
    if (this.el.btnPackInstall) {
      this.el.btnPackInstall.disabled = !hasPackItems || this.installingPack;
      if (!this.installingPack) {
        this.el.btnPackInstall.textContent = connected
          ? "Install Pack to Flipper"
          : "Connect USB to install Pack";
      }
    }
  }
}
