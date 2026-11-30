# Raja Emas Tablet Pelanggan: aplikasi Android tablet pelanggan

APK: **`rajaemas-tablet-pelanggan.apk`** (`release/`). Pasangannya untuk CS: **`rajaemas-monitoring-cs.apk`**
([apps/cs-android](../cs-android/README.md)).

Aplikasi Android (Capacitor) untuk **tablet pelanggan di meja CS**. Aplikasi ini membuka layar
pelanggan counter dalam mode kios. Isi layarnya sama dengan versi
browser, dan diambil langsung dari server. Karena itu, perubahan tampilan web langsung ikut tanpa
memasang ulang APK.

Aplikasi ini berbeda dari **Raja Emas Edge** (`apps/edge-android`):

| | Raja Emas Pelanggan | Raja Emas Edge |
|---|---|---|
| Kegunaan | Layar yang dilihat dan disentuh pelanggan | Mengirim gambar kamera dan data XRF ke server |
| Isi | Halaman web `/tablet/<token>` | Aplikasi native (kamera, RTSP, XRF) |
| ID aplikasi | `id.rajaemas.pelanggan` | `id.rajaemas.edge` |

## Fitur

- **Pasang dengan pindai QR.** Tablet yang belum dipasang membuka **kamera pemindai**. Di aplikasi
  **Raja Emas CS**, CS menekan **Pasang tablet (QR)** dan memilih counter; tablet memindai QR itu dan
  langsung terpasang ke CS yang bertugas di counter tersebut. QR sekali pakai, berlaku 3 menit.
  Cadangan: **Masuk dengan username & PIN**, lalu pilih cabang dan counter.
- **Tablet milik akun CS.** Aplikasi membuka server Raja Emas (bawaan
  `https://monitor-cs.rajaemas.cloud`). Tablet menjadi milik akun itu. Konsol CS di laptop mana pun
  otomatis memakai counter tablet tersebut, sehingga transaksi CS selalu tampil di tabletnya. Sesi
  petugas tidak disimpan di tablet. Semua cabang memakai APK dan server yang sama.
- **Ganti counter atau cabang:** di layar sambutan, tahan logo selama 3 detik, lalu CS masuk lagi.
  Tablet kembali ke layar masuk bila akun memasang tablet lain, counternya diambil tablet lain,
  akun dinonaktifkan, atau counter dihapus.
- **Langsung terbuka.** Setiap kali dibuka, aplikasi menghitung mundur 3 detik lalu membuka server.
  Selama hitung mundur ada tombol **Ganti server**, hanya untuk server selain bawaan (mis. uji).
  Deep link `rajaemas-pelanggan://setup?server=<alamat>` juga mengganti server.
- **Mode kios:**
  - Layar selalu menyala.
  - Tampil layar penuh (bilah status dan navigasi disembunyikan).
  - Tombol Back tidak menutup aplikasi.
  - Bisa dijadikan aplikasi *Home*.
  - Terkunci penuh (*lock task*) bila diizinkan MDM.
- **Server tidak terjangkau.** Aplikasi menampilkan halaman "Tidak bisa terhubung ke server" dan
  mencoba lagi otomatis setiap 15 detik.
- Izin: internet dan **kamera** (hanya untuk memindai QR pemasangan).

## Versi & APK

| Versi | Isi |
|---|---|
| **1.2.1** (versionCode 4) | Build ulang (tampilan dari server tidak berubah di APK). |
| 1.2 (versionCode 3) | **Pasang dengan pindai QR** dari aplikasi Raja Emas CS (izin kamera). Nama aplikasi *Raja Emas Tablet Pelanggan*, APK `rajaemas-tablet-pelanggan.apk`. Login CS tetap ada sebagai cadangan. |
| 1.1 (versionCode 2) | Tablet dipasang lewat **login CS** dan pilih counter cabang, tanpa QR. Langsung membuka `https://monitor-cs.rajaemas.cloud`. Tidak meminta izin kamera. |
| 1.0 (versionCode 1) | Pemasangan lewat pindai QR atau link per counter (sudah tidak dipakai). |

APK siap pasang: `release/rajaemas-tablet-pelanggan.apk`. Folder `release/` tidak di-commit; buat
ulang dengan `npm run build:debug`.

APK ini **build debug**, ditandatangani kunci debug Android Studio di laptop yang membuatnya. Ini
cukup untuk uji coba dan pemasangan manual. Untuk dipasang massal di 130-an cabang, pakai APK rilis
bertanda tangan (lihat di bawah). Kunci debug berbeda di tiap laptop, jadi APK debug dari laptop lain
tidak bisa dipasang di atas APK ini: hapus aplikasinya dulu, lalu pasang lagi. Tablet perlu dipasang
ulang lewat login CS setelah aplikasi dihapus.

Layar pelanggan dan layar masuk CS diambil dari server, jadi perubahan tampilan cukup dengan
deploy server. APK baru hanya perlu dibuat bila halaman pembuka (`www/`) atau bagian native berubah.

## Build

Yang dibutuhkan: Node 22 atau lebih baru, JDK 21, dan Android SDK 36 (Android Studio sudah menyediakannya).

```bash
cd apps/customer-android
npm install
npm run build:debug
```

Hasilnya ada di `android/app/build/outputs/apk/debug/app-debug.apk`. Pasang ke tablet dengan
`adb install -r <apk>`, atau salin file APK ke tablet lalu buka.

**APK rilis (bertanda tangan):**

1. Buat keystore sekali saja:
   ```bash
   keytool -genkey -v -keystore rajaemas-pelanggan.jks -alias pelanggan -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Buat file `android/keystore.properties` berisi:
   ```properties
   storeFile=../rajaemas-pelanggan.jks
   storePassword=…
   keyAlias=pelanggan
   keyPassword=…
   ```
3. Jalankan `npm run build:release`. Hasilnya `android/app/build/outputs/apk/release/app-release.apk`.

Simpan keystore baik-baik. Update APK hanya bisa dipasang di atas versi lama bila ditandatangani
dengan keystore yang sama. Keystore dan `keystore.properties` tidak di-commit (sudah diabaikan oleh
`.gitignore`).

> Build **release** hanya mengizinkan server **https**. Build **debug** juga mengizinkan `http`,
> misalnya untuk uji di jaringan lokal `http://192.168.x.x:8787`.

Setelah mengubah file di `www/` atau `capacitor.config.json`, jalankan `npm run sync`. Perintah build
sudah menjalankannya sendiri.

## Memasang di counter

1. Siapkan tablet Android 7 atau lebih baru, sambungkan ke Wi-Fi cabang.
2. Pasang APK, lalu buka **Raja Emas Pelanggan**.
3. CS masuk dengan username/email dan PIN-nya, lalu pilih counter tempat tablet ini dipasang.
4. Tablet langsung membuka layar pelanggan counter itu.
5. Tekan tombol Home → pilih **Raja Emas Pelanggan** → *Selalu*. Tablet akan selalu kembali ke layar pelanggan.

## Mode kios penuh (opsional)

Agar pelanggan sama sekali tidak bisa keluar dari aplikasi, kelola tablet dengan aplikasi MDM/kios
(device owner), misalnya Android Enterprise atau MDM pilihan Anda. Lalu izinkan paket
`id.rajaemas.pelanggan` untuk *lock task*. Aplikasi akan masuk *lock task* sendiri setiap kali tampil.
Tanpa MDM, aplikasi tetap berjalan dalam mode kios biasa seperti dijelaskan di atas.

## Struktur

| Path | Isi |
|---|---|
| `www/index.html`, `www/app.js` | Halaman pembuka lokal: hitung mundur, alamat server (bawaan atau lain) |
| `www/error.html` | Ditampilkan bila server tidak terjangkau (`server.errorPath`) |
| `capacitor.config.json` | ID aplikasi, `allowNavigation: ["*"]` (link server tetap dibuka di dalam aplikasi), `errorPath` |
| `android/app/src/main/java/…/MainActivity.java` | Mode kios, deep link ganti server, lock task |
| `apps/web/src/pages/customer/TabletMasuk.tsx` (web) | Layar masuk CS, pilih cabang & counter (di server) |
| `android/app/src/main/AndroidManifest.xml` | Filter Home, skema `rajaemas-pelanggan://` |
| `android/app/src/debug/AndroidManifest.xml` | Izin `http` khusus build debug |
