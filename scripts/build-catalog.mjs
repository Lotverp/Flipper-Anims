#!/usr/bin/env node
import { mkdir, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = dirname(__dirname);

const REPOS = [
  { repo: "WillyJL/Flipper-WatchDogs-AssetPack", branch: "main", defaultCat: "Cyber & Hacking", defaultGenre: "Watch Dogs" },
  { repo: "naisatoh/Psyduck-Asset-Pack", branch: "main", defaultCat: "Gaming", defaultGenre: "Pokemon" },
  { repo: "int0xmonkey/Haunter-Asset-Pack", branch: "main", defaultCat: "Gaming", defaultGenre: "Pokemon" },
  { repo: "evillero/GTA-Asset-Pack", branch: "main", defaultCat: "Gaming", defaultGenre: "GTA" },
  { repo: "Haseosama/FZ_Animations", branch: "main" },
  { repo: "stopoxy/FZAnimations", branch: "main" },
  { repo: "DoobTheGoober/FlipperZeroAnimation", branch: "main" },
  { repo: "Kf637/Animations-for-Flipper-Zero", branch: "main" },
  { repo: "mnenkov/flipper-zero-animations", branch: "main" },
];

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
  const res = await fetch(url, {
    headers: {
      "User-Agent": "FlipperAnimsCatalogBuilder",
      Accept: "application/vnd.github+json",
    },
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status}: ${url}`);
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
  if (has(["doom", "halo", "fallout", "vault", "pipboy", "portal", "minecraft", "amongus", "among_us", "undertale", "sans", "hollow", "skyrim", "witcher", "cyberpunk", "valorant", "csgo", "fnaf", "freddy", "mortal", "streetfighter", "bioshock", "halflife", "elden", "darksouls", "resident", "mrhouse", "dva", "overwatch", "npc"])) return ["Gaming", "Video Games"];

  if (has(["dedsec", "watchdogs", "watch_dogs", "ctos"])) return ["Cyber & Hacking", "Watch Dogs"];
  if (has(["mrrobot", "mr_robot", "fsociety", "elliot"])) return ["Cyber & Hacking", "Mr. Robot"];
  if (has(["digitalrain", "digital_rain", "neochallenge", "neofalling", "neospawn", "neostop", "matrix"])) return ["Cyber & Hacking", "The Matrix"];
  if (has(["cyber", "hack", "terminal", "shell", "linux", "tux", "pwnagotchi", "kali", "anon", "glitch", "skull", "tech", "code", "coding", "binary", "server", "wifi", "rfid", "nfc", "subghz", "phantom", "cyberdolf", "programmer", "hexadecimal", "internet", "fbi_warning", "theansweriszero"])) return ["Cyber & Hacking", "Hacking & Tech"];

  if (has(["junji", "ito", "uzumaki", "tomie"])) return ["Anime & Manga", "Horror Manga"];
  if (has(["goku", "gogeta", "roshi", "kamehameha", "dragonball", "dbz"])) return ["Anime & Manga", "Dragon Ball"];
  if (has(["one_piece", "onepiece", "luffy", "lufy", "mugiwara", "sogeking", "op_gear"])) return ["Anime & Manga", "One Piece"];
  if (has(["giorno", "jotaro", "jojo"])) return ["Anime & Manga", "JoJo"];
  if (has(["naruto", "sharingan", "sasuke", "killua", "akira", "gits", "ghost_in_the_shell", "evangelion", "cowboy", "bebop", "bleach", "sailormoon", "sao1", "sao2", "sao3", "seiya", "miku", "hatsune", "badapple", "bad_apple", "touhou", "berserk", "ghibli", "totoro", "whisper_of_the_heart", "spirited", "anime", "manga", "senpai", "otaku", "emilia", "school_days", "jill", "lain", "trigun", "hsdxd", "oni_"])) return ["Anime & Manga", "Anime"];

  if (has(["car", "drift", "bmw", "e39", "911", "porsche", "cadilac", "cadillac", "ferrari", "lambo", "countach", "gtr", "ae86", "initiald", "init_d", "trueno", "rx7", "supra", "lancerevo", "lada", "dragrace", "jdm", "mountaindriving", "80s", "synth", "vapor", "retrowave", "outrun", "sunset", "highway", "delorean", "moto", "bike", "futurecity"])) return ["Cars & Synthwave", "Cars & 80s"];

  if (has(["johnwick", "shelby", "peaky", "bateman", "sigma", "americanpsycho", "psychowalk", "starwars", "a_new_hope", "troopers", "vader", "yoda", "mandalorian", "grogu", "spaceballs", "walle", "batman", "joker", "spiderman", "ironman", "marvel", "rick", "morty", "simpson", "futurama", "bender", "southpark", "spongebob", "mordekay", "rigby", "daria", "elmo", "adventuretime", "gravity", "beavis", "mtv", "breakingbad", "walter", "heisenberg", "blade", "runner", "alien", "predator", "terminator", "scream", "shrek", "bossbaby", "pirate", "disney", "pixar", "looney", "scooby", "garfield", "romanf&f"])) return ["Movies & TV", "Movies & Shows"];

  if (has(["dolphin", "furippa", "flipper", "unleashed", "momentum", "xtreme", "rmcf"])) return ["Flipper Classics", "Dolphin"];
  if (has(["meme", "pepe", "doge", "shiba", "nyan", "rickroll", "troll", "chad", "wojak", "stonks", "biden", "trump", "putin", "emenen", "ligma", "bigma", "boykisser", "koby", "kobe", "basketball", "badboy", "raekwon", "discord", "illuminati", "dance", "vibe", "party", "dab", "sus", "bruh", "lol", "catjam", "bongo"])) return ["Memes & Pop", "Memes"];
  if (has(["cat", "kitty", "dog", "pup", "fox", "wolf", "bear", "frog", "duck", "bird", "chicken", "owl", "fish", "shark", "whale", "dino", "deer", "tiger", "dragon", "panda", "bunny", "rabbit", "hamster", "penguin", "monkey", "ape", "rat", "mouse", "bat", "spider", "bee", "butterfly", "octopus", "jellyfish", "crab", "turtle", "ghost", "vampire", "witch", "ninja", "pet"])) return ["Animals & Characters", "Creatures"];

  return ["Retro & Pixel Art", "Pixel Art"];
}

function sanitizeDisplayName(name) {
  const clean = name
    .replace(/_128x\d+$/i, "")
    .replace(/^(L[123]|R[123]|STOPOXY|Haseo)_/, "")
    .replace(/[_-]+/g, " ")
    .trim();
  return clean || name;
}

async function main() {
  const items = [];
  const seenNames = new Set();

  for (const cfg of REPOS) {
    const owner = cfg.repo.split("/")[0];
    console.log(`Scanning ${cfg.repo} (${cfg.branch})...`);
    const tree = await ghJson(`https://api.github.com/repos/${cfg.repo}/git/trees/${cfg.branch}?recursive=1`);

    const byDir = new Map();
    const sizeByDir = new Map();

    for (const node of tree.tree || []) {
      if (node.type !== "blob" || !node.path.includes("/")) continue;
      const slash = node.path.lastIndexOf("/");
      const dir = node.path.slice(0, slash);
      const fn = node.path.slice(slash + 1);

      if (!byDir.has(dir)) byDir.set(dir, []);
      byDir.get(dir).push(fn);
      if (fn === "meta.txt" || fn.endsWith(".bm")) {
        sizeByDir.set(dir, (sizeByDir.get(dir) || 0) + (node.size || 0));
      }
    }

    for (const [dir, fns] of [...byDir.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      if (!fns.includes("meta.txt") || !fns.includes("frame_0.bm")) continue;
      const animName = dir.split("/").pop();
      if (/^lvl_\d+$/i.test(animName) && dir.toLowerCase().includes("boykisser")) continue;
      if (isBlocked(`${dir}/${animName}`)) continue;

      const dedupeKey = animName.toLowerCase();
      if (seenNames.has(dedupeKey)) continue;
      seenNames.add(dedupeKey);

      const bmFiles = fns
        .filter((fn) => /^frame_\d+\.bm$/.test(fn))
        .sort((a, b) => parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10));
      if (bmFiles.length === 0) continue;

      const [category, genre] = classify(animName, dir, cfg.defaultCat, cfg.defaultGenre);
      const encodedDir = dir.split("/").map((seg) => encodeURIComponent(seg)).join("/");

      items.push({
        id: `${cfg.repo}:${dir}`,
        name: animName,
        title: sanitizeDisplayName(animName),
        category,
        genre,
        author: owner,
        repo: cfg.repo,
        rawBase: `https://raw.githubusercontent.com/${cfg.repo}/${cfg.branch}/${encodedDir}`,
        frameCount: bmFiles.length,
        sizeBytes: sizeByDir.get(dir) || 0,
        files: ["meta.txt", ...bmFiles],
      });
    }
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
    sources: REPOS.map((r) => r.repo),
    items,
  };

  await writeFile(outPath, JSON.stringify(payload), "utf8");
  const info = await stat(outPath);
  console.log(`Wrote ${items.length} animations to ${outPath} (${Math.round(info.size / 1024)} KB)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
