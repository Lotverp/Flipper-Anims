import { decodeBm, imageBlobToBm, sanitizeBmForFlipper } from "../codec/bmCodec.js";
import { parseMetaTxt } from "../codec/manifest.js";

export async function scanDirectoryHandle(rootHandle) {
  const collected = [];

  async function walk(dirHandle, prefix) {
    for await (const [name, handle] of dirHandle.entries()) {
      if (name.startsWith(".")) continue;
      if (handle.kind === "file") {
        if (name === "meta.txt" || name.endsWith(".bm") || name.endsWith(".png")) {
          const file = await handle.getFile();
          collected.push({ relPath: `${prefix}${name}`, file });
        }
      } else if (handle.kind === "directory") {
        await walk(handle, `${prefix}${name}/`);
      }
    }
  }

  await walk(rootHandle, `${rootHandle.name}/`);
  return groupFilesIntoPackages(collected);
}

export async function scanDroppedItems(items) {
  const collected = [];

  async function readAllEntries(reader) {
    const all = [];
    while (true) {
      const batch = await new Promise((resolve, reject) =>
        reader.readEntries(resolve, reject)
      );
      if (!batch || batch.length === 0) break;
      all.push(...batch);
    }
    return all;
  }

  async function walkEntry(entry, prefix = "") {
    if (entry.name.startsWith(".")) return;
    if (entry.isFile) {
      if (
        entry.name === "meta.txt" ||
        entry.name.endsWith(".bm") ||
        entry.name.endsWith(".png")
      ) {
        const file = await new Promise((resolve, reject) =>
          entry.file(resolve, reject)
        );
        collected.push({ relPath: `${prefix}${entry.name}`, file });
      }
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      const children = await readAllEntries(reader);
      for (const child of children) {
        await walkEntry(child, `${prefix}${entry.name}/`);
      }
    }
  }

  const entries = [];
  for (const item of items) {
    const entry = item.webkitGetAsEntry?.();
    if (entry) entries.push(entry);
  }
  for (const entry of entries) {
    await walkEntry(entry, "");
  }
  return groupFilesIntoPackages(collected);
}

export async function scanFileList(fileList) {
  const collected = [];
  for (const file of fileList) {
    const relPath = (file.webkitRelativePath || file.name).replace(/\\/g, "/");
    const fname = relPath.split("/").pop() || "";
    if (fname === "meta.txt" || fname.endsWith(".bm") || fname.endsWith(".png")) {
      collected.push({ relPath, file });
    }
  }
  return groupFilesIntoPackages(collected);
}

async function groupFilesIntoPackages(items) {
  const byDir = new Map();

  for (const { relPath, file } of items) {
    const parts = relPath.split("/").filter(Boolean);
    const filename = parts.pop();
    if (!filename) continue;
    const dirKey = parts.join("/") || "CustomAnim";
    if (!byDir.has(dirKey)) byDir.set(dirKey, []);
    byDir.get(dirKey).push({ filename, file });
  }

  const packages = [];
  for (const [dirKey, files] of byDir.entries()) {
    const metaEntry = files.find((f) => f.filename === "meta.txt");
    if (!metaEntry) continue;

    const hasBm = files.some((f) => /^frame_\d+\.bm$/i.test(f.filename));
    const hasPng = files.some((f) => /^frame_\d+\.png$/i.test(f.filename));
    if (!hasBm && !hasPng) continue;

    const metaText = await metaEntry.file.text();
    const meta = parseMetaTxt(metaText);
    const parts = dirKey.split("/").filter(Boolean);
    const name = parts[parts.length - 1] || "CustomAnim";
    const group =
      parts.length >= 2 ? parts.slice(0, Math.min(2, parts.length - 1)).join("/") : "Local";

    const relevantFiles = files.filter((f) =>
      f.filename === "meta.txt" ||
      (hasBm ? f.filename.endsWith(".bm") : f.filename.endsWith(".png"))
    );
    const totalBytes = relevantFiles.reduce((acc, f) => acc + (f.file.size || 0), 0);

    packages.push({
      id: dirKey,
      name,
      group,
      format: hasBm ? "bm" : "png",
      metaText,
      meta,
      rawFiles: relevantFiles,
      totalBytes,
    });
  }

  packages.sort((a, b) => a.name.localeCompare(b.name));
  return packages;
}

export async function decodeLocalPackagePreview(pkg) {
  if (pkg.previewBundle) return pkg.previewBundle;
  const { width, height, frameRate, framesOrder } = pkg.meta;
  const uniqueIndices = [...new Set(framesOrder)];
  const bitmaps = new Map();

  for (const idx of uniqueIndices) {
    if (pkg.format === "bm") {
      const f = pkg.rawFiles.find((x) => x.filename === `frame_${idx}.bm`);
      if (!f) continue;
      const buf = new Uint8Array(await f.file.arrayBuffer());
      bitmaps.set(idx, decodeBm(buf, width, height));
    } else {
      const f = pkg.rawFiles.find((x) => x.filename === `frame_${idx}.png`);
      if (!f) continue;
      const { bm } = await imageBlobToBm(f.file, width, height);
      bitmaps.set(idx, decodeBm(bm, width, height));
    }
  }

  pkg.previewBundle = { width, height, frameRate, framesOrder, bitmaps };
  return pkg.previewBundle;
}

export async function preparePackageForFlipper(pkg) {
  const out = [];
  let repairedCount = 0;
  const sorted = [...pkg.rawFiles].sort((a, b) => a.filename.localeCompare(b.filename));
  for (const { filename, file } of sorted) {
    if (filename === "meta.txt") {
      const bytes = new Uint8Array(await file.arrayBuffer());
      out.push({ filename, bytes });
    } else if (filename.endsWith(".bm")) {
      const raw = new Uint8Array(await file.arrayBuffer());
      const { bytes, repaired } = sanitizeBmForFlipper(raw, pkg.meta.width, pkg.meta.height);
      if (repaired) repairedCount++;
      out.push({ filename, bytes });
    } else if (filename.endsWith(".png")) {
      const { bm } = await imageBlobToBm(file, pkg.meta.width, pkg.meta.height);
      out.push({ filename: filename.replace(/\.png$/i, ".bm"), bytes: bm });
    }
  }
  out.repairedCount = repairedCount;
  return out;
}
