# Meshy Model Downloader

Download model Meshy.ai sebagai **GLB** atau **OBJ + MTL + Texture (ZIP)** via Tampermonkey.

Script: `script.js`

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
3. Tunggu tombol di kanan bawah berubah:
   - `⏳ Waiting for model...` = belum ke-capture, putar / zoom modelnya dulu biar ke-load.
   - `⬇ Download GLB` (hijau) = sudah siap.
4. Klik:
   - **Download GLB** → langsung unduh `.glb`
   - **Other Formats ▼ → OBJ + Textures** → unduh `.zip` isi `.obj + .mtl + texture`
5. Nama file otomatis ikut judul model (`h1` di halaman).

## 5. Cek Kalau Gagal

1. Tampermonkey harus ON untuk domain `meshy.ai` (ikon tidak merah / disabled).
2. Refresh halaman dengan **Ctrl+F5** setelah install script.
3. Buka DevTools (F12 → Console), filter `[Meshy:]`. Harusnya ada log:
   - `[Meshy:INIT]`
   - `[Meshy:CAPTURED] ✅ GLB ready`
4. Kalau tombol tidak muncul: pastikan ada `<canvas>` (viewer 3D ke-render), tunggu ~2 detik.
5. Kalau konversi OBJ gagal: GLB belum ke-capture (`No model captured yet`) → ulangi langkah putar model.

## 6. Update Script

1. Tampermonkey Dashboard → klik script **Meshy Model Downloader** → **Edit**.
2. Replace semua dengan versi baru `script.js` → **Ctrl+S** → refresh halaman Meshy.

---
Skrip hanya intercept GLB yang sudah di-load browser kamu sendiri. Jangan dipakai untuk curi model orang lain yang tidak berlisensi.
