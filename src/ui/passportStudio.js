import { decodeBmx, encodeBmx } from "../codec/bmCodec.js";
import { computeDrawRect, convertRgbaFrameToBitmap } from "../codec/gifConverter.js";
import { buildZip } from "../codec/zipBuilder.js";
import { escapeHtml, formatBytes } from "../utils/format.js";
import { drawExactBitmapToCanvas, drawPassportComposite } from "./oledCanvas.js";

const DEFAULTS = {
  resizeMode: "cover",
  dither: "floyd-steinberg",
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
  contrast: 1.25,
  brightness: 0.95,
  sharpness: 1.5,
  invert: false,
};

const BG_SIZE = { width: 128, height: 64 };
const PFP_SIZE = { width: 46, height: 49 };

const MOOD_META = {
  happy: { label: "Happy", file: "passport_happy_46x49.bmx" },
  okay: { label: "Okay", file: "passport_okay_46x49.bmx" },
  bad: { label: "Angry", file: "passport_bad_46x49.bmx" },
};

const TRASH_ICON_SVG = `
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
    <polyline points="3 6 5 6 21 6"/>
    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
    <path d="M10 11v6M14 11v6"/>
    <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
  </svg>
`;

let _emptyPfpAsset = null;
function getEmptyPfpAsset() {
  if (!_emptyPfpAsset) {
    const bitmap = new Uint8Array(Math.ceil(PFP_SIZE.width / 8) * PFP_SIZE.height);
    _emptyPfpAsset = {
      title: "None (Empty)",
      width: PFP_SIZE.width,
      height: PFP_SIZE.height,
      bitmap,
      bytes: encodeBmx(bitmap, PFP_SIZE.width, PFP_SIZE.height),
      isEmptyPfp: true,
    };
  }
  return _emptyPfpAsset;
}

let _emptyBgAsset = null;
function getEmptyBgAsset() {
  if (!_emptyBgAsset) {
    const bitmap = new Uint8Array(Math.ceil(BG_SIZE.width / 8) * BG_SIZE.height);
    _emptyBgAsset = {
      title: "Empty Background",
      width: BG_SIZE.width,
      height: BG_SIZE.height,
      bitmap,
      bytes: encodeBmx(bitmap, BG_SIZE.width, BG_SIZE.height),
      isEmptyBg: true,
    };
  }
  return _emptyBgAsset;
}

/**
 * Extract the (11, 2, 46, 49) region from a 128x64 background bitmap so that
 * when Flipper's Passport draws the 46x49 PFP opaquely, it blends seamlessly
 * with the background instead of painting a blank white/orange box over it.
 */
function extractBgSliceAsPfp(bgBitmap) {
  const bgStride = Math.ceil(BG_SIZE.width / 8);
  const pfpW = PFP_SIZE.width;
  const pfpH = PFP_SIZE.height;
  const pfpStride = Math.ceil(pfpW / 8);
  const bitmap = new Uint8Array(pfpStride * pfpH);
  for (let py = 0; py < pfpH; py++) {
    const bgY = 2 + py;
    const bgRow = bgY * bgStride;
    const pfpRow = py * pfpStride;
    for (let px = 0; px < pfpW; px++) {
      const bgX = 11 + px;
      if ((bgBitmap[bgRow + (bgX >> 3)] >> (bgX & 7)) & 1) {
        bitmap[pfpRow + (px >> 3)] |= 1 << (px & 7);
      }
    }
  }
  return {
    title: "None (Transparent)",
    width: pfpW,
    height: pfpH,
    bitmap,
    bytes: encodeBmx(bitmap, pfpW, pfpH),
    isEmptyPfp: true,
  };
}

let _prohibitionBitmap = null;
function getProhibitionIconBitmap() {
  if (!_prohibitionBitmap) {
    const w = PFP_SIZE.width;
    const h = PFP_SIZE.height;
    const stride = Math.ceil(w / 8);
    const bmp = new Uint8Array(stride * h);
    const cx = (w - 1) / 2;
    const cy = (h - 1) / 2;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const r = Math.hypot(dx, dy);
        const onRing = r >= 13 && r <= 16.2;
        const onSlash = r <= 15.5 && Math.abs(dx + dy) <= 2.2;
        if (onRing || onSlash) {
          bmp[y * stride + (x >> 3)] |= 1 << (x & 7);
        }
      }
    }
    _prohibitionBitmap = bmp;
  }
  return _prohibitionBitmap;
}

function bitmapToRgba(bitmap, width, height) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const stride = Math.ceil(width / 8);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    for (let x = 0; x < width; x++) {
      const byteIdx = row + (x >> 3);
      const isInk = byteIdx < bitmap.length && ((bitmap[byteIdx] >> (x & 7)) & 1);
      const v = isInk ? 0 : 255;
      const p = (y * width + x) * 4;
      rgba[p] = v;
      rgba[p + 1] = v;
      rgba[p + 2] = v;
      rgba[p + 3] = 255;
    }
  }
  return rgba;
}

function sanitizePackName(raw) {
  const clean = String(raw || "Custom_Passport")
    .trim()
    .replace(/[^a-zA-Z0-9 _-]+/g, "_")
    .replace(/\s+/g, "_")
    .replace(/^_+|_+$/g, "");
  return (clean || "Custom_Passport").slice(0, 32);
}

function triggerDownload(bytes, filename, mime = "application/octet-stream") {
  const blob = new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export class PassportStudioController {
  constructor(deps) {
    this.el = deps.elements;
    this.toast = deps.toast;
    this.isConnected = deps.isConnected;
    this.getDeviceName = deps.getDeviceName;
    this.getFirmwareInfo = deps.getFirmwareInfo;
    this.getAssetPacks = deps.getAssetPacks;
    this.onInstallPassport = deps.onInstallPassport;
    this.onLoadCustomAssets = deps.onLoadCustomAssets;
    this.onSaveCustomAsset = deps.onSaveCustomAsset;
    this.onDeleteCustomAsset = deps.onDeleteCustomAsset;
    this.onLoadPackPassport = deps.onLoadPackPassport;
    this.onRequestConnect = deps.onRequestConnect;

    this.loaded = false;
    this.loading = false;
    this.backgrounds = [];
    this.profiles = [];
    this.customBackgrounds = [];
    this.customProfiles = [];
    this.bmxCache = new Map(); // url -> { width, height, bitmap, bytes }
    this.inflightBmx = new Map();

    this.activeTab = "backgrounds"; // "backgrounds" | "profiles" | "creator"
    this.previewMood = "happy";
    this.bgSearch = "";
    this.pfpSearch = "";
    this.pfpGroup = "all";

    // Staged Passport composition: { title, bitmap, bytes, width, height }
    this.staged = {
      bg: null,
      happy: null,
      okay: null,
      bad: null,
    };
    this.clearedSlots = new Set();
    this._userChoseNewPack = false;
    this._customSynced = false;
    this._syncingCustom = false;
    this._customSyncGen = 0;

    // Custom creator state (isolated per asset kind: bg vs pfp)
    this.creatorKind = "pfp"; // "bg" | "pfp"
    this.creatorDrafts = {
      bg: { name: "", source: null, result: null, framing: { offsetX: 0, offsetY: 0 }, settings: { ...DEFAULTS } },
      pfp: { name: "", source: null, result: null, framing: { offsetX: 0, offsetY: 0 }, settings: { ...DEFAULTS }, appliedMoods: [] },
    };
    this._reconvertTimer = 0;
    this._installing = false;

    this._observer = null;
    this._setupObserver();
    this._applyCreatorDefaults();
    this._wireEvents();
    this.renderComposite();
    this.refreshConnectionState();
  }

  _setupObserver() {
    this._observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const canvas = /** @type {HTMLCanvasElement} */ (entry.target);
          const item = canvas._passportItem;
          if (!item) continue;
          this._observer.unobserve(canvas);
          this._loadAndPaintItem(item, canvas);
        }
      },
      { rootMargin: "220px" }
    );
  }

  async ensureLoaded() {
    if (this.loaded || this.loading) return;
    this.loading = true;
    if (this.el.passportLoading) this.el.passportLoading.hidden = false;

    try {
      const res = await fetch("./data/passport-catalog.json", { cache: "no-cache" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      this.backgrounds = data.backgrounds || [];
      this.profiles = data.profiles || [];
      this.loaded = true;

      this._updateBackgroundCount();
      this._updateProfileCount();

      this._populateProfileGroups();
      this._renderBackgroundGrid();
      this._renderProfileGrid();
    } catch (err) {
      this.toast.show(`Failed to load Passport catalog: ${err.message}`, "error", 5000);
    } finally {
      this.loading = false;
      if (this.el.passportLoading) this.el.passportLoading.hidden = true;
    }
  }

  _assetUrl(item) {
    return item?.bmxUrl || item?.pngUrl || "";
  }

  async _decodePngToBmx(blob) {
    const objUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error("Failed to decode PNG image"));
        i.src = objUrl;
      });
      const width = img.naturalWidth || 46;
      const height = img.naturalHeight || 49;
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
      return { width, height, bitmap, bytes: encodeBmx(bitmap, width, height) };
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  async _fetchBmx(url) {
    if (!url) throw new Error("Missing asset URL");
    if (this.bmxCache.has(url)) return this.bmxCache.get(url);
    if (this.inflightBmx.has(url)) return this.inflightBmx.get(url);

    const promise = (async () => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      let result;
      if (/\.png(?:$|\?)/i.test(url)) {
        result = await this._decodePngToBmx(await res.blob());
      } else {
        const bytes = new Uint8Array(await res.arrayBuffer());
        const { width, height, bitmap } = decodeBmx(bytes);
        result = { width, height, bitmap, bytes };
      }
      this.bmxCache.set(url, result);
      return result;
    })();

    this.inflightBmx.set(url, promise);
    try {
      return await promise;
    } finally {
      this.inflightBmx.delete(url);
    }
  }

  async _loadAndPaintItem(item, canvas) {
    try {
      const decoded = await this._fetchBmx(this._assetUrl(item));
      if (!canvas.isConnected) return;
      drawExactBitmapToCanvas(canvas, decoded.bitmap, decoded.width || item.width, decoded.height || item.height);
      canvas.closest(".oled-bezel")?.querySelector(".oled-loading")?.remove();
    } catch {
      const loader = canvas.closest(".oled-bezel")?.querySelector(".oled-loading");
      if (loader) loader.textContent = "Error";
    }
  }

  _wireEvents() {
    const e = this.el;

    // Sub-tabs
    e.passportTabBg?.addEventListener("click", () => this.setSubTab("backgrounds"));
    e.passportTabPfp?.addEventListener("click", () => this.setSubTab("profiles"));
    e.passportTabCreate?.addEventListener("click", () => this.setSubTab("creator"));
    e.btnOpenPassportCreator?.addEventListener("click", () => {
      this.setSubTab("creator");
      e.passportCreatorPanel?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });

    // Mood preview switcher
    e.passportMoodBtns?.forEach((btn) => {
      btn.addEventListener("click", () => {
        this.previewMood = btn.dataset.mood || "happy";
        e.passportMoodBtns.forEach((b) => b.classList.toggle("active", b === btn));
        this.renderComposite();
      });
    });

    // Clear individual slots
    e.passportSlotList?.addEventListener("click", (ev) => {
      const btn = ev.target.closest(".js-clear-slot");
      if (!btn) return;
      const slot = btn.dataset.slot;
      if (slot && slot in this.staged) {
        this.staged[slot] = null;
        this.clearedSlots.add(slot);
        this.refreshConnectionState();
      }
    });

    // Pack selector
    e.passportPackSelect?.addEventListener("change", () => {
      const isNew = e.passportPackSelect.value === "__NEW__";
      this._userChoseNewPack = isNew;
      if (e.passportNewPackWrap) e.passportNewPackWrap.hidden = !isNew;
      this.refreshConnectionState();
      if (!isNew && this.isConnected()) {
        this.loadSelectedPackPassport({ onlyIfEmpty: false });
      }
    });

    // Composite install & export
    e.btnPassportInstall?.addEventListener("click", () => this._installStagedToFlipper());
    e.btnPassportDownloadZip?.addEventListener("click", () => this._downloadStagedZip());

    // Gallery search & filters
    e.passportBgSearch?.addEventListener("input", () => {
      this.bgSearch = e.passportBgSearch.value.trim().toLowerCase();
      this._renderBackgroundGrid();
    });
    e.passportPfpSearch?.addEventListener("input", () => {
      this.pfpSearch = e.passportPfpSearch.value.trim().toLowerCase();
      this._renderProfileGrid();
    });
    e.passportPfpGroup?.addEventListener("change", () => {
      this.pfpGroup = e.passportPfpGroup.value || "all";
      this._renderProfileGrid();
    });

    // Custom Creator mode switch
    e.passportCreateBgBtn?.addEventListener("click", () => this.setCreatorKind("bg"));
    e.passportCreatePfpBtn?.addEventListener("click", () => this.setCreatorKind("pfp"));

    // Custom Creator dropzone + file picker
    const openPicker = () => e.passportFileInput?.click();
    e.btnPassportBrowse?.addEventListener("click", (ev) => {
      ev.stopPropagation();
      openPicker();
    });
    e.btnPassportChangeImg?.addEventListener("click", openPicker);
    e.passportDropZone?.addEventListener("click", openPicker);
    e.passportDropZone?.addEventListener("dragover", (ev) => {
      ev.preventDefault();
      e.passportDropZone.classList.add("dragover");
    });
    e.passportDropZone?.addEventListener("dragleave", () => {
      e.passportDropZone.classList.remove("dragover");
    });
    e.passportDropZone?.addEventListener("drop", (ev) => {
      ev.preventDefault();
      e.passportDropZone.classList.remove("dragover");
      const file = ev.dataTransfer?.files?.[0];
      if (file) this._loadCreatorImage(file);
    });
    e.passportFileInput?.addEventListener("change", () => {
      const file = e.passportFileInput.files?.[0];
      if (file) this._loadCreatorImage(file);
      e.passportFileInput.value = "";
    });

    // Creator live conversion controls
    const schedule = () => {
      this._syncCreatorLabels();
      clearTimeout(this._reconvertTimer);
      this._reconvertTimer = setTimeout(() => this._reconvertCreator(), 40);
    };
    e.passportCreatorNameInput?.addEventListener("input", () => {
      const draft = this._activeDraft();
      if (!draft) return;
      draft.name = e.passportCreatorNameInput.value;
      if (draft.result) {
        draft.result.title = `Custom: ${draft.name.trim() || draft.source?.title || "Custom"}`;
        this.renderComposite();
      }
    });
    e.passportResizeMode?.addEventListener("change", schedule);
    e.passportDitherSelect?.addEventListener("change", schedule);
    e.passportZoomInput?.addEventListener("input", schedule);
    e.passportContrastInput?.addEventListener("input", schedule);
    e.passportBrightnessInput?.addEventListener("input", schedule);
    e.passportSharpnessInput?.addEventListener("input", schedule);
    e.passportInvertInput?.addEventListener("change", schedule);
    e.passportCreatorTarget?.addEventListener("change", () => {
      const draft = this.creatorDrafts.pfp;
      if (this.creatorKind === "pfp" && draft.result) {
        const target = e.passportCreatorTarget.value || "all";
        const moods = target === "all" ? ["happy", "okay", "bad"] : [target];
        const prevMoods = draft.appliedMoods || [];
        for (const m of prevMoods) {
          if (!moods.includes(m) && this.staged[m] === draft.result) {
            this.staged[m] = null;
          }
        }
        for (const m of moods) {
          this.staged[m] = draft.result;
          this.clearedSlots.delete(m);
        }
        draft.appliedMoods = moods;
        if (moods.length === 1) {
          this.previewMood = moods[0];
          e.passportMoodBtns?.forEach((b) => b.classList.toggle("active", b.dataset.mood === moods[0]));
        }
      }
      this.refreshConnectionState();
    });
    e.btnPassportCenter?.addEventListener("click", () => {
      this._resetCreatorFraming();
      this._reconvertCreator();
    });
    e.btnPassportReset?.addEventListener("click", () => {
      this._applyCreatorDefaults();
      this._reconvertCreator();
    });

    this._bindCreatorCanvasInteraction(e.passportCompositeCanvas, true);

    // Creator actions
    e.btnPassportSaveCatalog?.addEventListener("click", () => this._saveCreatorToCatalog());
    e.btnPassportCreatorDownload?.addEventListener("click", () => this._downloadCreatorBmx());
  }

  setSubTab(tab) {
    this.activeTab = tab;
    const e = this.el;
    e.passportTabBg?.classList.toggle("active", tab === "backgrounds");
    e.passportTabPfp?.classList.toggle("active", tab === "profiles");
    e.passportTabCreate?.classList.toggle("active", tab === "creator");
    if (e.passportBgPanel) e.passportBgPanel.hidden = tab !== "backgrounds";
    if (e.passportPfpPanel) e.passportPfpPanel.hidden = tab !== "profiles";
    if (e.passportCreatorPanel) e.passportCreatorPanel.hidden = tab !== "creator";
    this.renderComposite();
  }

  _activeDraft() {
    return this.creatorDrafts[this.creatorKind];
  }

  _syncUiFromDraft(draft) {
    const e = this.el;
    const s = draft.settings || DEFAULTS;
    if (e.passportCreatorNameInput) e.passportCreatorNameInput.value = draft.name || "";
    if (e.passportResizeMode) e.passportResizeMode.value = s.resizeMode;
    if (e.passportDitherSelect) e.passportDitherSelect.value = s.dither;
    if (e.passportZoomInput) e.passportZoomInput.value = String(s.zoom);
    if (e.passportContrastInput) e.passportContrastInput.value = String(s.contrast);
    if (e.passportBrightnessInput) e.passportBrightnessInput.value = String(s.brightness);
    if (e.passportSharpnessInput) e.passportSharpnessInput.value = String(s.sharpness);
    if (e.passportInvertInput) e.passportInvertInput.checked = Boolean(s.invert);
    this._syncCreatorLabels();

    const hasSource = Boolean(draft.source);
    if (e.passportDropZone) e.passportDropZone.hidden = hasSource;
    if (e.passportCreatorWorkspace) e.passportCreatorWorkspace.hidden = !hasSource;
    if (e.passportCreatorMeta) {
      if (draft.source && draft.result) {
        e.passportCreatorMeta.textContent = `${draft.source.filename} (${draft.source.width}×${draft.source.height}) → ${draft.result.width}×${draft.result.height} • ${formatBytes(draft.result.bytes.length)} .bmx`;
      } else {
        e.passportCreatorMeta.textContent = "Ready";
      }
    }
  }

  setCreatorKind(kind) {
    const prevDraft = this._activeDraft();
    if (prevDraft) {
      prevDraft.settings = this._getCreatorSettings();
    }
    this.creatorKind = kind === "pfp" ? "pfp" : "bg";
    const isPfp = this.creatorKind === "pfp";
    const e = this.el;
    e.passportCreateBgBtn?.classList.toggle("active", !isPfp);
    e.passportCreatePfpBtn?.classList.toggle("active", isPfp);
    if (e.passportCreatorDimTag) {
      e.passportCreatorDimTag.textContent = isPfp ? "46×49 px • Profile Picture (.bmx)" : "128×64 px • Background (.bmx)";
    }
    if (e.passportCreatorTargetWrap) {
      e.passportCreatorTargetWrap.hidden = !isPfp;
    }
    this._syncUiFromDraft(this._activeDraft());
    this.refreshConnectionState();
  }

  refreshAssetPacks(packs = [], selectPack = null) {
    const sel = this.el.passportPackSelect;
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = "";

    for (const pack of packs) {
      const opt = document.createElement("option");
      opt.value = pack;
      opt.textContent = `/ext/asset_packs/${pack}`;
      sel.appendChild(opt);
    }

    const createOpt = document.createElement("option");
    createOpt.value = "__NEW__";
    createOpt.textContent = packs.length > 0 ? "+ Create new Asset Pack..." : "+ Create new Asset Pack (Custom_Passport)";
    sel.appendChild(createOpt);

    if (packs.length === 0) {
      this._userChoseNewPack = false;
      sel.value = "__NEW__";
    } else if (selectPack && packs.includes(selectPack)) {
      this._userChoseNewPack = false;
      sel.value = selectPack;
    } else if (prev && prev !== "__NEW__" && packs.includes(prev)) {
      sel.value = prev;
    } else if (this._userChoseNewPack) {
      sel.value = "__NEW__";
    } else if (packs.includes("Custom_Passport")) {
      sel.value = "Custom_Passport";
    } else {
      sel.value = packs[0];
    }

    if (this.el.passportNewPackWrap) {
      this.el.passportNewPackWrap.hidden = sel.value !== "__NEW__";
    }
    this.refreshConnectionState();
  }

  async loadSelectedPackPassport({ onlyIfEmpty = false } = {}) {
    if (!this.onLoadPackPassport || !this.isConnected()) return;
    const sel = this.el.passportPackSelect;
    if (!sel || sel.value === "__NEW__") return;
    if (onlyIfEmpty && (this.staged.bg || this.staged.happy || this.staged.okay || this.staged.bad || this.clearedSlots.size > 0)) {
      return;
    }
    const packName = this.getTargetPackName();
    try {
      const loaded = await this.onLoadPackPassport(packName);
      if (this.getTargetPackName() !== packName || !this.isConnected()) return;
      if (onlyIfEmpty && (this.staged.bg || this.staged.happy || this.staged.okay || this.staged.bad || this.clearedSlots.size > 0)) {
        return;
      }

      let loadedBg = null;
      if (loaded.bg?.bytes) {
        try {
          const dec = decodeBmx(loaded.bg.bytes);
          if (dec.bitmap.length > 0) {
            const allZero = dec.bitmap.every((b) => b === 0);
            loadedBg = allZero
              ? {
                  title: "Empty Background",
                  width: dec.width || 128,
                  height: dec.height || 64,
                  bitmap: dec.bitmap,
                  bytes: loaded.bg.bytes,
                  isEmptyBg: true,
                }
              : {
                  title: `${packName} (on Flipper)`,
                  width: dec.width || 128,
                  height: dec.height || 64,
                  bitmap: dec.bitmap,
                  bytes: loaded.bg.bytes,
                };
          }
        } catch {
          // Ignore malformed .bmx
        }
      }

      const bgSliceBmp = loadedBg?.bitmap ? extractBgSliceAsPfp(loadedBg.bitmap).bitmap : null;
      const decodeMood = (entry) => {
        if (!entry?.bytes) return null;
        try {
          const dec = decodeBmx(entry.bytes);
          if (dec.bitmap.length === 0) return null;
          const allZero = dec.bitmap.every((b) => b === 0);
          const matchesSlice =
            bgSliceBmp &&
            dec.bitmap.length === bgSliceBmp.length &&
            dec.bitmap.every((b, idx) => b === bgSliceBmp[idx]);
          if (allZero || matchesSlice) {
            return {
              title: "None (Empty)",
              width: dec.width || PFP_SIZE.width,
              height: dec.height || PFP_SIZE.height,
              bitmap: dec.bitmap,
              bytes: entry.bytes,
              isEmptyPfp: true,
            };
          }
          return {
            title: `${packName} (on Flipper)`,
            width: dec.width || PFP_SIZE.width,
            height: dec.height || PFP_SIZE.height,
            bitmap: dec.bitmap,
            bytes: entry.bytes,
          };
        } catch {
          return null;
        }
      };

      this.staged = {
        bg: loadedBg,
        happy: decodeMood(loaded.happy),
        okay: decodeMood(loaded.okay),
        bad: decodeMood(loaded.bad),
      };
      this.clearedSlots.clear();
      this.refreshConnectionState();
    } catch {
      // Ignore read errors
    }
  }

  getTargetPackName() {
    const sel = this.el.passportPackSelect;
    if (!sel || sel.value === "__NEW__") {
      return sanitizePackName(this.el.passportNewPackInput?.value || "Custom_Passport");
    }
    return sanitizePackName(sel.value);
  }

  _isFirmwareSupported() {
    const fw = this.getFirmwareInfo?.() || { fork: "", version: "" };
    const fork = (fw.fork || "").trim().toLowerCase();
    const low = `${fork} ${fw.version || ""}`.toLowerCase();
    return (
      fork === "rm" ||
      low.includes("momentum") ||
      low.includes("mntm") ||
      low.includes("xtreme") ||
      low.includes("roguemaster") ||
      low.includes("squach")
    );
  }

  _getFirmwareLabel() {
    const fw = this.getFirmwareInfo?.() || { fork: "", version: "" };
    return `${fw.fork || "Official"} ${fw.version || ""}`.trim();
  }

  refreshConnectionState() {
    const connected = this.isConnected();
    const unsupported = connected && !this._isFirmwareSupported();
    const fwLabel = this._getFirmwareLabel();

    const hasFiles = this._collectStagedFiles().length > 0;
    const hasEffective = hasFiles || (connected && this.clearedSlots.size > 0);

    if (this.el.btnPassportInstall) {
      this.el.btnPassportInstall.disabled = this._installing || !hasEffective || unsupported;
      this.el.btnPassportInstall.title = unsupported
        ? `${fwLabel} does not support external .bmx Passport Asset Packs (requires Momentum / Xtreme / RogueMaster)`
        : "";
      this.el.btnPassportInstall.textContent = this._installing
        ? "Installing..."
        : unsupported
          ? `Unsupported on ${fwLabel}`
          : connected
            ? "Install to Flipper"
            : "Connect USB to install";
    }
    if (this.el.btnPassportDownloadZip) {
      this.el.btnPassportDownloadZip.disabled = !hasFiles;
    }

    const hasCreator = Boolean(this._activeDraft()?.result);
    if (this.el.btnPassportCreatorDownload) this.el.btnPassportCreatorDownload.disabled = !hasCreator;
    if (this.el.btnPassportSaveCatalog) {
      this.el.btnPassportSaveCatalog.disabled = this._installing || !hasCreator;
      this.el.btnPassportSaveCatalog.textContent = connected
        ? "Save to Profile Pictures"
        : "Connect USB to save";
    }

    this.renderComposite();
  }

  _getEffectiveSlots() {
    const slots = { ...this.staged };
    if (slots.bg?.bitmap) {
      let bgSlice = null;
      for (const m of ["happy", "okay", "bad"]) {
        if (slots[m]?.isEmptyPfp) {
          if (!bgSlice) bgSlice = extractBgSliceAsPfp(slots.bg.bitmap);
          slots[m] = bgSlice;
        }
      }
    }
    return slots;
  }

  renderComposite() {
    const canvas = this.el.passportCompositeCanvas;
    if (!canvas) return;
    const isCreatorInteractive = this.activeTab === "creator" && Boolean(this._activeDraft()?.source);
    canvas.classList.toggle("passport-interactive-canvas", isCreatorInteractive);
    if (this.el.passportPreviewHint) {
      this.el.passportPreviewHint.textContent = isCreatorInteractive
        ? "Drag to move • Scroll to zoom"
        : "128×64 Live Preview";
    }

    const slots = this._getEffectiveSlots();
    const pfpSlot = slots[this.previewMood] || slots.happy || slots.okay || slots.bad;
    drawPassportComposite(canvas, {
      bgBitmap: slots.bg?.bitmap || null,
      pfpBitmap: pfpSlot?.bitmap || null,
      isEmptyBg: Boolean(slots.bg?.isEmptyBg),
      name: this.getDeviceName?.() || "Flipper",
      mood: MOOD_META[this.previewMood]?.label || "Happy",
      level: 3,
    });

    if (this.el.passportSlotList) {
      const pills = [
        { key: "bg", label: "BG", item: slots.bg, staged: this.staged.bg },
        { key: "happy", label: "Happy", item: slots.happy, staged: this.staged.happy },
        { key: "okay", label: "Okay", item: slots.okay, staged: this.staged.okay },
        { key: "bad", label: "Angry", item: slots.bad, staged: this.staged.bad },
      ];
      this.el.passportSlotList.innerHTML = pills
        .map(
          (s) => `
          <span class="passport-pill ${s.item ? "is-filled" : ""}" title="${escapeHtml(s.item ? s.item.title : "Default")}">
            <strong>${s.label}:</strong> ${s.item ? escapeHtml(s.item.title) : "Default"}
            ${s.staged ? `<button type="button" class="icon-btn js-clear-slot" data-slot="${s.key}" title="Clear ${s.label}">×</button>` : ""}
          </span>`
        )
        .join("");
    }
  }

  async syncFlipperCustomPfps(force = false) {
    if (!this.onLoadCustomAssets || !this.isConnected()) return;
    if (!force && (this._customSynced || this._syncingCustom)) return;
    this._syncingCustom = true;
    const gen = ++this._customSyncGen;
    const loadPfps = async () => {
      const files = await this.onLoadCustomAssets("pfp");
      const out = [];
      for (const f of files) {
        try {
          const dec = decodeBmx(f.bytes);
          const title = f.filename.replace(/\.bmx$/i, "");
          out.push({
            id: `flipper_pfp_${f.filename}`,
            filename: f.filename,
            name: title,
            title,
            group: "Custom",
            width: dec.width || PFP_SIZE.width,
            height: dec.height || PFP_SIZE.height,
            sizeBytes: f.bytes.length,
            bitmap: dec.bitmap,
            bytes: f.bytes,
            isCustom: true,
          });
        } catch {
          // Skip invalid .bmx
        }
      }
      return out;
    };
    try {
      const pfps = await loadPfps();
      if (gen !== this._customSyncGen || !this.isConnected()) return;
      this.customBackgrounds = [];
      this.customProfiles = pfps;
      this._customSynced = true;
      this._updateBackgroundCount();
      this._updateProfileCount();
      this._populateProfileGroups();
      this._renderBackgroundGrid();
      this._renderProfileGrid();
    } catch {
      // Ignore read errors
    } finally {
      this._syncingCustom = false;
    }
  }

  clearFlipperCustomPfps() {
    this._customSyncGen++;
    this._customSynced = false;
    this._syncingCustom = false;
    if (this.customBackgrounds.length === 0 && this.customProfiles.length === 0) return;
    this.customBackgrounds = [];
    this.customProfiles = [];
    this._updateBackgroundCount();
    this._updateProfileCount();
    this._populateProfileGroups();
    this._renderBackgroundGrid();
    this._renderProfileGrid();
  }

  _updateBackgroundCount() {
    if (this.el.passportBgCount) {
      this.el.passportBgCount.textContent = String(this.backgrounds.length);
    }
  }

  _updateProfileCount() {
    if (this.el.passportPfpCount) {
      this.el.passportPfpCount.textContent = String(this.customProfiles.length + this.profiles.length);
    }
  }

  async _saveCreatorToCatalog() {
    const draft = this._activeDraft();
    if (!draft?.result) return;
    if (!this.isConnected()) {
      await this.onRequestConnect();
      return;
    }
    const list = this.customProfiles;
    const rawTitle = (this.el.passportCreatorNameInput?.value || draft.name || draft.source?.title || "Custom_PFP").trim();
    const cleanBase = sanitizePackName(rawTitle) || "Custom_PFP";
    const existingNames = new Set(list.map((p) => p.filename.toLowerCase()));
    let filename = `${cleanBase}.bmx`;
    let n = 2;
    while (existingNames.has(filename.toLowerCase())) {
      filename = `${cleanBase.slice(0, 28)}_${n}.bmx`;
      n++;
    }
    const title = filename.replace(/\.bmx$/i, "");
    const pfpAsset =
      this.creatorKind === "bg"
        ? extractBgSliceAsPfp(draft.result.bitmap)
        : {
            width: draft.result.width,
            height: draft.result.height,
            bitmap: new Uint8Array(draft.result.bitmap),
            bytes: new Uint8Array(draft.result.bytes),
          };
    const bytes = new Uint8Array(pfpAsset.bytes);
    const btn = this.el.btnPassportSaveCatalog;
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Saving...";
    }
    try {
      await this.onSaveCustomAsset?.({ kind: "pfp", filename, bytes });
      this._customSyncGen++;
      const entry = {
        id: `flipper_pfp_${filename}`,
        filename,
        name: title,
        title,
        group: "Custom",
        width: pfpAsset.width,
        height: pfpAsset.height,
        sizeBytes: bytes.length,
        bitmap: new Uint8Array(pfpAsset.bitmap),
        bytes,
        isCustom: true,
      };
      list.unshift(entry);
      this.pfpGroup = "all";
      if (this.el.passportPfpGroup) this.el.passportPfpGroup.value = "all";
      this.pfpSearch = "";
      if (this.el.passportPfpSearch) this.el.passportPfpSearch.value = "";
      this._updateProfileCount();
      this._populateProfileGroups();
      this._renderProfileGrid();
      this.setSubTab("profiles");
      this.toast.show(`Saved "${title}" to Profile Pictures on Flipper!`, "success");
    } catch (err) {
      this.toast.show(`Failed to save to Flipper: ${err.message}`, "error", 5000);
    } finally {
      this.refreshConnectionState();
    }
  }

  async _deleteCustomAsset(kind, id, btn = null) {
    const list = kind === "bg" ? this.customBackgrounds : this.customProfiles;
    const target = list.find((p) => p.id === id);
    if (!target) return;
    if (!this.isConnected()) {
      await this.onRequestConnect();
      return;
    }
    if (!window.confirm(`Delete "${target.title}" from Flipper SD card?`)) {
      return;
    }
    if (btn) btn.disabled = true;
    try {
      await this.onDeleteCustomAsset?.({ kind, filename: target.filename });
      this._customSyncGen++;
      if (kind === "bg") {
        this.customBackgrounds = this.customBackgrounds.filter((p) => p.id !== id);
        this._updateBackgroundCount();
        this._renderBackgroundGrid();
      } else {
        this.customProfiles = this.customProfiles.filter((p) => p.id !== id);
        this._updateProfileCount();
        this._populateProfileGroups();
        this._renderProfileGrid();
      }
      this.toast.show(`Deleted "${target.filename}" from Flipper`, "success");
    } catch (err) {
      if (btn) btn.disabled = false;
      this.toast.show(`Failed to delete from Flipper: ${err.message}`, "error", 5000);
    }
  }

  _populateProfileGroups() {
    const sel = this.el.passportPfpGroup;
    if (!sel) return;
    const prev = sel.value;
    const allProfiles = [...this.customProfiles, ...this.profiles];
    const groups = [...new Set(allProfiles.map((p) => p.group))].sort((a, b) =>
      a === "Custom" ? -1 : b === "Custom" ? 1 : a.localeCompare(b)
    );
    sel.innerHTML = `<option value="all">All groups (${allProfiles.length})</option>`;
    for (const g of groups) {
      const cnt = allProfiles.filter((p) => p.group === g).length;
      const opt = document.createElement("option");
      opt.value = g;
      opt.textContent = `${g} (${cnt})`;
      sel.appendChild(opt);
    }
    if ([...sel.options].some((o) => o.value === prev)) sel.value = prev;
  }

  _renderBackgroundGrid() {
    const grid = this.el.passportBgGrid;
    if (!grid) return;
    const allBgs = [...this.customBackgrounds, ...this.backgrounds];
    const filtered = allBgs.filter(
      (b) => !this.bgSearch || b.title.toLowerCase().includes(this.bgSearch) || b.name.toLowerCase().includes(this.bgSearch)
    );

    grid.innerHTML = "";

    const frag = document.createDocumentFragment();

    // Always-first "Empty Background" prohibition sign card
    const emptyBgCard = document.createElement("article");
    emptyBgCard.className = "anim-card passport-card";
    emptyBgCard.innerHTML = `
      <div class="oled-frame">
        <div class="oled-bezel">
          <canvas width="128" height="64"></canvas>
        </div>
        <span class="oled-badge">Empty</span>
      </div>
      <div class="card-body">
        <div class="card-head">
          <h3 class="card-title">Empty Background</h3>
          <span class="tag">128×64</span>
        </div>
        <div class="card-tags">
          <span class="tag">Blank 128×64</span>
        </div>
        <div class="passport-card-actions">
          <button type="button" class="btn btn-sm btn-primary js-use-bg">Use empty</button>
          <button type="button" class="btn btn-sm btn-ghost js-dl-bmx" title="Download blank passport_128x64.bmx">.bmx</button>
        </div>
      </div>
    `;
    drawExactBitmapToCanvas(emptyBgCard.querySelector("canvas"), null, 128, 64);
    const applyEmptyBg = () => {
      this.staged.bg = { ...getEmptyBgAsset() };
      this.clearedSlots.delete("bg");
      this.refreshConnectionState();
      this.toast.show("Selected Empty Background (128×64 blank)", "success");
    };
    emptyBgCard.querySelector(".oled-frame").addEventListener("click", applyEmptyBg);
    emptyBgCard.querySelector(".js-use-bg").addEventListener("click", applyEmptyBg);
    emptyBgCard.querySelector(".js-dl-bmx").addEventListener("click", () => {
      triggerDownload(getEmptyBgAsset().bytes, "passport_128x64.bmx");
    });
    frag.appendChild(emptyBgCard);

    for (const item of filtered) {
      const card = document.createElement("article");
      card.className = "anim-card passport-card";
      card.innerHTML = `
        <div class="oled-frame">
          <div class="oled-bezel">
            <canvas width="128" height="64"></canvas>
            <div class="oled-loading">Loading</div>
          </div>
          <span class="oled-badge">128×64</span>
        </div>
        <div class="card-body">
          <div class="card-head">
            <h3 class="card-title" title="${escapeHtml(item.name)}">${escapeHtml(item.title)}</h3>
            <span class="tag">${formatBytes(item.sizeBytes)}</span>
            ${item.isCustom ? `<button type="button" class="icon-btn danger passport-delete-btn js-delete-custom" title="Delete from Flipper" aria-label="Delete from Flipper">${TRASH_ICON_SVG}</button>` : ""}
          </div>
          <div class="card-tags">
            ${item.isCustom ? `<span class="tag tag-active">Saved on Flipper</span>` : ""}
            ${item.author && item.repo ? `<a class="tag tag-link" href="https://github.com/${escapeHtml(item.repo)}" target="_blank" rel="noopener noreferrer" title="Source: ${escapeHtml(item.repo)}">@${escapeHtml(item.author)}</a>` : ""}
          </div>
          <div class="passport-card-actions">
            <button type="button" class="btn btn-sm btn-primary js-use-bg">Use background</button>
            <button type="button" class="btn btn-sm btn-ghost js-dl-bmx" title="Download passport_128x64.bmx">.bmx</button>
          </div>
        </div>
      `;

      const canvas = card.querySelector("canvas");
      if (item.isCustom) {
        drawExactBitmapToCanvas(canvas, item.bitmap, item.width || 128, item.height || 64);
        card.querySelector(".oled-loading")?.remove();
        card.querySelector(".js-delete-custom")?.addEventListener("click", (ev) => {
          ev.stopPropagation();
          this._deleteCustomAsset("bg", item.id, ev.currentTarget);
        });
      } else {
        canvas._passportItem = item;
        const cached = this.bmxCache.get(this._assetUrl(item));
        if (cached) {
          drawExactBitmapToCanvas(canvas, cached.bitmap, cached.width || 128, cached.height || 64);
          card.querySelector(".oled-loading")?.remove();
        } else {
          drawExactBitmapToCanvas(canvas, null, 128, 64);
          this._observer.observe(canvas);
        }
      }

      const applyBg = async () => {
        try {
          const decoded = item.isCustom
            ? { width: item.width, height: item.height, bitmap: item.bitmap, bytes: item.bytes }
            : await this._fetchBmx(this._assetUrl(item));
          this.staged.bg = {
            title: item.title,
            width: decoded.width || 128,
            height: decoded.height || 64,
            bitmap: decoded.bitmap,
            bytes: decoded.bytes,
          };
          this.clearedSlots.delete("bg");
          this.refreshConnectionState();
          this.toast.show(`Selected "${item.title}" as Passport background`, "success");
        } catch (err) {
          this.toast.show(`Failed to load ${item.title}: ${err.message}`, "error");
        }
      };

      card.querySelector(".oled-frame").addEventListener("click", applyBg);
      card.querySelector(".js-use-bg").addEventListener("click", applyBg);
      card.querySelector(".js-dl-bmx").addEventListener("click", async () => {
        try {
          const bytes = item.isCustom ? item.bytes : (await this._fetchBmx(this._assetUrl(item))).bytes;
          triggerDownload(bytes, "passport_128x64.bmx");
        } catch (err) {
          this.toast.show(`Download failed: ${err.message}`, "error");
        }
      });

      frag.appendChild(card);
    }
    grid.appendChild(frag);
  }

  _renderProfileGrid() {
    const grid = this.el.passportPfpGrid;
    if (!grid) return;

    const allProfiles = [...this.customProfiles, ...this.profiles];
    const filtered = allProfiles.filter((p) => {
      if (this.pfpGroup !== "all" && p.group !== this.pfpGroup) return false;
      if (
        this.pfpSearch &&
        !p.title.toLowerCase().includes(this.pfpSearch) &&
        !p.group.toLowerCase().includes(this.pfpSearch)
      ) {
        return false;
      }
      return true;
    });

    grid.innerHTML = "";

    const frag = document.createDocumentFragment();

    // Always-first "None (Empty)" prohibition sign card
    const emptyCard = document.createElement("article");
    emptyCard.className = "anim-card passport-pfp-card";
    emptyCard.innerHTML = `
      <div class="oled-frame passport-pfp-frame">
        <div class="oled-bezel passport-pfp-bezel">
          <canvas width="46" height="49"></canvas>
        </div>
        <span class="oled-badge">Empty</span>
      </div>
      <div class="card-body">
        <div class="card-head">
          <h3 class="card-title">No Profile Picture</h3>
        </div>
        <div class="card-tags">
          <span class="tag">Empty 46×49</span>
        </div>
        <div class="passport-card-actions">
          <button type="button" class="btn btn-sm btn-primary js-use-all" title="Remove profile picture for Happy, Okay & Angry">Clear all moods</button>
        </div>
        <div class="passport-mood-assign">
          <button type="button" class="btn btn-xs btn-ghost js-use-mood" data-mood="happy">Happy</button>
          <button type="button" class="btn btn-xs btn-ghost js-use-mood" data-mood="okay">Okay</button>
          <button type="button" class="btn btn-xs btn-ghost js-use-mood" data-mood="bad">Angry</button>
        </div>
      </div>
    `;
    drawExactBitmapToCanvas(emptyCard.querySelector("canvas"), getProhibitionIconBitmap(), 46, 49);
    const applyEmpty = (moods) => {
      const payload = getEmptyPfpAsset();
      for (const m of moods) {
        this.staged[m] = { ...payload };
        this.clearedSlots.delete(m);
      }
      if (moods.length === 1) {
        this.previewMood = moods[0];
        this.el.passportMoodBtns?.forEach((b) => b.classList.toggle("active", b.dataset.mood === moods[0]));
      }
      this.refreshConnectionState();
      this.toast.show(
        moods.length === 3
          ? "Profile picture removed (empty)"
          : `Profile picture removed for ${MOOD_META[moods[0]].label} mood`,
        "success"
      );
    };
    emptyCard.querySelector(".oled-frame").addEventListener("click", () => applyEmpty(["happy", "okay", "bad"]));
    emptyCard.querySelector(".js-use-all").addEventListener("click", () => applyEmpty(["happy", "okay", "bad"]));
    emptyCard.querySelectorAll(".js-use-mood").forEach((btn) => {
      btn.addEventListener("click", () => applyEmpty([btn.dataset.mood]));
    });
    frag.appendChild(emptyCard);

    for (const item of filtered) {
      const card = document.createElement("article");
      card.className = "anim-card passport-pfp-card";
      card.innerHTML = `
        <div class="oled-frame passport-pfp-frame">
          <div class="oled-bezel passport-pfp-bezel">
            <canvas width="46" height="49"></canvas>
            <div class="oled-loading">...</div>
          </div>
          <span class="oled-badge">46×49</span>
        </div>
        <div class="card-body">
          <div class="card-head">
            <h3 class="card-title" title="${escapeHtml(item.name)}">${escapeHtml(item.title)}</h3>
            ${item.isCustom ? `<button type="button" class="icon-btn danger passport-delete-btn js-delete-custom" title="Delete from Flipper" aria-label="Delete from Flipper">${TRASH_ICON_SVG}</button>` : ""}
          </div>
          <div class="card-tags">
            ${item.isCustom ? `<span class="tag tag-active">Saved on Flipper</span>` : `<span class="tag">${escapeHtml(item.group)}</span>`}
            ${item.mood ? `<span class="tag tag-active">${escapeHtml(MOOD_META[item.mood]?.label || item.mood)}</span>` : ""}
            ${item.author && item.repo ? `<a class="tag tag-link" href="https://github.com/${escapeHtml(item.repo)}" target="_blank" rel="noopener noreferrer" title="Source: ${escapeHtml(item.repo)}">@${escapeHtml(item.author)}</a>` : ""}
          </div>
          <div class="passport-card-actions">
            <button type="button" class="btn btn-sm btn-primary js-use-all" title="Set for Happy, Okay & Angry">All moods</button>
            ${item.moodSet ? `<button type="button" class="btn btn-sm js-use-set" title="Load matching Happy + Okay + Angry set">3-mood set</button>` : ""}
            <button type="button" class="btn btn-sm btn-ghost js-dl-bmx" title="Download .bmx">.bmx</button>
          </div>
          <div class="passport-mood-assign">
            <button type="button" class="btn btn-xs btn-ghost js-use-mood" data-mood="happy">Happy</button>
            <button type="button" class="btn btn-xs btn-ghost js-use-mood" data-mood="okay">Okay</button>
            <button type="button" class="btn btn-xs btn-ghost js-use-mood" data-mood="bad">Angry</button>
          </div>
        </div>
      `;

      const canvas = card.querySelector("canvas");
      if (item.isCustom) {
        drawExactBitmapToCanvas(canvas, item.bitmap, item.width || 46, item.height || 49);
        card.querySelector(".oled-loading")?.remove();
        card.querySelector(".js-delete-custom")?.addEventListener("click", (ev) => {
          ev.stopPropagation();
          this._deleteCustomAsset("pfp", item.id, ev.currentTarget);
        });
      } else {
        canvas._passportItem = item;
        const cached = this.bmxCache.get(this._assetUrl(item));
        if (cached) {
          drawExactBitmapToCanvas(canvas, cached.bitmap, cached.width || 46, cached.height || 49);
          card.querySelector(".oled-loading")?.remove();
        } else {
          drawExactBitmapToCanvas(canvas, null, 46, 49);
          this._observer.observe(canvas);
        }
      }

      const assignMoods = async (moods) => {
        try {
          const decoded = item.isCustom
            ? { width: item.width, height: item.height, bitmap: item.bitmap, bytes: item.bytes }
            : await this._fetchBmx(this._assetUrl(item));
          const payload = {
            title: item.title,
            width: decoded.width || 46,
            height: decoded.height || 49,
            bitmap: decoded.bitmap,
            bytes: decoded.bytes,
          };
          for (const m of moods) {
            this.staged[m] = payload;
            this.clearedSlots.delete(m);
          }
          if (moods.length === 1) {
            this.previewMood = moods[0];
            this.el.passportMoodBtns?.forEach((b) => b.classList.toggle("active", b.dataset.mood === moods[0]));
          }
          this.refreshConnectionState();
          this.toast.show(
            moods.length === 3
              ? `"${item.title}" set for all 3 moods`
              : `"${item.title}" set for ${MOOD_META[moods[0]].label} mood`,
            "success"
          );
        } catch (err) {
          this.toast.show(`Failed to load ${item.title}: ${err.message}`, "error");
        }
      };

      card.querySelector(".oled-frame").addEventListener("click", () => assignMoods(["happy", "okay", "bad"]));
      card.querySelector(".js-use-all").addEventListener("click", () => assignMoods(["happy", "okay", "bad"]));
      card.querySelectorAll(".js-use-mood").forEach((btn) => {
        btn.addEventListener("click", () => assignMoods([btn.dataset.mood]));
      });

      card.querySelector(".js-use-set")?.addEventListener("click", async () => {
        const siblings = this.profiles.filter((p) => p.moodSet === item.moodSet && p.mood);
        try {
          await Promise.all(
            siblings.map(async (sib) => {
              const decoded = await this._fetchBmx(this._assetUrl(sib));
              this.staged[sib.mood] = {
                title: sib.title,
                width: decoded.width || 46,
                height: decoded.height || 49,
                bitmap: decoded.bitmap,
                bytes: decoded.bytes,
              };
              this.clearedSlots.delete(sib.mood);
            })
          );
          this.refreshConnectionState();
          this.toast.show(`Loaded full 3-mood "${item.moodSet}" profile set!`, "success");
        } catch (err) {
          this.toast.show(`Failed to load mood set: ${err.message}`, "error");
        }
      });

      card.querySelector(".js-dl-bmx").addEventListener("click", async () => {
        try {
          const bytes = item.isCustom ? item.bytes : (await this._fetchBmx(this._assetUrl(item))).bytes;
          const outName = item.mood ? MOOD_META[item.mood].file : `${item.name}.bmx`;
          triggerDownload(bytes, outName);
        } catch (err) {
          this.toast.show(`Download failed: ${err.message}`, "error");
        }
      });

      frag.appendChild(card);
    }
    grid.appendChild(frag);
  }

  // --- Custom Image -> BMX Creator ---

  _resetCreatorFraming() {
    const e = this.el;
    const draft = this._activeDraft();
    if (e.passportZoomInput) e.passportZoomInput.value = String(DEFAULTS.zoom);
    draft.framing = { offsetX: DEFAULTS.offsetX, offsetY: DEFAULTS.offsetY };
    draft.settings = { ...draft.settings, zoom: DEFAULTS.zoom };
    this._syncCreatorLabels();
  }

  _bindCreatorCanvasInteraction(canvas, requireCreatorTab = false) {
    if (!canvas) return;
    let dragState = null;
    let rafPending = false;
    const canInteract = () => Boolean(this._activeDraft()?.source) && (!requireCreatorTab || this.activeTab === "creator");

    const scheduleFrame = () => {
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(() => {
        rafPending = false;
        this._reconvertCreator();
      });
    };

    canvas.addEventListener("pointerdown", (ev) => {
      if (!canInteract()) return;
      canvas.setPointerCapture(ev.pointerId);
      canvas.classList.add("is-dragging");
      dragState = {
        pointerId: ev.pointerId,
        lastX: ev.clientX,
        lastY: ev.clientY,
      };
    });

    canvas.addEventListener("pointermove", (ev) => {
      const draft = this._activeDraft();
      if (!dragState || ev.pointerId !== dragState.pointerId || !canInteract() || !draft?.source) return;
      const dxPx = ev.clientX - dragState.lastX;
      const dyPx = ev.clientY - dragState.lastY;
      dragState.lastX = ev.clientX;
      dragState.lastY = ev.clientY;

      const box = canvas.getBoundingClientRect();
      if (!box.width || !box.height) return;
      const isPfp = this.creatorKind === "pfp";
      const { width: targetW, height: targetH } = isPfp ? PFP_SIZE : BG_SIZE;
      const activeBoxW = isPfp ? box.width * (PFP_SIZE.width / 128) : box.width;
      const activeBoxH = isPfp ? box.height * (PFP_SIZE.height / 64) : box.height;
      const settings = this._getCreatorSettings();
      const drawRect = computeDrawRect(
        draft.source.width,
        draft.source.height,
        targetW,
        targetH,
        settings.resizeMode,
        settings.zoom,
        settings.offsetX,
        settings.offsetY
      );

      const nextX = Math.max(-1, Math.min(1, settings.offsetX + (dxPx / activeBoxW) * (targetW / drawRect.maxPanX)));
      const nextY = Math.max(-1, Math.min(1, settings.offsetY + (dyPx / activeBoxH) * (targetH / drawRect.maxPanY)));
      draft.framing = { offsetX: nextX, offsetY: nextY };
      scheduleFrame();
    });

    const endDrag = (ev) => {
      if (!dragState || ev.pointerId !== dragState.pointerId) return;
      dragState = null;
      canvas.classList.remove("is-dragging");
    };
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);

    canvas.addEventListener(
      "wheel",
      (ev) => {
        if (!canInteract() || !this.el.passportZoomInput) return;
        ev.preventDefault();
        const cur = parseFloat(this.el.passportZoomInput.value) || DEFAULTS.zoom;
        const step = ev.deltaY < 0 ? 0.1 : -0.1;
        const next = Math.max(0.15, Math.min(6.0, Math.round((cur + step) * 20) / 20));
        if (next === cur) return;
        this.el.passportZoomInput.value = String(next);
        this._syncCreatorLabels();
        scheduleFrame();
      },
      { passive: false }
    );
  }

  _applyCreatorDefaults() {
    const e = this.el;
    const draft = this._activeDraft();
    draft.framing = { offsetX: DEFAULTS.offsetX, offsetY: DEFAULTS.offsetY };
    draft.settings = { ...DEFAULTS };
    if (e.passportResizeMode) e.passportResizeMode.value = DEFAULTS.resizeMode;
    if (e.passportDitherSelect) e.passportDitherSelect.value = DEFAULTS.dither;
    if (e.passportZoomInput) e.passportZoomInput.value = String(DEFAULTS.zoom);
    if (e.passportContrastInput) e.passportContrastInput.value = String(DEFAULTS.contrast);
    if (e.passportBrightnessInput) e.passportBrightnessInput.value = String(DEFAULTS.brightness);
    if (e.passportSharpnessInput) e.passportSharpnessInput.value = String(DEFAULTS.sharpness);
    if (e.passportInvertInput) e.passportInvertInput.checked = DEFAULTS.invert;
    this._syncCreatorLabels();
  }

  _syncCreatorLabels() {
    const e = this.el;
    if (e.passportZoomVal && e.passportZoomInput) {
      e.passportZoomVal.textContent = `${parseFloat(e.passportZoomInput.value).toFixed(2)}×`;
    }
    if (e.passportContrastVal) e.passportContrastVal.textContent = `${parseFloat(e.passportContrastInput.value).toFixed(2)}×`;
    if (e.passportBrightnessVal) e.passportBrightnessVal.textContent = `${parseFloat(e.passportBrightnessInput.value).toFixed(2)}×`;
    if (e.passportSharpnessVal) e.passportSharpnessVal.textContent = `${parseFloat(e.passportSharpnessInput.value).toFixed(2)}×`;
  }

  _getCreatorSettings() {
    const e = this.el;
    const draft = this._activeDraft();
    const numOr = (input, fallback) => {
      if (!input) return fallback;
      const v = parseFloat(input.value);
      return Number.isFinite(v) ? v : fallback;
    };
    return {
      resizeMode: e.passportResizeMode?.value || DEFAULTS.resizeMode,
      dither: e.passportDitherSelect?.value || DEFAULTS.dither,
      zoom: numOr(e.passportZoomInput, DEFAULTS.zoom),
      offsetX: draft?.framing?.offsetX ?? DEFAULTS.offsetX,
      offsetY: draft?.framing?.offsetY ?? DEFAULTS.offsetY,
      contrast: numOr(e.passportContrastInput, DEFAULTS.contrast),
      brightness: numOr(e.passportBrightnessInput, DEFAULTS.brightness),
      sharpness: numOr(e.passportSharpnessInput, DEFAULTS.sharpness),
      invert: Boolean(e.passportInvertInput?.checked),
    };
  }

  async _loadCreatorImage(file) {
    if (/\.bmx$/i.test(file.name)) {
      try {
        const bmxBytes = new Uint8Array(await file.arrayBuffer());
        const dec = decodeBmx(bmxBytes);
        if (!dec.width || !dec.height || dec.bitmap.length === 0) {
          throw new Error("Invalid or corrupted .bmx file");
        }
        if (dec.width === PFP_SIZE.width && dec.height === PFP_SIZE.height && this.creatorKind !== "pfp") {
          this.setCreatorKind("pfp");
        } else if (dec.width === BG_SIZE.width && dec.height === BG_SIZE.height && this.creatorKind !== "bg") {
          this.setCreatorKind("bg");
        }
        const draft = this._activeDraft();
        const baseName = file.name.replace(/\.[^.]+$/, "");
        draft.name = baseName;
        draft.source = {
          rgba: bitmapToRgba(dec.bitmap, dec.width, dec.height),
          width: dec.width,
          height: dec.height,
          filename: file.name,
          title: baseName,
          rawBmx: {
            width: dec.width,
            height: dec.height,
            bitmap: dec.bitmap,
            bytes: bmxBytes,
          },
        };
        draft.framing = { offsetX: 0, offsetY: 0 };
        draft.settings = {
          resizeMode: "contain",
          dither: "threshold",
          zoom: 1,
          offsetX: 0,
          offsetY: 0,
          contrast: 1,
          brightness: 1,
          sharpness: 1,
          invert: false,
        };
        this._syncUiFromDraft(draft);
        this._reconvertCreator();
        this.toast.show(`Loaded ${file.name} (${dec.width}×${dec.height} .bmx)`, "success");
      } catch (err) {
        this.toast.show(err.message || "Failed to load .bmx file", "error", 5000);
      }
      return;
    }

    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error("Could not decode image file"));
        i.src = url;
      });
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      const tmp = document.createElement("canvas");
      tmp.width = w;
      tmp.height = h;
      const ctx = tmp.getContext("2d", { willReadFrequently: true });
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const rgba = ctx.getImageData(0, 0, w, h).data;

      const draft = this._activeDraft();
      const baseName = file.name.replace(/\.[^.]+$/, "");
      draft.name = baseName;
      draft.source = {
        rgba,
        width: w,
        height: h,
        filename: file.name,
        title: baseName,
      };
      draft.framing = { offsetX: DEFAULTS.offsetX, offsetY: DEFAULTS.offsetY };
      draft.settings = { ...this._getCreatorSettings(), zoom: DEFAULTS.zoom, offsetX: DEFAULTS.offsetX, offsetY: DEFAULTS.offsetY };
      if (this.el.passportCreatorNameInput) this.el.passportCreatorNameInput.value = baseName;
      if (this.el.passportZoomInput) this.el.passportZoomInput.value = String(DEFAULTS.zoom);
      this._syncCreatorLabels();

      if (this.el.passportDropZone) this.el.passportDropZone.hidden = true;
      if (this.el.passportCreatorWorkspace) this.el.passportCreatorWorkspace.hidden = false;
      this._reconvertCreator();
      this.toast.show(`Loaded ${file.name} (${w}×${h})`, "success");
    } catch (err) {
      this.toast.show(err.message || "Failed to load image", "error", 5000);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  _reconvertCreator() {
    const draft = this._activeDraft();
    if (!draft?.source) return;
    const { width: targetW, height: targetH } = this.creatorKind === "pfp" ? PFP_SIZE : BG_SIZE;
    const settings = this._getCreatorSettings();
    draft.settings = { ...settings };

    let bitmap;
    let bytes;
    const raw = draft.source.rawBmx;
    const isUntouchedBmx =
      raw &&
      raw.width === targetW &&
      raw.height === targetH &&
      settings.zoom === 1 &&
      settings.offsetX === 0 &&
      settings.offsetY === 0 &&
      !settings.invert &&
      settings.contrast === 1 &&
      settings.brightness === 1 &&
      settings.sharpness === 1;

    if (isUntouchedBmx) {
      bitmap = new Uint8Array(raw.bitmap);
      bytes = new Uint8Array(raw.bytes);
    } else {
      bitmap = convertRgbaFrameToBitmap(
        draft.source.rgba,
        draft.source.width,
        draft.source.height,
        { ...settings, targetWidth: targetW, targetHeight: targetH }
      );
      bytes = encodeBmx(bitmap, targetW, targetH);
    }

    const prevResult = draft.result;
    const displayName = (draft.name || draft.source.title || "Custom").trim();
    draft.result = {
      title: `Custom: ${displayName}`,
      width: targetW,
      height: targetH,
      bitmap,
      bytes,
    };

    if (this.creatorKind === "bg") {
      this.staged.bg = draft.result;
      this.clearedSlots.delete("bg");
    } else {
      const target = this.el.passportCreatorTarget?.value || "all";
      const moods = target === "all" ? ["happy", "okay", "bad"] : [target];
      const prevMoods = draft.appliedMoods || [];
      for (const m of prevMoods) {
        if (!moods.includes(m) && prevResult && this.staged[m] === prevResult) {
          this.staged[m] = null;
        }
      }
      for (const m of moods) {
        this.staged[m] = draft.result;
        this.clearedSlots.delete(m);
      }
      draft.appliedMoods = moods;
    }

    if (this.el.passportCreatorMeta) {
      this.el.passportCreatorMeta.textContent = `${draft.source.filename} (${draft.source.width}×${draft.source.height}) → ${targetW}×${targetH} • ${formatBytes(bytes.length)} .bmx`;
    }
    this.refreshConnectionState();
  }

  _getCreatorTargetFiles() {
    const draft = this._activeDraft();
    if (!draft?.result) return [];
    if (this.creatorKind === "bg") {
      return [{ filename: "passport_128x64.bmx", bytes: draft.result.bytes }];
    }
    const target = this.el.passportCreatorTarget?.value || "all";
    const moods = target === "all" ? ["happy", "okay", "bad"] : [target];
    return moods.map((m) => ({ filename: MOOD_META[m].file, bytes: draft.result.bytes }));
  }

  _downloadCreatorBmx() {
    const files = this._getCreatorTargetFiles();
    if (files.length === 0) return;
    triggerDownload(files[0].bytes, files[0].filename);
    this.toast.show(`Downloaded ${files[0].filename}`, "success");
  }

  // --- Staged Passport Install & Export ---

  _collectStagedFiles() {
    const slots = this._getEffectiveSlots();
    const files = [];
    if (slots.bg) files.push({ filename: "passport_128x64.bmx", bytes: slots.bg.bytes });
    if (slots.happy) files.push({ filename: MOOD_META.happy.file, bytes: slots.happy.bytes });
    if (slots.okay) files.push({ filename: MOOD_META.okay.file, bytes: slots.okay.bytes });
    if (slots.bad) files.push({ filename: MOOD_META.bad.file, bytes: slots.bad.bytes });
    return files;
  }

  _downloadStagedZip() {
    const files = this._collectStagedFiles();
    if (files.length === 0) return;
    const packName = this.getTargetPackName();
    const zipEntries = files.map((f) => ({
      path: `${packName}/Icons/Passport/${f.filename}`,
      bytes: f.bytes,
    }));
    const zipBytes = buildZip(zipEntries);
    triggerDownload(zipBytes, `${packName}_Passport.zip`, "application/zip");
    this.toast.show(`Downloaded ${packName}_Passport.zip (${files.length} .bmx file${files.length > 1 ? "s" : ""})`, "success");
  }

  async _installStagedToFlipper() {
    const files = this._collectStagedFiles();
    const present = new Set(files.map((f) => f.filename));
    const slotToFile = {
      bg: "passport_128x64.bmx",
      happy: MOOD_META.happy.file,
      okay: MOOD_META.okay.file,
      bad: MOOD_META.bad.file,
    };
    const removeFiles = [...this.clearedSlots]
      .map((s) => slotToFile[s])
      .filter((f) => f && !present.has(f));
    if (files.length === 0 && removeFiles.length === 0) return;
    if (!this.isConnected()) {
      await this.onRequestConnect();
      return;
    }
    const packName = this.getTargetPackName();
    await this._runInstall(packName, files, removeFiles);
  }

  async _runInstall(packName, files, removeFiles = []) {
    if (this._installing) return;
    if (this.isConnected() && !this._isFirmwareSupported()) {
      this.toast.show(
        `${this._getFirmwareLabel()} does not support custom .bmx Passports. Use Momentum, Xtreme, or RogueMaster firmware.`,
        "error",
        6000
      );
      return;
    }
    this._installing = true;
    this.refreshConnectionState();
    try {
      await this.onInstallPassport({ packName, files, removeFiles });
      this.clearedSlots.clear();
    } catch (err) {
      this.toast.show(`Passport install failed: ${err.message}`, "error", 5000);
    } finally {
      this._installing = false;
      this.refreshConnectionState();
    }
  }
}
