# Meshy Model Downloader

Download Meshy.ai models directly in multiple formats (**GLB, FBX, OBJ, STL, USDZ, 3MF, BLEND, DXF**) or convert captured GLB models client-side to **OBJ + MTL + Textures (ZIP)**, **Binary STL**, or **Binary PLY** via Tampermonkey.

Script: [`script.js`](script.js) · Version: `0.0.2`

## Preview

| Capture Card & Main Button | Multi-Section Format Menu |
| :---: | :---: |
| ![Meshy Capture UI Card](assets/ui-card.png) | ![Meshy Capture Format Dropdown](assets/ui-dropdown.png) |

## Requirements

- Chrome / Edge / Firefox
- Meshy.ai account + open a 3D model detail / preview page (the 3D viewer must load)

## Install Tampermonkey

1. Install the **Tampermonkey** extension:
   - Chrome: `chrome.google.com/webstore` → search `Tampermonkey`
   - Edge: `microsoftedge.microsoft.com/addons` → search `Tampermonkey`
   - Firefox: `addons.mozilla.org` → search `Tampermonkey`
2. Pin the Tampermonkey icon to the toolbar.

## Install script.js

1. Click the **Tampermonkey** icon → **Create a new script...**
2. Delete the default template content.
3. Open `script.js` from this repo, copy everything (Ctrl+A → Ctrl+C).
4. Paste into the Tampermonkey editor (Ctrl+V).
5. Press **Ctrl+S** to save. Make sure the script is **Enabled / ON**.
6. Keep this header intact (already included in `script.js`):
   ```js
   // @match https://*.meshy.ai/*
   // @run-at document-start
   // @grant none
   ```

> Alternative: Tampermonkey Dashboard → **Utilities** tab → **Import from file** → select `script.js`.

## Usage

1. Go to `https://www.meshy.ai` → open one of your model results / 3D preview pages.
2. Wait for the 3D viewer (canvas) to appear. The script runs automatically at `document-start`.
3. Look at the bottom-right dark-glass capture card:
   - `⏳ Waiting for model…` = not captured yet; rotate / zoom the model so it loads.
   - Format badge appears (e.g. `GLB · 19130K`) and the main button adapts its color, label, and size sub-label (e.g. `⬇ Download GLB` `19130 KB`).
4. Click:
   - **Main Download Button** → downloads the currently active captured format directly.
   - **Other Formats ▼** → opens the two-section menu:
     - **CAPTURED** → download any intercepted format directly (GLB, FBX, OBJ, STL, USDZ, 3MF, BLEND, DXF).
     - **CONVERT FROM GLB** → convert the captured GLB client-side to:
       - **OBJ + Textures** (`.zip` with `.obj`, `.mtl`, and image files)
       - **STL** (Binary STL, no texture)
       - **PLY** (Binary PLY, no texture)
5. Download and conversion feedback appears as a bottom-center toast notification.
6. The filename follows the model title (`h1` on the page) automatically.

## Troubleshooting

1. Tampermonkey must be ON for the `meshy.ai` domain (icon not red / disabled).
2. Hard-refresh with **Ctrl+F5** after installing or updating the script.
3. Open DevTools (F12 → Console), filter `[Meshy:]`. You should see:
   - `[Meshy:INIT]`
   - `[Meshy:CAPTURED] ✅ GLB ready ...`
4. UI card not showing: make sure a `<canvas>` exists (3D viewer rendered), wait ~2 seconds.
5. Conversion unavailable: a **GLB** model must be captured first → rotate the model so it loads and retry.

## Update Script

1. Tampermonkey Dashboard → click **Meshy Model Downloader** → **Edit**.
2. Replace everything with the new `script.js` → **Ctrl+S** → refresh the Meshy page.

## Changelog

### v0.0.2

#### Added
- Multi-format capture: `GLB`, `FBX`, `OBJ`, `STL`, `USDZ`, `3MF`, `BLEND`, `DXF`.
- Magic-byte validators per format: `isGLB` (`0x46546C67`), `isFBX` (`Kaydara FBX Binary \x00`), `isZIP` (`0x04034B50`), `isSTLBinary` (80B header + triangle count), `isSTLAscii` (`solid`), `isOBJText` (`v`/`f`), `isDXFText` (`SECTION`/`HEADER|ENTITIES`).
- `detectFormat(buf)` + `detectFormatByUrl(url)` buffer classification with URL extension fallback.
- New client-side converters: `convertToSTL()` via binary `STLExporter` and `convertToPLY()` via binary `PLYExporter`.
- Dark-glass status card UI: `Meshy Capture` header, filename, and per-format badges (color + size).
- Adaptive main button: color and label follow `activeFormat`, with file size sub-label.
- Two-section dropdown menu: **Captured** (direct download per format) + **Convert from GLB** (OBJ/STL/PLY).
- Bottom-center toast (`meshy-toast`) for download/conversion feedback.
- `FORMAT_INFO` map (label, color, MIME per extension) and `CONVERT_TARGETS` constant.

#### Changed
- State migrated from single `capturedBlob` to `captured = Map<ext, { blob, src, size }>`; `capturedBlob` kept as GLB alias for compatibility.
- XHR/fetch match expanded to `/(model\.meshy|cdn-models|\.(glb|fbx|obj|stl|usdz|3mf|blend|dxf)(\?|$))/i`.
- `createObjectURL` threshold lowered `100000` → `50000` bytes with magic-byte classification.
- Worker hook forwards all buffers to `simpanBlob` instead of filtering `isGLB` upfront.
- UI redesigned to dark-glass card + adaptive main button + multi-section dropdown.
- `resetFormatButton()` now calls `updateUI()`; `setFormatStatus()` retained.
- `convertToOBJ()` uses shared `loadGLTF()` helper and reports errors via toast.
- Internal flag bumped `__meshyInjectorV16` → `__meshyInjectorV17`.

#### Fixed
- `Invalid string length` on dense meshes: replaced `OBJExporter` with manual chunked `writeOBJ()` (4096 lines/chunk, `parts[]` → `Blob`).
- `buildMTL` material index no longer resets to `0` per mesh (monotonic `matIdx`).
- `parts[0]` `mtllib` header stays synced with `baseName`.
- `toNonIndexed()` for indexed geometries, `matrixWorld` position/normal transforms, and UV flip `1 - v`.

#### Removed
- `OBJExporter` import.
- `alert()` calls for conversion errors (replaced by toast).

---
This script only intercepts models already loaded by your own browser. Do not use it to steal other people's unlicensed models.

---

# Meshy Model Downloader (ID)

Download model Meshy.ai langsung dalam berbagai format (**GLB, FBX, OBJ, STL, USDZ, 3MF, BLEND, DXF**) atau konversi model GLB yang tertangkap di sisi klien ke **OBJ + MTL + Texture (ZIP)**, **Binary STL**, atau **Binary PLY** via Tampermonkey.

Script: [`script.js`](script.js) · Versi: `0.0.2`

## Preview

| Kartu Capture & Tombol Utama | Dropdown Multi-Seksi |
| :---: | :---: |
| ![Meshy Capture UI Card](assets/ui-card.png) | ![Meshy Capture Format Dropdown](assets/ui-dropdown.png) |

## 1. Syarat

- Browser Chrome / Edge / Firefox
- Akun Meshy.ai + buka halaman detail model 3D (viewer-nya harus kebuka)

## 2. Install Tampermonkey

1. Install ekstensi **Tampermonkey**:
   - Chrome: `chrome.google.com/webstore` → cari `Tampermonkey`
   - Edge: `microsoftedge.microsoft.com/addons` → cari `Tampermonkey`
   - Firefox: `addons.mozilla.org` → cari `Tampermonkey`
2. Pin ikon Tampermonkey ke toolbar biar gampang diakses.

## 3. Pasang script.js

1. Klik ikon **Tampermonkey** → **Create a new script...**
2. Hapus semua isi template default.
3. Buka file `script.js` di repo ini, copy semua (Ctrl+A → Ctrl+C).
4. Paste ke editor Tampermonkey (Ctrl+V).
5. Tekan **Ctrl+S** untuk save. Pastikan script status **Enabled / ON**.
6. Pastikan header ini masih ada di atas (sudah bawaan dari `script.js`):
   ```js
   // @match https://*.meshy.ai/*
   // @run-at document-start
   // @grant none
   ```

> Cara alternatif: Tampermonkey Dashboard → tab **Utilities** → **Import from file** → pilih `script.js`.

## 4. Cara Pakai

1. Buka `https://www.meshy.ai` → buka salah satu hasil model / halaman preview 3D kamu.
2. Tunggu viewer 3D (canvas) muncul. Script auto jalan di `document-start`.
3. Cek kartu status dark-glass di kanan bawah:
   - `⏳ Waiting for model…` = belum ke-capture, putar / zoom modelnya dulu biar ke-load.
   - Badge format muncul (mis. `GLB · 19130K`) dan tombol utama berubah mengikuti warna, label, dan ukuran format aktif (mis. `⬇ Download GLB` `19130 KB`).
4. Klik:
   - **Tombol Utama** → langsung unduh format aktif yang tertangkap.
   - **Other Formats ▼** → buka menu dua seksi:
     - **CAPTURED** → langsung unduh format yang tertangkap (GLB, FBX, OBJ, STL, USDZ, 3MF, BLEND, DXF).
     - **CONVERT FROM GLB** → konversi GLB di browser ke:
       - **OBJ + Textures** (`.zip` isi `.obj`, `.mtl`, dan file gambar)
       - **STL** (Binary STL, tanpa tekstur)
       - **PLY** (Binary PLY, tanpa tekstur)
5. Feedback unduhan dan konversi tampil lewat toast di bawah tengah layar.
6. Nama file otomatis ikut judul model (`h1` di halaman).

## 5. Cek Kalau Gagal

1. Tampermonkey harus ON untuk domain `meshy.ai` (ikon tidak merah / disabled).
2. Refresh halaman dengan **Ctrl+F5** setelah install atau update script.
3. Buka DevTools (F12 → Console), filter `[Meshy:]`. Harusnya ada log:
   - `[Meshy:INIT]`
   - `[Meshy:CAPTURED] ✅ GLB ready ...`
4. Kalau kartu UI tidak muncul: pastikan ada `<canvas>` (viewer 3D ke-render), tunggu ~2 detik.
5. Kalau konversi gagal / nonaktif: pastikan **GLB** sudah ke-capture dulu → putar model agar termuat lalu ulangi.

## 6. Update Script

1. Tampermonkey Dashboard → klik script **Meshy Model Downloader** → **Edit**.
2. Replace semua dengan versi baru `script.js` → **Ctrl+S** → refresh halaman Meshy.

---
Skrip hanya intercept model yang sudah di-load browser kamu sendiri. Jangan dipakai untuk curi model orang lain yang tidak berlisensi.
