import { decodeBmx, encodeBmx } from "../codec/bmCodec.js";
import { convertRgbaFrameToBitmap } from "../codec/gifConverter.js";
import { buildZip } from "../codec/zipBuilder.js";
import { escapeHtml, formatBytes } from "../utils/format.js";
import { drawExactBitmapToCanvas, drawPassportComposite } from "./oledCanvas.js";

const DEFAULTS = {
  resizeMode: "cover",
  dither: "floyd-steinberg",
  contrast: 1.4,
  brightness: 1.05,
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
    this.onRequestConnect = deps.onRequestConnect;

    this.loaded = false;
    this.loading = false;
    this.backgrounds = [];
    this.profiles = [];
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

    // Custom creator state
    this.creatorKind = "bg"; // "bg" | "pfp"
    this.creatorSource = null; // { rgba, width, height, filename }
    this.creatorResult = null; // { bitmap, bytes, width, height, title }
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
      const res = await fetch("./data/passport-catalog.json");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      this.backgrounds = data.backgrounds || [];
      this.profiles = data.profiles || [];
      this.loaded = true;

      if (this.el.passportBgCount) this.el.passportBgCount.textContent = String(this.backgrounds.length);
      if (this.el.passportPfpCount) this.el.passportPfpCount.textContent = String(this.profiles.length);

      this._populateProfileGroups();
      this._renderBackgroundGrid();
      this._renderProfileGrid();

      // Auto-load Flipper Classic background as a nice initial preview if nothing staged yet
      const classic = this.backgrounds.find((b) => b.name.toLowerCase().includes("flipperclassic")) || this.backgrounds[0];
      if (classic && !this.staged.bg) {
        this._fetchBmx(classic.bmxUrl)
          .then((decoded) => {
            if (!this.staged.bg && decoded) {
              this.staged.bg = {
                title: classic.title,
                width: decoded.width || 128,
                height: decoded.height || 64,
                bitmap: decoded.bitmap,
                bytes: decoded.bytes,
              };
              this.renderComposite();
            }
          })
          .catch(() => {});
      }
    } catch (err) {
      this.toast.show(`Failed to load Passport catalog: ${err.message}`, "error", 5000);
    } finally {
      this.loading = false;
      if (this.el.passportLoading) this.el.passportLoading.hidden = true;
    }
  }

  async _fetchBmx(url) {
    if (this.bmxCache.has(url)) return this.bmxCache.get(url);
    if (this.inflightBmx.has(url)) return this.inflightBmx.get(url);

    const promise = (async () => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      const { width, height, bitmap } = decodeBmx(bytes);
      const result = { width, height, bitmap, bytes };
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
      const decoded = await this._fetchBmx(item.bmxUrl);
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
        this.renderComposite();
      }
    });

    // Pack selector
    e.passportPackSelect?.addEventListener("change", () => {
      const isNew = e.passportPackSelect.value === "__NEW__";
      if (e.passportNewPackWrap) e.passportNewPackWrap.hidden = !isNew;
      this.refreshConnectionState();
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
    e.passportResizeMode?.addEventListener("change", schedule);
    e.passportDitherSelect?.addEventListener("change", schedule);
    e.passportContrastInput?.addEventListener("input", schedule);
    e.passportBrightnessInput?.addEventListener("input", schedule);
    e.passportSharpnessInput?.addEventListener("input", schedule);
    e.passportInvertInput?.addEventListener("change", schedule);
    e.btnPassportReset?.addEventListener("click", () => {
      this._applyCreatorDefaults();
      this._reconvertCreator();
    });

    // Creator actions
    e.btnPassportCreatorApply?.addEventListener("click", () => this._applyCreatorToPassport());
    e.btnPassportCreatorInstall?.addEventListener("click", () => this._installCreatorSingle());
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
  }

  setCreatorKind(kind) {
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
    if (e.passportCreatorPreviewCanvas) {
      e.passportCreatorPreviewCanvas.classList.toggle("passport-pfp-canvas", isPfp);
    }
    if (this.creatorSource) {
      this._reconvertCreator();
    }
  }

  refreshAssetPacks(packs = []) {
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

    if (prev && [...sel.options].some((o) => o.value === prev)) {
      sel.value = prev;
    } else if (packs.length > 0) {
      sel.value = packs[0];
    } else {
      sel.value = "__NEW__";
    }

    if (this.el.passportNewPackWrap) {
      this.el.passportNewPackWrap.hidden = sel.value !== "__NEW__";
    }
    this.refreshConnectionState();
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

    if (this.el.passportFwNote) {
      if (unsupported) {
        this.el.passportFwNote.className = "alert alert-danger passport-fw-note";
        this.el.passportFwNote.innerHTML = `
          <span>
            <strong>Install disabled — ${escapeHtml(fwLabel)} does not support custom Passports:</strong> Official and Unleashed firmware hardcode Passport icons in Flash ROM and ignore <code>/ext/asset_packs/</code>. Switch to <strong>Momentum</strong> (or Xtreme / RogueMaster) to install custom <code>.bmx</code> Passports. You can still preview and download ZIP/<code>.bmx</code> files here.
          </span>
        `;
      } else {
        this.el.passportFwNote.className = "alert alert-info passport-fw-note";
        this.el.passportFwNote.innerHTML = `
          <span>
            Custom Passport <code>.bmx</code> assets are installed into <code>/ext/asset_packs/&lt;Pack&gt;/Icons/Passport/</code>. On Flipper Zero, select your pack in <strong>Momentum → Interface → Graphics → Asset Pack</strong> (Official &amp; Unleashed do not load external <code>.bmx</code> icons).
          </span>
        `;
      }
    }

    const hasStaged = Boolean(this.staged.bg || this.staged.happy || this.staged.okay || this.staged.bad);

    if (this.el.btnPassportInstall) {
      this.el.btnPassportInstall.disabled = this._installing || !hasStaged || unsupported;
      this.el.btnPassportInstall.title = unsupported
        ? `${fwLabel} does not support external .bmx Passport Asset Packs (requires Momentum / Xtreme / RogueMaster)`
        : "";
      this.el.btnPassportInstall.textContent = this._installing
        ? "Installing..."
        : unsupported
          ? `Unsupported on ${fwLabel}`
          : connected
            ? "Install Passport to Flipper"
            : "Connect USB to install";
    }
    if (this.el.btnPassportDownloadZip) {
      this.el.btnPassportDownloadZip.disabled = !hasStaged;
    }

    const hasCreator = Boolean(this.creatorResult);
    if (this.el.btnPassportCreatorApply) this.el.btnPassportCreatorApply.disabled = !hasCreator;
    if (this.el.btnPassportCreatorDownload) this.el.btnPassportCreatorDownload.disabled = !hasCreator;
    if (this.el.btnPassportCreatorInstall) {
      this.el.btnPassportCreatorInstall.disabled = this._installing || !hasCreator || unsupported;
      this.el.btnPassportCreatorInstall.title = unsupported
        ? `${fwLabel} does not support external .bmx Passport Asset Packs (requires Momentum / Xtreme / RogueMaster)`
        : "";
      this.el.btnPassportCreatorInstall.textContent = this._installing
        ? "Installing..."
        : unsupported
          ? `Unsupported on ${fwLabel}`
          : connected
            ? "Install .bmx to Flipper"
            : "Connect USB to install";
    }

    this.renderComposite();
  }

  renderComposite() {
    const canvas = this.el.passportCompositeCanvas;
    if (!canvas) return;
    const pfpSlot = this.staged[this.previewMood] || this.staged.happy || this.staged.okay || this.staged.bad;
    drawPassportComposite(canvas, {
      bgBitmap: this.staged.bg?.bitmap || null,
      pfpBitmap: pfpSlot?.bitmap || null,
      name: this.getDeviceName?.() || "Flipper",
      mood: MOOD_META[this.previewMood]?.label || "Happy",
      level: 3,
    });

    if (this.el.passportSlotList) {
      const slots = [
        { key: "bg", label: "Background", file: "passport_128x64.bmx", item: this.staged.bg },
        { key: "happy", label: "Happy", file: "passport_happy_46x49.bmx", item: this.staged.happy },
        { key: "okay", label: "Okay", file: "passport_okay_46x49.bmx", item: this.staged.okay },
        { key: "bad", label: "Angry", file: "passport_bad_46x49.bmx", item: this.staged.bad },
      ];
      this.el.passportSlotList.innerHTML = slots
        .map(
          (s) => `
          <div class="passport-slot ${s.item ? "is-filled" : ""}">
            <div class="passport-slot-info">
              <span class="passport-slot-label">${s.label}</span>
              <span class="passport-slot-val" title="${escapeHtml(s.item ? s.item.title : s.file)}">
                ${s.item ? escapeHtml(s.item.title) : "Default (unchanged)"}
              </span>
            </div>
            ${s.item ? `<button type="button" class="icon-btn js-clear-slot" data-slot="${s.key}" title="Clear ${s.label}">×</button>` : ""}
          </div>`
        )
        .join("");
    }
  }

  _populateProfileGroups() {
    const sel = this.el.passportPfpGroup;
    if (!sel) return;
    const groups = [...new Set(this.profiles.map((p) => p.group))].sort();
    sel.innerHTML = `<option value="all">All groups (${this.profiles.length})</option>`;
    for (const g of groups) {
      const cnt = this.profiles.filter((p) => p.group === g).length;
      const opt = document.createElement("option");
      opt.value = g;
      opt.textContent = `${g} (${cnt})`;
      sel.appendChild(opt);
    }
  }

  _renderBackgroundGrid() {
    const grid = this.el.passportBgGrid;
    if (!grid) return;
    const filtered = this.backgrounds.filter(
      (b) => !this.bgSearch || b.title.toLowerCase().includes(this.bgSearch) || b.name.toLowerCase().includes(this.bgSearch)
    );

    grid.innerHTML = "";
    if (filtered.length === 0) {
      grid.innerHTML = `<div class="empty-state">No passport backgrounds match your filter.</div>`;
      return;
    }

    const frag = document.createDocumentFragment();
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
          </div>
          <div class="card-tags">
            ${item.author && item.repo ? `<a class="tag tag-link" href="https://github.com/${escapeHtml(item.repo)}" target="_blank" rel="noopener noreferrer" title="Source: ${escapeHtml(item.repo)}">@${escapeHtml(item.author)}</a>` : ""}
          </div>
          <div class="passport-card-actions">
            <button type="button" class="btn btn-sm btn-primary js-use-bg">Use background</button>
            <button type="button" class="btn btn-sm btn-ghost js-dl-bmx" title="Download passport_128x64.bmx">.bmx</button>
          </div>
        </div>
      `;

      const canvas = card.querySelector("canvas");
      canvas._passportItem = item;
      const cached = this.bmxCache.get(item.bmxUrl);
      if (cached) {
        drawExactBitmapToCanvas(canvas, cached.bitmap, cached.width || 128, cached.height || 64);
        card.querySelector(".oled-loading")?.remove();
      } else {
        drawExactBitmapToCanvas(canvas, null, 128, 64);
        this._observer.observe(canvas);
      }

      const applyBg = async () => {
        try {
          const decoded = await this._fetchBmx(item.bmxUrl);
          this.staged.bg = {
            title: item.title,
            width: decoded.width || 128,
            height: decoded.height || 64,
            bitmap: decoded.bitmap,
            bytes: decoded.bytes,
          };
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
          const decoded = await this._fetchBmx(item.bmxUrl);
          triggerDownload(decoded.bytes, "passport_128x64.bmx");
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

    const filtered = this.profiles.filter((p) => {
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
    if (filtered.length === 0) {
      grid.innerHTML = `<div class="empty-state">No profile pictures match your filter.</div>`;
      return;
    }

    const frag = document.createDocumentFragment();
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
          </div>
          <div class="card-tags">
            <span class="tag">${escapeHtml(item.group)}</span>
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
      canvas._passportItem = item;
      const cached = this.bmxCache.get(item.bmxUrl);
      if (cached) {
        drawExactBitmapToCanvas(canvas, cached.bitmap, cached.width || 46, cached.height || 49);
        card.querySelector(".oled-loading")?.remove();
      } else {
        drawExactBitmapToCanvas(canvas, null, 46, 49);
        this._observer.observe(canvas);
      }

      const assignMoods = async (moods) => {
        try {
          const decoded = await this._fetchBmx(item.bmxUrl);
          const payload = {
            title: item.title,
            width: decoded.width || 46,
            height: decoded.height || 49,
            bitmap: decoded.bitmap,
            bytes: decoded.bytes,
          };
          for (const m of moods) this.staged[m] = payload;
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
              const decoded = await this._fetchBmx(sib.bmxUrl);
              this.staged[sib.mood] = {
                title: sib.title,
                width: decoded.width || 46,
                height: decoded.height || 49,
                bitmap: decoded.bitmap,
                bytes: decoded.bytes,
              };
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
          const decoded = await this._fetchBmx(item.bmxUrl);
          const outName = item.mood ? MOOD_META[item.mood].file : `${item.name}.bmx`;
          triggerDownload(decoded.bytes, outName);
        } catch (err) {
          this.toast.show(`Download failed: ${err.message}`, "error");
        }
      });

      frag.appendChild(card);
    }
    grid.appendChild(frag);
  }

  // --- Custom Image -> BMX Creator ---

  _applyCreatorDefaults() {
    const e = this.el;
    if (e.passportResizeMode) e.passportResizeMode.value = DEFAULTS.resizeMode;
    if (e.passportDitherSelect) e.passportDitherSelect.value = DEFAULTS.dither;
    if (e.passportContrastInput) e.passportContrastInput.value = String(DEFAULTS.contrast);
    if (e.passportBrightnessInput) e.passportBrightnessInput.value = String(DEFAULTS.brightness);
    if (e.passportSharpnessInput) e.passportSharpnessInput.value = String(DEFAULTS.sharpness);
    if (e.passportInvertInput) e.passportInvertInput.checked = DEFAULTS.invert;
    this._syncCreatorLabels();
  }

  _syncCreatorLabels() {
    const e = this.el;
    if (e.passportContrastVal) e.passportContrastVal.textContent = `${parseFloat(e.passportContrastInput.value).toFixed(2)}×`;
    if (e.passportBrightnessVal) e.passportBrightnessVal.textContent = `${parseFloat(e.passportBrightnessInput.value).toFixed(2)}×`;
    if (e.passportSharpnessVal) e.passportSharpnessVal.textContent = `${parseFloat(e.passportSharpnessInput.value).toFixed(2)}×`;
  }

  _getCreatorSettings() {
    const e = this.el;
    return {
      resizeMode: e.passportResizeMode?.value || DEFAULTS.resizeMode,
      dither: e.passportDitherSelect?.value || DEFAULTS.dither,
      contrast: parseFloat(e.passportContrastInput?.value) || DEFAULTS.contrast,
      brightness: parseFloat(e.passportBrightnessInput?.value) || DEFAULTS.brightness,
      sharpness: parseFloat(e.passportSharpnessInput?.value) || DEFAULTS.sharpness,
      invert: Boolean(e.passportInvertInput?.checked),
    };
  }

  async _loadCreatorImage(file) {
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

      this.creatorSource = {
        rgba,
        width: w,
        height: h,
        filename: file.name,
        title: file.name.replace(/\.[^.]+$/, ""),
      };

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
    if (!this.creatorSource) return;
    const { width: targetW, height: targetH } = this.creatorKind === "pfp" ? PFP_SIZE : BG_SIZE;
    const settings = this._getCreatorSettings();

    const bitmap = convertRgbaFrameToBitmap(
      this.creatorSource.rgba,
      this.creatorSource.width,
      this.creatorSource.height,
      { ...settings, targetWidth: targetW, targetHeight: targetH }
    );
    const bytes = encodeBmx(bitmap, targetW, targetH);

    this.creatorResult = {
      title: `Custom: ${this.creatorSource.title}`,
      width: targetW,
      height: targetH,
      bitmap,
      bytes,
    };

    if (this.el.passportCreatorPreviewCanvas) {
      drawExactBitmapToCanvas(this.el.passportCreatorPreviewCanvas, bitmap, targetW, targetH);
    }
    if (this.el.passportCreatorMeta) {
      this.el.passportCreatorMeta.textContent = `${this.creatorSource.filename} (${this.creatorSource.width}×${this.creatorSource.height}) → ${targetW}×${targetH} • ${formatBytes(bytes.length)} .bmx`;
    }
    this.refreshConnectionState();
  }

  _getCreatorTargetFiles() {
    if (!this.creatorResult) return [];
    if (this.creatorKind === "bg") {
      return [{ filename: "passport_128x64.bmx", bytes: this.creatorResult.bytes }];
    }
    const target = this.el.passportCreatorTarget?.value || "all";
    const moods = target === "all" ? ["happy", "okay", "bad"] : [target];
    return moods.map((m) => ({ filename: MOOD_META[m].file, bytes: this.creatorResult.bytes }));
  }

  _applyCreatorToPassport() {
    if (!this.creatorResult) return;
    if (this.creatorKind === "bg") {
      this.staged.bg = { ...this.creatorResult };
      this.toast.show("Applied custom image as Passport background!", "success");
    } else {
      const target = this.el.passportCreatorTarget?.value || "all";
      const moods = target === "all" ? ["happy", "okay", "bad"] : [target];
      for (const m of moods) this.staged[m] = { ...this.creatorResult };
      if (moods.length === 1) {
        this.previewMood = moods[0];
        this.el.passportMoodBtns?.forEach((b) => b.classList.toggle("active", b.dataset.mood === moods[0]));
      }
      this.toast.show(
        moods.length === 3
          ? "Applied custom profile picture to all 3 moods!"
          : `Applied custom profile picture to ${MOOD_META[moods[0]].label} mood!`,
        "success"
      );
    }
    this.refreshConnectionState();
    this.el.passportCompositeCanvas?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  _downloadCreatorBmx() {
    const files = this._getCreatorTargetFiles();
    if (files.length === 0) return;
    triggerDownload(files[0].bytes, files[0].filename);
    this.toast.show(`Downloaded ${files[0].filename}`, "success");
  }

  async _installCreatorSingle() {
    if (!this.creatorResult) return;
    if (!this.isConnected()) {
      await this.onRequestConnect();
      return;
    }
    const files = this._getCreatorTargetFiles();
    const packName = this.getTargetPackName();
    await this._runInstall(packName, files);
  }

  // --- Staged Passport Install & Export ---

  _collectStagedFiles() {
    const files = [];
    if (this.staged.bg) files.push({ filename: "passport_128x64.bmx", bytes: this.staged.bg.bytes });
    if (this.staged.happy) files.push({ filename: MOOD_META.happy.file, bytes: this.staged.happy.bytes });
    if (this.staged.okay) files.push({ filename: MOOD_META.okay.file, bytes: this.staged.okay.bytes });
    if (this.staged.bad) files.push({ filename: MOOD_META.bad.file, bytes: this.staged.bad.bytes });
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
    if (files.length === 0) return;
    if (!this.isConnected()) {
      await this.onRequestConnect();
      return;
    }
    const packName = this.getTargetPackName();
    await this._runInstall(packName, files);
  }

  async _runInstall(packName, files) {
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
      await this.onInstallPassport({ packName, files });
    } catch (err) {
      this.toast.show(`Passport install failed: ${err.message}`, "error", 5000);
    } finally {
      this._installing = false;
      this.refreshConnectionState();
    }
  }
}
