# Flipper Anims

A free, browser-based tool to **manage, preview, create, and install Flipper Zero animations and custom Passports** directly over USB — no software to install, no account required, and everything runs locally in your browser.

**Open the Web App:** **[https://lotverp.github.io/Flipper-Anims/](https://lotverp.github.io/Flipper-Anims/)**

---

## How to Get Started

1. **Close qFlipper / qUnleashed** (or any other app using your Flipper's USB connection).
2. **Plug in your Flipper Zero** with a USB cable.
3. Open **[lotverp.github.io/Flipper-Anims](https://lotverp.github.io/Flipper-Anims/)** in **Chrome**, **Brave**, **Edge**, or **Opera** *(Firefox and Safari do not support USB Web Serial)*.
4. Click **Connect** and select your Flipper Zero in the browser popup.
5. Make your changes, then click **Save** and **Reboot to apply changes**.

---

## What You Can Do

### 1. My Flipper — Manage Your Installed Animations
See every animation on your Flipper's SD card with a live preview of how it looks on the Flipper screen.
- **Turn animations On / Off:** Flip the switch on any card to include or exclude it from your Flipper's idle rotation.
- **Play one animation right now (⚡ Set now):** Play a specific animation immediately after reboot while keeping all your other active animations enabled.
- **Pin one forever (📌 Set permanent):** Disable the other animations in that folder so your favorite stays on screen.
- **Control how often animations switch:** Use the **Cycle every...** dropdown (from `5 sec` to `1 hour`, or any custom number of seconds) to change how fast animations rotate.
- **Adjust Weight (`0–255`):** Higher weight means an animation shows up more often. On Official/Unleashed firmware, you can click **Boost weights** (or **Actions ▾ → Maximize weights**) to minimize the built-in 1-hour TV dolphin animation.
- **Edit details:** Click any animation screen to change its **levels (`0–30`)**, **mood/butthurt (`0–14`)**, **weight**, or **duration**, or to delete it.
- **Select multiple animations:** Use the checkboxes or **`Shift+Click`** to enable, disable, or delete many animations at once.
- **Clean up stock animations:** Open the **System** tab to find and remove stock firmware animations in one click.
- **Auto-repair broken frames:** If any animation has oversized frames that could crash your Flipper, a warning banner lets you fix them automatically.

---

### 2. More animations — Browse & Install 860+ Community Animations
Browse **860 ready-to-use animations** from community creators on GitHub (including *Cyber & Hacking*, *Gaming*, *Anime & Manga*, *Movies & TV*, *Cars & Synthwave*, *Flipper Classics*, and more — including the full `Kuronons/FZ_graphics` and `pr3s_anim_haven` collections).
- Watch live animated previews before installing.
- Click **Install** on any card, or **`Shift+Click`** multiple cards and click **Install selected** to send them straight to your Flipper's SD card.

---

### 3. Add animations — Upload From Your Computer
- Drag & drop any animation folder (or an entire `dolphin` / `asset_packs` folder) from your PC.
- Works with both `.bm` animations and `.png` frame sequences (automatically converted for Flipper).

---

### 4. GIF to Anim — Turn Any GIF Into a Flipper Animation
Convert any `.gif` file into a Flipper-ready `128×64` black-and-orange animation:
- Adjust **Fit / Fill / Stretch**, **Dithering**, **FPS**, **Cycle duration**, **Contrast**, **Brightness**, **Sharpness**, and **Invert colors** with a live preview.
- Click **Install to Flipper** to send it straight over USB, or **Download ZIP** to save it to your computer.

---

### 5. Create your own gif — AI Prompt Helper
Don't have a GIF yet? Copy the built-in prompt, paste it into your favorite AI image/GIF generator with your idea (like *"a sleeping cat"* or *"a spinning skull"*), and then convert the result in **GIF to Anim**.

---

### 6. Passport — Customize Your Flipper Passport *(Momentum / RogueMaster / Xtreme)*
Personalize your Flipper's **Passport Background (`128×64`)** and **Profile Pictures (`46×49`)** for *Happy*, *Okay*, and *Angry* moods:
- **Live Preview:** See how your Background + Profile Picture look together before installing.
- **Ready-made Gallery:** Pick from **13 Backgrounds** and **63 Profile Pictures** from `Kuronons/FZ_graphics` (including full 3-mood character sets).
- **Create Custom (`.bmx`):** Click **+ Create custom BG / PFP** to turn any image (`PNG`, `JPG`, `WebP`, `GIF`) from your computer into a Flipper `.bmx` background or profile picture, with the same live sliders as *GIF to Anim*.
- **Install or Export:** Send directly to `/ext/asset_packs/<Pack>/Icons/Passport/` over USB, or download as `.bmx` / `.zip`.

> **Note:** Custom `.bmx` Passports only work on **Momentum**, **RogueMaster**, or **Xtreme** firmware (select your pack in *Momentum → Interface → Graphics → Asset Pack*). **Official** and **Unleashed** firmwares do not support external Passport images, so USB install in the Passport tab is automatically disabled when those firmwares are detected.

---

## Good to Know

- **Supported Browsers:** Chrome, Brave, Edge, Opera (desktop).
- **Linux Users:** If your Flipper isn't detected, make sure your user is in the `dialout` group (`sudo usermod -aG dialout $USER`) and re-login.
- **Official / Unleashed vs. Momentum:**
  - **Official & Unleashed** load animations only from `/ext/dolphin/` and include a built-in 1-hour TV dolphin animation in internal memory (which cannot be deleted from SD, only made rare with **Boost weights**).
  - **Momentum & Xtreme** support `/ext/dolphin/`, `/ext/asset_packs/`, and custom **Passport** `.bmx` graphics.
- **After Rebooting:** Once your changes are saved and your Flipper has rebooted, you can unplug the USB cable for normal use.

---

## For Developers

- **Run locally:** `npm run dev` (Node.js 18+, opens on `http://127.0.0.1:8080`)
- **Unit tests:** `http://127.0.0.1:8080/tests/unit.html`
- **Rebuild community catalog:** `npm run build:catalog` (reads [`data/catalog-sources.json`](data/catalog-sources.json) and updates [`data/store-catalog.json`](data/store-catalog.json))
- **Submit an animation pack:** Use the **+ Submit a pack** button in **More animations** or open a [GitHub Issue](https://github.com/Lotverp/Flipper-Anims/issues/new?template=submit-animation-pack.yml).

---

## License

Copyright (c) 2026 **Lotverp** — **All Rights Reserved**.  
See [`LICENSE`](LICENSE) for full terms. No permission is granted to use, copy, modify, or distribute this source code without prior explicit written permission.

*(Third-party community animations and Passport graphics remain the property of their respective authors on GitHub.)*
