#!/usr/bin/env node
import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = dirname(__dirname);
const SOURCES_PATH = join(ROOT_DIR, "data", "catalog-sources.json");

const NSFW_BLOCKLIST = [
  "pornhub", "hentai", "nsfw", "boob", "tit", "nude", "naked", "sex",
  "assdance", "doxbin", "strip", "ecchi", "ahegao", "penis", "dick",
  "vagina", "butt", "booty", "waifu_lewd", "lewd", "milf", "thicc",
  "onlyfans", "brazzers", "xvideos", "420", "weed", "bong", "blunt",
];

const CATEGORIES = [
  "Gaming",
  "Anime & Manga",
  "Cyber & Hacking",
  "Movies & TV",
  "Memes & Pop",
  "Retro & Pixel Art",
  "Cars & Synthwave",
  "Animals & Characters",
  "Flipper Classics",
];

async function ghJson(url) {
  const headers = {
    "User-Agent": "FlipperAnimsCatalogBuilder",
    Accept: "application/vnd.github+json",
  };
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(url, { headers });
  if (!res.ok) {
    const err = new Error(`GitHub API ${res.status}: ${url}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

function isBlocked(text) {
  const low = text.toLowerCase();
  return NSFW_BLOCKLIST.some((tok) => low.includes(tok));
}

function deleet(text) {
  const map = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t" };
  return text.toLowerCase().replace(/[013457]/g, (c) => map[c]);
}

function classify(name, fullPath, defaultCat, defaultGenre) {
  if (defaultCat && defaultGenre) return [defaultCat, defaultGenre];
  const norm = deleet(`${fullPath} ${name}`);
  const has = (list) => list.some((k) => norm.includes(k));

  if (has(["pokemon", "pikachu", "pkmn", "psyduck", "haunter", "gengar", "charizard", "mew", "eevee", "bulbasaur", "snorlax", "gastly", "squirtle", "veemon"])) return ["Gaming", "Pokemon"];
  if (has(["punchout", "punch-out", "littlemac", "tyson"])) return ["Gaming", "Punch-Out"];
  if (has(["gta", "sanandreas", "vicecity"])) return ["Gaming", "GTA"];
  if (has(["mario", "luigi", "bowser", "peach", "kirby", "kirbs", "zelda", "tloz", "link", "metroid", "samus", "sonic", "sega", "pacman", "pac-man", "tetris", "spaceinvader", "arcade", "nes", "mastersystem", "gameboy", "nintendo", "atari", "pong", "galaga"])) return ["Gaming", "Retro Gaming"];
  if (has(["cyberpunk", "cp77", "arasaka", "militech", "netwatch", "kang_tao", "biotechnica", "kaukaz", "night_corp", "petrochem", "trauma_team", "zetatech", "samurai", "mox", "tyger_claw", "maelstrom", "voodoo_boys", "valentinos", "6th_street", "animals", "barghest", "afterlife", "delamain", "silverhand", "citizensleeper", "citizen_sleeper"])) return ["Gaming", "Cyberpunk & Sci-Fi"];
  if (has(["doom", "halo", "fallout", "vault", "pipboy", "portal", "minecraft", "amongus", "among_us", "undertale", "sans", "hollow", "skyrim", "witcher", "valorant", "csgo", "fnaf", "freddy", "mortal", "streetfighter", "bioshock", "halflife", "elden", "darksouls", "resident", "mrhouse", "dva", "overwatch", "npc", "monopoly"])) return ["Gaming", "Video Games"];

  if (has(["dedsec", "watchdogs", "watch_dogs", "ctos"])) return ["Cyber & Hacking", "Watch Dogs"];
  if (has(["mrrobot", "mr_robot", "fsociety", "elliot"])) return ["Cyber & Hacking", "Mr. Robot"];
  if (has(["digitalrain", "digital_rain", "neochallenge", "neofalling", "neospawn", "neostop", "matrix"])) return ["Cyber & Hacking", "The Matrix"];
  if (has(["dos_virus", "/virus/", "_virus_", "cascade", "elvira", "ambulance", "marseille", "walker", "techno_virus", "skulls_virus"])) return ["Cyber & Hacking", "DOS Viruses"];
  if (has(["cyber", "hack", "terminal", "shell", "linux", "tux", "pwnagotchi", "kali", "anon", "glitch", "skull", "tech", "code", "coding", "binary", "server", "wifi", "rfid", "nfc", "subghz", "phantom", "cyberdolf", "programmer", "hexadecimal", "internet", "fbi_warning", "theansweriszero", "marauder", "cowsay", "hal9000"])) return ["Cyber & Hacking", "Hacking & Tech"];

  if (has(["sf_corporations", "sflogo", "weyland", "tyrell", "omnicorp", "ocp", "umbrella_corp", "soylent", "aperture", "black_mesa", "blue_sun", "rekall", "cyberdyne", "ingen", "encom", "monarch", "trioptimum"])) return ["Movies & TV", "Sci-Fi Corps"];
  if (has(["blackflags", "black_flags", "jolly_roger", "pirate"])) return ["Retro & Pixel Art", "Pirate Flags"];

  if (has(["junji", "ito", "uzumaki", "tomie"])) return ["Anime & Manga", "Horror Manga"];
  if (has(["goku", "gogeta", "roshi", "kamehameha", "dragonball", "dbz"])) return ["Anime & Manga", "Dragon Ball"];
  if (has(["one_piece", "onepiece", "luffy", "lufy", "mugiwara", "sogeking", "op_gear"])) return ["Anime & Manga", "One Piece"];
  if (has(["giorno", "jotaro", "jojo"])) return ["Anime & Manga", "JoJo"];
  if (has(["naruto", "sharingan", "sasuke", "killua", "akira", "gits", "ghost_in_the_shell", "evangelion", "cowboy", "bebop", "bleach", "sailormoon", "sao1", "sao2", "sao3", "seiya", "miku", "hatsune", "badapple", "bad_apple", "touhou", "berserk", "ghibli", "totoro", "whisper_of_the_heart", "spirited", "anime", "manga", "senpai", "otaku", "emilia", "school_days", "jill", "lain", "trigun", "hsdxd", "oni_"])) return ["Anime & Manga", "Anime"];

  if (has(["car", "drift", "bmw", "e39", "911", "porsche", "cadilac", "cadillac", "ferrari", "lambo", "countach", "gtr", "ae86", "initiald", "init_d", "trueno", "rx7", "supra", "lancerevo", "lada", "dragrace", "jdm", "mountaindriving", "80s", "synth", "vapor", "retrowave", "outrun", "sunset", "highway", "delorean", "moto", "bike", "futurecity"])) return ["Cars & Synthwave", "Cars & 80s"];

  if (has(["johnwick", "shelby", "peaky", "bateman", "sigma", "americanpsycho", "psychowalk", "starwars", "a_new_hope", "troopers", "vader", "yoda", "mandalorian", "grogu", "spaceballs", "walle", "batman", "joker", "spiderman", "ironman", "marvel", "rick", "morty", "simpson", "futurama", "bender", "southpark", "spongebob", "mordekay", "rigby", "daria", "elmo", "adventuretime", "gravity", "beavis", "mtv", "breakingbad", "walter", "heisenberg", "blade", "runner", "alien", "predator", "terminator", "scream", "shrek", "bossbaby", "pirate", "disney", "pixar", "looney", "scooby", "garfield", "romanf&f"])) return ["Movies & TV", "Movies & Shows"];

  if (has(["dolphin", "furippa", "flipper", "unleashed", "momentum", "xtreme", "rmcf", "custom_firmwares", "_cfw_", "flippa", "sasquach", "sastv"])) return ["Flipper Classics", "Dolphin"];
  if (has(["meme", "pepe", "doge", "shiba", "nyan", "rickroll", "troll", "chad", "wojak", "stonks", "biden", "trump", "putin", "emenen", "ligma", "bigma", "boykisser", "koby", "kobe", "basketball", "badboy", "raekwon", "discord", "illuminati", "dance", "vibe", "party", "dab", "sus", "bruh", "lol", "catjam", "bongo"])) return ["Memes & Pop", "Memes"];
  if (has(["cat", "kitty", "dog", "pup", "fox", "wolf", "bear", "frog", "duck", "bird", "chicken", "owl", "fish", "shark", "whale", "dino", "deer", "tiger", "dragon", "panda", "bunny", "rabbit", "hamster", "penguin", "monkey", "ape", "rat", "mouse", "bat", "spider", "bee", "butterfly", "octopus", "jellyfish", "crab", "turtle", "ghost", "vampire", "witch", "ninja", "pet"])) return ["Animals & Characters", "Creatures"];

  return ["Retro & Pixel Art", "Pixel Art"];
}

function sanitizeDisplayName(name) {
  const clean = name
    .replace(/_128x\d+$/i, "")
    .replace(/^(L[123]|R[123]|STOPOXY|Haseo)_/, "")
    .replace(/^Kuronons_(?:BlackFlags|CP77MC|CP77|CFW|GITS|Misc|SFlogoLoop|SFlogo|Virus|Citizen_Sleeper|Monopoly)_/i, "")
    .replace(/^Kuronons_/i, "")
    .replace(/[_-]+/g, " ")
    .trim();
  return clean || name;
}

const VARIANT_SUFFIX_RE = /^(.*)_(alt|inv|inversed|inverted|sr)$/i;
const UBIQUITOUS_FRAME_THRESHOLD = 5;
const CROSS_REPO_OVERLAP_MIN_FRAMES = 3;
const CROSS_REPO_OVERLAP_RATIO = 0.5;
const MAX_ZIP_BYTES = 5 * 1024 * 1024;

function gitBlobSha1(buf) {
  return createHash("sha1")
    .update(`blob ${buf.length}\0`)
    .update(buf)
    .digest("hex");
}

function parseZipBuffer(buf) {
  const minPos = Math.max(0, buf.length - 65557);
  let eocdPos = -1;
  for (let p = buf.length - 22; p >= minPos; p--) {
    if (buf.readUInt32LE(p) === 0x06054b50) {
      const commentLen = buf.readUInt16LE(p + 20);
      if (p + 22 + commentLen === buf.length) {
        eocdPos = p;
        break;
      }
    }
  }
  if (eocdPos < 0) throw new Error("Invalid ZIP: EOCD not found");

  const cdSize = buf.readUInt32LE(eocdPos + 12);
  const cdOffset = buf.readUInt32LE(eocdPos + 16);
  const cdEnd = cdOffset + cdSize;
  const entries = new Map();

  let p = cdOffset;
  while (p + 46 <= cdEnd && p + 46 <= buf.length) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compressedSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);

    const name = buf
      .subarray(p + 46, p + 46 + nameLen)
      .toString("utf8")
      .replace(/\\/g, "/");
    p += 46 + nameLen + extraLen + commentLen;

    if (!name || name.endsWith("/")) continue;
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) continue;

    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buf.length) continue;

    const compressed = buf.subarray(dataStart, dataEnd);
    if (method === 0) {
      entries.set(name, compressed);
    } else if (method === 8) {
      entries.set(name, inflateRawSync(compressed));
    }
  }
  return entries;
}

function encodePathSegments(p) {
  return p.split("/").map((seg) => encodeURIComponent(seg)).join("/");
}

async function main() {
  const repos = JSON.parse(await readFile(SOURCES_PATH, "utf8"));
  const candidates = [];
  const shaDocFreq = new Map();
  const repoBaseFrames = new Map();
  const activeSources = [];

  // Pass 1: Collect all candidate animations with per-frame git blob SHAs
  for (const cfg of repos) {
    const owner = cfg.repo.split("/")[0];
    const branch = cfg.branch || "main";
    console.log(`Scanning ${cfg.repo} (${branch})...`);
    let tree;
    try {
      tree = await ghJson(`https://api.github.com/repos/${cfg.repo}/git/trees/${branch}?recursive=1`);
    } catch (err) {
      if (err.status === 404 || err.status === 409) {
        console.warn(`Skipping unavailable repo ${cfg.repo} (${err.status})`);
        continue;
      }
      throw err;
    }
    activeSources.push(cfg.repo);

    const byDir = new Map();
    const sizeByDir = new Map();

    for (const node of tree.tree || []) {
      if (node.type !== "blob") continue;
      const slash = node.path.lastIndexOf("/");
      if (slash < 0 && !cfg.allowRoot) continue;
      const dir = slash >= 0 ? node.path.slice(0, slash) : "";
      const fn = slash >= 0 ? node.path.slice(slash + 1) : node.path;

      if (!byDir.has(dir)) byDir.set(dir, new Map());
      byDir.get(dir).set(fn, node.sha || "");
      if (fn === "meta.txt" || fn.endsWith(".bm") || (cfg.allowPng && /^frame_\d+\.png$/i.test(fn))) {
        sizeByDir.set(dir, (sizeByDir.get(dir) || 0) + (node.size || 0));
      }
    }

    for (const [dir, fileShas] of [...byDir.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      if (cfg.pathPrefix && dir !== cfg.pathPrefix && !dir.startsWith(`${cfg.pathPrefix}/`)) continue;
      const hasBm = fileShas.has("frame_0.bm");
      const hasPng = !hasBm && cfg.allowPng && fileShas.has("frame_0.png");
      if (!fileShas.has("meta.txt") || (!hasBm && !hasPng)) continue;
      const animName = dir ? dir.split("/").pop() : (cfg.rootName || cfg.repo.split("/")[1]);
      if (/^lvl_\d+$/i.test(animName) && dir.toLowerCase().includes("boykisser")) continue;
      if (isBlocked(`${dir}/${animName}`)) continue;

      const frameRe = hasBm ? /^frame_\d+\.bm$/ : /^frame_\d+\.png$/;
      const bmFiles = [...fileShas.keys()]
        .filter((fn) => frameRe.test(fn))
        .sort((a, b) => parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10));
      if (bmFiles.length === 0) continue;

      const frameShas = bmFiles.map((fn) => fileShas.get(fn));
      const uniqueShas = new Set(frameShas.filter(Boolean));
      for (const sha of uniqueShas) {
        shaDocFreq.set(sha, (shaDocFreq.get(sha) || 0) + 1);
      }

      const lowerName = animName.toLowerCase();
      if (!VARIANT_SUFFIX_RE.test(lowerName)) {
        const baseKey = `${cfg.repo}\0${lowerName}`;
        if (!repoBaseFrames.has(baseKey)) repoBaseFrames.set(baseKey, new Set());
        repoBaseFrames.get(baseKey).add(bmFiles.length);
      }

      candidates.push({
        cfg,
        owner,
        branch,
        dir,
        animName,
        lowerName,
        bmFiles,
        frameShas,
        shaSeqKey: frameShas.join(","),
        uniqueShas,
        sizeBytes: sizeByDir.get(dir) || 0,
      });
    }

    if (cfg.scanZips) {
      const zipNodes = (tree.tree || [])
        .filter((node) => {
          if (node.type !== "blob" || !node.path.toLowerCase().endsWith(".zip")) return false;
          if ((node.size || 0) > MAX_ZIP_BYTES) return false;
          if (cfg.pathPrefix && node.path !== cfg.pathPrefix && !node.path.startsWith(`${cfg.pathPrefix}/`)) {
            return false;
          }
          return true;
        })
        .sort((a, b) => {
          const aIndiv = a.path.includes("Animation_ZIP_files") ? 0 : 1;
          const bIndiv = b.path.includes("Animation_ZIP_files") ? 0 : 1;
          return aIndiv - bIndiv || a.path.localeCompare(b.path);
        });

      for (const zipNode of zipNodes) {
        const zipUrl = `https://raw.githubusercontent.com/${cfg.repo}/${branch}/${encodePathSegments(zipNode.path)}`;
        let zipBuf;
        try {
          const res = await fetch(zipUrl, { headers: { "User-Agent": "FlipperAnimsCatalogBuilder" } });
          if (!res.ok) {
            console.warn(`Skipping ZIP ${zipNode.path} (HTTP ${res.status})`);
            continue;
          }
          zipBuf = Buffer.from(await res.arrayBuffer());
        } catch (err) {
          console.warn(`Skipping ZIP ${zipNode.path} (${err.message})`);
          continue;
        }

        let entries;
        try {
          entries = parseZipBuffer(zipBuf);
        } catch (err) {
          console.warn(`Failed to parse ZIP ${zipNode.path}: ${err.message}`);
          continue;
        }

        const zipByDir = new Map();
        const zipSizeByDir = new Map();
        for (const [entryPath, data] of entries.entries()) {
          if (!entryPath.includes("/")) continue;
          const slash = entryPath.lastIndexOf("/");
          const zDir = entryPath.slice(0, slash);
          const fn = entryPath.slice(slash + 1);
          if (!zipByDir.has(zDir)) zipByDir.set(zDir, new Map());
          if (fn === "meta.txt" || fn.endsWith(".bm") || /^frame_\d+\.png$/i.test(fn)) {
            zipByDir.get(zDir).set(fn, gitBlobSha1(data));
            zipSizeByDir.set(zDir, (zipSizeByDir.get(zDir) || 0) + data.length);
          }
        }

        for (const [zDir, fileShas] of [...zipByDir.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
          const hasBm = fileShas.has("frame_0.bm");
          const hasPng = !hasBm && fileShas.has("frame_0.png");
          if (!fileShas.has("meta.txt") || (!hasBm && !hasPng)) continue;
          const animName = zDir.split("/").pop();
          const fullDir = `${zipNode.path}!${zDir}`;
          if (isBlocked(`${fullDir}/${animName}`)) continue;

          const frameRe = hasBm ? /^frame_\d+\.bm$/ : /^frame_\d+\.png$/;
          const bmFiles = [...fileShas.keys()]
            .filter((fn) => frameRe.test(fn))
            .sort((a, b) => parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10));
          if (bmFiles.length === 0) continue;

          const frameShas = bmFiles.map((fn) => fileShas.get(fn));
          const uniqueShas = new Set(frameShas.filter(Boolean));
          for (const sha of uniqueShas) {
            shaDocFreq.set(sha, (shaDocFreq.get(sha) || 0) + 1);
          }

          const lowerName = animName.toLowerCase();
          if (!VARIANT_SUFFIX_RE.test(lowerName)) {
            const baseKey = `${cfg.repo}\0${lowerName}`;
            if (!repoBaseFrames.has(baseKey)) repoBaseFrames.set(baseKey, new Set());
            repoBaseFrames.get(baseKey).add(bmFiles.length);
          }

          candidates.push({
            cfg,
            owner,
            branch,
            dir: fullDir,
            zipUrl,
            zipDir: zDir,
            animName,
            lowerName,
            bmFiles,
            frameShas,
            shaSeqKey: frameShas.join(","),
            uniqueShas,
            sizeBytes: zipSizeByDir.get(zDir) || 0,
          });
        }
      }
    }
  }

  const ubiquitousShas = new Set(
    [...shaDocFreq.entries()]
      .filter(([, count]) => count > UBIQUITOUS_FRAME_THRESHOLD)
      .map(([sha]) => sha)
  );

  // Pass 2: Deduplicate exact frame-SHA matches, same-repo near-identical variants,
  // duplicate folder names, and high cross-repo frame-SHA overlaps
  const items = [];
  const seenNames = new Set();
  const seenExactShaSeqs = new Set();
  const keptBySha = new Map();

  for (const c of candidates) {
    if (seenExactShaSeqs.has(c.shaSeqKey)) continue;

    const variantMatch = c.lowerName.match(VARIANT_SUFFIX_RE);
    if (variantMatch && !c.cfg.keepVariants) {
      const baseFrames = repoBaseFrames.get(`${c.cfg.repo}\0${variantMatch[1]}`);
      if (baseFrames && baseFrames.has(c.bmFiles.length)) {
        seenExactShaSeqs.add(c.shaSeqKey);
        continue;
      }
    }

    if (seenNames.has(c.lowerName)) {
      seenExactShaSeqs.add(c.shaSeqKey);
      continue;
    }

    const nonUbiquitous = [...c.uniqueShas].filter((sha) => !ubiquitousShas.has(sha));
    if (nonUbiquitous.length >= CROSS_REPO_OVERLAP_MIN_FRAMES) {
      const overlapCounts = new Map();
      for (const sha of nonUbiquitous) {
        for (const prev of keptBySha.get(sha) || []) {
          if (prev.repo !== c.cfg.repo) {
            overlapCounts.set(prev.id, (overlapCounts.get(prev.id) || 0) + 1);
          }
        }
      }
      let isCrossRepoNearDup = false;
      for (const count of overlapCounts.values()) {
        if (count >= CROSS_REPO_OVERLAP_MIN_FRAMES && count / nonUbiquitous.length >= CROSS_REPO_OVERLAP_RATIO) {
          isCrossRepoNearDup = true;
          break;
        }
      }
      if (isCrossRepoNearDup) {
        seenExactShaSeqs.add(c.shaSeqKey);
        continue;
      }
    }

    seenNames.add(c.lowerName);
    seenExactShaSeqs.add(c.shaSeqKey);

    const [category, genre] = classify(c.animName, c.dir, c.cfg.defaultCat, c.cfg.defaultGenre);
    const item = {
      id: `${c.cfg.repo}:${c.dir || c.animName}`,
      name: c.animName,
      title: sanitizeDisplayName(c.animName),
      category,
      genre,
      author: c.owner,
      repo: c.cfg.repo,
      ...(c.zipUrl
        ? { zipUrl: c.zipUrl, zipDir: c.zipDir }
        : { rawBase: `https://raw.githubusercontent.com/${c.cfg.repo}/${c.branch}${c.dir ? `/${encodePathSegments(c.dir)}` : ""}` }),
      frameCount: c.bmFiles.length,
      sizeBytes: c.sizeBytes,
      files: ["meta.txt", ...c.bmFiles],
    };

    for (const sha of nonUbiquitous) {
      if (!keptBySha.has(sha)) keptBySha.set(sha, []);
      keptBySha.get(sha).push(item);
    }
    items.push(item);
  }

  items.sort((a, b) =>
    a.category.localeCompare(b.category) ||
    a.genre.localeCompare(b.genre) ||
    a.title.localeCompare(b.title)
  );

  const outDir = join(ROOT_DIR, "data");
  await mkdir(outDir, { recursive: true });
  const outPath = join(outDir, "store-catalog.json");

  const payload = {
    version: 1,
    count: items.length,
    categories: CATEGORIES.filter((c) => items.some((i) => i.category === c)),
    sources: activeSources,
    items,
  };

  await writeFile(outPath, JSON.stringify(payload), "utf8");
  const info = await stat(outPath);
  console.log(`Wrote ${items.length} animations from ${activeSources.length} repos to ${outPath} (${Math.round(info.size / 1024)} KB)`);

  // Keep static fallback counters in index.html in sync
  const indexPath = join(ROOT_DIR, "index.html");
  const html = await readFile(indexPath, "utf8");
  const updatedHtml = html
    .replace(/(<span id="navStoreCount" class="nav-badge">)\d+(<\/span>)/, `$1${items.length}$2`)
    .replace(/(<span id="storeCountLabel" class="tag">)\d+ animations(<\/span>)/, `$1${items.length} animations$2`);
  if (updatedHtml !== html) {
    await writeFile(indexPath, updatedHtml, "utf8");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
