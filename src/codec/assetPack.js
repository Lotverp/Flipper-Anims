import { buildManifestTxt, MAX_ANIMATION_WEIGHT } from "./manifest.js";
import { buildZip } from "./zipBuilder.js";
import { stringToBytes } from "../protocol/protobuf.js";

/**
 * Sanitize an Asset Pack folder name for Flipper Zero (/ext/asset_packs/<name>).
 */
export function sanitizePackName(raw, fallback = "Custom_Anims") {
  const cleaned = String(raw || "")
    .trim()
    .replace(/\s+/g, "_")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 32);
  return cleaned || fallback;
}

/**
 * Build a ready-to-install Flipper Zero Asset Pack ZIP containing multiple
 * animations under `<packName>/Anims/` with a generated `manifest.txt`.
 *
 * @param {string} packName
 * @param {Array<{name: string, files: Array<{filename: string, bytes: Uint8Array}>, minButthurt?: number, maxButthurt?: number, minLevel?: number, maxLevel?: number, weight?: number}>} animPackages
 */
export function buildAnimsAssetPackZip(packName, animPackages) {
  const safePackName = sanitizePackName(packName);
  const manifestEntries = animPackages.map((pkg) => ({
    name: pkg.name,
    active: true,
    minButthurt: pkg.minButthurt ?? 0,
    maxButthurt: pkg.maxButthurt ?? 14,
    minLevel: pkg.minLevel ?? 0,
    maxLevel: pkg.maxLevel ?? 30,
    weight: pkg.weight ?? MAX_ANIMATION_WEIGHT,
  }));

  const manifestText = buildManifestTxt(manifestEntries);
  const manifestBytes = stringToBytes(manifestText);

  const entries = [
    {
      path: `${safePackName}/Anims/manifest.txt`,
      bytes: manifestBytes,
    },
  ];

  let totalBytes = manifestBytes.length;
  for (const pkg of animPackages) {
    for (const f of pkg.files) {
      totalBytes += f.bytes.length;
      entries.push({
        path: `${safePackName}/Anims/${pkg.name}/${f.filename}`,
        bytes: f.bytes,
      });
    }
  }

  const zipBytes = buildZip(entries);
  return {
    packName: safePackName,
    filename: `${safePackName}_Anims.zip`,
    zipBytes,
    totalBytes,
    manifestText,
  };
}
