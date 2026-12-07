export const MAX_ANIMATION_WEIGHT = 255;
export const MAX_ANIMATION_DURATION = 65535;

export function parseMetaTxt(text) {
  const meta = {
    width: 128,
    height: 64,
    frameRate: 4,
    framesOrder: [0],
    duration: 3600,
    activeCooldown: 0,
    hasMeta: true,
    raw: text,
  };

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const sep = line.indexOf(":");
    if (sep < 0) continue;

    const key = line.slice(0, sep).trim();
    const val = line.slice(sep + 1).trim();

    if (key === "Width") {
      const n = parseInt(val, 10);
      if (Number.isFinite(n) && n > 0 && n <= 128) meta.width = n;
    } else if (key === "Height") {
      const n = parseInt(val, 10);
      if (Number.isFinite(n) && n > 0 && n <= 64) meta.height = n;
    } else if (key === "Frame rate") {
      const n = parseInt(val, 10);
      if (Number.isFinite(n) && n > 0) meta.frameRate = n;
    } else if (key === "Duration") {
      const n = parseInt(val, 10);
      if (Number.isFinite(n)) meta.duration = n;
    } else if (key === "Active cooldown") {
      const n = parseInt(val, 10);
      if (Number.isFinite(n)) meta.activeCooldown = n;
    } else if (key === "Frames order") {
      const order = val
        .split(/\s+/)
        .map((tok) => parseInt(tok, 10))
        .filter((n) => Number.isFinite(n) && n >= 0);
      if (order.length > 0) meta.framesOrder = order;
    }
  }

  return meta;
}

export function parseManifestTxt(text) {
  const entries = new Map();
  let current = null;

  const flush = () => {
    if (current && current.name) {
      entries.set(current.name, {
        minButthurt: current.minButthurt ?? 0,
        maxButthurt: current.maxButthurt ?? 14,
        minLevel: current.minLevel ?? 1,
        maxLevel: current.maxLevel ?? 30,
        weight: current.weight ?? 8,
      });
    }
  };

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const sep = line.indexOf(":");
    if (sep < 0) continue;

    const key = line.slice(0, sep).trim();
    const val = line.slice(sep + 1).trim();

    if (key === "Name") {
      flush();
      current = { name: val };
    } else if (current) {
      const n = parseInt(val, 10);
      if (!Number.isFinite(n)) continue;
      if (key === "Min butthurt") current.minButthurt = n;
      else if (key === "Max butthurt") current.maxButthurt = n;
      else if (key === "Min level") current.minLevel = n;
      else if (key === "Max level") current.maxLevel = n;
      else if (key === "Weight") current.weight = n;
    }
  }
  flush();
  return entries;
}

export function buildManifestTxt(animations) {
  const lines = [
    "Filetype: Flipper Animation Manifest",
    "Version: 1",
  ];

  for (const anim of animations) {
    if (!anim.active) continue;
    lines.push(
      "",
      `Name: ${anim.name}`,
      `Min butthurt: ${clampInt(anim.minButthurt, 0, 14, 0)}`,
      `Max butthurt: ${clampInt(anim.maxButthurt, 0, 14, 14)}`,
      `Min level: ${clampInt(anim.minLevel, 0, 30, 0)}`,
      `Max level: ${clampInt(anim.maxLevel, 0, 30, 30)}`,
      `Weight: ${clampInt(anim.weight, 0, MAX_ANIMATION_WEIGHT, 8)}`
    );
  }

  lines.push("");
  return lines.join("\n");
}

export function boostWeightsForInternalSuppression(animations) {
  const groups = new Map();
  for (const a of animations) {
    const key = a.root || "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(a);
  }

  let changed = 0;
  for (const list of groups.values()) {
    const activePositive = list.filter((a) => a.active && Number(a.weight) > 0);
    if (activePositive.length === 0) continue;
    const maxW = Math.max(...activePositive.map((a) => Number(a.weight)));
    if (maxW <= 0 || maxW >= MAX_ANIMATION_WEIGHT) continue;

    const scale = MAX_ANIMATION_WEIGHT / maxW;
    for (const a of activePositive) {
      const next = Math.max(1, Math.min(MAX_ANIMATION_WEIGHT, Math.round(Number(a.weight) * scale)));
      if (next !== Number(a.weight)) {
        a.weight = next;
        changed++;
      }
    }
  }
  return changed;
}

export function buildMetaTxt({
  width = 128,
  height = 64,
  frameCount = 1,
  frameRate = 6,
  duration = 3600,
} = {}) {
  const count = Math.max(1, Math.round(Number(frameCount) || 1));
  const fps = Math.max(1, Math.min(30, Math.round(Number(frameRate) || 6)));
  const dur = Math.max(1, Math.min(MAX_ANIMATION_DURATION, Math.round(Number(duration) || 3600)));
  const order = Array.from({ length: count }, (_, i) => i).join(" ");

  return [
    "Filetype: Flipper Animation",
    "Version: 1",
    "",
    `Width: ${width}`,
    `Height: ${height}`,
    `Passive frames: ${count}`,
    "Active frames: 0",
    `Frames order: ${order}`,
    "Active cycles: 0",
    `Frame rate: ${fps}`,
    `Duration: ${dur}`,
    "Active cooldown: 0",
    "",
    "Bubble slots: 0",
    "",
  ].join("\n");
}

export function updateMetaDuration(metaText, durationSeconds) {
  const sec = Math.max(1, Math.min(MAX_ANIMATION_DURATION, Math.round(Number(durationSeconds) || 3600)));
  const eol = metaText.includes("\r\n") ? "\r\n" : "\n";

  if (/^Duration:\s*[^\r\n]*/m.test(metaText)) {
    return metaText.replace(/^Duration:\s*[^\r\n]*/m, `Duration: ${sec}`);
  }
  if (/^Frame rate:\s*[^\r\n]*/m.test(metaText)) {
    return metaText.replace(
      /^(Frame rate:\s*[^\r\n]*)/m,
      `$1${eol}Duration: ${sec}`
    );
  }
  const suffix = metaText.endsWith("\n") ? "" : eol;
  return `${metaText}${suffix}Duration: ${sec}${eol}`;
}

function clampInt(val, min, max, fallback) {
  const n = parseInt(val, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export const SYSTEM_ANIMATION_NAMES = new Set([
  // Official Flipper Zero firmware (/ext/dolphin)
  "l1_waves_128x50",
  "l1_laptop_128x51",
  "l1_sleep_128x64",
  "l1_recording_128x51",
  "l1_furippa1_128x64",
  "l1_read_books_128x64",
  "l1_cry_128x64",
  "l1_boxing_128x64",
  "l1_mad_fist_128x64",
  "l1_mods_128x64",
  "l1_painting_128x64",
  "l1_leaving_sad_128x64",
  "l1_senpai_128x64",
  "l1_kaiju_128x64",
  "l1_my_dude_128x64",
  "l2_wake_up_128x64",
  "l2_furippa2_128x64",
  "l2_hacking_pc_128x64",
  "l2_soldering_128x64",
  "l2_dj_128x64",
  "l3_furippa3_128x64",
  "l3_hijack_radio_128x64",
  "l3_lab_research_128x54",
  "l1_sad_song_128x64",
  "l2_coding_in_the_shell_128x64",
  "l2_secret_door_128x64",
  "l3_freedom_2_dolphins_128x64",
  "l1_akira_128x64",
  "l3_intruder_alert_128x64",
  "l1_procrastinating_128x64",
  "l1_showtime_128x64",
  "l1_doom_128x64",
  // Momentum firmware extras
  "l1_tv_128x47",
  "l1_3d_printing_128x64",
  "l1_wardriving_128x64",
  // Unleashed firmware extras
  "l3_fireplace_128x64",
  "l2_flippercity_128x64",
  "l3_flippermustache_128x64",
  "l1_happy_holidays_128x64",
  "l1_sleigh_ride_128x64",
  "l1_new_year_128x64",
  "l1_halloween_128x64",
]);

export function isSystemAnimation(name) {
  return SYSTEM_ANIMATION_NAMES.has(String(name || "").toLowerCase());
}
