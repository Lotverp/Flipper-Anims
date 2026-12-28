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
- **Play one animation right now (Set now):** Play a specific animation immediately after reboot while keeping all your other active animations enabled.
- **Pin one forever (Set permanent):** Disable the other animations in that folder so your favorite stays on screen.
- **Control how often animations switch:** Use the **Cycle every...** dropdown (from `5 sec` to `1 hour`, or any custom number of seconds) to change how fast animations rotate.
- **Adjust Weight (`0–255`):** Higher weight means an animation shows up more often. On Official/Unleashed firmware, you can click **Boost weights** (or **Actions ▾ → Maximize weights**) to minimize the built-in 1-hour TV dolphin animation.
- **Edit details:** Click any animation screen to change its **levels (`0–30`)**, **mood/butthurt (`0–14`)**, **weight**, or **duration**, or to delete it.
- **Select multiple animations:** Use the checkboxes or **`Shift+Click`** to enable, disable, or delete many animations at once.
- **Clean up stock animations:** Open the **System** tab to find and remove stock firmware animations in one click.
- **Auto-repair broken frames:** If any animation has oversized frames that could crash your Flipper, a warning banner lets you fix them automatically.

---

### 2. More animations — Browse & Install 1,100+ Community Animations
Browse **1,106 ready-to-use animations** from **70 community repositories** on GitHub (including *Cyber & Hacking*, *Gaming*, *Anime & Manga*, *Movies & TV*, *Cars & Synthwave*, *Flipper Classics*, and more — including the full `Kuronons/FZ_graphics` and `pr3s_anim_haven` collections).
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

### 5. AI Prompts — Ready-to-Use Prompts for Everything
Don't have a picture or GIF yet? Open **AI Prompts** and pick a category:
- **GIF & Animations (`128×64`)** — idle mascots, cyberpunk terminals, retro pixel pets, and sci-fi loaders.
- **Profile Pictures (`46×49`)** — pixel art portraits, high-contrast avatars, and 3-mood expression sheets (*Happy / Okay / Angry*).
- **Passport Backgrounds (`128×64`)** — Passport frames with space for your portrait & stats, or full-screen pixel scenes.
- **Icons & Sprites** — crisp 1-bit icons and frame-by-frame horizontal sprite strips.

Click **Copy prompt**, replace the `[BRACKETS]` with your idea (for example *"a sleeping cat"*), paste it into any AI image/GIF generator, and then click the shortcut button on the card (**Open GIF to Anim →**, **Open Passport PFP →**, etc.) to load your result right into the tool.

---

### 6. Passport — Customize Your Flipper Passport *(Momentum / RogueMaster / Xtreme)*
Make your Flipper's Passport screen truly yours, with a **128×64 Live Preview** showing your Flipper's name, mood (*Happy*, *Okay*, *Angry*), and level in real time:
- **Backgrounds (`128×64`):** Choose **Empty Background** (completely blank) or pick from **17 ready-made backgrounds**.
- **Profile Pictures (`46×49`):**
  - Choose **No Profile Picture** to hide the dolphin (if you have a custom background, it automatically blends seamlessly so there's no ugly white box covering your image!).
  - Pick from **116 ready-made portraits** (including full 3-mood sets), or your own **Saved on Flipper** pictures.
- **Custom Image (Turn Any Photo or `.bmx` Into a Passport):**
  1. Open **Custom Image** and choose **Profile Picture (46×49)** or **Background (128×64)**.
  2. Drop any `PNG`, `JPG`, `WebP`, `GIF`, or even an existing `.bmx` file.
  3. **Drag directly on the Passport preview** to position the face, and **scroll your mouse wheel** (or use the **Zoom** slider from `0.15×` to `6.00×`) to resize it.
  4. Give it a name in **Image name**, tweak **Dithering** (*Floyd-Steinberg*, *Atkinson*, *Ordered Bayer 4×4*, *Threshold*), **Contrast**, **Brightness**, **Sharpness**, or **Invert colors**.
  5. Click **Save to Profile Pictures** to store it on your Flipper's SD card (`/ext/apps_data/flipper_anims/passport_pfps/`) so it stays available on **any browser or computer** (you can delete saved ones anytime using the red trash icon).
- **Install or Export:** Pick your target **Asset Pack** (or create a new one like `Custom_Passport`) and click **Install to Flipper** (or **Download ZIP**).

> **Note:** Custom `.bmx` Passports only work on **Momentum**, **RogueMaster**, or **Xtreme** firmware. After installing and rebooting, select your pack on the Flipper in **Momentum → Interface → Graphics → Asset Pack**. **Official** and **Unleashed** firmwares do not support external Passport images, so USB install in the Passport tab is disabled on those firmwares.

---

## Good to Know (Quick Answers)

- **Supported Browsers:** Chrome, Brave, Edge, Opera (desktop).
- **Linux Users:** If your Flipper isn't detected, make sure your user is in the `dialout` group (`sudo usermod -aG dialout $USER`) and log out/in again.
- **Official / Unleashed vs. Momentum:**
  - **Official & Unleashed** load animations only from `/ext/dolphin/` and include a built-in 1-hour TV dolphin animation in internal memory (which cannot be deleted from SD, only made rare with **Boost weights**).
  - **Momentum & Xtreme** support `/ext/dolphin/`, `/ext/asset_packs/`, and custom **Passport** `.bmx` graphics.
- **Passport doesn't update after installing?** Make sure you **reboot** your Flipper and select your Asset Pack under **Momentum → Interface → Graphics → Asset Pack**.
- **After Rebooting:** Once your changes are saved and your Flipper has rebooted, you can unplug the USB cable for normal use.

---

## For Developers

- **Run locally:** `npm run dev` (Node.js 18+, opens on `http://127.0.0.1:8080`)
- **Unit tests:** `http://127.0.0.1:8080/tests/unit.html`
- **Rebuild community catalog:** `npm run build:catalog` (reads [`data/catalog-sources.json`](data/catalog-sources.json) and updates [`data/store-catalog.json`](data/store-catalog.json))
- **Submit an animation pack:** Use the **+ Submit a pack** button in **More animations** or open a [GitHub Issue](https://github.com/Lotverp/Flipper-Anims/issues/new?template=submit-animation-pack.yml).

---

## Credits & Attributions

> [!TIP]
> **Special Thanks to [Kuronons](https://github.com/Kuronons/)**  
> Thank you for reporting issues, catching catalog and attribution bugs, and sharing great new ideas that helped shape Flipper Anims.

### Passport Graphics
- **[FZ_graphics](https://github.com/Kuronons/FZ_graphics)** — by [Kuronons](https://github.com/Kuronons)  
  &ensp;&ensp; ⮚ Main source of Passport backgrounds and profile pictures (including 3-mood portrait sets)
- **[flipperzero-assets](https://github.com/JustDr00py/flipperzero-assets)** — by [JustDr00py](https://github.com/JustDr00py)  
  &ensp;&ensp; ⮚ Community Passport portraits and backgrounds
- **[Haunter-Asset-Pack](https://github.com/int0xmonkey/Haunter-Asset-Pack)** — by [int0xmonkey](https://github.com/int0xmonkey)  
  &ensp;&ensp; ⮚ Haunter Passport graphics
- **[fz-gfx](https://github.com/oneamongthetrees/fz-gfx)** — by [oneamongthetrees](https://github.com/oneamongthetrees)  
  &ensp;&ensp; ⮚ Custom Passport profile graphics

### Animations
- **[flipperzero-firmware](https://github.com/flipperdevices/flipperzero-firmware)** — by [Flipper Devices](https://github.com/flipperdevices)  
  &ensp;&ensp; ⮚ Official Flipper Zero external dolphin animations
- **Community Animation Creators** — every card in **More animations** links directly back to its original author and repository:

- **[@AbeNaws](https://github.com/AbeNaws)** — [FlipperZeroAssetPacks](https://github.com/AbeNaws/FlipperZeroAssetPacks)
- **[@AfterPacket](https://github.com/AfterPacket)** — [FlipperZeroAnimationPacks](https://github.com/AfterPacket/FlipperZeroAnimationPacks)
- **[@ATOMNFT](https://github.com/ATOMNFT)** — [Flipper-Vault](https://github.com/ATOMNFT/Flipper-Vault)
- **[@bad-antics](https://github.com/bad-antics)** — [nullsec-flipper-suite](https://github.com/bad-antics/nullsec-flipper-suite)
- **[@bip3r](https://github.com/bip3r)** — [Flipper-Zero-Animations](https://github.com/bip3r/Flipper-Zero-Animations)
- **[@CharlesTheGreat77](https://github.com/CharlesTheGreat77)** — [FlipperZeroAnimation](https://github.com/CharlesTheGreat77/FlipperZeroAnimation)
- **[@Cian28-C28](https://github.com/Cian28-C28)** — [Flipper-Asset-Packs](https://github.com/Cian28-C28/Flipper-Asset-Packs)
- **[@Clara81221](https://github.com/Clara81221)** — [claire_flipper_anims](https://github.com/Clara81221/claire_flipper_anims)
- **[@cyberartemio](https://github.com/cyberartemio)** — [flipper-pirates-asset-pack](https://github.com/cyberartemio/flipper-pirates-asset-pack)
- **[@Dankof04](https://github.com/Dankof04)** — [AssetPacks](https://github.com/Dankof04/AssetPacks)
- **[@Davim09](https://github.com/Davim09)** — [flipper_3dprinting_animation](https://github.com/Davim09/flipper_3dprinting_animation), [flipper_wardriving_animation](https://github.com/Davim09/flipper_wardriving_animation)
- **[@DNZ1393](https://github.com/DNZ1393)** — [Flipper_Zero_Animation_files](https://github.com/DNZ1393/Flipper_Zero_Animation_files)
- **[@Dokka01](https://github.com/Dokka01)** — [Flipper-zero-Dokkaebi-R6-Asset-pack](https://github.com/Dokka01/Flipper-zero-Dokkaebi-R6-Asset-pack)
- **[@DoobTheGoober](https://github.com/DoobTheGoober)** — [FlipperZeroAnimation](https://github.com/DoobTheGoober/FlipperZeroAnimation)
- **[@evillero](https://github.com/evillero)** — [GTA-Asset-Pack](https://github.com/evillero/GTA-Asset-Pack), [Dexters_Laboratory-Asset-Pack](https://github.com/evillero/Dexters_Laboratory-Asset-Pack), [Android-Asset-Pack](https://github.com/evillero/Android-Asset-Pack), [Nokia-Asset-Pack](https://github.com/evillero/Nokia-Asset-Pack), [flipper_animations](https://github.com/evillero/flipper_animations)
- **[@fernandofei](https://github.com/fernandofei)** — [Area31_flipper_animation](https://github.com/fernandofei/Area31_flipper_animation), [H2HC_flipper_animation](https://github.com/fernandofei/H2HC_flipper_animation)
- **[@Fiattarone](https://github.com/Fiattarone)** — [FlipperAnimations](https://github.com/Fiattarone/FlipperAnimations)
- **[@flipperzeroindia](https://github.com/flipperzeroindia)** — [flipperzero-animations](https://github.com/flipperzeroindia/flipperzero-animations)
- **[@Flippits](https://github.com/Flippits)** — [flipper_zero_animations](https://github.com/Flippits/flipper_zero_animations)
- **[@Gabry154](https://github.com/Gabry154)** — [FZ_Customization](https://github.com/Gabry154/FZ_Customization)
- **[@h0e4a0r1t](https://github.com/h0e4a0r1t)** — [Flipper_Zero_iKun_Animation](https://github.com/h0e4a0r1t/Flipper_Zero_iKun_Animation)
- **[@Haseosama](https://github.com/Haseosama)** — [FZ_Animations](https://github.com/Haseosama/FZ_Animations)
- **[@HexxedBitHeadz](https://github.com/HexxedBitHeadz)** — [FlipperZeroWallpaper](https://github.com/HexxedBitHeadz/FlipperZeroWallpaper)
- **[@hooker01](https://github.com/hooker01)** — [Asset-Packs-For-FlipperZero](https://github.com/hooker01/Asset-Packs-For-FlipperZero)
- **[@int0xmonkey](https://github.com/int0xmonkey)** — [Haunter-Asset-Pack](https://github.com/int0xmonkey/Haunter-Asset-Pack)
- **[@JustDr00py](https://github.com/JustDr00py)** — [flipperzero-assets](https://github.com/JustDr00py/flipperzero-assets)
- **[@k4n3d4-sh0t4r0](https://github.com/k4n3d4-sh0t4r0)** — [Stickman-AssetPack-FlipperZero](https://github.com/k4n3d4-sh0t4r0/Stickman-AssetPack-FlipperZero)
- **[@kainsamara](https://github.com/kainsamara)** — [Flipper-Zero-Animations](https://github.com/kainsamara/Flipper-Zero-Animations)
- **[@Kf637](https://github.com/Kf637)** — [Animations-for-Flipper-Zero](https://github.com/Kf637/Animations-for-Flipper-Zero)
- **[@Khipher](https://github.com/Khipher)** — [Macabre-Asset-Pack](https://github.com/Khipher/Macabre-Asset-Pack)
- **[@Kuronons](https://github.com/Kuronons)** — [FZ_graphics](https://github.com/Kuronons/FZ_graphics)
- **[@Lane863](https://github.com/Lane863)** — [flipper-asset-packs](https://github.com/Lane863/flipper-asset-packs)
- **[@lewdalewda](https://github.com/lewdalewda)** — [LWDSQRD-s-flippers-anims-and-stuff](https://github.com/lewdalewda/LWDSQRD-s-flippers-anims-and-stuff)
- **[@LinusKay](https://github.com/LinusKay)** — [flipperzero-animations](https://github.com/LinusKay/flipperzero-animations)
- **[@michaeldufault](https://github.com/michaeldufault)** — [MicroD-Flipper-Pack](https://github.com/michaeldufault/MicroD-Flipper-Pack), [rabbit-labs-flipper-animation](https://github.com/michaeldufault/rabbit-labs-flipper-animation)
- **[@mnenkov](https://github.com/mnenkov)** — [flipper-zero-animations](https://github.com/mnenkov/flipper-zero-animations)
- **[@Monstroxx](https://github.com/Monstroxx)** — [ReZero-flipper-asset-pack](https://github.com/Monstroxx/ReZero-flipper-asset-pack)
- **[@naisatoh](https://github.com/naisatoh)** — [Psyduck-Asset-Pack](https://github.com/naisatoh/Psyduck-Asset-Pack)
- **[@NanashiTheNameless](https://github.com/NanashiTheNameless)** — [ANBU-Flipper](https://github.com/NanashiTheNameless/ANBU-Flipper)
- **[@Next-Flip](https://github.com/Next-Flip)** — [Asset-Packs](https://github.com/Next-Flip/Asset-Packs)
- **[@oneamongthetrees](https://github.com/oneamongthetrees)** — [fz-gfx](https://github.com/oneamongthetrees/fz-gfx)
- **[@Orgamorsh](https://github.com/Orgamorsh)** — [Flipper-Cute-Face-Assets](https://github.com/Orgamorsh/Flipper-Cute-Face-Assets)
- **[@Parzivalglock](https://github.com/Parzivalglock)** — [Flipper-animations-FR](https://github.com/Parzivalglock/Flipper-animations-FR)
- **[@Pasinduoi](https://github.com/Pasinduoi)** — [FlipperAnimations](https://github.com/Pasinduoi/FlipperAnimations)
- **[@pho5nix](https://github.com/pho5nix)** — [BackToTheFlipper-Asset-Pack](https://github.com/pho5nix/BackToTheFlipper-Asset-Pack)
- **[@phoenixyyz](https://github.com/phoenixyyz)** — [flipper-zero-animations](https://github.com/phoenixyyz/flipper-zero-animations)
- **[@rohsec](https://github.com/rohsec)** — [Flipper-Zero-Animation-Pack-Football-Stars](https://github.com/rohsec/Flipper-Zero-Animation-Pack-Football-Stars)
- **[@Scottarmy6](https://github.com/Scottarmy6)** — [Flipper-animation](https://github.com/Scottarmy6/Flipper-animation)
- **[@showmik](https://github.com/showmik)** — [hexprite](https://github.com/showmik/hexprite)
- **[@skizzophrenic](https://github.com/skizzophrenic)** — [Talking-Sasquach](https://github.com/skizzophrenic/Talking-Sasquach)
- **[@skyhawkillusions](https://github.com/skyhawkillusions)** — [asset_packs](https://github.com/skyhawkillusions/asset_packs)
- **[@Soulsender](https://github.com/Soulsender)** — [flipper-custom](https://github.com/Soulsender/flipper-custom)
- **[@StavyBlofeld](https://github.com/StavyBlofeld)** — [ASSET-PACKS](https://github.com/StavyBlofeld/ASSET-PACKS)
- **[@steveballantyne](https://github.com/steveballantyne)** — [flipperzero-dolphin-Miss_Minutes](https://github.com/steveballantyne/flipperzero-dolphin-Miss_Minutes)
- **[@stopoxy](https://github.com/stopoxy)** — [FZAnimations](https://github.com/stopoxy/FZAnimations)
- **[@synthetikspace](https://github.com/synthetikspace)** — [SynthetikSpace-FZ-Animations](https://github.com/synthetikspace/SynthetikSpace-FZ-Animations)
- **[@TEXploder](https://github.com/TEXploder)** — [TEX-FZ-Anims](https://github.com/TEXploder/TEX-FZ-Anims)
- **[@the1anonlypr3](https://github.com/the1anonlypr3)** — [pr3s_anim_haven](https://github.com/the1anonlypr3/pr3s_anim_haven)
- **[@topbillin](https://github.com/topbillin)** — [animations](https://github.com/topbillin/animations)
- **[@WillyJL](https://github.com/WillyJL)** — [Flipper-WatchDogs-AssetPack](https://github.com/WillyJL/Flipper-WatchDogs-AssetPack)
- **[@wrenchathome](https://github.com/wrenchathome)** — [flip0anims](https://github.com/wrenchathome/flip0anims)

---

## License

Copyright (C) 2026 **Lotverp**

This project is free and open-source software, licensed under the **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)**.  
See [`LICENSE`](LICENSE) for the full license text.

You are free to use, study, modify, and redistribute this software under the terms of the AGPL-3.0. Any modified version that you distribute — or offer to users over a network as a web service — must also be released as open source under the same license.

*(Third-party community animations and Passport graphics remain the property of their respective authors on GitHub.)*
