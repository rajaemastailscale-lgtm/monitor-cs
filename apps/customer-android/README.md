# Raja Emas Pelanggan: aplikasi Android tablet pelanggan

Aplikasi Android (Capacitor) untuk **tablet pelanggan di meja CS**. Aplikasi ini membuka layar
pelanggan counter (`https://<server>/tablet/<token>`) dalam mode kios. Isi layarnya sama dengan versi
browser, dan diambil langsung dari server. Karena itu, perubahan tampilan web langsung ikut tanpa
memasang ulang APK.

Aplikasi ini berbeda dari **Raja Emas Edge** (`apps/edge-android`):

| | Raja Emas Pelanggan | Raja Emas Edge |
|---|---|---|
| Kegunaan | Layar yang dilihat dan disentuh pelanggan | Mengirim gambar kamera dan data XRF ke server |
| Isi | Halaman web `/tablet/<token>` | Aplikasi native (kamera, RTSP, XRF) |
| ID aplikasi | `id.rajaemas.pelanggan` | `id.rajaemas.edge` |

## Fitur

- **Pemasangan dengan QR.** Di laptop admin buka **Pengaturan → baris counter → QR tablet pelanggan**,
  lalu tekan **Pindai QR** di aplikasi. Cara lain: tempel link tablet pelanggan (tombol *Salin link*).
  Deep link `rajaemas-pelanggan://setup?link=<link tablet>` juga diterima.
- **Langsung membuka counter.** Setiap kali dibuka, aplikasi menghitung mundur 3 detik lalu membuka
  counter yang tersimpan. Selama hitung mundur ada tombol **Ganti counter** untuk memasang ulang.
- **Mode kios:**
  - Layar selalu menyala.
  - Tampil layar penuh (bilah status dan navigasi disembunyikan).
  - Tombol Back tidak menutup aplikasi.
  - Bisa dijadikan aplikasi *Home*.
  - Terkunci penuh (*lock task*) bila tablet diset sebagai *device owner*.
- **Server tidak terjangkau.** Aplikasi menampilkan halaman "Tidak bisa terhubung ke server" dan
  mencoba lagi otomatis setiap 15 detik.
- Ikon, splash, dan warna memakai logo REI.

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
3. Tekan **Pindai QR** dan izinkan kamera. Di laptop admin buka **Pengaturan → QR tablet pelanggan**
   pada baris counter yang benar, lalu arahkan kamera tablet ke QR.
4. Tablet langsung membuka layar pelanggan counter itu.
5. Tekan tombol Home → pilih **Raja Emas Pelanggan** → *Selalu*. Tablet akan selalu kembali ke layar pelanggan.

**Ganti counter:** tutup paksa aplikasi lewat *Info aplikasi* (atau nyalakan ulang tablet). Saat hitung
mundur, tekan **Ganti counter**. Halaman "Tidak bisa terhubung" juga punya tombol yang sama.

## Mode kios penuh (opsional)

Agar pelanggan sama sekali tidak bisa keluar dari aplikasi, kelola tablet dengan aplikasi MDM/kios
(device owner), misalnya Android Enterprise atau MDM pilihan Anda. Lalu izinkan paket
`id.rajaemas.pelanggan` untuk *lock task*. Aplikasi akan masuk *lock task* sendiri setiap kali tampil.
Tanpa MDM, aplikasi tetap berjalan dalam mode kios biasa seperti dijelaskan di atas.

## Struktur

| Path | Isi |
|---|---|
| `www/index.html`, `www/app.js` | Halaman pembuka lokal: pemasangan (pindai QR dengan jsQR, atau tempel link) dan hitung mundur |
| `www/error.html` | Ditampilkan bila server tidak terjangkau (`server.errorPath`) |
| `capacitor.config.json` | ID aplikasi, `allowNavigation: ["*"]` (link server tetap dibuka di dalam aplikasi), `errorPath` |
| `android/app/src/main/java/…/MainActivity.java` | Mode kios, deep link pemasangan, lock task |
| `android/app/src/main/AndroidManifest.xml` | Izin kamera (hanya untuk QR), filter Home, skema `rajaemas-pelanggan://` |
| `android/app/src/debug/AndroidManifest.xml` | Izin `http` khusus build debug |
