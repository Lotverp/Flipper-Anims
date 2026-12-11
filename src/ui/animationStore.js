import { decodeBm, imageBlobToBm } from "../codec/bmCodec.js";
import { parseMetaTxt } from "../codec/manifest.js";
import { fetchStoreItemFile } from "../codec/zipReader.js";
import { bytesToString } from "../protocol/protobuf.js";
import { escapeHtml, formatBytes } from "../utils/format.js";
import { drawBitmapToCanvas } from "./oledCanvas.js";

const STORE_CACHE_PREFIX = "ghstore|";
const MAX_PREVIEW_CONCURRENCY = 10;
const MAX_FULL_CONCURRENCY = 4;
const RENDER_BATCH_SIZE = 48;

export class AnimationStoreController {
  constructor(deps) {
    this.el = deps.elements;
    this.frameCache = deps.frameCache;
    this.animator = deps.animator;
    this.toast = deps.toast;
    this.isConnected = deps.isConnected;
    this.getInstalledNames = deps.getInstalledNames;
    this.onInstallItems = deps.onInstallItems;
    this.onDownloadPack = deps.onDownloadPack;
    this.onRequestConnect = deps.onRequestConnect;

    this.loaded = false;
    this.loading = false;
    this.items = [];
    this.itemsById = new Map();
    this.categories = [];
    this._categoryCounts = new Map();
    this.activeCategory = "All";
    this.activeGenre = "All";
    this.search = "";
    this.sort = "category";

    this.selectedIds = new Set();
    this.lastSelectedId = null;
    this.visibleOrder = [];
    this._filteredItems = [];
    this._renderedCount = 0;
    this.cardEls = new Map();
    this._visibleIds = new Set();
    this._renderGen = 0;
    this._searchTimer = 0;

    this.installing = false;
    this.installingIds = new Set();

    // Bounded concurrent fetch pools
    this._previewQueue = [];
    this._previewRunning = 0;
    this._fullQueue = [];
    this._fullRunning = 0;
    this._inflightPreview = new Set();
    this._inflightFull = new Set();

    this._observer = null;
    this._sentinelObserver = null;
    this._sentinelEl = null;
    this._previewModalItem = null;

    this._setupObservers();
    this._wireEvents();
  }

  _cacheKey(item) {
    return `${STORE_CACHE_PREFIX}${item.id}`;
  }

  _isItemActiveOnScreen(item) {
    return this._visibleIds.has(item.id) || this._previewModalItem?.id === item.id;
  }

  _setupObservers() {
    this._observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const canvas = /** @type {HTMLCanvasElement} */ (entry.target);
          const item = canvas._storeItem;
          if (!item) continue;
          const key = this._cacheKey(item);

          if (entry.isIntersecting) {
            this._visibleIds.add(item.id);
            this.animator.register(canvas, () => this.frameCache.getMemory(key));
            this._queuePreview(item);
          } else {
            this._visibleIds.delete(item.id);
            this.animator.unregister(canvas);
          }
        }
      },
      { rootMargin: "260px" }
    );

    this._sentinelObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            this._renderNextBatch();
            break;
          }
        }
      },
      { rootMargin: "600px" }
    );
  }

  async ensureLoaded() {
    if (this.loaded || this.loading) return;
    this.loading = true;
    this.el.storeGrid.innerHTML = "";
    this.el.storeLoading.hidden = false;

    try {
      const res = await fetch("./data/store-catalog.json", { cache: "no-cache" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const rawItems = data.items || [];

      this.items = rawItems;
      this.itemsById.clear();
      this._categoryCounts.clear();
      for (const it of rawItems) {
        it._search = `${it.name} ${it.title} ${it.genre} ${it.category} ${it.author}`.toLowerCase();
        this.itemsById.set(it.id, it);
        this._categoryCounts.set(it.category, (this._categoryCounts.get(it.category) || 0) + 1);
      }

      this.categories = data.categories || [];
      this.loaded = true;

      if (this.el.navStoreCount) {
        this.el.navStoreCount.textContent = String(this.items.length);
      }

      this._renderCategoryTabs();
      this._renderGenrePills();
      this.renderGrid();
    } catch (err) {
      this.toast.show(`Failed to load Animation Store: ${err.message}`, "error", 5000);
    } finally {
      this.loading = false;
      this.el.storeLoading.hidden = true;
    }
  }

  refreshInstalledBadges() {
    if (!this.loaded) return;
    const installed = this.getInstalledNames();
    for (const [id, card] of this.cardEls.entries()) {
      const item = this.itemsById.get(id);
      if (!item) continue;
      const isInst = installed.has(item.name);
      const btn = card.querySelector(".js-store-install");
      if (btn && !this.installingIds.has(id)) {
        btn.textContent = isInst ? "Installed" : "Install";
        btn.classList.toggle("btn-installed", isInst);
        btn.classList.toggle("btn-primary", !isInst);
      }
    }
  }

  // Preview & Full-Frame Streaming from IndexedDB / GitHub raw
  _queuePreview(item) {
    const key = this._cacheKey(item);
    const cached = this.frameCache.getMemory(key);
    if (cached) {
      this._paintCard(item, cached);
      if (!cached.complete) this._queueFull(item, false);
      return;
    }
    if (this._inflightPreview.has(key)) return;
    this._inflightPreview.add(key);
    this._previewQueue.push(item);
    this._pumpPreviewQueue();
  }

  _pumpPreviewQueue() {
    while (this._previewRunning < MAX_PREVIEW_CONCURRENCY && this._previewQueue.length > 0) {
      const item = this._previewQueue.shift();
      const key = this._cacheKey(item);
      if (!this._isItemActiveOnScreen(item)) {
        this._inflightPreview.delete(key);
        continue;
      }
      this._previewRunning++;
      this._fetchPreview(item)
        .catch(() => {})
        .finally(() => {
          this._previewRunning--;
          this._inflightPreview.delete(key);
          this._pumpPreviewQueue();
        });
    }
  }

  async _fetchPreview(item) {
    const key = this._cacheKey(item);
    let cached = this.frameCache.getMemory(key);
    if (!cached) {
      cached = await this.frameCache.get(key);
    }
    if (cached) {
      this._paintCard(item, cached);
      if (!cached.complete && this._isItemActiveOnScreen(item)) {
        this._queueFull(item, false);
      }
      return;
    }
    if (!this._isItemActiveOnScreen(item)) return;

    const isPng = item.files?.includes("frame_0.png") && !item.files?.includes("frame_0.bm");
    const firstFrameFile = isPng ? "frame_0.png" : "frame_0.bm";
    const [metaBytes, raw0] = await Promise.all([
      fetchStoreItemFile(item, "meta.txt"),
      fetchStoreItemFile(item, firstFrameFile),
    ]);
    if (!raw0) return;

    const meta = metaBytes
      ? parseMetaTxt(bytesToString(metaBytes))
      : { width: 128, height: 64, frameRate: 4, framesOrder: [0] };

    const bitmaps = new Map();
    if (isPng) {
      const conv = await imageBlobToBm(new Blob([raw0], { type: "image/png" }), meta.width, meta.height);
      bitmaps.set(0, decodeBm(conv.bm, meta.width, meta.height));
    } else {
      bitmaps.set(0, decodeBm(raw0, meta.width, meta.height));
    }

    const uniqueCount = new Set(meta.framesOrder).size;
    const bundle = {
      width: meta.width,
      height: meta.height,
      frameRate: meta.frameRate,
      framesOrder: meta.framesOrder,
      bitmaps,
      complete: uniqueCount <= 1,
    };

    // Paint immediately before IndexedDB write completes
    this.frameCache._remember(key, bundle);
    this._paintCard(item, bundle);
    this.frameCache.set(key, bundle);

    if (!bundle.complete && this._isItemActiveOnScreen(item)) {
      this._queueFull(item, false);
    }
  }

  _queueFull(item, highPriority = false) {
    const key = this._cacheKey(item);
    const cached = this.frameCache.getMemory(key);
    if (cached?.complete) return;
    if (this._inflightFull.has(key)) return;
    this._inflightFull.add(key);
    if (highPriority) this._fullQueue.unshift(item);
    else this._fullQueue.push(item);
    this._pumpFullQueue();
  }

  _pumpFullQueue() {
    while (this._fullRunning < MAX_FULL_CONCURRENCY && this._fullQueue.length > 0) {
      const item = this._fullQueue.shift();
      const key = this._cacheKey(item);
      if (!this._isItemActiveOnScreen(item)) {
        this._inflightFull.delete(key);
        continue;
      }
      this._fullRunning++;
      this._fetchFull(item)
        .catch(() => {})
        .finally(() => {
          this._fullRunning--;
          this._inflightFull.delete(key);
          this._pumpFullQueue();
        });
    }
  }

  async _fetchFull(item) {
    const key = this._cacheKey(item);
    let bundle = this.frameCache.getMemory(key) || (await this.frameCache.get(key));
    if (!bundle) {
      await this._fetchPreview(item);
      bundle = this.frameCache.getMemory(key);
      if (!bundle) return;
    }
    if (bundle.complete) return;

    const isPng = item.files?.includes("frame_0.png") && !item.files?.includes("frame_0.bm");
    const missing = [...new Set(bundle.framesOrder)].filter((idx) => !bundle.bitmaps.has(idx));
    for (let i = 0; i < missing.length; i += 8) {
      if (!this._isItemActiveOnScreen(item)) return;
      const batch = missing.slice(i, i + 8);
      await Promise.all(
        batch.map(async (idx) => {
          try {
            const raw = await fetchStoreItemFile(item, isPng ? `frame_${idx}.png` : `frame_${idx}.bm`);
            if (!raw) return;
            if (isPng) {
              const conv = await imageBlobToBm(new Blob([raw], { type: "image/png" }), bundle.width, bundle.height);
              bundle.bitmaps.set(idx, decodeBm(conv.bm, bundle.width, bundle.height));
            } else {
              bundle.bitmaps.set(idx, decodeBm(raw, bundle.width, bundle.height));
            }
          } catch {}
        })
      );
    }

    bundle.complete = true;
    await this.frameCache.set(key, bundle);
  }

  _paintCard(item, bundle) {
    const card = this.cardEls.get(item.id);
    if (!card) return;
    const canvas = card.querySelector("canvas");
    if (!canvas) return;
    const firstIdx = bundle.framesOrder[0] ?? 0;
    const bmp = bundle.bitmaps.get(firstIdx) || bundle.bitmaps.get(0);
    if (bmp) drawBitmapToCanvas(canvas, bmp, bundle.width, bundle.height);
    card.querySelector(".oled-loading")?.remove();
    const badge = card.querySelector(".oled-badge");
    if (badge) badge.textContent = `${bundle.frameRate} FPS · ${item.frameCount}f`;
  }

  // Filtering & Rendering
  _renderCategoryTabs() {
    const wrap = this.el.storeCategories;
    wrap.innerHTML = "";
    const frag = document.createDocumentFragment();

    const allCats = ["All", ...this.categories];
    for (const cat of allCats) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `cat-tab ${this.activeCategory === cat ? "active" : ""}`;
      const cnt = cat === "All" ? this.items.length : (this._categoryCounts.get(cat) || 0);
      btn.innerHTML = `${escapeHtml(cat)} <span class="seg-count">${cnt}</span>`;
      btn.dataset.cat = cat;
      frag.appendChild(btn);
    }
    wrap.appendChild(frag);
  }

  _renderGenrePills() {
    const wrap = this.el.storeGenres;
    const pool =
      this.activeCategory === "All"
        ? this.items
        : this.items.filter((i) => i.category === this.activeCategory);

    const genreCounts = new Map();
    for (const it of pool) {
      genreCounts.set(it.genre, (genreCounts.get(it.genre) || 0) + 1);
    }

    const genres = [...genreCounts.keys()].sort((a, b) => a.localeCompare(b));
    if (genres.length <= 1) {
      wrap.hidden = true;
      return;
    }

    wrap.hidden = false;
    wrap.innerHTML = "";
    const frag = document.createDocumentFragment();
    for (const g of ["All", ...genres]) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `genre-pill ${this.activeGenre === g ? "active" : ""}`;
      const cnt = g === "All" ? pool.length : genreCounts.get(g);
      btn.innerHTML = `${escapeHtml(g)} <span>${cnt}</span>`;
      btn.dataset.genre = g;
      frag.appendChild(btn);
    }
    wrap.appendChild(frag);
  }

  _getFiltered() {
    const q = this.search.trim().toLowerCase();
    const list = this.items.filter((it) => {
      if (this.activeCategory !== "All" && it.category !== this.activeCategory) return false;
      if (this.activeGenre !== "All" && it.genre !== this.activeGenre) return false;
      if (q && !it._search.includes(q)) return false;
      return true;
    });

    if (this.sort === "name_asc") {
      list.sort((a, b) => a.title.localeCompare(b.title));
    } else if (this.sort === "size_asc") {
      list.sort((a, b) => a.sizeBytes - b.sizeBytes);
    } else if (this.sort === "frames_desc") {
      list.sort((a, b) => b.frameCount - a.frameCount);
    }
    // Note: default "category" sort is already pre-sorted in store-catalog.json
    return list;
  }

  refreshSelectionUI() {
    this._updateStoreSelectionUI();
  }

  _updateStoreSelectionUI() {
    const count = this.selectedIds.size;
    this.el.storeSelectionBar.hidden = count === 0;
    this.el.storeGrid.classList.toggle("has-selection", count > 0);
    if (count > 0) {
      this.el.storeSelCount.textContent = `${count} selected`;
      this.el.btnStoreSelInstall.textContent = this.installing
        ? "Installing..."
        : `Install selected (${count})`;
      this.el.btnStoreSelInstall.disabled = this.installing;
      if (this.el.btnStoreSelDownloadPack) {
        this.el.btnStoreSelDownloadPack.disabled = this.installing;
      }
    }
    for (const [id, card] of this.cardEls.entries()) {
      const sel = this.selectedIds.has(id);
      card.classList.toggle("is-selected", sel);
      const cb = card.querySelector(".js-store-select");
      if (cb) cb.checked = sel;
    }
  }

  _handleSelect(id, shiftKey) {
    if (shiftKey && this.lastSelectedId && this.visibleOrder.includes(this.lastSelectedId)) {
      const a = this.visibleOrder.indexOf(this.lastSelectedId);
      const b = this.visibleOrder.indexOf(id);
      const [lo, hi] = a < b ? [a, b] : [b, a];
      for (let i = lo; i <= hi; i++) this.selectedIds.add(this.visibleOrder[i]);
      this.lastSelectedId = id;
      this._updateStoreSelectionUI();
      return;
    }
    if (this.selectedIds.has(id)) this.selectedIds.delete(id);
    else this.selectedIds.add(id);
    this.lastSelectedId = id;
    this._updateStoreSelectionUI();
  }

  _createCard(item, installed) {
    const card = document.createElement("article");
    const isSel = this.selectedIds.has(item.id);
    const isInst = installed.has(item.name);
    const key = this._cacheKey(item);
    const cached = this.frameCache.getMemory(key);

    card.className = `anim-card store-card${isSel ? " is-selected" : ""}`;
    card.dataset.id = item.id;
    card.innerHTML = `
      <div class="oled-frame">
        <label class="card-select-wrap" title="Select (Shift+Click for range)">
          <input type="checkbox" class="js-store-select" ${isSel ? "checked" : ""} />
        </label>
        <div class="oled-bezel">
          <canvas width="128" height="64"></canvas>
          ${!cached ? '<div class="oled-loading">Loading</div>' : ""}
        </div>
        <span class="oled-badge">${cached ? `${cached.frameRate} FPS · ${item.frameCount}f` : `${item.frameCount}f`}</span>
      </div>
      <div class="card-body">
        <div class="card-head">
          <h3 class="card-title" title="${escapeHtml(item.name)}">${escapeHtml(item.title)}</h3>
          <span class="tag">${formatBytes(item.sizeBytes)}</span>
        </div>
        <div class="card-meta-row">
          <div class="card-tags">
            <span class="tag tag-root">${escapeHtml(item.genre)}</span>
            <a class="tag tag-link" href="https://github.com/${escapeHtml(item.repo)}" target="_blank" rel="noopener noreferrer" title="Source: ${escapeHtml(item.repo)}">@${escapeHtml(item.author)}</a>
          </div>
          <button type="button" class="btn btn-sm js-store-install ${isInst ? "btn-installed" : "btn-primary"}">${isInst ? "Installed" : "Install"}</button>
        </div>
      </div>
    `;

    this.cardEls.set(item.id, card);
    const canvas = card.querySelector("canvas");
    if (cached) {
      const firstIdx = cached.framesOrder[0] ?? 0;
      drawBitmapToCanvas(canvas, cached.bitmaps.get(firstIdx) || cached.bitmaps.get(0), cached.width, cached.height);
    }
    canvas._storeItem = item;
    this._observer.observe(canvas);
    return card;
  }

  _renderNextBatch() {
    if (this._renderedCount >= this._filteredItems.length) {
      if (this._sentinelEl) {
        this._sentinelObserver.unobserve(this._sentinelEl);
        this._sentinelEl.remove();
        this._sentinelEl = null;
      }
      return;
    }

    const installed = this.getInstalledNames();
    const end = Math.min(this._renderedCount + RENDER_BATCH_SIZE, this._filteredItems.length);
    const frag = document.createDocumentFragment();

    for (let i = this._renderedCount; i < end; i++) {
      frag.appendChild(this._createCard(this._filteredItems[i], installed));
    }

    this._renderedCount = end;

    if (this._sentinelEl && this._sentinelEl.parentNode === this.el.storeGrid) {
      this.el.storeGrid.insertBefore(frag, this._sentinelEl);
    } else {
      this.el.storeGrid.appendChild(frag);
    }

    if (this._renderedCount >= this._filteredItems.length) {
      if (this._sentinelEl) {
        this._sentinelObserver.unobserve(this._sentinelEl);
        this._sentinelEl.remove();
        this._sentinelEl = null;
      }
    } else if (!this._sentinelEl) {
      const sentinel = document.createElement("div");
      sentinel.className = "store-sentinel";
      sentinel.style.cssText = "grid-column:1/-1;height:1px;";
      this._sentinelEl = sentinel;
      this.el.storeGrid.appendChild(sentinel);
      this._sentinelObserver.observe(sentinel);
    }
  }

  renderGrid() {
    this._renderGen++;
    this._observer.disconnect();
    this._sentinelObserver.disconnect();
    this._sentinelEl = null;
    this._visibleIds.clear();
    for (const queued of this._previewQueue) {
      this._inflightPreview.delete(this._cacheKey(queued));
    }
    for (const queued of this._fullQueue) {
      this._inflightFull.delete(this._cacheKey(queued));
    }
    this._previewQueue.length = 0;
    this._fullQueue.length = 0;

    const list = this._getFiltered();
    this._filteredItems = list;
    this._renderedCount = 0;
    this.visibleOrder = list.map((x) => x.id);
    this.cardEls.clear();
    this.el.storeGrid.innerHTML = "";
    this.el.storeCountLabel.textContent = `${list.length} animations`;

    if (list.length === 0) {
      const empty = document.createElement("div");
      empty.style.cssText = "grid-column:1/-1;text-align:center;padding:48px 16px;color:var(--text-muted);";
      empty.textContent = "No animations match your search.";
      this.el.storeGrid.appendChild(empty);
      this._updateStoreSelectionUI();
      return;
    }

    this._renderNextBatch();
    this._updateStoreSelectionUI();
  }

  // Store Preview Modal & Install
  _openPreviewModal(item) {
    this._previewModalItem = item;
    const key = this._cacheKey(item);
    const installed = this.getInstalledNames().has(item.name);

    this.el.storePreviewTitle.textContent = item.title;
    this.el.storePreviewSub.textContent = `${item.category} · ${item.genre} · ${item.frameCount} frames · ${formatBytes(item.sizeBytes)} · by @${item.author}`;
    this.el.storePreviewFolder.textContent = item.name;
    this.el.storePreviewRepo.href = `https://github.com/${item.repo}`;
    this.el.storePreviewRepo.textContent = item.repo;
    this.el.btnStorePreviewInstall.textContent = installed ? "Reinstall on Flipper" : "Install to Flipper";

    const cached = this.frameCache.getMemory(key);
    if (cached) {
      const idx = cached.framesOrder[0] ?? 0;
      drawBitmapToCanvas(this.el.storePreviewCanvas, cached.bitmaps.get(idx) || cached.bitmaps.get(0), cached.width, cached.height);
    } else {
      drawBitmapToCanvas(this.el.storePreviewCanvas, null, 128, 64);
    }

    this.animator.register(this.el.storePreviewCanvas, () => this.frameCache.getMemory(key));
    this._queueFull(item, true);
    this.el.storePreviewModal.hidden = false;
  }

  closePreviewModal() {
    this.animator.unregister(this.el.storePreviewCanvas);
    this._previewModalItem = null;
    this.el.storePreviewModal.hidden = true;
  }

  async _installItems(items, singleBtn = null) {
    if (this.installing || items.length === 0) return;

    if (!this.isConnected()) {
      this.toast.show("Connect your Flipper Zero via USB first to install animations.", "warn", 4000);
      await this.onRequestConnect();
      if (!this.isConnected()) return;
    }

    this.installing = true;
    for (const it of items) this.installingIds.add(it.id);
    if (singleBtn) {
      singleBtn.disabled = true;
      singleBtn.textContent = "Installing...";
    }
    this.el.btnStorePreviewInstall.disabled = true;
    this._updateStoreSelectionUI();

    if (items.length > 1) {
      this.el.storeInstallProgress.hidden = false;
      this.el.storeInstallText.textContent = `Installing 1/${items.length}...`;
      this.el.storeInstallFill.style.width = "0%";
    }

    try {
      const count = await this.onInstallItems(items, (done, total, name) => {
        if (items.length > 1) {
          const pct = Math.round((done / total) * 100);
          this.el.storeInstallText.textContent = `Installing ${Math.min(done + 1, total)}/${total}: ${name}`;
          this.el.storeInstallFill.style.width = `${pct}%`;
        }
      });

      if (count > 0) {
        for (const it of items) this.selectedIds.delete(it.id);
        this.refreshInstalledBadges();
        if (this._previewModalItem) {
          this.el.btnStorePreviewInstall.textContent = "Installed";
        }
      }
    } finally {
      this.installing = false;
      this.installingIds.clear();
      if (singleBtn) singleBtn.disabled = false;
      this.el.btnStorePreviewInstall.disabled = false;
      this.el.storeInstallProgress.hidden = true;
      this.refreshInstalledBadges();
      this._updateStoreSelectionUI();
    }
  }

  _wireEvents() {
    // Delegated category & genre tabs
    this.el.storeCategories.addEventListener("click", (e) => {
      const btn = e.target.closest(".cat-tab");
      if (!btn || !btn.dataset.cat) return;
      this.activeCategory = btn.dataset.cat;
      this.activeGenre = "All";
      this._renderCategoryTabs();
      this._renderGenrePills();
      this.renderGrid();
    });

    this.el.storeGenres.addEventListener("click", (e) => {
      const btn = e.target.closest(".genre-pill");
      if (!btn || !btn.dataset.genre) return;
      this.activeGenre = btn.dataset.genre;
      this._renderGenrePills();
      this.renderGrid();
    });

    // Delegated store grid interactions (zero per-card listeners)
    this.el.storeGrid.addEventListener("click", (e) => {
      const card = e.target.closest(".store-card");
      if (!card) return;
      const item = this.itemsById.get(card.dataset.id);
      if (!item) return;

      const installBtn = e.target.closest(".js-store-install");
      if (installBtn) {
        e.stopPropagation();
        this._installItems([item], installBtn);
        return;
      }

      const selCb = e.target.closest(".js-store-select");
      if (selCb) {
        e.stopPropagation();
        this._handleSelect(item.id, e.shiftKey);
        return;
      }

      const selWrap = e.target.closest(".card-select-wrap");
      if (selWrap) {
        e.stopPropagation();
        e.preventDefault();
        this._handleSelect(item.id, e.shiftKey);
        return;
      }

      if (e.target.closest(".oled-frame")) {
        if (e.shiftKey || e.ctrlKey || e.metaKey) {
          e.preventDefault();
          this._handleSelect(item.id, e.shiftKey);
          return;
        }
        this._openPreviewModal(item);
      }
    });

    this.el.storeGrid.addEventListener("mouseover", (e) => {
      const card = e.target.closest(".store-card");
      if (!card) return;
      const item = this.itemsById.get(card.dataset.id);
      if (item) this._queueFull(item, true);
    });

    // Debounced search input
    this.el.storeSearch.addEventListener("input", () => {
      this.search = this.el.storeSearch.value;
      clearTimeout(this._searchTimer);
      this._searchTimer = setTimeout(() => this.renderGrid(), 110);
    });

    this.el.storeSort.addEventListener("change", () => {
      this.sort = this.el.storeSort.value;
      this.renderGrid();
    });

    this.el.btnStoreSelClear.addEventListener("click", () => {
      this.selectedIds.clear();
      this.lastSelectedId = null;
      this._updateStoreSelectionUI();
    });

    this.el.btnStoreSelInstall.addEventListener("click", () => {
      const chosen = this.items.filter((i) => this.selectedIds.has(i.id));
      this._installItems(chosen);
    });

    this.el.btnStoreSelDownloadPack?.addEventListener("click", () => {
      const chosen = this.items.filter((i) => this.selectedIds.has(i.id));
      this._downloadPack(chosen);
    });

    this.el.btnStorePreviewInstall.addEventListener("click", () => {
      if (this._previewModalItem) {
        this._installItems([this._previewModalItem]);
      }
    });
  }

  async _downloadPack(items) {
    if (this.installing || items.length === 0 || !this.onDownloadPack) return;
    this.installing = true;
    this._updateStoreSelectionUI();
    this.el.btnStorePreviewInstall.disabled = true;

    try {
      this.el.storeInstallProgress.hidden = false;
      this.el.storeInstallText.textContent = `Packing 1/${items.length}...`;
      this.el.storeInstallFill.style.width = "0%";

      await this.onDownloadPack(items, (done, total, name) => {
        const pct = Math.round((done / total) * 100);
        this.el.storeInstallText.textContent = `Packing ${Math.min(done + 1, total)}/${total}: ${name}`;
        this.el.storeInstallFill.style.width = `${pct}%`;
      });
    } catch (err) {
      this.toast.show(`Pack download failed: ${err.message || err}`, "error", 5000);
    } finally {
      this.installing = false;
      this.el.btnStorePreviewInstall.disabled = false;
      this.el.storeInstallProgress.hidden = true;
      this._updateStoreSelectionUI();
    }
  }
}
