import {
  bytesToString,
  concatBytes,
  decodeFields,
  decodeVarint,
  fieldBytes,
  fieldString,
  fieldVarint,
  frameMessage,
  stringToBytes,
} from "./protobuf.js";

export const FLIPPER_USB_VENDOR_ID = 0x0483;
export const FLIPPER_USB_PRODUCT_ID = 0x5740;

export const COMMAND_STATUS = Object.freeze({
  OK: 0,
  ERROR: 1,
  ERROR_DECODE: 2,
  ERROR_NOT_IMPLEMENTED: 3,
  ERROR_BUSY: 4,
  ERROR_STORAGE_NOT_READY: 5,
  ERROR_STORAGE_EXIST: 6,
  ERROR_STORAGE_NOT_EXIST: 7,
  ERROR_STORAGE_INVALID_PARAMETER: 8,
  ERROR_STORAGE_DENIED: 9,
  ERROR_STORAGE_INVALID_NAME: 10,
  ERROR_STORAGE_INTERNAL: 11,
  ERROR_STORAGE_NOT_IMPLEMENTED: 12,
  ERROR_STORAGE_ALREADY_OPEN: 13,
  ERROR_CONTINUOUS_COMMAND_INTERRUPTED: 14,
  ERROR_INVALID_PARAMETERS: 15,
  ERROR_STORAGE_DIR_NOT_EMPTY: 18,
});

const STATUS_NAMES = Object.fromEntries(
  Object.entries(COMMAND_STATUS).map(([k, v]) => [v, k])
);

export class FlipperRpcError extends Error {
  constructor(message, status = -1) {
    super(message);
    this.name = "FlipperRpcError";
    this.status = status;
  }
}

export function isWebSerialSupported() {
  return typeof navigator !== "undefined" && "serial" in navigator;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class ByteQueue {
  constructor(initialCapacity = 16384) {
    this._buf = new Uint8Array(initialCapacity);
    this._head = 0;
    this._tail = 0;
  }

  get length() {
    return this._tail - this._head;
  }

  clear() {
    this._head = 0;
    this._tail = 0;
  }

  push(chunk) {
    const needed = chunk.length;
    if (needed === 0) return;
    if (this._tail + needed > this._buf.length) {
      const currentLen = this.length;
      if (currentLen + needed <= this._buf.length) {
        this._buf.copyWithin(0, this._head, this._tail);
      } else {
        let nextCap = this._buf.length * 2;
        while (nextCap < currentLen + needed) nextCap *= 2;
        const next = new Uint8Array(nextCap);
        next.set(this._buf.subarray(this._head, this._tail), 0);
        this._buf = next;
      }
      this._head = 0;
      this._tail = currentLen;
    }
    this._buf.set(chunk, this._tail);
    this._tail += needed;
  }

  view() {
    return this._buf.subarray(this._head, this._tail);
  }

  consume(count) {
    const slice = this._buf.slice(this._head, this._head + count);
    this._head += count;
    if (this._head === this._tail) {
      this._head = 0;
      this._tail = 0;
    }
    return slice;
  }

  skip(count) {
    this._head = Math.min(this._tail, this._head + count);
    if (this._head === this._tail) {
      this._head = 0;
      this._tail = 0;
    }
  }
}

export class FlipperRpcClient {
  constructor() {
    this.port = null;
    this._reader = null;
    this._writer = null;
    this._connected = false;
    this._closing = false;
    this._cmdId = 1;

    this._rx = new ByteQueue(32768);
    this._rxWaiters = [];

    // 3-tier priority scheduler: 0 = urgent user action, 1 = frame_0 preview, 2 = full anim frames
    this._busy = false;
    this._queues = [[], [], []];

    this._listeners = new Set();

    if (isWebSerialSupported()) {
      navigator.serial.addEventListener("disconnect", (event) => {
        if (this.port && event.target === this.port) {
          this._handleUnexpectedDisconnect("USB cable disconnected");
        }
      });
    }
  }

  get isConnected() {
    return this._connected && this.port !== null;
  }

  onConnectionChange(cb) {
    this._listeners.add(cb);
    return () => this._listeners.delete(cb);
  }

  _emitConnection(connected, reason) {
    for (const cb of this._listeners) {
      try {
        cb(connected, reason);
      } catch (err) {
        console.error("[FlipperRPC listener error]", err);
      }
    }
  }

  _nextId() {
    const id = this._cmdId++;
    if (this._cmdId > 0x7fffffff) this._cmdId = 1;
    return id;
  }

  async getAuthorizedPorts() {
    if (!isWebSerialSupported()) return [];
    const ports = await navigator.serial.getPorts();
    return ports.filter((p) => {
      const info = p.getInfo?.() || {};
      return (
        info.usbVendorId === FLIPPER_USB_VENDOR_ID &&
        info.usbProductId === FLIPPER_USB_PRODUCT_ID
      );
    });
  }

  async requestPort() {
    if (!isWebSerialSupported()) {
      throw new FlipperRpcError(
        "Web Serial API is not supported in this browser. Use Chrome, Brave, Chromium, Edge, or Opera."
      );
    }
    return navigator.serial.requestPort({
      filters: [{ usbVendorId: FLIPPER_USB_VENDOR_ID, usbProductId: FLIPPER_USB_PRODUCT_ID }],
    });
  }

  async connect(port = null) {
    if (this.isConnected && (!port || port === this.port)) {
      return this.deviceInfo();
    }

    let usedAuthorized = false;
    if (!port) {
      const authorized = await this.getAuthorizedPorts();
      if (authorized.length > 0) {
        port = authorized[0];
        usedAuthorized = true;
      } else {
        port = await this.requestPort();
      }
    }

    try {
      return await this._connectToPort(port);
    } catch (err) {
      if (usedAuthorized) {
        // Stale authorized port: let the user explicitly pick the active Flipper port
        const picked = await this.requestPort();
        return await this._connectToPort(picked);
      }
      throw err;
    }
  }

  async _connectToPort(port) {
    await this.disconnect();
    this._closing = false;

    try {
      await Promise.race([
        port.open({ baudRate: 230400, bufferSize: 131072 }),
        new Promise((_, reject) =>
          setTimeout(() => reject(new FlipperRpcError("Timed out opening USB port. Replug Flipper Zero and retry.")), 8000)
        ),
      ]);
    } catch (err) {
      if (err?.name === "InvalidStateError") {
        // Already open
      } else if (err?.name === "NetworkError") {
        throw new FlipperRpcError(
          "Could not open USB port. Close qFlipper / qUnleashed or other tabs connected to the Flipper and retry."
        );
      } else if (err instanceof FlipperRpcError) {
        throw err;
      } else {
        throw new FlipperRpcError(`Failed to open USB port: ${err.message || err}`);
      }
    }

    try {
      await port.setSignals({ dataTerminalReady: true, requestToSend: true });
    } catch {}

    this.port = port;
    this._rx.clear();
    try {
      this._writer = port.writable.getWriter();
      this._reader = port.readable.getReader();
    } catch {
      await this.disconnect();
      throw new FlipperRpcError("USB serial stream is busy. Close other tabs or replug your Flipper Zero.");
    }
    this._startReadLoop();

    try {
      await sleep(110);
      await this._enterRpcSession();
      this._connected = true;
      const info = await this.deviceInfo();
      this._emitConnection(true);
      return info;
    } catch (err) {
      await this.disconnect();
      throw err;
    }
  }

  _startReadLoop() {
    (async () => {
      try {
        while (this._reader) {
          const { value, done } = await this._reader.read();
          if (done) break;
          if (value && value.length > 0) {
            this._rx.push(value);
            this._notifyRx();
          }
        }
      } catch (err) {
        if (!this._closing) {
          this._handleUnexpectedDisconnect(err?.message || "USB connection lost");
        }
      }
    })();
  }

  _notifyRx() {
    if (this._rxWaiters.length === 0) return;
    const waiters = this._rxWaiters.splice(0, this._rxWaiters.length);
    for (const resolve of waiters) resolve();
  }

  _waitForRx(timeoutMs) {
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        const idx = this._rxWaiters.indexOf(done);
        if (idx >= 0) this._rxWaiters.splice(idx, 1);
        done();
      }, timeoutMs);
      this._rxWaiters.push(done);
    });
  }

  async _writeRaw(bytes) {
    if (!this._writer) throw new FlipperRpcError("Flipper is not connected");
    await this._writer.write(bytes);
  }

  async _drainRx(durationMs = 80) {
    const end = performance.now() + durationMs;
    while (performance.now() < end) {
      this._rx.clear();
      await this._waitForRx(Math.max(15, end - performance.now()));
    }
    this._rx.clear();
  }

  async _readUntilMarker(markerStr, timeoutMs = 800) {
    const marker = stringToBytes(markerStr);
    const deadline = performance.now() + timeoutMs;
    while (performance.now() < deadline) {
      const view = this._rx.view();
      const idx = indexOfBytes(view, marker);
      if (idx >= 0) {
        return this._rx.consume(idx + marker.length);
      }
      await this._waitForRx(Math.min(60, deadline - performance.now()));
    }
    return new Uint8Array(0);
  }

  async _enterRpcSession() {
    await this._drainRx(70);
    await this._writeRaw(stringToBytes("\r\n"));
    const banner = await this._readUntilMarker(">:", 650);
    if (banner.length > 0) {
      await this._writeRaw(stringToBytes("start_rpc_session\r"));
      await this._readUntilMarker("\n", 900);
      await sleep(60);
      await this._drainRx(70);
      await this._pingRaw(2000);
      return;
    }

    this._rx.clear();
    try {
      await this._pingRaw(900);
      return;
    } catch {
      await this._drainRx(60);
      await this._writeRaw(stringToBytes("\rstart_rpc_session\r"));
      await this._readUntilMarker("\n", 900);
      await sleep(70);
      await this._drainRx(70);
      await this._pingRaw(2500);
    }
  }

  async _readPacket(timeoutMs = 8000) {
    const deadline = performance.now() + timeoutMs;
    while (true) {
      if (this._rx.length > 0) {
        const view = this._rx.view();
        const lenInfo = decodeVarint(view, 0);
        if (lenInfo) {
          const totalNeeded = lenInfo.nextOffset + lenInfo.value;
          if (view.length >= totalNeeded) {
            this._rx.skip(lenInfo.nextOffset);
            return this._rx.consume(lenInfo.value);
          }
        }
      }
      const rem = deadline - performance.now();
      if (rem <= 0) throw new FlipperRpcError("Timed out waiting for Flipper response");
      if (!this.port || this._closing) throw new FlipperRpcError("USB connection closed");
      await this._waitForRx(Math.min(100, rem));
    }
  }

  async _recvResponses(expectedCid, timeoutMs = 8000) {
    const results = [];
    while (true) {
      const raw = await this._readPacket(timeoutMs);
      const fields = decodeFields(raw);
      const map = new Map();
      for (const f of fields) {
        let arr = map.get(f.field);
        if (!arr) {
          arr = [];
          map.set(f.field, arr);
        }
        arr.push(f.value);
      }

      const cid = map.get(1)?.[0] ?? 0;
      const status = map.get(2)?.[0] ?? 0;
      const hasNext = Boolean(map.get(3)?.[0] ?? 0);

      if (cid !== expectedCid) continue;

      if (status !== COMMAND_STATUS.OK) {
        const name = STATUS_NAMES[status] || `STATUS_${status}`;
        throw new FlipperRpcError(`Flipper RPC error: ${name}`, status);
      }

      results.push(map);
      if (!hasNext) break;
    }
    return results;
  }

  async _pingRaw(timeoutMs = 2000) {
    const cid = this._nextId();
    const payload = fieldBytes(1, stringToBytes("ping"));
    const msg = concatBytes(fieldVarint(1, cid), fieldBytes(5, payload));
    await this._writeRaw(frameMessage(msg));
    await this._recvResponses(cid, timeoutMs);
  }

  _enqueue(fn, priority = 0) {
    const lane = Math.max(0, Math.min(2, priority));
    return new Promise((resolve, reject) => {
      this._queues[lane].push({ fn, resolve, reject });
      this._drainQueue();
    });
  }

  async _drainQueue() {
    if (this._busy) return;
    this._busy = true;
    try {
      while (true) {
        const task =
          this._queues[0].shift() ||
          this._queues[1].shift() ||
          this._queues[2].shift();
        if (!task) break;
        try {
          task.resolve(await task.fn());
        } catch (err) {
          task.reject(err);
        }
      }
    } finally {
      this._busy = false;
    }
  }

  cancelBackgroundTasks() {
    for (const lane of [1, 2]) {
      const pending = this._queues[lane].splice(0, this._queues[lane].length);
      for (const t of pending) {
        t.reject(new FlipperRpcError("Cancelled"));
      }
    }
  }

  async _sendAndRecv(contentField, contentPayload, { timeoutMs = 8000, priority = 0 } = {}) {
    return this._enqueue(async () => {
      if (!this.port || !this._writer) throw new FlipperRpcError("Flipper is not connected");
      const cid = this._nextId();
      const msg = concatBytes(fieldVarint(1, cid), fieldBytes(contentField, contentPayload));
      await this._writeRaw(frameMessage(msg));
      return this._recvResponses(cid, timeoutMs);
    }, priority);
  }

  _handleUnexpectedDisconnect(reason) {
    const wasConnected = this._connected;
    this._connected = false;
    this.cancelBackgroundTasks();
    this._cleanupStreams().catch(() => {});
    if (wasConnected) this._emitConnection(false, reason);
  }

  async _cleanupStreams() {
    this._closing = true;
    try {
      if (this._reader) {
        await this._reader.cancel().catch(() => {});
        this._reader.releaseLock();
      }
    } catch {}
    try {
      if (this._writer) this._writer.releaseLock();
    } catch {}
    this._reader = null;
    this._writer = null;
    const p = this.port;
    this.port = null;
    if (p) {
      try {
        await p.close();
      } catch {}
    }
    this._rx.clear();
    this._notifyRx();
  }

  async disconnect() {
    const wasConnected = this._connected;
    this._connected = false;
    this.cancelBackgroundTasks();
    if (this._writer && !this._closing) {
      try {
        const msg = concatBytes(fieldVarint(1, this._nextId()), fieldBytes(19, new Uint8Array(0)));
        await this._writeRaw(frameMessage(msg));
        await sleep(40);
      } catch {}
    }
    await this._cleanupStreams();
    if (wasConnected) this._emitConnection(false);
  }

  // --- High-level RPC ---

  async ping() {
    return this._sendAndRecv(5, fieldBytes(1, stringToBytes("ping")), { timeoutMs: 2500 });
  }

  async deviceInfo() {
    const responses = await this._sendAndRecv(32, new Uint8Array(0), { timeoutMs: 6000 });
    const info = {};
    for (const map of responses) {
      for (const raw of map.get(33) || []) {
        let key = "";
        let value = "";
        for (const f of decodeFields(raw)) {
          if (f.field === 1) key = bytesToString(f.value);
          else if (f.field === 2) value = bytesToString(f.value);
        }
        if (key) info[key] = value;
      }
    }
    return info;
  }

  async storageInfo(path = "/ext") {
    const responses = await this._sendAndRecv(28, fieldString(1, path), { timeoutMs: 6000 });
    let totalSpace = 0;
    let freeSpace = 0;
    for (const map of responses) {
      for (const raw of map.get(29) || []) {
        for (const f of decodeFields(raw)) {
          if (f.field === 1) totalSpace = Number(f.bigValue ?? f.value);
          else if (f.field === 2) freeSpace = Number(f.bigValue ?? f.value);
        }
      }
    }
    return { totalSpace, freeSpace };
  }

  async listDir(path) {
    const responses = await this._sendAndRecv(7, fieldString(1, path), { timeoutMs: 10000 });
    const entries = [];
    for (const map of responses) {
      for (const listRaw of map.get(8) || []) {
        for (const lf of decodeFields(listRaw)) {
          if (lf.field !== 1) continue;
          let type = 0;
          let name = "";
          let size = 0;
          for (const ff of decodeFields(lf.value)) {
            if (ff.field === 1) type = Number(ff.value);
            else if (ff.field === 2) name = bytesToString(ff.value);
            else if (ff.field === 3) size = Number(ff.value);
          }
          if (name) entries.push({ name, type: type === 1 ? "DIR" : "FILE", size });
        }
      }
    }
    return entries;
  }

  async readFile(path, { priority = 0, timeoutMs = 12000 } = {}) {
    const responses = await this._sendAndRecv(9, fieldString(1, path), { priority, timeoutMs });
    const chunks = [];
    for (const map of responses) {
      for (const readRaw of map.get(10) || []) {
        for (const rf of decodeFields(readRaw)) {
          if (rf.field !== 1) continue;
          for (const ff of decodeFields(rf.value)) {
            if (ff.field === 4) chunks.push(ff.value);
          }
        }
      }
    }
    return concatBytes(...chunks);
  }

  async writeFile(path, data, chunkSize = 1024) {
    return this._enqueue(async () => {
      if (!this.port || !this._writer) throw new FlipperRpcError("Flipper is not connected");
      const cid = this._nextId();
      if (data.length === 0) {
        const fileMsg = fieldBytes(4, new Uint8Array(0));
        const req = concatBytes(fieldString(1, path), fieldBytes(2, fileMsg));
        const msg = concatBytes(fieldVarint(1, cid), fieldBytes(11, req));
        await this._writeRaw(frameMessage(msg));
        await this._recvResponses(cid, 12000);
        return;
      }

      const frames = [];
      let offset = 0;
      while (offset < data.length) {
        const chunk = data.subarray(offset, offset + chunkSize);
        offset += chunk.length;
        const hasNext = offset < data.length;
        const fileMsg = fieldBytes(4, chunk);
        const req = concatBytes(fieldString(1, path), fieldBytes(2, fileMsg));
        const parts = [fieldVarint(1, cid)];
        if (hasNext) parts.push(fieldVarint(3, 1));
        parts.push(fieldBytes(11, req));
        frames.push(frameMessage(concatBytes(...parts)));
      }
      // Write batched frames smoothly
      for (const frame of frames) {
        await this._writeRaw(frame);
      }
      await this._recvResponses(cid, 18000);
    }, 0);
  }

  async mkdir(path) {
    try {
      await this._sendAndRecv(13, fieldString(1, path), { timeoutMs: 6000 });
    } catch (err) {
      if (err instanceof FlipperRpcError && err.status === COMMAND_STATUS.ERROR_STORAGE_EXIST) return;
      throw err;
    }
  }

  async deletePath(path, recursive = true) {
    const parts = [fieldString(1, path)];
    if (recursive) parts.push(fieldVarint(2, 1));
    try {
      await this._sendAndRecv(12, concatBytes(...parts), { timeoutMs: 18000 });
    } catch (err) {
      if (err instanceof FlipperRpcError && err.status === COMMAND_STATUS.ERROR_STORAGE_NOT_EXIST) return;
      throw err;
    }
  }

  async reboot(mode = 0) {
    await this._enqueue(async () => {
      if (!this.port || !this._writer) throw new FlipperRpcError("Flipper is not connected");
      const cid = this._nextId();
      const req = mode !== 0 ? fieldVarint(1, mode) : new Uint8Array(0);
      const msg = concatBytes(fieldVarint(1, cid), fieldBytes(31, req));
      await this._writeRaw(frameMessage(msg));
      await sleep(80);
    }, 0);
    await this.disconnect();
  }

  async discoverAssetPackNames() {
    try {
      const packs = await this.listDir("/ext/asset_packs");
      return packs
        .filter((e) => e.type === "DIR" && !e.name.startsWith("."))
        .map((e) => e.name)
        .sort((a, b) => a.localeCompare(b));
    } catch {
      return [];
    }
  }

  async discoverAnimationRoots() {
    const roots = [{ path: "/ext/dolphin", label: "/ext/dolphin", primary: true }];
    try {
      const packs = await this.listDir("/ext/asset_packs");
      const dirs = packs
        .filter((e) => e.type === "DIR" && !e.name.startsWith("."))
        .sort((a, b) => a.name.localeCompare(b.name));
      for (const pack of dirs) {
        try {
          const sub = await this.listDir(`/ext/asset_packs/${pack.name}`);
          if (sub.some((s) => s.type === "DIR" && s.name === "Anims")) {
            roots.push({
              path: `/ext/asset_packs/${pack.name}/Anims`,
              label: `asset_packs/${pack.name}`,
              primary: false,
            });
          }
        } catch {}
      }
    } catch {}
    return roots;
  }
}

function indexOfBytes(haystack, needle) {
  if (needle.length === 0 || haystack.length < needle.length) return -1;
  outer: for (let i = 0; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}
