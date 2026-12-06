const DB_NAME = "flipper_animation_studio_v3";
const STORE_NAME = "frames";
const DB_VERSION = 1;

export class FrameCache {
  constructor() {
    this._memory = new Map();
    this._dbPromise = this._openDb();
  }

  _openDb() {
    if (typeof indexedDB === "undefined") return Promise.resolve(null);
    return new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: "key" });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  _hydrate(rec) {
    return {
      key: rec.key,
      width: rec.width,
      height: rec.height,
      frameRate: rec.frameRate,
      framesOrder: rec.framesOrder,
      duration: rec.duration,
      bmIssue: rec.bmIssue || null,
      complete: Boolean(rec.complete),
      bitmaps: new Map(
        Object.entries(rec.framesObj || {}).map(([k, v]) => [Number(k), v])
      ),
    };
  }

  async warmPrefix(prefix) {
    const db = await this._dbPromise;
    if (!db) return;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => {
          for (const rec of req.result || []) {
            if (typeof rec.key === "string" && rec.key.startsWith(prefix)) {
              if (!this._memory.has(rec.key)) {
                this._memory.set(rec.key, this._hydrate(rec));
              }
            }
          }
          resolve();
        };
        req.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  getMemory(key) {
    return this._memory.get(key) || null;
  }

  async get(key) {
    const mem = this._memory.get(key);
    if (mem) return mem;

    const db = await this._dbPromise;
    if (!db) return null;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => {
          if (!req.result) {
            resolve(null);
            return;
          }
          const hydrated = this._hydrate(req.result);
          this._memory.set(key, hydrated);
          resolve(hydrated);
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async set(key, bundle) {
    this._memory.set(key, bundle);
    const db = await this._dbPromise;
    if (!db) return;

    const framesObj = {};
    for (const [k, v] of bundle.bitmaps.entries()) {
      framesObj[String(k)] = v;
    }

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put({
          key,
          width: bundle.width,
          height: bundle.height,
          frameRate: bundle.frameRate,
          framesOrder: bundle.framesOrder,
          duration: bundle.duration,
          bmIssue: bundle.bmIssue || null,
          complete: Boolean(bundle.complete),
          framesObj,
          updatedAt: Date.now(),
        });
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async delete(key) {
    this._memory.delete(key);
    const db = await this._dbPromise;
    if (!db) return;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async clear() {
    this._memory.clear();
    const db = await this._dbPromise;
    if (!db) return;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}
