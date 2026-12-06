# Flipper Anims

A fast, browser-native **Flipper Zero** animation manager and community animation catalog powered by the **Web Serial API** and Flipper's native **Protobuf RPC** protocol.

Runs **100% client-side** in your browser — no backend server, no installation, and no data leaves your machine.

**Live Web App (GitHub Pages):** **[https://lotverp.github.io/Flipper-Anims/](https://lotverp.github.io/Flipper-Anims/)**

---

## Quick Start

1. Close **qFlipper** or **qUnleashed** so the USB serial port is free.
2. Connect your Flipper Zero to your computer via USB cable.
3. Open **[lotverp.github.io/Flipper-Anims](https://lotverp.github.io/Flipper-Anims/)** in a Chromium-based browser (**Chrome**, **Brave**, **Chromium**, **Edge**, or **Opera**).
4. Click **Connect USB device** and authorize your Flipper Zero (only required once — future visits reconnect automatically).
5. Manage your animations, then click **Save manifest** and **Reboot to apply changes**.

---

## Key Features

### 1. Direct USB Serial RPC & Multi-Folder View
- Connects directly to Flipper Zero (`VID 0x0483 / PID 0x5740`) over Web Serial with automatic hot-plug reconnection.
- Automatically discovers `/ext/dolphin` and any `/ext/asset_packs/*/Anims` directories, displaying device name, firmware version, and free microSD space.
- Defaults to **ALL (every folder)** so you can browse and manage animations across all directories in one unified grid, or switch to a specific folder from the dropdown.

### 2. Progressive Live OLED Previews
- Decodes raw (`0x00`) and Heatshrink LZSS compressed (`0x01`) `.bm` bitmaps natively in JavaScript and renders them on pixel-accurate `128×64` Flipper OLED canvases.
- Two-phase priority streaming loads `frame_0.bm` first for immediate visual feedback, then streams remaining frames in the background.
- Persists decoded frames in **IndexedDB** so repeat loads are instantaneous.

### 3. Full Animation & Manifest Control
- **Enable / Disable:** Toggle any animation in or out of `manifest.txt` with instant visual feedback.
- **Weight (`0–14`):** Adjust the relative probability of each animation appearing in the Flipper's rotation using the inline slider.
- **Inspector Modal:** Click any OLED preview to open a zoomed player (`Play`/`Pause`) and edit `Min/Max level (0–30)`, `Min/Max butthurt (0–14)`, `Weight`, and `Cycle duration (1–86400s)` with quick presets (`5s`–`1h`).
- **System Animations Filter & Cleanup:** Filter stock firmware animations (`Official`, `Momentum`, `Unleashed`) via the **System** tab and remove all reinstalled stock animations from the SD card in one click (**Delete all system** or **Actions ▾ → Delete all system animations...**).
- **Bulk Actions:** Enable/disable all visible animations, set levels `0–30` and butthurt `0–14` or a uniform weight for all animations, and preview, copy, or download `manifest.txt`.
- **Crash-Risk Detection & Auto-Repair:** Detects oversized or corrupt `.bm` frames (`>1028 B`) that can trigger `furi_check` crashes on Flipper Zero and repairs them directly on the SD card.
- **Smart Save & Reboot:** Unsaved changes are tracked in a floating bottom dock; after writing to the SD card, **Reboot to apply changes** appears so you can apply updates in one click.

### 4. Cycle Interval, Permanent Pin & Instant Apply
- **Cycle Interval (Seconds & Presets):** Choose quick presets (`5 sec`, `10 sec`, `15 sec`, `30 sec`, `1 min`–`1 hour`) or enter any custom value in seconds (`1–86400`) inline to update `Duration` in `meta.txt`. Applies to selected animations when a selection is active, or to all active animations otherwise.
- **Set Permanent (Pin):** Click the pin icon on any card (or **Set permanent** in the inspector) to stage a single animation as the sole active entry in that folder across all levels (`0–30`) and butthurt states (`0–14`).
- **Set Immediately (⚡ / Set now):** Click the lightning icon on any card (or **Set now** in the inspector) to lock that animation, save `manifest.txt`, and immediately reboot the Flipper Zero in one click.

### 5. Shift+Click Multi-Select & Batch Delete
- Select multiple animations using checkboxes, `Ctrl/Cmd+Click`, or **`Shift+Click`** for range selection.
- Use the floating bottom selection dock to **Enable**, **Disable**, or **Delete selected** animations (including `meta.txt` / `.bm` folders on SD and `manifest.txt` cleanup) in one batch.
- Keyboard shortcuts: `Delete` / `Backspace` to delete selected items, `Esc` to clear selection or close modals.

### 6. More animations (Community Catalog)
- Browse **733 pre-compiled `.bm` animations** indexed from 52 public GitHub repositories across 9 categories (`Cyber & Hacking`, `Gaming`, `Flipper Classics`, `Anime & Manga`, `Movies & TV`, `Cars & Synthwave`, `Retro & Pixel Art`, `Animals & Characters`, `Memes & Pop`) and sub-genres.
- Live animated OLED previews stream directly from `raw.githubusercontent.com` and are cached in IndexedDB.
- Install single animations in 1 click or **`Shift+Click`** multiple animations to batch-install them directly to your Flipper's SD card and `manifest.txt`.
- Includes a **+ Submit a pack** button linked to a GitHub Issue Form so creators and community members can submit new original animation repositories.

### 7. Local Folder Import & PNG Conversion
- Click **Add animations** to drag & drop or browse local folders (individual animations or full `asset_packs` / `dolphin` trees).
- Previews local animations before uploading and automatically converts `frame_*.png` sequences into Flipper-compatible `.bm` files in the browser.

### 8. GIF to Anim Studio
- Click **GIF to Anim** to convert any animated GIF into a Flipper-ready `128×64` 1-bit `.bm` animation directly in the browser.
- Includes live OLED preview, resize modes, dithering algorithms, FPS, cycle duration, contrast, brightness, sharpness, and color inversion controls, plus 1-click USB install or ZIP export.

### 9. Create Your Own GIF Guide
- Click **Create your own GIF** for a built-in workflow and ready-to-copy AI prompt tailored to generating crisp `128×64` pixel-art animations ready for **GIF to Anim**.

---

## Requirements & Firmware Notes

- **Supported Browsers:** Chrome, Brave, Chromium, Microsoft Edge, Opera (any browser supporting the Web Serial API). Firefox and Safari do not support Web Serial.
- **Linux Permissions:** Ensure your user belongs to the `dialout` group (`sudo usermod -aG dialout $USER`).
- **Firmware Compatibility:**
  - **Unleashed / Official:** Reads desktop animations from `/ext/dolphin/`.
  - **Momentum / Xtreme:** Supports both `/ext/dolphin/` and `/ext/asset_packs/<PackName>/Anims/`.
- **USB RAM Note:** Heavy animations (e.g., 25–50+ frames) use significant RAM when switching while a USB RPC session is active. After saving changes and rebooting, disconnect the USB cable for normal standalone operation.

---

## Local Development

Requires **Node.js 18+** (zero external dependencies):

```bash
npm run dev
```

Open `http://127.0.0.1:8080` in your browser.  
Unit tests are available at `http://127.0.0.1:8080/tests/unit.html`.

To rebuild `data/store-catalog.json` from the upstream GitHub repositories:

```bash
npm run build:catalog
```

---

## Automated Catalog & Community Submissions

- **Source Registry:** Indexed repositories are maintained in [`data/catalog-sources.json`](data/catalog-sources.json). Only original creator repositories containing pre-compiled `.bm` + `meta.txt` SFW animations are included (no animation dumps or re-uploads).
- **Submitting a Pack:** Click **+ Submit a pack** in **More animations** to open the [Submit Animation Pack](https://github.com/Lotverp/Flipper-Anims/issues/new?template=submit-animation-pack.yml) Issue Form, or open a Pull Request adding an entry to `data/catalog-sources.json`.
- **Automatic Updates:** The workflow [`.github/workflows/update-catalog.yml`](.github/workflows/update-catalog.yml) rebuilds `data/store-catalog.json` automatically every week (and whenever `data/catalog-sources.json` changes on `main`), triggering [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) to publish updates to GitHub Pages.

---

## GitHub Pages Deployment

The included workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) stages only the static web assets (`index.html`, `favicon.svg`, `manifest.webmanifest`, `.nojekyll`, `css/`, `src/`, `data/`) and deploys automatically on every push to `main`:

1. Push to the `main` branch of [`Lotverp/Flipper-Anims`](https://github.com/Lotverp/Flipper-Anims).
2. Open **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. Access your live deployment at **[https://lotverp.github.io/Flipper-Anims/](https://lotverp.github.io/Flipper-Anims/)**.

---

## Project Structure

```text
Flipper-Anims/
├── index.html                  # Main application shell
├── favicon.svg                 # Application icon
├── manifest.webmanifest        # Web app manifest
├── package.json                # Node.js dev & catalog scripts
├── css/
│   └── styles.css              # Hardware-tool stylesheet
├── data/
│   ├── catalog-sources.json    # Curated list of original upstream GitHub repositories
│   └── store-catalog.json      # Indexed community animation catalog (733 items)
├── scripts/
│   ├── build-catalog.mjs       # GitHub catalog indexer (Node 18+ ESM)
│   └── dev-server.mjs          # Zero-dependency static dev server
├── src/
│   ├── main.js                 # App controller, progressive loader & multi-select
│   ├── state/
│   │   └── store.js            # Application state & manifest diffing
│   ├── protocol/
│   │   ├── protobuf.js         # Binary Protobuf wire codec (BigInt uint64)
│   │   └── flipperRpc.js       # Web Serial Flipper RPC client (3-lane priority queue)
│   ├── codec/
│   │   ├── bmCodec.js          # Heatshrink LZSS .bm decoder & PNG → .bm encoder
│   │   └── manifest.js         # meta.txt & manifest.txt parser/serializer
│   ├── storage/
│   │   └── frameCache.js       # Persistent IndexedDB frame cache
│   ├── utils/
│   │   └── format.js           # Shared HTML escaping & byte formatting helpers
│   └── ui/
│       ├── animationStore.js   # More animations catalog & 1-click installer
│       ├── gifStudio.js        # Browser-native GIF → Flipper .bm converter
│       ├── oledCanvas.js       # Cached-ImageData 128×64 OLED renderer & rAF loop
│       ├── fileImport.js       # Local folder scanner & Drag & Drop importer
│       └── toast.js            # Toast notification manager
├── tests/
│   └── unit.html               # Browser unit test suite
└── .github/
    ├── ISSUE_TEMPLATE/
    │   └── submit-animation-pack.yml  # Community pack submission form
    └── workflows/
        ├── deploy.yml                 # GitHub Pages deployment workflow
        └── update-catalog.yml         # Automated catalog rebuild workflow
```

---

## License

Copyright (c) 2026 **Lotverp** — **All Rights Reserved**.  
See [`LICENSE`](LICENSE) for full terms. No permission is granted to use, copy, modify, or distribute this source code without prior explicit written permission.

*(Third-party community animations listed in **More animations** remain the property of their respective authors on GitHub.)*
