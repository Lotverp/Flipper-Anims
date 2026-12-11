import { buildAnimsAssetPackZip, sanitizePackName } from "./codec/assetPack.js";
import { decodeBm, imageBlobToBm, inspectBm, sanitizeBmForFlipper } from "./codec/bmCodec.js";
import {
  boostWeightsForInternalSuppression,
  buildManifestTxt,
  isSystemAnimation,
  MAX_ANIMATION_DURATION,
  MAX_ANIMATION_WEIGHT,
  parseManifestTxt,
  parseMetaTxt,
  updateMetaDuration,
} from "./codec/manifest.js";
import { fetchStoreItemFile } from "./codec/zipReader.js";
import { bytesToString, stringToBytes } from "./protocol/protobuf.js";
import { FlipperRpcClient, isWebSerialSupported } from "./protocol/flipperRpc.js";
import { createStore, snapshotAnimations } from "./state/store.js";
import { FrameCache } from "./storage/frameCache.js";
import {
  decodeLocalPackagePreview,
  preparePackageForFlipper,
  scanDirectoryHandle,
  scanDroppedItems,
  scanFileList,
} from "./ui/fileImport.js";
import { drawBitmapToCanvas, OledAnimator } from "./ui/oledCanvas.js";
import { AnimationStoreController } from "./ui/animationStore.js";
import { GifStudioController } from "./ui/gifStudio.js";
import { PassportStudioController } from "./ui/passportStudio.js";
import { ToastManager } from "./ui/toast.js";
import { escapeHtml, formatBytes, triggerDownload } from "./utils/format.js";

const $ = (id) => document.getElementById(id);
const ALL_ROOTS = "__ALL__";
const PENDING_RESTORE_KEY = "flipper-anims-pending-manifest-restore";
const PENDING_RESTORE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
let settingNow = false;

const ui = {
  navMyFlipper: $("navMyFlipper"),
  navStore: $("navStore"),
  navStoreCount: $("navStoreCount"),
  navAddAnims: $("navAddAnims"),
  navGifToAnim: $("navGifToAnim"),
  navCreateGif: $("navCreateGif"),
  navPassport: $("navPassport"),
  deviceBar: $("deviceBar"),
  deviceName: $("deviceName"),
  deviceSub: $("deviceSub"),
  btnConnectToggle: $("btnConnectToggle"),
  rootSelectWrap: $("rootSelectWrap"),
  rootSelect: $("rootSelect"),
  btnReboot: $("btnReboot"),
  btnSave: $("btnSave"),
  btnSaveLabel: $("btnSaveLabel"),
  unsavedDot: $("unsavedDot"),

  heroConnect: $("heroConnect"),
  heroTitle: $("heroTitle"),
  heroDesc: $("heroDesc"),
  browserWarning: $("browserWarning"),
  btnHeroConnect: $("btnHeroConnect"),

  workspace: $("workspace"),
  searchInput: $("searchInput"),
  countAll: $("countAll"),
  countActive: $("countActive"),
  countInactive: $("countInactive"),
  countSystem: $("countSystem"),
  cycleSelect: $("cycleSelect"),
  cycleCustomInput: $("cycleCustomInput"),
  btnCycleApply: $("btnCycleApply"),
  sortSelect: $("sortSelect"),
  btnBulkMenu: $("btnBulkMenu"),
  bulkMenu: $("bulkMenu"),
  selectionBar: $("selectionBar"),
  selectionCount: $("selectionCount"),
  btnSelAll: $("btnSelAll"),
  btnSelClear: $("btnSelClear"),
  btnSelEnable: $("btnSelEnable"),
  btnSelDisable: $("btnSelDisable"),
  btnSelDelete: $("btnSelDelete"),
  infoBanner: $("infoBanner"),
  loadingBox: $("loadingBox"),
  loadingText: $("loadingText"),
  animGrid: $("animGrid"),

  unsavedBar: $("unsavedBar"),
  unsavedBarText: $("unsavedBarText"),
  btnDiscard: $("btnDiscard"),
  btnSaveBar: $("btnSaveBar"),
  rebootBar: $("rebootBar"),
  btnRebootBar: $("btnRebootBar"),

  detailModal: $("detailModal"),
  detailTitle: $("detailTitle"),
  detailSubtitle: $("detailSubtitle"),
  detailCanvas: $("detailCanvas"),
  btnDetailPlayPause: $("btnDetailPlayPause"),
  detailFrameInfo: $("detailFrameInfo"),
  detailActive: $("detailActive"),
  detailWeight: $("detailWeight"),
  detailWeightVal: $("detailWeightVal"),
  detailDuration: $("detailDuration"),
  detailMinLevel: $("detailMinLevel"),
  detailMaxLevel: $("detailMaxLevel"),
  detailMinButthurt: $("detailMinButthurt"),
  detailMaxButthurt: $("detailMaxButthurt"),
  btnDetailDelete: $("btnDetailDelete"),
  btnDetailPermanent: $("btnDetailPermanent"),
  btnDetailSetNow: $("btnDetailSetNow"),
  btnDetailApply: $("btnDetailApply"),

  addAnimsView: $("addAnimsView"),
  gifStudioView: $("gifStudioView"),
  createGifView: $("createGifView"),
  aiPromptTabs: $("aiPromptTabs"),
  aiPromptList: $("aiPromptList"),
  addTargetRoot: $("addTargetRoot"),
  dropZone: $("dropZone"),
  btnPickDirectory: $("btnPickDirectory"),
  fallbackFolderInput: $("fallbackFolderInput"),
  importBrowser: $("importBrowser"),
  importSearch: $("importSearch"),
  importGroupSelect: $("importGroupSelect"),
  btnSelectAllNew: $("btnSelectAllNew"),
  btnClearSelection: $("btnClearSelection"),
  importGrid: $("importGrid"),
  uploadProgressWrap: $("uploadProgressWrap"),
  uploadProgressText: $("uploadProgressText"),
  uploadProgressPct: $("uploadProgressPct"),
  uploadProgressFill: $("uploadProgressFill"),
  addActivateNow: $("addActivateNow"),
  addPackNameInput: $("addPackNameInput"),
  btnDownloadAddPackZip: $("btnDownloadAddPackZip"),
  btnConfirmImport: $("btnConfirmImport"),

  manifestModal: $("manifestModal"),
  manifestMeta: $("manifestMeta"),
  manifestCode: $("manifestCode"),
  btnDownloadManifest: $("btnDownloadManifest"),
  btnCopyManifest: $("btnCopyManifest"),

  deleteModal: $("deleteModal"),
  deleteSummary: $("deleteSummary"),
  deleteList: $("deleteList"),
  deleteProgressWrap: $("deleteProgressWrap"),
  deleteProgressText: $("deleteProgressText"),
  deleteProgressPct: $("deleteProgressPct"),
  deleteProgressFill: $("deleteProgressFill"),
  btnCancelDelete: $("btnCancelDelete"),
  btnConfirmDelete: $("btnConfirmDelete"),

  storeView: $("storeView"),
  storeCountLabel: $("storeCountLabel"),
  storeCategories: $("storeCategories"),
  storeGenres: $("storeGenres"),
  storeSearch: $("storeSearch"),
  storeSort: $("storeSort"),
  storeLoading: $("storeLoading"),
  storeGrid: $("storeGrid"),
  storeSelectionBar: $("storeSelectionBar"),
  storeSelCount: $("storeSelCount"),
  btnStoreSelClear: $("btnStoreSelClear"),
  btnStoreSelDownloadPack: $("btnStoreSelDownloadPack"),
  btnStoreSelInstall: $("btnStoreSelInstall"),
  storeInstallProgress: $("storeInstallProgress"),
  storeInstallText: $("storeInstallText"),
  storeInstallFill: $("storeInstallFill"),
  storePreviewModal: $("storePreviewModal"),
  storePreviewTitle: $("storePreviewTitle"),
  storePreviewSub: $("storePreviewSub"),
  storePreviewCanvas: $("storePreviewCanvas"),
  storePreviewFolder: $("storePreviewFolder"),
  storePreviewRepo: $("storePreviewRepo"),
  btnStorePreviewInstall: $("btnStorePreviewInstall"),

  gifDropZone: $("gifDropZone"),
  btnGifBrowse: $("btnGifBrowse"),
  gifFileInput: $("gifFileInput"),
  gifWorkspace: $("gifWorkspace"),
  gifPreviewCanvas: $("gifPreviewCanvas"),
  btnGifPlayPause: $("btnGifPlayPause"),
  gifFrameInfo: $("gifFrameInfo"),
  gifSourceMeta: $("gifSourceMeta"),
  gifActivateNow: $("gifActivateNow"),
  btnGifInstall: $("btnGifInstall"),
  btnGifAddToPack: $("btnGifAddToPack"),
  btnGifDownloadZip: $("btnGifDownloadZip"),
  btnGifChangeFile: $("btnGifChangeFile"),
  btnGifReset: $("btnGifReset"),
  gifPackPanel: $("gifPackPanel"),
  gifPackCount: $("gifPackCount"),
  btnGifPackClear: $("btnGifPackClear"),
  gifPackSelect: $("gifPackSelect"),
  gifNewPackWrap: $("gifNewPackWrap"),
  gifNewPackInput: $("gifNewPackInput"),
  gifPackList: $("gifPackList"),
  btnGifPackInstall: $("btnGifPackInstall"),
  btnGifPackDownload: $("btnGifPackDownload"),
  gifNameInput: $("gifNameInput"),
  gifResizeMode: $("gifResizeMode"),
  gifDitherSelect: $("gifDitherSelect"),
  gifFpsInput: $("gifFpsInput"),
  gifFpsVal: $("gifFpsVal"),
  gifDurationInput: $("gifDurationInput"),
  gifContrastInput: $("gifContrastInput"),
  gifContrastVal: $("gifContrastVal"),
  gifBrightnessInput: $("gifBrightnessInput"),
  gifBrightnessVal: $("gifBrightnessVal"),
  gifSharpnessInput: $("gifSharpnessInput"),
  gifSharpnessVal: $("gifSharpnessVal"),
  gifInvertInput: $("gifInvertInput"),

  passportView: $("passportView"),
  passportCompositeCanvas: $("passportCompositeCanvas"),
  passportPreviewHint: $("passportPreviewHint"),
  passportMoodBtns: document.querySelectorAll(".js-passport-mood"),
  passportSlotList: $("passportSlotList"),
  passportPackSelect: $("passportPackSelect"),
  passportNewPackWrap: $("passportNewPackWrap"),
  passportNewPackInput: $("passportNewPackInput"),
  btnPassportInstall: $("btnPassportInstall"),
  btnPassportDownloadZip: $("btnPassportDownloadZip"),
  passportTabBg: $("passportTabBg"),
  passportTabPfp: $("passportTabPfp"),
  passportTabCreate: $("passportTabCreate"),
  passportBgCount: $("passportBgCount"),
  passportPfpCount: $("passportPfpCount"),
  passportLoading: $("passportLoading"),
  passportBgPanel: $("passportBgPanel"),
  passportBgSearch: $("passportBgSearch"),
  passportBgGrid: $("passportBgGrid"),
  passportPfpPanel: $("passportPfpPanel"),
  passportPfpSearch: $("passportPfpSearch"),
  passportPfpGroup: $("passportPfpGroup"),
  passportPfpGrid: $("passportPfpGrid"),
  passportCreatorPanel: $("passportCreatorPanel"),
  passportCreateBgBtn: $("passportCreateBgBtn"),
  passportCreatePfpBtn: $("passportCreatePfpBtn"),
  passportCreatorDimTag: $("passportCreatorDimTag"),
  passportDropZone: $("passportDropZone"),
  btnPassportBrowse: $("btnPassportBrowse"),
  passportFileInput: $("passportFileInput"),
  passportCreatorWorkspace: $("passportCreatorWorkspace"),
  passportCreatorMeta: $("passportCreatorMeta"),
  passportCreatorNameInput: $("passportCreatorNameInput"),
  passportCreatorTargetWrap: $("passportCreatorTargetWrap"),
  passportCreatorTarget: $("passportCreatorTarget"),
  btnPassportSaveCatalog: $("btnPassportSaveCatalog"),
  btnPassportCreatorDownload: $("btnPassportCreatorDownload"),
  btnPassportChangeImg: $("btnPassportChangeImg"),
  btnPassportReset: $("btnPassportReset"),
  btnPassportCenter: $("btnPassportCenter"),
  passportResizeMode: $("passportResizeMode"),
  passportDitherSelect: $("passportDitherSelect"),
  passportZoomInput: $("passportZoomInput"),
  passportZoomVal: $("passportZoomVal"),
  passportContrastInput: $("passportContrastInput"),
  passportContrastVal: $("passportContrastVal"),
  passportBrightnessInput: $("passportBrightnessInput"),
  passportBrightnessVal: $("passportBrightnessVal"),
  passportSharpnessInput: $("passportSharpnessInput"),
  passportSharpnessVal: $("passportSharpnessVal"),
  passportInvertInput: $("passportInvertInput"),

  toastContainer: $("toastContainer"),
};

let activeView = "flipper"; // "flipper" | "store"

const store = createStore();
const rpc = new FlipperRpcClient();
const frameCache = new FrameCache();
const animator = new OledAnimator();
const toast = new ToastManager(ui.toastContainer);

const cardElements = new Map();
const inflightPreview = new Set();
const inflightFull = new Set();

let currentVisibleOrder = [];
let cardObserver = null;
let importObserver = null;
let loadGeneration = 0;

function cachePrefix(root) {
  return `${store.device.name || "flipper"}|${root}|`;
}

function cacheKey(root, name) {
  return `${cachePrefix(root)}${name}`;
}

function shortRootLabel(root) {
  if (root === "/ext/dolphin") return "dolphin";
  const m = root.match(/^\/ext\/asset_packs\/([^/]+)\/Anims$/);
  return m ? m[1] : root.replace(/^\/ext\//, "");
}

function getUploadTargetRoot() {
  return store.currentRoot === ALL_ROOTS ? "/ext/dolphin" : store.currentRoot;
}

function getDefaultWeightForRoot(root) {
  const active = store.animations.filter((a) => a.root === root && a.active && Number(a.weight) > 0);
  if (active.length === 0) return MAX_ANIMATION_WEIGHT;
  const avg = Math.round(active.reduce((sum, a) => sum + Number(a.weight), 0) / active.length);
  return Math.max(1, Math.min(MAX_ANIMATION_WEIGHT, avg));
}

function hasInternalTvAnimation() {
  const fw = (store.device.firmwareFork || "").toLowerCase();
  return !fw.includes("momentum") && !fw.includes("xtreme");
}

function captureRootSnapshots(animations) {
  const byRoot = new Map();
  for (const a of animations) {
    if (!byRoot.has(a.root)) byRoot.set(a.root, []);
    byRoot.get(a.root).push(a);
  }
  const snaps = new Map();
  for (const [r, list] of byRoot.entries()) {
    snaps.set(r, snapshotAnimations(list));
  }
  return snaps;
}

function isDirty() {
  return store.connected && snapshotAnimations(store.animations) !== store.savedSnapshot;
}

function updateRebootState() {
  const show = store.connected && store.needsReboot;
  ui.btnReboot.hidden = !show;
  ui.btnReboot.disabled = !show;
  ui.rebootBar.hidden = !show || isDirty();
}

function updateSaveState() {
  const dirty = isDirty();
  const activeCount = store.animations.filter((a) => a.active).length;
  ui.unsavedDot.hidden = !dirty;
  ui.unsavedBar.hidden = !dirty;
  ui.btnSave.hidden = !dirty;
  ui.btnSave.disabled = !dirty || !store.connected || store.loadingList;
  ui.btnSaveLabel.textContent = dirty ? `Save (${activeCount})` : "Save manifest";
  ui.unsavedBarText.textContent = `Unsaved changes • ${activeCount} active animations in manifest.txt`;
  updateRebootState();
}

function mergeBmIssue(prev, info) {
  if (!info || info.ok) return prev || null;
  if (prev?.severity === "crash" && info.severity !== "crash") return prev;
  return {
    severity: info.severity,
    reason: info.reason,
    decodedLength: info.decodedLength,
    expected: info.expected,
  };
}

function updateInfoBanner() {
  const broken = store.animations.filter((a) => a.bmIssue);
  if (broken.length > 0) {
    const crashCount = broken.filter((a) => a.bmIssue.severity === "crash").length;
    const names = broken.slice(0, 3).map((a) => `<code>${escapeHtml(a.name)}</code>`).join(", ");
    const extra = broken.length > 3 ? ` +${broken.length - 3} more` : "";
    ui.infoBanner.hidden = false;
    ui.infoBanner.className = crashCount > 0 ? "alert alert-danger" : "alert alert-warn";
    ui.infoBanner.innerHTML = `
      <span>
        ${crashCount > 0
        ? `<strong>Crash risk detected:</strong> ${names}${extra} contain(s) oversized/corrupt <code>.bm</code> frames (&gt;1028 B) that cause <code>furi_check failed</code> on Flipper Zero.`
        : `<strong>Frame size mismatch:</strong> ${names}${extra} contain(s) <code>.bm</code> frames that do not match <code>meta.txt</code> dimensions.`}
      </span>
      <button type="button" class="btn btn-sm ${crashCount > 0 ? "btn-danger" : "btn-ghost"} js-repair-all">
        Repair ${broken.length === 1 ? broken[0].name : `all (${broken.length})`}
      </button>
    `;
    const btn = ui.infoBanner.querySelector(".js-repair-all");
    btn?.addEventListener("click", () => repairAllBrokenAnimations(btn));
    return;
  }

  ui.infoBanner.className = "alert alert-info";
  const isUnleashed = store.device.firmwareFork.toLowerCase().includes("unleashed");
  if (store.filter === "system") {
    const sysAnims = store.animations.filter((a) => isSystemAnimation(a.name));
    if (sysAnims.length > 0) {
      ui.infoBanner.hidden = false;
      ui.infoBanner.innerHTML = `
        <span><strong>System animations (${sysAnims.length}):</strong> Stock firmware animations reinstalled on SD after firmware updates.</span>
        <button type="button" class="btn btn-sm btn-danger js-delete-system">Delete all system (${sysAnims.length})</button>
      `;
      ui.infoBanner.querySelector(".js-delete-system")?.addEventListener("click", () => {
        openDeleteModal(sysAnims.map((a) => a.id));
      });
      return;
    }
  }
  if (store.currentRoot === ALL_ROOTS) {
    ui.infoBanner.hidden = false;
    ui.infoBanner.innerHTML = `Showing all <strong>${store.animations.length} animations</strong> across ${store.roots.length} folders. New uploads go to <code>/ext/dolphin</code>.`;
  } else if (isUnleashed && store.currentRoot !== "/ext/dolphin") {
    ui.infoBanner.hidden = false;
    ui.infoBanner.innerHTML = `Browsing <code>${escapeHtml(store.currentRoot)}</code>. Note: Unleashed firmware loads desktop animations from <code>/ext/dolphin</code>.`;
  } else if (store.connected && hasInternalTvAnimation()) {
    const active = store.animations.filter((a) => a.active && Number(a.weight) > 0);
    const totalWeight = active.reduce((sum, a) => sum + Number(a.weight), 0);
    if (active.length > 0 && totalWeight < 200) {
      const maxW = Math.max(...active.map((a) => Number(a.weight)));
      const scale = MAX_ANIMATION_WEIGHT / maxW;
      const boostedTotal = active.reduce(
        (sum, a) => sum + Math.max(1, Math.min(MAX_ANIMATION_WEIGHT, Math.round(Number(a.weight) * scale))),
        0
      );
      const currPct = ((3 / (totalWeight + 3)) * 100).toFixed(1);
      const nextPct = ((3 / (boostedTotal + 3)) * 100).toFixed(2);
      ui.infoBanner.hidden = false;
      ui.infoBanner.innerHTML = `
        <span>
          <strong>Stock TV dolphin (<code>L1_Tv_128x47</code>, 1h duration)</strong> is built into ${escapeHtml(store.device.firmwareFork || "Official")} firmware flash with weight 3 (~<strong>${currPct}%</strong> chance each cycle). Boost weights to 255 to cut it to ~<strong>${nextPct}%</strong>.
        </span>
        <button type="button" class="btn btn-sm btn-primary js-boost-weights">Boost weights</button>
      `;
      ui.infoBanner.querySelector(".js-boost-weights")?.addEventListener("click", () => {
        const changed = boostWeightsForInternalSuppression(store.animations);
        if (changed > 0) {
          updateInfoBanner();
          renderGrid();
          toast.show(`Boosted ${changed} active animation weight(s) toward 255. Click Save & Reboot to apply.`, "success", 5000);
        }
      });
    } else {
      ui.infoBanner.hidden = true;
    }
  } else {
    ui.infoBanner.hidden = true;
  }
}

function updateCounters() {
  const total = store.animations.length;
  const active = store.animations.filter((a) => a.active).length;
  const system = store.animations.filter((a) => isSystemAnimation(a.name)).length;
  ui.countAll.textContent = String(total);
  ui.countActive.textContent = String(active);
  ui.countInactive.textContent = String(total - active);
  if (ui.countSystem) ui.countSystem.textContent = String(system);
}

// Multi-Selection (Shift+Click range + Checkbox + Ctrl/Cmd+Click)
function updateSelectionUI() {
  const count = store.selectedIds.size;
  ui.selectionBar.hidden = count === 0;
  ui.animGrid.classList.toggle("has-selection", count > 0);
  if (count > 0) {
    ui.selectionCount.textContent = `${count} selected`;
    ui.btnSelDelete.textContent = `Delete selected (${count})`;
  }
  for (const [id, card] of cardElements.entries()) {
    const sel = store.selectedIds.has(id);
    card.classList.toggle("is-selected", sel);
    const cb = card.querySelector(".js-select");
    if (cb) cb.checked = sel;
  }
}

function clearSelection() {
  store.selectedIds.clear();
  store.lastSelectedId = null;
  updateSelectionUI();
}

function handleCardSelect(id, { shiftKey = false, toggle = true } = {}) {
  if (shiftKey && store.lastSelectedId && currentVisibleOrder.includes(store.lastSelectedId)) {
    const startIdx = currentVisibleOrder.indexOf(store.lastSelectedId);
    const endIdx = currentVisibleOrder.indexOf(id);
    if (startIdx >= 0 && endIdx >= 0) {
      const [lo, hi] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
      for (let i = lo; i <= hi; i++) {
        store.selectedIds.add(currentVisibleOrder[i]);
      }
      store.lastSelectedId = id;
      updateSelectionUI();
      return;
    }
  }

  if (toggle && store.selectedIds.has(id)) {
    store.selectedIds.delete(id);
  } else {
    store.selectedIds.add(id);
  }
  store.lastSelectedId = id;
  updateSelectionUI();
}

// USB Connection Lifecycle
function setActiveView(view) {
  activeView = view;
  ui.navMyFlipper.classList.toggle("active", view === "flipper");
  ui.navStore.classList.toggle("active", view === "store");
  ui.navAddAnims.classList.toggle("active", view === "add");
  ui.navGifToAnim.classList.toggle("active", view === "gif");
  ui.navCreateGif.classList.toggle("active", view === "create_gif");
  ui.navPassport.classList.toggle("active", view === "passport");

  ui.heroConnect.hidden = true;
  ui.workspace.hidden = true;
  ui.storeView.hidden = true;
  ui.addAnimsView.hidden = true;
  ui.gifStudioView.hidden = true;
  ui.createGifView.hidden = true;
  ui.passportView.hidden = true;
  ui.storeSelectionBar.hidden = true;
  ui.selectionBar.hidden = true;

  if (view === "store") {
    ui.storeView.hidden = false;
    animationStore.ensureLoaded();
    animationStore.refreshInstalledBadges();
    animationStore.refreshSelectionUI();
  } else if (view === "add") {
    ui.addAnimsView.hidden = false;
    ui.addTargetRoot.textContent = getUploadTargetRoot();
    ui.uploadProgressWrap.hidden = true;
    renderImportBrowser();
    updateImportButton();
  } else if (view === "gif") {
    ui.gifStudioView.hidden = false;
    gifStudio.refreshConnectionState();
  } else if (view === "create_gif") {
    ui.createGifView.hidden = false;
  } else if (view === "passport") {
    ui.passportView.hidden = false;
    passportStudio.ensureLoaded();
    if (store.connected) passportStudio.syncFlipperCustomPfps();
    passportStudio.refreshConnectionState();
  } else {
    ui.heroConnect.hidden = store.connected;
    ui.workspace.hidden = !store.connected;
    updateSelectionUI();
  }
}

function renderConnectionUI(errorMsg = "") {
  ui.deviceBar.classList.remove("connected", "disconnected", "error");

  if (store.connected) {
    ui.deviceBar.classList.add("connected");
    ui.deviceName.textContent = `${store.device.name}`;
    const fw = `${store.device.firmwareFork} ${store.device.firmwareVersion}`.trim();
    ui.deviceSub.textContent = `${fw} • ${formatBytes(store.device.sdFree)} free`;
    ui.btnConnectToggle.textContent = "Disconnect";
    ui.btnConnectToggle.disabled = false;

    if (activeView === "flipper") {
      ui.heroConnect.hidden = true;
      ui.workspace.hidden = false;
    }
    ui.btnSave.disabled = false;
    updateRebootState();
    gifStudio.refreshConnectionState();
    passportStudio.refreshConnectionState();
    updateImportButton();
    ui.addTargetRoot.textContent = getUploadTargetRoot();
  } else {
    store.needsReboot = false;
    store.assetPacks = [];
    passportStudio.refreshAssetPacks([]);
    gifStudio.refreshAssetPacks([]);
    passportStudio.clearFlipperCustomPfps();
    ui.deviceBar.classList.add(errorMsg ? "error" : "disconnected");
    ui.deviceName.textContent = store.connecting ? "Connecting..." : (errorMsg ? "USB error" : "Disconnected");
    ui.deviceSub.textContent = errorMsg || "No USB device";
    ui.btnConnectToggle.textContent = store.connecting ? "..." : "Connect";
    ui.btnConnectToggle.disabled = store.connecting || !isWebSerialSupported();

    if (activeView === "flipper") {
      ui.heroConnect.hidden = false;
      ui.workspace.hidden = true;
    }
    ui.rootSelectWrap.hidden = true;
    ui.btnSave.hidden = true;
    ui.btnSave.disabled = true;
    ui.unsavedBar.hidden = true;
    ui.selectionBar.hidden = true;
    updateRebootState();
    gifStudio.refreshConnectionState();
    passportStudio.refreshConnectionState();
    updateImportButton();
  }
}

async function connectFlipper(port = null, silent = false) {
  if (store.connecting) return;
  if (!isWebSerialSupported()) {
    ui.browserWarning.hidden = false;
    ui.btnHeroConnect.disabled = true;
    renderConnectionUI("Unsupported browser");
    return;
  }

  store.connecting = true;
  renderConnectionUI();

  try {
    const info = await rpc.connect(port);
    const [sd, roots, assetPacks] = await Promise.all([
      rpc.storageInfo("/ext").catch(() => ({ totalSpace: 0, freeSpace: 0 })),
      rpc.discoverAnimationRoots(),
      rpc.discoverAssetPackNames(),
    ]);

    store.connected = true;
    store.device = {
      name: info.hardware_name || "Flipper Zero",
      firmwareFork: info.firmware_origin_fork || "Official",
      firmwareVersion: info.firmware_version || "",
      sdTotal: sd.totalSpace,
      sdFree: sd.freeSpace,
    };
    store.roots = roots;
    store.assetPacks = assetPacks;
    passportStudio.refreshAssetPacks(assetPacks);
    gifStudio.refreshAssetPacks(assetPacks);
    if (store.currentRoot !== ALL_ROOTS && !roots.some((r) => r.path === store.currentRoot)) {
      store.currentRoot = roots[0]?.path || "/ext/dolphin";
    }

    const restoredAnimName = await restorePendingManifestIfNeeded(store.device.name, roots);

    populateRootsSelect();
    renderConnectionUI();
    if (restoredAnimName) {
      toast.show(
        `"${restoredAnimName}" is now playing on Flipper! All other active animations remain active.`,
        "success",
        5000
      );
    } else {
      toast.show(`Connected to ${store.device.name}`, "success");
    }
    await loadAnimations(store.currentRoot);
    passportStudio.syncFlipperCustomPfps();
    passportStudio.loadSelectedPackPassport({ onlyIfEmpty: true });
  } catch (err) {
    store.connected = false;
    if (err?.name === "NotFoundError") {
      renderConnectionUI();
    } else {
      const msg = err?.message || String(err);
      renderConnectionUI(msg);
      if (!silent) toast.show(msg, "error", 5000);
    }
  } finally {
    store.connecting = false;
    if (!store.connected) {
      ui.btnConnectToggle.disabled = !isWebSerialSupported();
      ui.btnConnectToggle.textContent = "Connect";
    }
  }
}

async function tryAutoConnect() {
  if (!isWebSerialSupported()) {
    ui.browserWarning.hidden = false;
    ui.btnHeroConnect.disabled = true;
    renderConnectionUI("Use Chrome / Brave / Edge");
    return;
  }
  const ports = await rpc.getAuthorizedPorts();
  if (ports.length > 0) {
    await connectFlipper(ports[0], true);
  }
}

function populateRootsSelect() {
  ui.rootSelect.innerHTML = "";
  const allOpt = document.createElement("option");
  allOpt.value = ALL_ROOTS;
  allOpt.textContent = "ALL (every folder)";
  if (store.currentRoot === ALL_ROOTS) allOpt.selected = true;
  ui.rootSelect.appendChild(allOpt);

  for (const r of store.roots) {
    const opt = document.createElement("option");
    opt.value = r.path;
    opt.textContent = r.label;
    if (r.path === store.currentRoot) opt.selected = true;
    ui.rootSelect.appendChild(opt);
  }
  ui.rootSelectWrap.hidden = store.roots.length === 0;
}

// Instant Directory Load + Two-Phase Progressive Streaming
async function loadAnimations(root) {
  if (!rpc.isConnected) return;
  const gen = ++loadGeneration;
  rpc.cancelBackgroundTasks();
  inflightPreview.clear();
  inflightFull.clear();
  clearSelection();

  store.currentRoot = root;
  store.loadingList = true;
  ui.animGrid.innerHTML = "";
  ui.loadingBox.hidden = false;

  const targetRoots = root === ALL_ROOTS ? store.roots.map((r) => r.path) : [root];
  ui.loadingText.textContent =
    root === ALL_ROOTS ? `Listing all ${targetRoots.length} folders...` : `Listing ${root}...`;
  updateSaveState();

  try {
    await Promise.all(targetRoots.map((r) => frameCache.warmPrefix(cachePrefix(r))));
    if (gen !== loadGeneration) return;

    const allAnimations = [];
    for (let i = 0; i < targetRoots.length; i++) {
      const r = targetRoots[i];
      if (targetRoots.length > 1) {
        ui.loadingText.textContent = `Listing folder ${i + 1}/${targetRoots.length}: ${shortRootLabel(r)}...`;
      }

      let entries = [];
      try {
        entries = await rpc.listDir(r);
      } catch {
        continue;
      }
      if (gen !== loadGeneration) return;

      let manifestMap = new Map();
      try {
        const manifestBytes = await rpc.readFile(`${r}/manifest.txt`, { priority: 0 });
        manifestMap = parseManifestTxt(bytesToString(manifestBytes));
      } catch {
        manifestMap = new Map();
      }
      if (gen !== loadGeneration) return;

      const dirs = entries
        .filter((e) => e.type === "DIR" && !e.name.startsWith("."))
        .map((e) => e.name)
        .sort((a, b) => a.localeCompare(b));

      const rLabel = shortRootLabel(r);
      for (const name of dirs) {
        const man = manifestMap.get(name);
        const cached = frameCache.getMemory(cacheKey(r, name));
        allAnimations.push({
          id: `${r}/${name}`,
          root: r,
          rootLabel: rLabel,
          name,
          active: Boolean(man),
          minButthurt: man?.minButthurt ?? 0,
          maxButthurt: man?.maxButthurt ?? 14,
          minLevel: man?.minLevel ?? 0,
          maxLevel: man?.maxLevel ?? 30,
          weight: man?.weight ?? 8,
          width: cached?.width ?? 128,
          height: cached?.height ?? 64,
          frameRate: cached?.frameRate ?? 4,
          framesOrder: cached?.framesOrder ?? [0],
          frameCount: cached ? new Set(cached.framesOrder).size : 0,
          duration: cached?.duration ?? 3600,
          bmIssue: cached?.bmIssue || null,
          hasMeta: true,
          metaLoaded: Boolean(cached),
        });
      }
    }

    store.animations = allAnimations;
    store.savedSnapshot = snapshotAnimations(store.animations);
    store.savedRootSnapshots = captureRootSnapshots(store.animations);

    updateInfoBanner();
    renderGrid();
    animationStore.refreshInstalledBadges();
  } catch (err) {
    toast.show(`Load failed: ${err.message}`, "error", 5000);
  } finally {
    store.loadingList = false;
    ui.loadingBox.hidden = true;
    updateSaveState();
  }
}

async function loadCardPreview(anim, gen) {
  const root = anim.root;
  const key = cacheKey(root, anim.name);
  const existing = frameCache.getMemory(key);
  if (existing) {
    paintCardFromBundle(anim, existing);
    if (!existing.complete) {
      loadCardFullFrames(anim, existing, gen, 2);
    }
    return;
  }

  if (inflightPreview.has(key)) return;
  inflightPreview.add(key);

  try {
    if (!anim.metaLoaded) {
      try {
        const mBytes = await rpc.readFile(`${root}/${anim.name}/meta.txt`, { priority: 1, timeoutMs: 8000 });
        if (gen !== loadGeneration) return;
        const meta = parseMetaTxt(bytesToString(mBytes));
        anim.width = meta.width;
        anim.height = meta.height;
        anim.frameRate = meta.frameRate;
        anim.framesOrder = meta.framesOrder;
        anim.frameCount = new Set(meta.framesOrder).size;
        anim.duration = meta.duration;
        anim.hasMeta = true;
        anim.metaLoaded = true;
      } catch {
        if (gen !== loadGeneration) return;
        anim.hasMeta = false;
        anim.metaLoaded = true;
        updateCardMetaInPlace(anim);
        return;
      }
    }

    const firstIdx = anim.framesOrder[0] ?? 0;
    const bmBytes = await rpc.readFile(`${root}/${anim.name}/frame_${firstIdx}.bm`, {
      priority: 1,
      timeoutMs: 8000,
    });
    if (gen !== loadGeneration) return;

    const bitmaps = new Map();
    const bmInfo = inspectBm(bmBytes, anim.width, anim.height);
    anim.bmIssue = mergeBmIssue(anim.bmIssue, bmInfo);
    bitmaps.set(firstIdx, decodeBm(bmBytes, anim.width, anim.height));

    const uniqueCount = new Set(anim.framesOrder).size;
    const bundle = {
      width: anim.width,
      height: anim.height,
      frameRate: anim.frameRate,
      framesOrder: anim.framesOrder,
      duration: anim.duration,
      bmIssue: anim.bmIssue,
      bitmaps,
      complete: uniqueCount <= 1,
    };

    frameCache._remember(key, bundle);
    if (gen !== loadGeneration) return;

    paintCardFromBundle(anim, bundle);
    updateCardMetaInPlace(anim);
    if (anim.bmIssue) updateInfoBanner();
    frameCache.set(key, bundle);

    if (!bundle.complete) {
      loadCardFullFrames(anim, bundle, gen, 2);
    }
  } catch {
    // Ignore cancelled background tasks
  } finally {
    inflightPreview.delete(key);
  }
}

async function loadCardFullFrames(anim, existingBundle, gen, priority = 2) {
  const root = anim.root;
  const key = cacheKey(root, anim.name);
  if (existingBundle?.complete) return existingBundle;
  if (inflightFull.has(key) && priority > 0) return existingBundle;

  inflightFull.add(key);
  try {
    if (!anim.metaLoaded) {
      await loadCardPreview(anim, gen);
    }
    if (!anim.hasMeta || gen !== loadGeneration) return null;

    const current = frameCache.getMemory(key) || {
      width: anim.width,
      height: anim.height,
      frameRate: anim.frameRate,
      framesOrder: anim.framesOrder,
      bitmaps: new Map(),
      complete: false,
    };

    const uniqueIndices = [...new Set(anim.framesOrder)].sort((a, b) => a - b);
    for (const idx of uniqueIndices) {
      if (!rpc.isConnected || gen !== loadGeneration) return current;
      if (current.bitmaps.has(idx)) continue;
      try {
        const bmBytes = await rpc.readFile(`${root}/${anim.name}/frame_${idx}.bm`, {
          priority,
          timeoutMs: 10000,
        });
        const bmInfo = inspectBm(bmBytes, anim.width, anim.height);
        const nextIssue = mergeBmIssue(anim.bmIssue, bmInfo);
        if (nextIssue !== anim.bmIssue) {
          anim.bmIssue = nextIssue;
          current.bmIssue = nextIssue;
          updateCardMetaInPlace(anim);
          updateInfoBanner();
        }
        current.bitmaps.set(idx, decodeBm(bmBytes, anim.width, anim.height));
      } catch {
        // Missing optional frame
      }
    }

    if (gen !== loadGeneration) return current;
    current.complete = true;
    await frameCache.set(key, current);
    return current;
  } finally {
    inflightFull.delete(key);
  }
}

function paintCardFromBundle(anim, bundle) {
  const card = cardElements.get(anim.id);
  if (!card) return;
  const canvas = card.querySelector("canvas");
  if (!canvas) return;
  const firstIdx = bundle.framesOrder[0] ?? 0;
  const bmp = bundle.bitmaps.get(firstIdx);
  if (bmp) drawBitmapToCanvas(canvas, bmp, bundle.width, bundle.height);
  card.querySelector(".oled-loading")?.remove();
}

function updateCardMetaInPlace(anim) {
  const card = cardElements.get(anim.id);
  if (!card) return;
  const badge = card.querySelector(".oled-badge");
  const sizeTag = card.querySelector(".js-size-tag");
  const toggle = card.querySelector(".js-toggle");
  const loader = card.querySelector(".oled-loading");

  if (!anim.hasMeta) {
    if (badge) badge.textContent = "NO META";
    if (toggle) toggle.disabled = true;
    if (loader) loader.textContent = "Missing meta.txt";
  } else {
    if (badge) badge.textContent = `${anim.frameRate} FPS · ${anim.frameCount}f`;
    if (sizeTag) sizeTag.textContent = `${anim.width}×${anim.height}`;
    if (toggle) toggle.disabled = false;
  }

  card.classList.toggle("has-crash-risk", anim.bmIssue?.severity === "crash");
  const tagsWrap = card.querySelector(".card-tags");
  if (tagsWrap) {
    tagsWrap.querySelector(".js-health-tag")?.remove();
    tagsWrap.querySelector(".js-repair")?.remove();
    if (anim.bmIssue) {
      const isCrash = anim.bmIssue.severity === "crash";
      const tag = document.createElement("span");
      tag.className = `tag js-health-tag ${isCrash ? "tag-danger" : "tag-warn"}`;
      tag.title = isCrash
        ? `Decoded frame is ${anim.bmIssue.decodedLength}B (>1028B limit) — causes furi_check failed crash on Flipper`
        : `Decoded frame is ${anim.bmIssue.decodedLength}B (expected ${anim.bmIssue.expected}B)`;
      tag.textContent = isCrash ? "Crash risk" : "Size fix";
      tagsWrap.appendChild(tag);

      const repairBtn = document.createElement("button");
      repairBtn.type = "button";
      repairBtn.className = "btn-repair js-repair";
      repairBtn.textContent = "Repair";
      repairBtn.title = "Re-encode .bm frames to exact Flipper dimensions";
      repairBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        repairAnimation(anim, repairBtn);
      });
      tagsWrap.appendChild(repairBtn);
    }
  }
}

// Grid Rendering
function getFilteredAnimations() {
  const q = store.search.trim().toLowerCase();
  const list = store.animations.filter((a) => {
    if (store.filter === "active" && !a.active) return false;
    if (store.filter === "inactive" && a.active) return false;
    if (store.filter === "system" && !isSystemAnimation(a.name)) return false;
    if (q && !a.name.toLowerCase().includes(q) && !a.rootLabel.toLowerCase().includes(q)) return false;
    return true;
  });

  if (store.sort === "active_first") {
    list.sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  } else if (store.sort === "name_asc") {
    list.sort((a, b) => a.name.localeCompare(b.name));
  } else if (store.sort === "weight_desc") {
    list.sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name));
  }
  return list;
}

function setupObservers() {
  cardObserver?.disconnect();
  cardObserver = new IntersectionObserver(
    (entries) => {
      const gen = loadGeneration;
      for (const entry of entries) {
        const canvas = /** @type {HTMLCanvasElement} */ (entry.target);
        const anim = canvas._animRef;
        if (!anim) continue;
        const key = cacheKey(anim.root, anim.name);

        if (entry.isIntersecting) {
          animator.register(canvas, () => frameCache.getMemory(key));
          loadCardPreview(anim, gen);
        } else {
          animator.unregister(canvas);
        }
      }
    },
    { rootMargin: "140px" }
  );

  importObserver?.disconnect();
  importObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const canvas = /** @type {HTMLCanvasElement} */ (entry.target);
        const pkg = canvas._localPkg;
        if (!pkg) continue;
        if (entry.isIntersecting) {
          animator.register(canvas, () => pkg.previewBundle);
          decodeLocalPackagePreview(pkg)
            .then((bundle) => {
              if (bundle && canvas.isConnected) {
                const firstIdx = bundle.framesOrder[0] ?? 0;
                drawBitmapToCanvas(canvas, bundle.bitmaps.get(firstIdx), bundle.width, bundle.height);
              }
            })
            .catch(() => { });
        } else {
          animator.unregister(canvas);
        }
      }
    },
    { rootMargin: "100px" }
  );
}

function renderGrid() {
  updateCounters();
  updateSaveState();

  cardObserver?.disconnect();
  const list = getFilteredAnimations();
  currentVisibleOrder = list.map((a) => a.id);
  cardElements.clear();
  ui.animGrid.innerHTML = "";

  if (list.length === 0) {
    const empty = document.createElement("div");
    empty.style.cssText = "grid-column:1/-1;text-align:center;padding:48px 16px;color:var(--text-muted);";
    empty.textContent = store.animations.length
      ? "No animations match the current filter."
      : "No animations in this directory. Click 'Add animations' to upload some.";
    ui.animGrid.appendChild(empty);
    updateSelectionUI();
    return;
  }

  const showRootTag = store.currentRoot === ALL_ROOTS;
  const activeCountByRoot = new Map();
  for (const a of store.animations) {
    if (a.active) activeCountByRoot.set(a.root, (activeCountByRoot.get(a.root) || 0) + 1);
  }
  const frag = document.createDocumentFragment();
  for (const anim of list) {
    const card = document.createElement("article");
    const isSel = store.selectedIds.has(anim.id);
    const isCrashRisk = anim.bmIssue?.severity === "crash";
    card.className = `anim-card ${anim.active ? "is-active" : "is-inactive"}${isSel ? " is-selected" : ""}${isCrashRisk ? " has-crash-risk" : ""}`;

    const key = cacheKey(anim.root, anim.name);
    const cached = frameCache.getMemory(key);
    const badgeText = !anim.hasMeta
      ? "NO META"
      : anim.metaLoaded
        ? `${anim.frameRate} FPS · ${anim.frameCount}f`
        : "...";

    const isSoleActive = anim.active && activeCountByRoot.get(anim.root) === 1;

    card.innerHTML = `
      <div class="oled-frame">
        <label class="card-select-wrap" title="Select (Shift+Click for range)">
          <input type="checkbox" class="js-select" ${isSel ? "checked" : ""} />
        </label>
        <div class="oled-bezel">
          <canvas width="128" height="64"></canvas>
          ${!cached ? `<div class="oled-loading">${anim.hasMeta ? "Loading" : "Missing meta.txt"}</div>` : ""}
        </div>
        <span class="oled-badge">${badgeText}</span>
      </div>
      <div class="card-body">
        <div class="card-head">
          <h3 class="card-title" title="${escapeHtml(anim.name)}">${escapeHtml(anim.name)}</h3>
          <label class="switch" title="${anim.active ? "Disable" : "Enable"}">
            <input type="checkbox" class="js-toggle" ${anim.active ? "checked" : ""} ${!anim.hasMeta ? "disabled" : ""} />
            <span class="slider"></span>
          </label>
        </div>
        <div class="card-meta-row">
          <div class="card-tags">
            ${showRootTag ? `<span class="tag tag-root" title="${escapeHtml(anim.root)}">${escapeHtml(anim.rootLabel)}</span>` : ""}
            ${isSystemAnimation(anim.name) ? `<span class="tag tag-system" title="Stock firmware animation">System</span>` : ""}
            <span class="tag js-lvl-tag ${anim.active ? "tag-active" : ""}">L${anim.minLevel}–${anim.maxLevel}</span>
            <span class="tag js-size-tag">${anim.width}×${anim.height}</span>
          </div>
          <div class="card-actions">
            <button class="icon-btn js-set-now" type="button" title="Show on Flipper now (keeps other animations active)" ${!anim.hasMeta ? "disabled" : ""}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>
              </svg>
            </button>
            <button class="icon-btn js-pin ${isSoleActive ? "is-pinned" : ""}" type="button" title="${isSoleActive ? "Permanent (only active animation in folder)" : "Set as permanent animation"}">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="${isSoleActive ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2">
                <path d="M12 17v5"/>
                <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>
              </svg>
            </button>
            <button class="icon-btn js-edit" type="button" title="Inspect & edit duration/levels">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="3"/>
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
              </svg>
            </button>
            <button class="icon-btn danger js-delete" type="button" title="Delete from SD">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="3 6 5 6 21 6"/>
                <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                <path d="M10 11v6M14 11v6"/>
                <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
              </svg>
            </button>
          </div>
        </div>
        <div class="weight-row">
          <span>Weight</span>
          <input type="range" min="0" max="${MAX_ANIMATION_WEIGHT}" value="${Math.min(MAX_ANIMATION_WEIGHT, anim.weight)}" class="js-weight" />
          <span class="tag js-weight-val" style="min-width:32px;text-align:center;">${anim.weight}</span>
        </div>
      </div>
    `;

    cardElements.set(anim.id, card);

    const canvas = card.querySelector("canvas");
    if (cached) {
      const firstIdx = cached.framesOrder[0] ?? 0;
      drawBitmapToCanvas(canvas, cached.bitmaps.get(firstIdx), cached.width, cached.height);
    }
    canvas._animRef = anim;
    cardObserver.observe(canvas);

    // Selection checkbox (supports Shift+Click range!)
    const selWrap = card.querySelector(".card-select-wrap");
    const selCb = card.querySelector(".js-select");
    selWrap.addEventListener("click", (e) => {
      e.stopPropagation();
      if (e.target !== selCb) {
        e.preventDefault();
        handleCardSelect(anim.id, { shiftKey: e.shiftKey, toggle: true });
      }
    });
    selCb.addEventListener("click", (e) => {
      e.stopPropagation();
      handleCardSelect(anim.id, { shiftKey: e.shiftKey, toggle: true });
    });

    card.addEventListener("click", (e) => {
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        if (e.target.closest("input, button, label.switch")) return;
        e.preventDefault();
        handleCardSelect(anim.id, { shiftKey: e.shiftKey, toggle: true });
      }
    });

    card.querySelector(".oled-frame").addEventListener("click", (e) => {
      if (e.target.closest(".card-select-wrap")) return;
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        e.preventDefault();
        handleCardSelect(anim.id, { shiftKey: e.shiftKey, toggle: true });
        return;
      }
      openDetailModal(anim.id);
    });

    card.querySelector(".js-set-now").addEventListener("click", () => setAnimationImmediately(anim.id));
    card.querySelector(".js-pin").addEventListener("click", () => pinAsPermanent(anim.id));
    card.querySelector(".js-edit").addEventListener("click", () => openDetailModal(anim.id));
    card.querySelector(".js-delete").addEventListener("click", () => openDeleteModal([anim.id]));

    const toggle = card.querySelector(".js-toggle");
    toggle.addEventListener("change", () => {
      anim.active = toggle.checked;
      card.classList.toggle("is-active", anim.active);
      card.classList.toggle("is-inactive", !anim.active);
      card.querySelector(".js-lvl-tag")?.classList.toggle("tag-active", anim.active);
      updateCounters();
      updateInfoBanner();
      updateSaveState();
    });

    const weightSlider = card.querySelector(".js-weight");
    const weightVal = card.querySelector(".js-weight-val");
    let weightTimer = 0;
    weightSlider.addEventListener("input", () => {
      anim.weight = Number(weightSlider.value);
      weightVal.textContent = String(anim.weight);
      clearTimeout(weightTimer);
      weightTimer = setTimeout(() => {
        updateSaveState();
        updateInfoBanner();
      }, 80);
    });
    weightSlider.addEventListener("change", () => {
      clearTimeout(weightTimer);
      updateSaveState();
      updateInfoBanner();
    });

    if (anim.bmIssue) {
      updateCardMetaInPlace(anim);
    }

    frag.appendChild(card);
  }

  ui.animGrid.appendChild(frag);
  updateSelectionUI();
}

// .bm Health Repair & Save, Bulk Delete & Reboot
async function repairAnimation(anim, triggerBtn = null) {
  if (!rpc.isConnected || !anim) return 0;
  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.textContent = "Repairing...";
  }
  try {
    const dir = `${anim.root}/${anim.name}`;
    const metaBytes = await rpc.readFile(`${dir}/meta.txt`, { priority: 0, timeoutMs: 8000 });
    const meta = parseMetaTxt(bytesToString(metaBytes));
    const entries = await rpc.listDir(dir);
    const bmNames = entries
      .filter((e) => e.type === "FILE" && /^frame_\d+\.bm$/i.test(e.name))
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    let repairedFrames = 0;
    const bitmaps = new Map();
    for (const fname of bmNames) {
      const raw = await rpc.readFile(`${dir}/${fname}`, { priority: 0, timeoutMs: 10000 });
      const { bytes, repaired } = sanitizeBmForFlipper(raw, meta.width, meta.height);
      if (repaired) {
        await rpc.writeFile(`${dir}/${fname}`, bytes);
        repairedFrames++;
      }
      const m = fname.match(/^frame_(\d+)\.bm$/i);
      if (m) bitmaps.set(Number(m[1]), decodeBm(bytes, meta.width, meta.height));
    }

    anim.bmIssue = null;
    anim.width = meta.width;
    anim.height = meta.height;
    anim.frameRate = meta.frameRate;
    anim.framesOrder = meta.framesOrder;
    anim.duration = meta.duration;
    anim.frameCount = new Set(meta.framesOrder).size;

    await frameCache.set(cacheKey(anim.root, anim.name), {
      width: meta.width,
      height: meta.height,
      frameRate: meta.frameRate,
      framesOrder: meta.framesOrder,
      duration: meta.duration,
      bmIssue: null,
      bitmaps,
      complete: true,
    });

    if (repairedFrames > 0) {
      store.needsReboot = true;
      updateRebootState();
      toast.show(`Repaired ${repairedFrames} frame(s) in "${anim.name}". Reboot Flipper to apply.`, "success", 5000);
    } else {
      toast.show(`"${anim.name}" frames verified OK.`, "info");
    }

    updateCardMetaInPlace(anim);
    updateInfoBanner();
    return repairedFrames;
  } catch (err) {
    toast.show(`Repair failed for ${anim.name}: ${err.message}`, "error", 5000);
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.textContent = "Repair";
    }
    return 0;
  }
}

async function repairAllBrokenAnimations(triggerBtn = null) {
  const broken = store.animations.filter((a) => a.bmIssue);
  if (broken.length === 0 || !rpc.isConnected) return;
  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.textContent = "Repairing...";
  }
  let totalFrames = 0;
  for (const anim of broken) {
    totalFrames += await repairAnimation(anim);
  }
  if (totalFrames > 0) {
    toast.show(`Repaired ${totalFrames} frame(s) across ${broken.length} animation(s). Reboot to apply.`, "success", 5000);
  }
  updateInfoBanner();
}

async function writeRootManifest(root, list) {
  const hasActive = list.some((a) => a.active);
  if (!hasActive && root !== "/ext/dolphin") {
    await rpc.deletePath(`${root}/manifest.txt`, false);
    return;
  }
  await rpc.writeFile(`${root}/manifest.txt`, stringToBytes(buildManifestTxt(list)));
}

async function saveManifest() {
  if (!rpc.isConnected) return false;
  const activeAnims = store.animations.filter((a) => a.active);
  if (activeAnims.length > 0 && activeAnims.every((a) => Number(a.weight) <= 0)) {
    toast.show("At least one active animation must have Weight > 0 (otherwise Flipper will crash).", "error", 5000);
    return false;
  }
  const activeCrashRisk = activeAnims.filter((a) => a.bmIssue?.severity === "crash");
  if (activeCrashRisk.length > 0) {
    const names = activeCrashRisk.map((a) => a.name).join(", ");
    if (confirm(`"${names}" contains oversized .bm frames (>1028 B) that will crash Flipper Zero (furi_check failed). Auto-repair before saving?`)) {
      for (const anim of activeCrashRisk) {
        await repairAnimation(anim);
      }
    }
  }
  ui.btnSave.disabled = true;
  ui.btnSaveBar.disabled = true;
  try {
    const byRoot = new Map();
    if (store.currentRoot !== ALL_ROOTS) {
      byRoot.set(store.currentRoot, store.animations);
    } else {
      for (const a of store.animations) {
        if (!byRoot.has(a.root)) byRoot.set(a.root, []);
        byRoot.get(a.root).push(a);
      }
    }

    let writtenRoots = 0;
    for (const [r, list] of byRoot.entries()) {
      const snap = snapshotAnimations(list);
      if (store.currentRoot === ALL_ROOTS && store.savedRootSnapshots.get(r) === snap) {
        continue;
      }
      await writeRootManifest(r, list);
      writtenRoots++;
    }

    store.savedSnapshot = snapshotAnimations(store.animations);
    store.savedRootSnapshots = captureRootSnapshots(store.animations);
    writePendingManifestRestore(null);
    if (writtenRoots > 0) {
      store.needsReboot = true;
    }
    updateSaveState();
    const activeCount = store.animations.filter((a) => a.active).length;
    toast.show(
      writtenRoots > 1
        ? `Saved ${writtenRoots} manifest files (${activeCount} active).`
        : `Saved manifest.txt (${activeCount} active).`,
      "success",
      4000
    );
    return true;
  } catch (err) {
    toast.show(`Save failed: ${err.message}`, "error", 5000);
    return false;
  } finally {
    ui.btnSave.disabled = false;
    ui.btnSaveBar.disabled = false;
  }
}

function openDeleteModal(ids) {
  const unique = [...new Set(ids)].filter(Boolean);
  if (unique.length === 0) return;
  store.deleteTargets = unique;
  ui.deleteProgressWrap.hidden = true;
  ui.btnConfirmDelete.disabled = false;
  ui.btnCancelDelete.disabled = false;

  if (unique.length === 1) {
    ui.deleteSummary.innerHTML = `Permanently delete <code>${escapeHtml(unique[0])}</code> from the SD card and update <code>manifest.txt</code>?`;
    ui.deleteList.hidden = true;
  } else {
    ui.deleteSummary.innerHTML = `Permanently delete <strong>${unique.length} animations</strong> from the SD card and update <code>manifest.txt</code>?`;
    ui.deleteList.hidden = false;
    ui.deleteList.innerHTML = unique.map((id) => `<li>${escapeHtml(id)}</li>`).join("");
  }

  ui.deleteModal.hidden = false;
}

async function confirmDelete() {
  const targetIds = [...store.deleteTargets];
  if (targetIds.length === 0 || !rpc.isConnected || store.deleting) return;

  store.deleting = true;
  ui.btnConfirmDelete.disabled = true;
  ui.btnCancelDelete.disabled = true;
  ui.deleteProgressWrap.hidden = false;

  const deletedIds = new Set();
  const touchedActiveRoots = new Set();
  let failed = 0;

  try {
    for (let i = 0; i < targetIds.length; i++) {
      const id = targetIds[i];
      const anim = store.animations.find((a) => a.id === id);
      if (!anim) continue;

      const pct = Math.round((i / targetIds.length) * 100);
      ui.deleteProgressText.textContent = `Deleting ${i + 1}/${targetIds.length}: ${anim.name}`;
      ui.deleteProgressPct.textContent = `${pct}%`;
      ui.deleteProgressFill.style.width = `${pct}%`;

      try {
        await rpc.deletePath(`${anim.root}/${anim.name}`, true);
        await frameCache.delete(cacheKey(anim.root, anim.name));
        deletedIds.add(id);
        if (anim.active) touchedActiveRoots.add(anim.root);
        store.selectedIds.delete(id);
      } catch (err) {
        failed++;
        toast.show(`Failed to delete ${anim.name}: ${err.message}`, "error", 4000);
      }
    }

    if (deletedIds.size > 0) {
      ui.deleteProgressText.textContent = "Updating manifest.txt...";
      ui.deleteProgressPct.textContent = "100%";
      ui.deleteProgressFill.style.width = "100%";

      store.animations = store.animations.filter((a) => !deletedIds.has(a.id));
      for (const r of touchedActiveRoots) {
        const listForRoot = store.animations.filter((a) => a.root === r);
        await writeRootManifest(r, listForRoot);
      }
      store.savedSnapshot = snapshotAnimations(store.animations);
      store.savedRootSnapshots = captureRootSnapshots(store.animations);
    }

    ui.deleteModal.hidden = true;
    closeDetailModal();
    updateInfoBanner();
    renderGrid();

    if (failed === 0) {
      toast.show(
        deletedIds.size === 1
          ? `Deleted "${targetIds[0].split("/").pop()}"`
          : `Deleted ${deletedIds.size} animations from Flipper`,
        "success"
      );
    } else {
      toast.show(`Deleted ${deletedIds.size} animations (${failed} failed)`, "warn", 4500);
    }
  } finally {
    store.deleting = false;
    ui.btnConfirmDelete.disabled = false;
    ui.btnCancelDelete.disabled = false;
  }
}

async function rebootFlipper() {
  if (!rpc.isConnected) return;
  if (isDirty()) {
    if (confirm("You have unsaved manifest changes. Save before rebooting?")) {
      await saveManifest();
    }
  }
  const pending = readPendingManifestRestore();
  if (pending) {
    writePendingManifestRestore({ ...pending, rebootedAt: Date.now() });
  }
  try {
    store.needsReboot = false;
    updateRebootState();
    await rpc.reboot(0);
    toast.show(
      pending
        ? `Rebooting to show "${pending.targetName}"... Keep USB connected a few seconds to restore your active animations.`
        : "Rebooting Flipper Zero... will auto-reconnect once ready.",
      "info",
      5500
    );
  } catch (err) {
    store.needsReboot = true;
    updateRebootState();
    toast.show(`Reboot failed: ${err.message}`, "error");
  }
}

// Detail Inspector Modal
function applySoleAnimation(id) {
  const target = store.animations.find((a) => a.id === id);
  if (!target || !target.hasMeta) return null;

  for (const a of store.animations) {
    if (a.root === target.root) {
      a.active = a.id === target.id;
    }
  }
  target.active = true;
  target.minLevel = 0;
  target.maxLevel = 30;
  target.minButthurt = 0;
  target.maxButthurt = 14;
  target.weight = MAX_ANIMATION_WEIGHT;
  return target;
}

async function pinAsPermanent(id) {
  const target = applySoleAnimation(id);
  if (!target) return;

  updateInfoBanner();
  renderGrid();

  let durUpdated = false;
  if (rpc.isConnected && target.hasMeta && target.duration !== MAX_ANIMATION_DURATION) {
    try {
      await writeAnimDuration(target, MAX_ANIMATION_DURATION);
      durUpdated = true;
      store.needsReboot = true;
    } catch (err) {
      console.warn("Could not maximize duration for permanent animation:", err);
    }
  }

  updateSaveState();
  toast.show(
    durUpdated
      ? `"${target.name}" set as permanent (weight 255, duration ~18h). Click Save & Reboot to apply.`
      : `"${target.name}" set as permanent in ${target.rootLabel} (weight 255). Click Save & Reboot to apply.`,
    "success",
    5000
  );
}

function readPendingManifestRestore() {
  try {
    const raw = localStorage.getItem(PENDING_RESTORE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.root || typeof parsed.manifestText !== "string") {
      localStorage.removeItem(PENDING_RESTORE_KEY);
      return null;
    }
    if (Date.now() - (parsed.createdAt || 0) > PENDING_RESTORE_MAX_AGE_MS) {
      localStorage.removeItem(PENDING_RESTORE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writePendingManifestRestore(data) {
  try {
    if (!data) localStorage.removeItem(PENDING_RESTORE_KEY);
    else localStorage.setItem(PENDING_RESTORE_KEY, JSON.stringify(data));
  } catch {}
}

async function restorePendingManifestIfNeeded(deviceName, roots) {
  const pending = readPendingManifestRestore();
  if (!pending) return null;
  if (pending.deviceName && deviceName && pending.deviceName !== deviceName) {
    return null;
  }
  if (!roots.some((r) => r.path === pending.root)) {
    writePendingManifestRestore(null);
    return null;
  }

  // Ensure Flipper Desktop has finished loading the boot-pinned animation before restoring manifest.txt
  const refTime = pending.rebootedAt || pending.createdAt || 0;
  const elapsed = Date.now() - refTime;
  if (elapsed < 4000) {
    await new Promise((r) => setTimeout(r, Math.min(600, 4000 - elapsed)));
  }

  try {
    await rpc.writeFile(`${pending.root}/manifest.txt`, stringToBytes(pending.manifestText));
    writePendingManifestRestore(null);
    return pending.targetName || "Animation";
  } catch (err) {
    console.warn("Failed to restore full manifest after Set now:", err);
    toast.show(`Could not restore active animations list: ${err.message}`, "warn", 5000);
    return null;
  }
}

async function setAnimationImmediately(id) {
  if (settingNow) return;
  if (!rpc.isConnected) {
    toast.show("Connect your Flipper Zero first.", "warn");
    return;
  }
  const target = store.animations.find((a) => a.id === id);
  if (!target || !target.hasMeta) return;

  settingNow = true;
  try {
    if (target.bmIssue?.severity === "crash") {
      if (confirm(`"${target.name}" contains oversized .bm frames (>1028 B) that will crash Flipper Zero (furi_check failed). Auto-repair before launching?`)) {
        await repairAnimation(target);
      }
    }

    // Keep all other active animations untouched; only ensure the chosen animation is enabled
    target.active = true;
    if (Number(target.weight) <= 0) target.weight = getDefaultWeightForRoot(target.root);

    const rootAnims = store.animations.filter((a) => a.root === target.root);
    const fullManifestText = buildManifestTxt(rootAnims);
    const bootOnlyManifestText = buildManifestTxt([
      {
        ...target,
        active: true,
        minLevel: 0,
        maxLevel: 30,
        minButthurt: 0,
        maxButthurt: 14,
        weight: MAX_ANIMATION_WEIGHT,
      },
    ]);
    const needsRestore = fullManifestText !== bootOnlyManifestText;

    // Persist any unsaved changes in other folders first so nothing is lost on reboot
    if (store.currentRoot === ALL_ROOTS) {
      const otherRoots = new Map();
      for (const a of store.animations) {
        if (a.root === target.root) continue;
        if (!otherRoots.has(a.root)) otherRoots.set(a.root, []);
        otherRoots.get(a.root).push(a);
      }
      for (const [r, list] of otherRoots.entries()) {
        const snap = snapshotAnimations(list);
        if (store.savedRootSnapshots.get(r) !== snap) {
          await writeRootManifest(r, list);
        }
      }
    }

    // Stage restore of the full active manifest BEFORE temporarily pinning for boot
    if (needsRestore) {
      writePendingManifestRestore({
        deviceName: store.device?.name || "",
        root: target.root,
        targetName: target.name,
        manifestText: fullManifestText,
        createdAt: Date.now(),
      });
    } else {
      writePendingManifestRestore(null);
    }

    try {
      await rpc.writeFile(`${target.root}/manifest.txt`, stringToBytes(bootOnlyManifestText));
    } catch (err) {
      writePendingManifestRestore(null);
      toast.show(`Failed to launch "${target.name}": ${err.message}`, "error", 5000);
      return;
    }

    store.savedSnapshot = snapshotAnimations(store.animations);
    store.savedRootSnapshots = captureRootSnapshots(store.animations);
    store.needsReboot = true;
    updateSaveState();
    updateRebootState();
    renderGrid();

    toast.show(
      needsRestore
        ? `"${target.name}" staged to play now (other animations stay active). Click "Reboot to apply changes".`
        : `"${target.name}" ready! Click "Reboot to apply changes".`,
      "success",
      5500
    );
  } finally {
    settingNow = false;
  }
}

async function writeAnimDuration(anim, seconds) {
  const path = `${anim.root}/${anim.name}/meta.txt`;
  const rawBytes = await rpc.readFile(path, { priority: 0, timeoutMs: 8000 });
  const rawText = bytesToString(rawBytes);
  if (!rawText.includes("Filetype: Flipper Animation")) {
    throw new Error(`Invalid meta.txt in ${anim.name}`);
  }
  const currentMeta = parseMetaTxt(rawText);
  if (currentMeta.duration === seconds) {
    anim.duration = seconds;
    return;
  }
  const updated = updateMetaDuration(rawText, seconds);
  await rpc.writeFile(path, stringToBytes(updated));
  anim.duration = seconds;
  const key = cacheKey(anim.root, anim.name);
  const cached = frameCache.getMemory(key);
  if (cached) {
    cached.duration = seconds;
    await frameCache.set(key, cached);
  }
}

async function applyCycleDurationToActive(seconds) {
  if (!rpc.isConnected) return;
  const sec = Math.max(1, Math.min(MAX_ANIMATION_DURATION, Math.round(Number(seconds) || 0)));
  if (!Number.isFinite(sec) || sec <= 0) return;

  const hasSelection = store.selectedIds.size > 0;
  const targets = hasSelection
    ? store.animations.filter((a) => store.selectedIds.has(a.id) && a.hasMeta)
    : store.animations.filter((a) => a.active && a.hasMeta);

  if (targets.length === 0) {
    toast.show(
      hasSelection
        ? "Selected animations have no meta.txt to update."
        : "No active animations to update cycle interval.",
      "warn"
    );
    return;
  }

  ui.cycleSelect.disabled = true;
  if (ui.cycleCustomInput) ui.cycleCustomInput.disabled = true;
  if (ui.btnCycleApply) ui.btnCycleApply.disabled = true;
  let updated = 0;
  let failed = 0;

  try {
    const scopeLabel = hasSelection ? "selected" : "active";
    toast.show(`Updating cycle interval (${sec}s) for ${targets.length} ${scopeLabel} animation(s)...`, "info", 3000);
    for (const anim of targets) {
      try {
        await writeAnimDuration(anim, sec);
        updated++;
      } catch {
        failed++;
      }
    }
    if (updated > 0) {
      store.needsReboot = true;
      updateRebootState();
      const label = sec >= 3600 ? `${(sec / 3600).toFixed(sec % 3600 ? 1 : 0)}h` : sec >= 60 && sec % 60 === 0 ? `${sec / 60}m` : `${sec}s`;
      toast.show(
        `Set cycle interval to ${label} for ${updated} ${scopeLabel} animation(s). Reboot to apply.`,
        failed ? "warn" : "success",
        5000
      );
    }
  } finally {
    ui.cycleSelect.disabled = false;
    if (ui.cycleCustomInput) ui.cycleCustomInput.disabled = false;
    if (ui.btnCycleApply) ui.btnCycleApply.disabled = false;
  }
}

function openDetailModal(id) {
  const anim = store.animations.find((a) => a.id === id);
  if (!anim) return;

  store.detailAnimId = id;
  store.detailPaused = false;
  ui.detailTitle.textContent = anim.name;
  ui.detailSubtitle.textContent = `${anim.root} • ${anim.width}×${anim.height} • ${anim.frameRate} FPS • ${anim.frameCount || "?"} frames`;
  ui.detailActive.checked = anim.active;
  ui.detailActive.disabled = !anim.hasMeta;
  ui.detailWeight.value = String(anim.weight);
  ui.detailWeightVal.textContent = String(anim.weight);
  ui.detailDuration.value = String(anim.duration || 3600);
  ui.detailMinLevel.value = String(anim.minLevel);
  ui.detailMaxLevel.value = String(anim.maxLevel);
  ui.detailMinButthurt.value = String(anim.minButthurt);
  ui.detailMaxButthurt.value = String(anim.maxButthurt);
  ui.btnDetailPlayPause.textContent = "Pause";

  // Refresh exact Duration from Flipper meta.txt in background
  if (anim.hasMeta && rpc.isConnected) {
    rpc
      .readFile(`${anim.root}/${anim.name}/meta.txt`, { priority: 0, timeoutMs: 6000 })
      .then((raw) => {
        const meta = parseMetaTxt(bytesToString(raw));
        anim.duration = meta.duration;
        if (store.detailAnimId === id) {
          ui.detailDuration.value = String(meta.duration);
        }
      })
      .catch(() => { });
  }

  const key = cacheKey(anim.root, anim.name);
  const cached = frameCache.getMemory(key);
  if (cached) {
    const firstIdx = cached.framesOrder[0] ?? 0;
    drawBitmapToCanvas(ui.detailCanvas, cached.bitmaps.get(firstIdx), cached.width, cached.height);
    ui.detailFrameInfo.textContent = `Frame 1/${cached.framesOrder.length}`;
  } else {
    drawBitmapToCanvas(ui.detailCanvas, null, 128, 64);
    ui.detailFrameInfo.textContent = "Loading...";
  }

  animator.register(ui.detailCanvas, () => frameCache.getMemory(key), {
    onFrame: (pos, total) => {
      ui.detailFrameInfo.textContent = `Frame ${pos + 1}/${total}`;
    },
  });

  if (anim.hasMeta) {
    loadCardFullFrames(anim, cached, loadGeneration, 0)
      .then(() => {
        if (store.detailAnimId === id) {
          ui.detailSubtitle.textContent = `${anim.root} • ${anim.width}×${anim.height} • ${anim.frameRate} FPS • ${anim.frameCount} frames`;
        }
      })
      .catch(() => { });
  }

  ui.detailModal.hidden = false;
}

function closeDetailModal() {
  animator.unregister(ui.detailCanvas);
  store.detailAnimId = null;
  ui.detailModal.hidden = true;
}

// Add Animations (From Folder / Pack)

function handleScannedPackages(packages) {
  if (!packages.length) {
    toast.show("No valid animations found (requires meta.txt + frame_*.bm or frame_*.png)", "warn", 4500);
    return;
  }

  const byId = new Map(store.importPackages.map((p) => [p.id, p]));
  for (const pkg of packages) byId.set(pkg.id, pkg);
  store.importPackages = [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));

  if (packages.length <= 5) {
    for (const pkg of packages) store.importSelected.add(pkg.id);
  }

  toast.show(`Found ${packages.length} local animations`, "success");
  populateImportGroups();
  renderImportBrowser();
}

function populateImportGroups() {
  const groups = [...new Set(store.importPackages.map((p) => p.group))].sort();
  ui.importGroupSelect.innerHTML = `<option value="all">All groups (${store.importPackages.length})</option>`;
  for (const g of groups) {
    const cnt = store.importPackages.filter((p) => p.group === g).length;
    const opt = document.createElement("option");
    opt.value = g;
    opt.textContent = `${g} (${cnt})`;
    ui.importGroupSelect.appendChild(opt);
  }
}

function renderImportBrowser() {
  updateImportButton();
  if (store.importPackages.length === 0) {
    ui.importBrowser.hidden = true;
    return;
  }

  ui.importBrowser.hidden = false;
  const q = ui.importSearch.value.trim().toLowerCase();
  const grp = ui.importGroupSelect.value || "all";
  const onFlipper = new Set(store.animations.map((a) => a.name));

  const filtered = store.importPackages.filter((pkg) => {
    if (grp !== "all" && pkg.group !== grp) return false;
    if (q && !pkg.name.toLowerCase().includes(q) && !pkg.group.toLowerCase().includes(q)) return false;
    return true;
  });

  ui.importGrid.innerHTML = "";
  const frag = document.createDocumentFragment();
  for (const pkg of filtered) {
    const selected = store.importSelected.has(pkg.id);
    const exists = onFlipper.has(pkg.name);
    const card = document.createElement("div");
    card.className = `local-card ${selected ? "selected" : ""}`;
    card.innerHTML = `
      <canvas width="128" height="64"></canvas>
      <div class="local-card-head">
        <span class="local-card-name" title="${escapeHtml(pkg.name)}">${escapeHtml(pkg.name)}</span>
        <input type="checkbox" ${selected ? "checked" : ""} />
      </div>
      <div class="local-card-sub">
        <span>${escapeHtml(pkg.group)} · ${pkg.format.toUpperCase()}</span>
        <span>${exists ? "On Flipper" : formatBytes(pkg.totalBytes)}</span>
      </div>
    `;

    const canvas = card.querySelector("canvas");
    drawBitmapToCanvas(canvas, null, 128, 64);
    canvas._localPkg = pkg;
    importObserver.observe(canvas);

    const cb = card.querySelector("input[type='checkbox']");
    const toggle = () => {
      if (store.importSelected.has(pkg.id)) store.importSelected.delete(pkg.id);
      else store.importSelected.add(pkg.id);
      const isNow = store.importSelected.has(pkg.id);
      card.classList.toggle("selected", isNow);
      cb.checked = isNow;
      updateImportButton();
    };
    card.addEventListener("click", (e) => {
      if (e.target !== cb) toggle();
    });
    cb.addEventListener("change", toggle);
    frag.appendChild(card);
  }
  ui.importGrid.appendChild(frag);
}

function updateImportButton() {
  const count = store.importSelected.size;
  if (ui.btnDownloadAddPackZip) {
    ui.btnDownloadAddPackZip.disabled = store.importing || count === 0;
  }
  if (!store.connected) {
    ui.btnConfirmImport.disabled = store.importing || count === 0;
    ui.btnConfirmImport.textContent = count > 0 ? `Connect USB to upload (${count})` : "Upload selected (0)";
    return;
  }
  ui.btnConfirmImport.disabled = store.importing || count === 0;
  ui.btnConfirmImport.textContent = store.importing ? "Uploading..." : `Upload selected (${count})`;
}

async function downloadAddAnimsPackZip() {
  const selectedPkgs = store.importPackages.filter((p) => store.importSelected.has(p.id));
  if (selectedPkgs.length === 0) return;

  store.importing = true;
  updateImportButton();
  try {
    const prepared = [];
    for (const pkg of selectedPkgs) {
      const files = await preparePackageForFlipper(pkg);
      prepared.push({ name: pkg.name, files });
    }
    const packName = sanitizePackName(ui.addPackNameInput?.value, "Custom_Anims");
    const result = buildAnimsAssetPackZip(packName, prepared);
    triggerDownload(result.zipBytes, result.filename, "application/zip");
    toast.show(
      `Downloaded ${result.filename} (${prepared.length} animation${prepared.length === 1 ? "" : "s"}, ${formatBytes(result.totalBytes)})`,
      "success",
      4500
    );
  } catch (err) {
    toast.show(`Pack ZIP failed: ${err.message || err}`, "error", 5000);
  } finally {
    store.importing = false;
    updateImportButton();
  }
}

async function uploadSelectedPackages() {
  if (!rpc.isConnected) {
    await connectFlipper(null, false);
    return;
  }
  const selectedPkgs = store.importPackages.filter((p) => store.importSelected.has(p.id));
  if (selectedPkgs.length === 0) return;

  store.importing = true;
  updateImportButton();
  ui.uploadProgressWrap.hidden = false;

  const activate = ui.addActivateNow.checked;
  const targetRoot = getUploadTargetRoot();
  const targetLabel = shortRootLabel(targetRoot);
  let uploadedCount = 0;
  let failedCount = 0;
  let repairedFramesTotal = 0;

  try {
    await rpc.mkdir(targetRoot);

    for (let i = 0; i < selectedPkgs.length; i++) {
      const pkg = selectedPkgs[i];
      const pct = Math.round((i / selectedPkgs.length) * 100);
      ui.uploadProgressText.textContent = `Uploading ${i + 1}/${selectedPkgs.length}: ${pkg.name}`;
      ui.uploadProgressPct.textContent = `${pct}%`;
      ui.uploadProgressFill.style.width = `${pct}%`;

      try {
        const files = await preparePackageForFlipper(pkg);
        repairedFramesTotal += files.repairedCount || 0;
        const dirPath = `${targetRoot}/${pkg.name}`;
        await rpc.mkdir(dirPath);

        for (const f of files) {
          await rpc.writeFile(`${dirPath}/${f.filename}`, f.bytes);
        }

        if (pkg.previewBundle) {
          await frameCache.set(cacheKey(targetRoot, pkg.name), {
            ...pkg.previewBundle,
            bmIssue: null,
            complete: true,
          });
        } else {
          await frameCache.delete(cacheKey(targetRoot, pkg.name));
        }

        const animId = `${targetRoot}/${pkg.name}`;
        const existing = store.animations.find((a) => a.id === animId);
        if (existing) {
          if (activate) existing.active = true;
          existing.bmIssue = null;
        } else {
          store.animations.push({
            id: animId,
            root: targetRoot,
            rootLabel: targetLabel,
            name: pkg.name,
            active: activate,
            minButthurt: 0,
            maxButthurt: 14,
            minLevel: 0,
            maxLevel: 30,
            weight: getDefaultWeightForRoot(targetRoot),
            width: pkg.meta.width,
            height: pkg.meta.height,
            frameRate: pkg.meta.frameRate,
            framesOrder: pkg.meta.framesOrder,
            frameCount: new Set(pkg.meta.framesOrder).size,
            duration: pkg.meta.duration,
            bmIssue: null,
            hasMeta: true,
            metaLoaded: true,
          });
        }
        uploadedCount++;
      } catch (err) {
        failedCount++;
        toast.show(`Upload failed for ${pkg.name}: ${err.message}`, "error", 5000);
      }
    }

    if (activate && uploadedCount > 0) {
      ui.uploadProgressText.textContent = "Updating manifest.txt...";
      const listForRoot = store.animations.filter((a) => a.root === targetRoot);
      const manifestText = buildManifestTxt(listForRoot);
      await rpc.writeFile(`${targetRoot}/manifest.txt`, stringToBytes(manifestText));
      store.savedSnapshot = snapshotAnimations(store.animations);
      store.savedRootSnapshots = captureRootSnapshots(store.animations);
      store.needsReboot = true;
    }

    ui.uploadProgressPct.textContent = "100%";
    ui.uploadProgressFill.style.width = "100%";

    store.importSelected.clear();

    const repairNote = repairedFramesTotal > 0 ? ` (auto-repaired ${repairedFramesTotal} invalid .bm frame(s))` : "";
    const rebootNote = activate ? " Reboot Flipper to apply." : "";
    if (failedCount === 0) {
      toast.show(`Uploaded ${uploadedCount} animation(s)${repairNote}.${rebootNote}`, "success", 5000);
    } else {
      toast.show(`Uploaded ${uploadedCount} animation(s) (${failedCount} failed)${repairNote}.`, "warn", 5000);
    }

    updateInfoBanner();
    renderGrid();
  } finally {
    store.importing = false;
    updateImportButton();
  }
}

async function fetchAndPrepareStoreItem(item) {
  const downloaded = [];
  for (let j = 0; j < item.files.length; j += 6) {
    const batch = item.files.slice(j, j + 6);
    const results = await Promise.all(
      batch.map(async (fn) => {
        const bytes = await fetchStoreItemFile(item, fn);
        if (!bytes) throw new Error(`Failed to fetch ${fn}`);
        return { filename: fn, bytes };
      })
    );
    downloaded.push(...results);
  }

  const metaEntry = downloaded.find((f) => f.filename === "meta.txt");
  const meta = metaEntry
    ? parseMetaTxt(bytesToString(metaEntry.bytes))
    : { width: 128, height: 64, frameRate: 4, framesOrder: [0] };

  const files = [];
  const bitmaps = new Map();
  for (const f of downloaded) {
    let outName = f.filename;
    let bytesToWrite = f.bytes;
    if (f.filename.endsWith(".bm")) {
      const { bytes } = sanitizeBmForFlipper(f.bytes, meta.width, meta.height);
      bytesToWrite = bytes;
      const m = f.filename.match(/^frame_(\d+)\.bm$/);
      if (m) bitmaps.set(Number(m[1]), decodeBm(bytesToWrite, meta.width, meta.height));
    } else if (/^frame_(\d+)\.png$/i.test(f.filename)) {
      const conv = await imageBlobToBm(new Blob([f.bytes], { type: "image/png" }), meta.width, meta.height);
      bytesToWrite = conv.bm;
      outName = f.filename.replace(/\.png$/i, ".bm");
      const m = f.filename.match(/^frame_(\d+)\.png$/i);
      if (m) bitmaps.set(Number(m[1]), decodeBm(bytesToWrite, meta.width, meta.height));
    }
    files.push({ filename: outName, bytes: bytesToWrite });
  }

  return { files, meta, bitmaps };
}

async function downloadStoreItemsPack(items, onProgress) {
  const prepared = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    onProgress?.(i, items.length, item.title);
    const { files } = await fetchAndPrepareStoreItem(item);
    prepared.push({ name: item.name, files });
  }
  const result = buildAnimsAssetPackZip("Store_Anims", prepared);
  triggerDownload(result.zipBytes, result.filename, "application/zip");
  toast.show(
    `Downloaded ${result.filename} (${prepared.length} animation${prepared.length === 1 ? "" : "s"}, ${formatBytes(result.totalBytes)})`,
    "success",
    4500
  );
}

async function installStoreItems(items, onProgress) {
  if (!rpc.isConnected) return 0;
  const targetRoot = getUploadTargetRoot();
  const targetLabel = shortRootLabel(targetRoot);
  await rpc.mkdir(targetRoot);

  let installedCount = 0;
  let failedCount = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    onProgress?.(i, items.length, item.title);

    try {
      const { files, meta, bitmaps } = await fetchAndPrepareStoreItem(item);

      const dirPath = `${targetRoot}/${item.name}`;
      await rpc.mkdir(dirPath);
      for (const f of files) {
        await rpc.writeFile(`${dirPath}/${f.filename}`, f.bytes);
      }

      await frameCache.set(cacheKey(targetRoot, item.name), {
        width: meta.width,
        height: meta.height,
        frameRate: meta.frameRate,
        framesOrder: meta.framesOrder,
        duration: meta.duration,
        bmIssue: null,
        bitmaps,
        complete: true,
      });

      const animId = `${targetRoot}/${item.name}`;
      const existing = store.animations.find((a) => a.id === animId);
      if (existing) {
        existing.active = true;
        existing.bmIssue = null;
      } else {
        store.animations.push({
          id: animId,
          root: targetRoot,
          rootLabel: targetLabel,
          name: item.name,
          active: true,
          minButthurt: 0,
          maxButthurt: 14,
          minLevel: 0,
          maxLevel: 30,
          weight: getDefaultWeightForRoot(targetRoot),
          width: meta.width,
          height: meta.height,
          frameRate: meta.frameRate,
          framesOrder: meta.framesOrder,
          frameCount: new Set(meta.framesOrder).size,
          duration: meta.duration,
          bmIssue: null,
          hasMeta: true,
          metaLoaded: true,
        });
      }
      installedCount++;
    } catch (err) {
      failedCount++;
      toast.show(`Install failed for ${item.title}: ${err.message}`, "error", 5000);
    }
  }

  if (installedCount > 0) {
    const listForRoot = store.animations.filter((a) => a.root === targetRoot);
    await rpc.writeFile(`${targetRoot}/manifest.txt`, stringToBytes(buildManifestTxt(listForRoot)));
    store.savedSnapshot = snapshotAnimations(store.animations);
    store.savedRootSnapshots = captureRootSnapshots(store.animations);
    store.needsReboot = true;
    updateInfoBanner();
    renderGrid();
    updateSaveState();
    toast.show(
      installedCount === 1
        ? `Installed "${items[0].title}" to ${targetRoot}`
        : `Installed ${installedCount} animations to ${targetRoot}`,
      failedCount ? "warn" : "success",
      4500
    );
  }
  return installedCount;
}

const animationStore = new AnimationStoreController({
  elements: ui,
  frameCache,
  animator,
  toast,
  isConnected: () => store.connected,
  getInstalledNames: () => new Set(store.animations.map((a) => a.name)),
  onInstallItems: installStoreItems,
  onDownloadPack: downloadStoreItemsPack,
  onRequestConnect: () => connectFlipper(null, false),
});

async function installGifAssetPack(packName, packages) {
  if (!rpc.isConnected || packages.length === 0) return;
  const safePack = sanitizePackName(packName);
  const packRoot = `/ext/asset_packs/${safePack}`;
  const targetRoot = `${packRoot}/Anims`;
  const targetLabel = shortRootLabel(targetRoot);

  await rpc.mkdir("/ext/asset_packs");
  await rpc.mkdir(packRoot);
  await rpc.mkdir(targetRoot);

  for (const pkg of packages) {
    const dirPath = `${targetRoot}/${pkg.name}`;
    await rpc.mkdir(dirPath);
    for (const f of pkg.files) {
      await rpc.writeFile(`${dirPath}/${f.filename}`, f.bytes);
    }

    await frameCache.set(cacheKey(targetRoot, pkg.name), {
      ...pkg.previewBundle,
      duration: pkg.meta.duration,
      bmIssue: null,
      complete: true,
    });

    const animId = `${targetRoot}/${pkg.name}`;
    const existing = store.animations.find((a) => a.id === animId);
    if (existing) {
      existing.active = true;
      existing.width = pkg.meta.width;
      existing.height = pkg.meta.height;
      existing.frameRate = pkg.meta.frameRate;
      existing.framesOrder = pkg.meta.framesOrder;
      existing.frameCount = pkg.meta.framesOrder.length;
      existing.duration = pkg.meta.duration;
      existing.bmIssue = null;
    } else {
      store.animations.push({
        id: animId,
        root: targetRoot,
        rootLabel: targetLabel,
        name: pkg.name,
        active: true,
        minButthurt: 0,
        maxButthurt: 14,
        minLevel: 0,
        maxLevel: 30,
        weight: getDefaultWeightForRoot(targetRoot),
        width: pkg.meta.width,
        height: pkg.meta.height,
        frameRate: pkg.meta.frameRate,
        framesOrder: pkg.meta.framesOrder,
        frameCount: pkg.meta.framesOrder.length,
        duration: pkg.meta.duration,
        bmIssue: null,
        hasMeta: true,
        metaLoaded: true,
      });
    }
  }

  const listForRoot = store.animations.filter((a) => a.root === targetRoot);
  await rpc.writeFile(`${targetRoot}/manifest.txt`, stringToBytes(buildManifestTxt(listForRoot)));
  store.savedSnapshot = snapshotAnimations(store.animations);
  store.savedRootSnapshots = captureRootSnapshots(store.animations);
  store.needsReboot = true;

  if (!store.roots.some((r) => r.path === targetRoot)) {
    store.roots.push({ path: targetRoot, label: `Asset Pack: ${safePack}` });
    populateRootSelector();
  }

  const packs = new Set(store.assetPacks || []);
  packs.add(safePack);
  store.assetPacks = [...packs].sort((a, b) => a.localeCompare(b));
  passportStudio.refreshAssetPacks(store.assetPacks);
  gifStudio.refreshAssetPacks(store.assetPacks, safePack);

  updateRebootState();
  updateInfoBanner();
  renderGrid();
  updateSaveState();
  toast.show(
    `Installed ${packages.length} animation${packages.length === 1 ? "" : "s"} to ${targetRoot}. Reboot Flipper to apply.`,
    "success",
    5000
  );
}

async function installGifAnimation(pkg) {
  if (!rpc.isConnected) return;
  const targetRoot = getUploadTargetRoot();
  const targetLabel = shortRootLabel(targetRoot);
  await rpc.mkdir(targetRoot);

  const dirPath = `${targetRoot}/${pkg.name}`;
  await rpc.mkdir(dirPath);

  for (const f of pkg.files) {
    await rpc.writeFile(`${dirPath}/${f.filename}`, f.bytes);
  }

  await frameCache.set(cacheKey(targetRoot, pkg.name), {
    ...pkg.previewBundle,
    duration: pkg.meta.duration,
    bmIssue: null,
    complete: true,
  });

  const animId = `${targetRoot}/${pkg.name}`;
  const existing = store.animations.find((a) => a.id === animId);
  if (existing) {
    if (pkg.activate) existing.active = true;
    existing.width = pkg.meta.width;
    existing.height = pkg.meta.height;
    existing.frameRate = pkg.meta.frameRate;
    existing.framesOrder = pkg.meta.framesOrder;
    existing.frameCount = pkg.meta.framesOrder.length;
    existing.duration = pkg.meta.duration;
    existing.bmIssue = null;
  } else {
    store.animations.push({
      id: animId,
      root: targetRoot,
      rootLabel: targetLabel,
      name: pkg.name,
      active: pkg.activate,
      minButthurt: 0,
      maxButthurt: 14,
      minLevel: 0,
      maxLevel: 30,
      weight: getDefaultWeightForRoot(targetRoot),
      width: pkg.meta.width,
      height: pkg.meta.height,
      frameRate: pkg.meta.frameRate,
      framesOrder: pkg.meta.framesOrder,
      frameCount: pkg.meta.framesOrder.length,
      duration: pkg.meta.duration,
      bmIssue: null,
      hasMeta: true,
      metaLoaded: true,
    });
  }

  if (pkg.activate) {
    const listForRoot = store.animations.filter((a) => a.root === targetRoot);
    const manifestText = buildManifestTxt(listForRoot);
    await rpc.writeFile(`${targetRoot}/manifest.txt`, stringToBytes(manifestText));
    store.savedSnapshot = snapshotAnimations(store.animations);
    store.savedRootSnapshots = captureRootSnapshots(store.animations);
    store.needsReboot = true;
  }

  updateRebootState();
  updateInfoBanner();
  renderGrid();
  updateSaveState();
  toast.show(
    pkg.activate
      ? `Installed "${pkg.name}" to ${dirPath}. Reboot Flipper to apply.`
      : `Installed "${pkg.name}" to ${dirPath} (inactive).`,
    "success",
    5000
  );
}

async function installPassportFiles({ packName, files = [], removeFiles = [] }) {
  if (!rpc.isConnected) return;
  const fork = (store.device?.firmwareFork || "").trim().toLowerCase();
  const fwLow = `${fork} ${store.device?.firmwareVersion || ""}`.toLowerCase();
  const fwSupported =
    fork === "rm" ||
    fwLow.includes("momentum") ||
    fwLow.includes("mntm") ||
    fwLow.includes("xtreme") ||
    fwLow.includes("roguemaster") ||
    fwLow.includes("squach");
  if (!fwSupported) {
    const fwLabel = `${store.device?.firmwareFork || "Official"} ${store.device?.firmwareVersion || ""}`.trim();
    toast.show(
      `Blocked: ${fwLabel} does not support external .bmx Passport Asset Packs (requires Momentum, Xtreme, or RogueMaster).`,
      "error",
      6000
    );
    return;
  }
  const base = `/ext/asset_packs`;
  const packDir = `${base}/${packName}`;
  const iconsDir = `${packDir}/Icons`;
  const passportDir = `${iconsDir}/Passport`;

  if (files.length > 0) {
    await rpc.mkdir(base);
    await rpc.mkdir(packDir);
    await rpc.mkdir(iconsDir);
    await rpc.mkdir(passportDir);

    for (const f of files) {
      await rpc.writeFile(`${passportDir}/${f.filename}`, f.bytes);
    }
  }

  for (const filename of removeFiles) {
    await rpc.deletePath(`${passportDir}/${filename}`, false);
  }

  if (files.length > 0) {
    const packs = new Set(store.assetPacks || []);
    packs.add(packName);
    store.assetPacks = [...packs].sort((a, b) => a.localeCompare(b));
    passportStudio.refreshAssetPacks(store.assetPacks, packName);
    gifStudio.refreshAssetPacks(store.assetPacks);
  }

  store.needsReboot = true;
  updateRebootState();
  if (files.length > 0 && removeFiles.length > 0) {
    toast.show(
      `Installed ${files.length} and removed ${removeFiles.length} Passport .bmx file(s) in ${passportDir}. Select "${packName}" in Momentum → Interface → Graphics → Asset Pack & reboot.`,
      "success",
      6500
    );
  } else if (removeFiles.length > 0) {
    toast.show(
      `Removed ${removeFiles.length} cleared Passport .bmx file(s) from ${passportDir}. Reboot to apply.`,
      "success",
      6500
    );
  } else {
    toast.show(
      `Installed ${files.length} Passport .bmx file(s) to ${passportDir}. Select "${packName}" in Momentum → Interface → Graphics → Asset Pack & reboot.`,
      "success",
      6500
    );
  }
}

const FLIPPER_SAVED_PFPS_DIR = "/ext/apps_data/flipper_anims/passport_pfps";
const FLIPPER_SAVED_BGS_DIR = "/ext/apps_data/flipper_anims/passport_bgs";

function getCustomAssetDir(kind) {
  return kind === "bg" ? FLIPPER_SAVED_BGS_DIR : FLIPPER_SAVED_PFPS_DIR;
}

async function loadFlipperCustomAssets(kind) {
  if (!rpc.isConnected) return [];
  const dir = getCustomAssetDir(kind);
  let entries = [];
  try {
    entries = await rpc.listDir(dir);
  } catch {
    return [];
  }
  const items = [];
  for (const ent of entries) {
    if (!rpc.isConnected) throw new Error("Flipper disconnected");
    if (String(ent.type).toUpperCase() !== "FILE" || !ent.name.toLowerCase().endsWith(".bmx")) continue;
    try {
      const bytes = await rpc.readFile(`${dir}/${ent.name}`, { priority: 0, timeoutMs: 12000 });
      items.push({ filename: ent.name, bytes });
    } catch {
      // Skip unreadable file
    }
  }
  return items;
}

async function saveFlipperCustomAsset({ kind, filename, bytes }) {
  if (!rpc.isConnected) return;
  const dir = getCustomAssetDir(kind);
  await rpc.mkdir("/ext/apps_data");
  await rpc.mkdir("/ext/apps_data/flipper_anims");
  await rpc.mkdir(dir);
  await rpc.writeFile(`${dir}/${filename}`, bytes);
}

async function deleteFlipperCustomAsset({ kind, filename }) {
  if (!rpc.isConnected) return;
  await rpc.deletePath(`${getCustomAssetDir(kind)}/${filename}`, false);
}

async function loadPackPassport(packName) {
  const empty = { bg: null, happy: null, okay: null, bad: null };
  if (!rpc.isConnected || !packName) return empty;
  const dir = `/ext/asset_packs/${packName}/Icons/Passport`;
  let entries = [];
  try {
    entries = await rpc.listDir(dir);
  } catch {
    return empty;
  }
  const slotByFile = {
    "passport_128x64.bmx": "bg",
    "passport_happy_46x49.bmx": "happy",
    "passport_okay_46x49.bmx": "okay",
    "passport_bad_46x49.bmx": "bad",
  };
  const out = { ...empty };
  for (const ent of entries) {
    if (String(ent.type).toUpperCase() !== "FILE") continue;
    const slot = slotByFile[ent.name.toLowerCase()];
    if (!slot) continue;
    try {
      const bytes = await rpc.readFile(`${dir}/${ent.name}`, { priority: 0, timeoutMs: 12000 });
      out[slot] = { filename: ent.name, bytes };
    } catch {
      // Skip unreadable file
    }
  }
  return out;
}

const passportStudio = new PassportStudioController({
  elements: ui,
  toast,
  isConnected: () => store.connected,
  getDeviceName: () => store.device?.name || "Flipper",
  getFirmwareInfo: () => ({ fork: store.device?.firmwareFork || "", version: store.device?.firmwareVersion || "" }),
  getAssetPacks: () => store.assetPacks || [],
  onInstallPassport: installPassportFiles,
  onLoadCustomAssets: loadFlipperCustomAssets,
  onSaveCustomAsset: saveFlipperCustomAsset,
  onDeleteCustomAsset: deleteFlipperCustomAsset,
  onLoadPackPassport: loadPackPassport,
  onRequestConnect: () => connectFlipper(null, false),
});
passportStudio.refreshAssetPacks([]);

const gifStudio = new GifStudioController({
  elements: {
    dropZone: ui.gifDropZone,
    btnBrowse: ui.btnGifBrowse,
    fileInput: ui.gifFileInput,
    workspace: ui.gifWorkspace,
    previewCanvas: ui.gifPreviewCanvas,
    btnPlayPause: ui.btnGifPlayPause,
    frameInfo: ui.gifFrameInfo,
    sourceMeta: ui.gifSourceMeta,
    activateNow: ui.gifActivateNow,
    btnInstall: ui.btnGifInstall,
    btnAddToPack: ui.btnGifAddToPack,
    btnDownloadZip: ui.btnGifDownloadZip,
    btnChangeFile: ui.btnGifChangeFile,
    btnReset: ui.btnGifReset,
    nameInput: ui.gifNameInput,
    resizeMode: ui.gifResizeMode,
    ditherSelect: ui.gifDitherSelect,
    fpsInput: ui.gifFpsInput,
    fpsVal: ui.gifFpsVal,
    durationInput: ui.gifDurationInput,
    contrastInput: ui.gifContrastInput,
    contrastVal: ui.gifContrastVal,
    brightnessInput: ui.gifBrightnessInput,
    brightnessVal: ui.gifBrightnessVal,
    sharpnessInput: ui.gifSharpnessInput,
    sharpnessVal: ui.gifSharpnessVal,
    invertInput: ui.gifInvertInput,
    packPanel: ui.gifPackPanel,
    packCount: ui.gifPackCount,
    btnPackClear: ui.btnGifPackClear,
    packSelect: ui.gifPackSelect,
    newPackWrap: ui.gifNewPackWrap,
    newPackInput: ui.gifNewPackInput,
    packList: ui.gifPackList,
    btnPackInstall: ui.btnGifPackInstall,
    btnPackDownload: ui.btnGifPackDownload,
  },
  animator,
  toast,
  isConnected: () => store.connected,
  onInstallAnimation: installGifAnimation,
  onInstallPack: installGifAssetPack,
  onRequestConnect: () => connectFlipper(null, false),
});
gifStudio.refreshAssetPacks([]);

const AI_PROMPT_CATEGORIES = [
  { id: "all", label: "All" },
  { id: "gif", label: "GIF & Animations" },
  { id: "pfp", label: "Profile Pictures (46×49)" },
  { id: "bg", label: "Passport Backgrounds (128×64)" },
  { id: "icons", label: "Icons & Sprites" },
];

const AI_PROMPTS = [
  {
    category: "gif",
    title: "Idle Mascot / Character Loop",
    size: "128×64",
    targetView: "gif",
    targetLabel: "Open GIF to Anim →",
    desc: "Seamless looping desktop idle animation with bold silhouettes for Flipper Zero.",
    prompt:
      "1-bit monochrome black and white pixel art animated GIF of [CHARACTER OR MASCOT DOING AN IDLE ACTION], crisp sharp pixels, no anti-aliasing, no gray tones, pure black (#000000) ink on pure white (#FFFFFF) background, centered subject, retro handheld LCD screen aesthetic, clean seamless loop, clear bold silhouettes suited for a 128x64 display",
  },
  {
    category: "gif",
    title: "Cyberpunk / Hacker Terminal Loop",
    size: "128×64",
    targetView: "gif",
    targetLabel: "Open GIF to Anim →",
    desc: "Animated HUD, radar sweep, glitching skull, or retro terminal screen for idle desktop.",
    prompt:
      "1-bit monochrome pixel art animated GIF of [CYBERPUNK HUD / RADAR SWEEP / GLITCHING SKULL / TERMINAL], pure black (#000000) and pure white (#FFFFFF) only, no gradients, no anti-aliasing, sharp 1px lines and crisp dithering, 2:1 widescreen composition for a 128x64 retro LCD screen, seamless 16-frame loop",
  },
  {
    category: "gif",
    title: "Retro Pixel Pet / Creature",
    size: "128×64",
    targetView: "gif",
    targetLabel: "Open GIF to Anim →",
    desc: "Tamagotchi-style sleeping, blinking, or walking companion animation.",
    prompt:
      "1-bit black and white tamagotchi pixel art animated GIF of [CUTE CREATURE OR DOLPHIN SLEEPING / BLINKING / WALKING], chunky readable pixels, pure #000000 on solid #FFFFFF background, no shading gradients, charming retro virtual pet style, 2:1 aspect ratio, seamless loop for 128x64 screen",
  },
  {
    category: "gif",
    title: "3D Wireframe / Sci-Fi Loader",
    size: "128×64",
    targetView: "gif",
    targetLabel: "Open GIF to Anim →",
    desc: "Spinning wireframe cube, planet, DNA helix, or audio waveform.",
    prompt:
      "1-bit monochrome black and white pixel art animated GIF of [SPINNING WIREFRAME CUBE / SATURN / DNA HELIX / AUDIO WAVEFORM], crisp 1-pixel outlines, pure black (#000000) on pure white (#FFFFFF), no blur, no gray anti-aliasing, high-contrast retro oscilloscope look, centered in 2:1 frame for 128x64 OLED, seamless loop",
  },
  {
    category: "pfp",
    title: "Pixel Art Passport Portrait",
    size: "46×49",
    targetView: "passport_pfp",
    targetLabel: "Open Passport PFP →",
    desc: "Tightly framed head-and-shoulders pixel art avatar for Passport Profile Picture.",
    prompt:
      "1-bit monochrome black and white pixel art portrait of [CHARACTER OR PERSON], head and shoulders tightly framed, centered face filling 80% of the frame, crisp sharp pixels, pure black (#000000) on solid pure white (#FFFFFF) background, no anti-aliasing, high contrast facial features, square-ish 46x49 portrait ratio for Flipper Zero Passport",
  },
  {
    category: "pfp",
    title: "High-Contrast Photo / Stencil Avatar",
    size: "46×49",
    targetView: "passport_pfp",
    targetLabel: "Open Passport PFP →",
    desc: "Clean studio portrait or stencil style ready to import into Passport Custom Image.",
    prompt:
      "High-contrast black and white portrait of [PERSON OR CHARACTER], tight close-up on face, soft even lighting, clean pure white (#FFFFFF) studio background, strong facial shadows and clear eyes/mouth, minimal background clutter, ideal for 1-bit dithering into a 46x49 Flipper Zero Passport avatar",
  },
  {
    category: "pfp",
    title: "3-Mood Expression Set (Happy / Okay / Angry)",
    size: "46×49 × 3",
    targetView: "passport_pfp",
    targetLabel: "Open Passport PFP →",
    desc: "Generate 3 matching expressions of the same character for Happy, Okay, and Angry moods.",
    prompt:
      "3-panel sprite sheet showing the same character face in 3 moods side by side: 1) Happy smiling, 2) Okay neutral, 3) Angry frowning. 1-bit monochrome pure black (#000000) and pure white (#FFFFFF) pixel art of [CHARACTER], identical head size and framing in each panel, crisp sharp pixels, no gray tones, designed for 46x49 Flipper Passport icons",
  },
  {
    category: "bg",
    title: "Passport Frame with Left PFP & Right Text Space",
    size: "128×64",
    targetView: "passport_bg",
    targetLabel: "Open Passport BG →",
    desc: "Custom Passport border keeping (11,2,46×49) clear for PFP and right side clean for stats.",
    prompt:
      "1-bit monochrome black and white pixel art UI frame for a 128x64 handheld screen, decorative retro cyber border, clean empty white box on the left side for a 46x49 portrait and clean empty white area on the right half for text, pure #000000 and #FFFFFF only, crisp 1px lines, no anti-aliasing",
  },
  {
    category: "bg",
    title: "Full-Screen Monochrome Pixel Scene",
    size: "128×64",
    targetView: "passport_bg",
    targetLabel: "Open Passport BG →",
    desc: "Widescreen 2:1 pixel art backdrop (cityscape, mountains, cockpit) for Passport Background.",
    prompt:
      "1-bit monochrome black and white pixel art landscape of [CYBERPUNK SKYLINE / NIGHT MOUNTAINS / SPACESHIP COCKPIT], 2:1 widescreen aspect ratio for 128x64 display, pure black (#000000) and pure white (#FFFFFF) only, clean ordered dithering, lighter right half for readable overlay text, no anti-aliasing",
  },
  {
    category: "icons",
    title: "1-Bit Pixel Icon / Badge",
    size: "Icon",
    targetView: "passport",
    targetLabel: "Open Passport →",
    desc: "Bold retro monochrome icon or emblem with crisp edges and zero gray blur.",
    prompt:
      "1-bit monochrome black and white pixel art icon of [OBJECT OR EMBLEM], bold clean silhouette, crisp 1px pixel edges, no anti-aliasing, no gradients, centered on a solid pure white (#FFFFFF) background, classic handheld LCD bitmap style",
  },
  {
    category: "icons",
    title: "Horizontal Sprite Strip (Frame-by-Frame)",
    size: "Sprite Strip",
    targetView: "add",
    targetLabel: "Open Add Animations →",
    desc: "4 to 6 sequential animation frames in a horizontal strip for custom frame_0..frame_N packs.",
    prompt:
      "Horizontal 4-frame pixel art sprite sheet of [SUBJECT PERFORMING ACTION], each frame 128x64 in 1-bit pure black (#000000) on pure white (#FFFFFF), consistent scale and baseline across all 4 frames, crisp sharp pixels, no anti-aliasing, seamless loop from frame 4 back to frame 1",
  },
];

let activeAiPromptCategory = "all";

function renderAiPrompts() {
  if (!ui.aiPromptTabs || !ui.aiPromptList) return;

  ui.aiPromptTabs.innerHTML = AI_PROMPT_CATEGORIES.map((cat) => {
    const count = cat.id === "all" ? AI_PROMPTS.length : AI_PROMPTS.filter((p) => p.category === cat.id).length;
    return `<button type="button" class="cat-tab ${activeAiPromptCategory === cat.id ? "active" : ""}" data-cat="${cat.id}">${escapeHtml(cat.label)} <span class="seg-count">${count}</span></button>`;
  }).join("");

  const items =
    activeAiPromptCategory === "all"
      ? AI_PROMPTS
      : AI_PROMPTS.filter((p) => p.category === activeAiPromptCategory);

  ui.aiPromptList.innerHTML = "";
  const frag = document.createDocumentFragment();
  for (const item of items) {
    const catLabel = AI_PROMPT_CATEGORIES.find((c) => c.id === item.category)?.label || item.category;
    const card = document.createElement("article");
    card.className = "ai-prompt-card";
    card.innerHTML = `
      <div class="ai-prompt-head">
        <div>
          <h2 class="gif-controls-title">${escapeHtml(item.title)}</h2>
          <p class="ai-prompt-desc">${escapeHtml(item.desc)}</p>
        </div>
        <div class="ai-prompt-badges">
          <span class="tag">${escapeHtml(catLabel)}</span>
          <span class="tag tag-active">${escapeHtml(item.size)}</span>
        </div>
      </div>
      <pre class="code-box ai-prompt-box">${escapeHtml(item.prompt)}</pre>
      <div class="ai-prompt-actions">
        <button type="button" class="btn btn-sm btn-primary js-copy-prompt">Copy prompt</button>
        <button type="button" class="btn btn-sm js-open-target">${escapeHtml(item.targetLabel)}</button>
      </div>
    `;
    card.querySelector(".js-copy-prompt").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(item.prompt);
        toast.show("Prompt copied to clipboard!", "success");
      } catch {
        toast.show("Could not copy prompt automatically.", "warn");
      }
    });
    card.querySelector(".js-open-target").addEventListener("click", () => {
      if (item.targetView === "gif") {
        setActiveView("gif");
      } else if (item.targetView === "add") {
        setActiveView("add");
      } else if (item.targetView === "passport_pfp") {
        setActiveView("passport");
        passportStudio.setSubTab("creator");
        passportStudio.setCreatorKind("pfp");
      } else if (item.targetView === "passport_bg") {
        setActiveView("passport");
        passportStudio.setSubTab("creator");
        passportStudio.setCreatorKind("bg");
      } else {
        setActiveView("passport");
      }
    });
    frag.appendChild(card);
  }
  ui.aiPromptList.appendChild(frag);
}

function initAiPrompts() {
  ui.aiPromptTabs?.addEventListener("click", (ev) => {
    const btn = ev.target.closest(".cat-tab");
    if (!btn) return;
    activeAiPromptCategory = btn.dataset.cat || "all";
    renderAiPrompts();
  });
  renderAiPrompts();
}

// Events
function wireEvents() {
  ui.navMyFlipper.addEventListener("click", () => setActiveView("flipper"));
  ui.navStore.addEventListener("click", () => setActiveView("store"));
  ui.navAddAnims.addEventListener("click", () => setActiveView("add"));
  ui.navGifToAnim.addEventListener("click", () => setActiveView("gif"));
  ui.navCreateGif.addEventListener("click", () => setActiveView("create_gif"));
  ui.navPassport.addEventListener("click", () => setActiveView("passport"));
  initAiPrompts();
  ui.btnHeroConnect.addEventListener("click", () => connectFlipper(null, false));
  ui.btnConnectToggle.addEventListener("click", () => {
    if (store.connected) {
      rpc.disconnect().then(() => toast.show("Disconnected", "info"));
    } else {
      connectFlipper(null, false);
    }
  });

  rpc.onConnectionChange((connected, reason) => {
    store.connected = connected;
    if (!connected) {
      renderConnectionUI(reason || "");
      if (reason) toast.show(`Disconnected: ${reason}`, "warn");
    }
  });

  if (isWebSerialSupported()) {
    navigator.serial.addEventListener("connect", async (event) => {
      if (store.connected || store.connecting) return;
      // Give Flipper Desktop & OS USB permissions time to settle after reboot
      await new Promise((r) => setTimeout(r, 1200));
      if (store.connected || store.connecting) return;
      await connectFlipper(event.target, true);
      if (!store.connected && !store.connecting) {
        await new Promise((r) => setTimeout(r, 1500));
        if (!store.connected && !store.connecting) {
          await connectFlipper(event.target, true);
        }
      }
    });
  }

  ui.rootSelect.addEventListener("change", () => {
    if (isDirty() && !confirm("You have unsaved changes. Switch directory anyway?")) {
      ui.rootSelect.value = store.currentRoot;
      return;
    }
    loadAnimations(ui.rootSelect.value);
  });

  ui.btnReboot.addEventListener("click", rebootFlipper);
  ui.btnRebootBar.addEventListener("click", rebootFlipper);
  ui.btnSave.addEventListener("click", saveManifest);
  ui.btnSaveBar.addEventListener("click", saveManifest);
  ui.btnDiscard.addEventListener("click", () => loadAnimations(store.currentRoot));

  let searchTimer = 0;
  ui.searchInput.addEventListener("input", () => {
    store.search = ui.searchInput.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(renderGrid, 100);
  });

  document.querySelectorAll(".segmented .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".segmented .seg-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      store.filter = btn.dataset.filter;
      updateInfoBanner();
      renderGrid();
    });
  });

  ui.cycleSelect.addEventListener("change", async () => {
    const val = ui.cycleSelect.value;
    if (!val) return;
    const sec = parseInt(val, 10);
    if (Number.isFinite(sec) && sec > 0) {
      if (ui.cycleCustomInput) ui.cycleCustomInput.value = String(sec);
      await applyCycleDurationToActive(sec);
    }
    ui.cycleSelect.value = "";
  });

  const applyCustomCycle = async () => {
    const raw = parseInt(ui.cycleCustomInput?.value || "", 10);
    if (!Number.isFinite(raw) || raw < 1) {
      toast.show(`Enter a valid duration in seconds (1–${MAX_ANIMATION_DURATION}).`, "warn");
      return;
    }
    const sec = Math.max(1, Math.min(MAX_ANIMATION_DURATION, raw));
    if (ui.cycleCustomInput) ui.cycleCustomInput.value = String(sec);
    await applyCycleDurationToActive(sec);
  };
  ui.btnCycleApply?.addEventListener("click", applyCustomCycle);
  ui.cycleCustomInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      applyCustomCycle();
    }
  });

  ui.sortSelect.addEventListener("change", () => {
    store.sort = ui.sortSelect.value;
    renderGrid();
  });

  // Selection bar actions
  ui.btnSelAll.addEventListener("click", () => {
    for (const id of currentVisibleOrder) store.selectedIds.add(id);
    updateSelectionUI();
  });
  ui.btnSelClear.addEventListener("click", clearSelection);
  ui.btnSelEnable.addEventListener("click", () => {
    for (const a of store.animations) {
      if (store.selectedIds.has(a.id) && a.hasMeta) a.active = true;
    }
    renderGrid();
    toast.show(`Enabled ${store.selectedIds.size} selected animation(s)`, "info");
  });
  ui.btnSelDisable.addEventListener("click", () => {
    for (const a of store.animations) {
      if (store.selectedIds.has(a.id)) a.active = false;
    }
    renderGrid();
    toast.show(`Disabled ${store.selectedIds.size} selected animation(s)`, "info");
  });
  ui.btnSelDelete.addEventListener("click", () => {
    openDeleteModal([...store.selectedIds]);
  });

  // Bulk menu
  ui.btnBulkMenu.addEventListener("click", (e) => {
    e.stopPropagation();
    ui.bulkMenu.hidden = !ui.bulkMenu.hidden;
  });
  document.addEventListener("click", () => {
    ui.bulkMenu.hidden = true;
  });

  ui.bulkMenu.querySelectorAll(".dropdown-item").forEach((item) => {
    item.addEventListener("click", async () => {
      const act = item.dataset.bulk;
      const visible = getFilteredAnimations();

      if (act === "select_all") {
        for (const a of visible) store.selectedIds.add(a.id);
        updateSelectionUI();
      } else if (act === "activate_filtered") {
        visible.forEach((a) => { if (a.hasMeta) a.active = true; });
        renderGrid();
        toast.show("Enabled all visible animations", "info");
      } else if (act === "deactivate_filtered") {
        visible.forEach((a) => { a.active = false; });
        renderGrid();
        toast.show("Disabled all visible animations", "info");
      } else if (act === "levels_all") {
        store.animations.forEach((a) => {
          a.minLevel = 0;
          a.maxLevel = 30;
          a.minButthurt = 0;
          a.maxButthurt = 14;
        });
        renderGrid();
        toast.show("Set levels 0–30 & butthurt 0–14 for all animations", "success");
      } else if (act === "delete_system") {
        const sys = store.animations.filter((a) => isSystemAnimation(a.name));
        if (sys.length === 0) {
          toast.show("No system animations found on SD", "info");
        } else {
          openDeleteModal(sys.map((a) => a.id));
        }
      } else if (act === "boost_weights") {
        const changed = boostWeightsForInternalSuppression(store.animations);
        updateInfoBanner();
        renderGrid();
        if (changed > 0) {
          toast.show(
            `Maximized weights toward ${MAX_ANIMATION_WEIGHT} for ${changed} active animation(s). Click Save & Reboot to apply.`,
            "success",
            5000
          );
        } else {
          toast.show("Active animations are already at maximum weight (255).", "info");
        }
      } else if (act === "weight_all") {
        const val = prompt(`Set weight (0–${MAX_ANIMATION_WEIGHT}) for all animations:`, String(MAX_ANIMATION_WEIGHT));
        if (val !== null) {
          const n = Math.max(0, Math.min(MAX_ANIMATION_WEIGHT, parseInt(val, 10) || 0));
          store.animations.forEach((a) => { a.weight = n; });
          updateInfoBanner();
          renderGrid();
          toast.show(`Weight set to ${n} for all animations`, "success");
        }
      } else if (act === "preview_manifest") {
        const activeCount = store.animations.filter((a) => a.active).length;
        if (store.currentRoot === ALL_ROOTS) {
          const byRoot = new Map();
          for (const a of store.animations) {
            if (!byRoot.has(a.root)) byRoot.set(a.root, []);
            byRoot.get(a.root).push(a);
          }
          const sections = [];
          for (const [r, list] of byRoot.entries()) {
            sections.push(`# === ${r}/manifest.txt ===\n${buildManifestTxt(list)}`);
          }
          ui.manifestMeta.textContent = `${activeCount} active animations across ${byRoot.size} folders`;
          ui.manifestCode.textContent = sections.join("\n");
        } else {
          ui.manifestMeta.textContent = `${activeCount} active animations • ${store.currentRoot}/manifest.txt`;
          ui.manifestCode.textContent = buildManifestTxt(store.animations);
        }
        ui.manifestModal.hidden = false;
      } else if (act === "refresh_flipper") {
        await loadAnimations(store.currentRoot);
      } else if (act === "clear_cache") {
        await frameCache.clear();
        toast.show("Preview cache cleared", "info");
        await loadAnimations(store.currentRoot);
      }
    });
  });

  // Detail modal
  ui.detailWeight.addEventListener("input", () => {
    ui.detailWeightVal.textContent = ui.detailWeight.value;
  });
  document.querySelectorAll(".js-dur-preset").forEach((btn) => {
    btn.addEventListener("click", () => {
      ui.detailDuration.value = btn.dataset.sec;
    });
  });
  ui.btnDetailPlayPause.addEventListener("click", () => {
    store.detailPaused = !store.detailPaused;
    animator.setPaused(ui.detailCanvas, store.detailPaused);
    ui.btnDetailPlayPause.textContent = store.detailPaused ? "Play" : "Pause";
  });
  ui.btnDetailPermanent.addEventListener("click", () => {
    const id = store.detailAnimId;
    if (!id) return;
    closeDetailModal();
    pinAsPermanent(id);
  });
  ui.btnDetailSetNow?.addEventListener("click", () => {
    const id = store.detailAnimId;
    if (!id) return;
    closeDetailModal();
    setAnimationImmediately(id);
  });
  ui.btnDetailApply.addEventListener("click", async () => {
    const anim = store.animations.find((a) => a.id === store.detailAnimId);
    if (anim) {
      anim.active = ui.detailActive.checked;
      anim.weight = Number(ui.detailWeight.value);
      anim.minLevel = Math.max(0, Math.min(30, parseInt(ui.detailMinLevel.value, 10) || 0));
      anim.maxLevel = Math.max(anim.minLevel, Math.min(30, parseInt(ui.detailMaxLevel.value, 10) || 30));
      anim.minButthurt = Math.max(0, Math.min(14, parseInt(ui.detailMinButthurt.value, 10) || 0));
      anim.maxButthurt = Math.max(anim.minButthurt, Math.min(14, parseInt(ui.detailMaxButthurt.value, 10) || 14));

      const newDur = Math.max(1, Math.min(MAX_ANIMATION_DURATION, parseInt(ui.detailDuration.value, 10) || 3600));
      if (anim.hasMeta && newDur !== anim.duration && rpc.isConnected) {
        ui.btnDetailApply.disabled = true;
        try {
          await writeAnimDuration(anim, newDur);
          store.needsReboot = true;
          updateRebootState();
          toast.show(`Updated cycle duration (${newDur}s) in ${anim.name}/meta.txt`, "success");
        } catch (err) {
          toast.show(`Failed to update meta.txt: ${err.message}`, "error");
        } finally {
          ui.btnDetailApply.disabled = false;
        }
      }
    }
    closeDetailModal();
    updateInfoBanner();
    renderGrid();
  });
  ui.btnDetailDelete.addEventListener("click", () => {
    if (store.detailAnimId) openDeleteModal([store.detailAnimId]);
  });

  ui.btnConfirmDelete.addEventListener("click", confirmDelete);

  ui.btnCopyManifest.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(ui.manifestCode.textContent);
      toast.show("Copied manifest.txt to clipboard", "success");
    } catch {
      toast.show("Clipboard copy failed", "error");
    }
  });
  ui.btnDownloadManifest.addEventListener("click", () => {
    const blob = new Blob([ui.manifestCode.textContent], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "manifest.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  // Import modal
  ui.btnPickDirectory.addEventListener("click", async () => {
    if (typeof window.showDirectoryPicker === "function") {
      try {
        const handle = await window.showDirectoryPicker({ mode: "read" });
        const pkgs = await scanDirectoryHandle(handle);
        handleScannedPackages(pkgs);
        return;
      } catch (err) {
        if (err?.name === "AbortError") return;
      }
    }
    ui.fallbackFolderInput.click();
  });

  ui.fallbackFolderInput.addEventListener("change", async () => {
    if (ui.fallbackFolderInput.files?.length) {
      const pkgs = await scanFileList(ui.fallbackFolderInput.files);
      handleScannedPackages(pkgs);
    }
    ui.fallbackFolderInput.value = "";
  });

  ui.dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    ui.dropZone.classList.add("dragover");
  });
  ui.dropZone.addEventListener("dragleave", () => ui.dropZone.classList.remove("dragover"));
  ui.dropZone.addEventListener("drop", async (e) => {
    e.preventDefault();
    ui.dropZone.classList.remove("dragover");
    if (e.dataTransfer?.items?.length) {
      const pkgs = await scanDroppedItems(e.dataTransfer.items);
      handleScannedPackages(pkgs);
    }
  });

  ui.importSearch.addEventListener("input", renderImportBrowser);
  ui.importGroupSelect.addEventListener("change", renderImportBrowser);
  ui.btnSelectAllNew.addEventListener("click", () => {
    const onFlipper = new Set(store.animations.map((a) => a.name));
    for (const pkg of store.importPackages) {
      if (!onFlipper.has(pkg.name)) store.importSelected.add(pkg.id);
    }
    renderImportBrowser();
  });
  ui.btnClearSelection.addEventListener("click", () => {
    store.importSelected.clear();
    renderImportBrowser();
  });
  ui.btnConfirmImport.addEventListener("click", uploadSelectedPackages);
  ui.btnDownloadAddPackZip?.addEventListener("click", downloadAddAnimsPackZip);

  // Modal close + Escape
  document.querySelectorAll("[data-close]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (store.importing || store.deleting) return;
      const id = btn.dataset.close;
      if (id === "detailModal") closeDetailModal();
      else if (id === "storePreviewModal") animationStore.closePreviewModal();
      else $(id).hidden = true;
    });
  });

  document.querySelectorAll(".modal-backdrop").forEach((bd) => {
    bd.addEventListener("click", (e) => {
      if (e.target === bd && !store.importing && !store.deleting) {
        if (bd.id === "detailModal") closeDetailModal();
        else if (bd.id === "storePreviewModal") animationStore.closePreviewModal();
        else bd.hidden = true;
      }
    });
  });

  document.addEventListener("keydown", (e) => {
    if (store.importing || store.deleting) return;
    const anyModalOpen =
      !ui.detailModal.hidden ||
      !ui.manifestModal.hidden ||
      !ui.deleteModal.hidden ||
      !ui.storePreviewModal.hidden;

    if (e.key === "Escape") {
      if (anyModalOpen) {
        closeDetailModal();
        animationStore.closePreviewModal();
        ui.manifestModal.hidden = true;
        ui.deleteModal.hidden = true;
      } else if (activeView === "flipper" && store.selectedIds.size > 0) {
        clearSelection();
      }
    } else if (
      (e.key === "Delete" || e.key === "Backspace") &&
      activeView === "flipper" &&
      !anyModalOpen &&
      store.selectedIds.size > 0 &&
      !e.target.closest("input, textarea, select")
    ) {
      e.preventDefault();
      openDeleteModal([...store.selectedIds]);
    }
  });

  window.addEventListener("beforeunload", (e) => {
    if (isDirty()) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
}

// Bootstrap
setupObservers();
wireEvents();
animator.start();
tryAutoConnect();
