# Raja Emas Edge — aplikasi Android untuk tablet edge

Tablet Android khusus di counter yang mengambil gambar dari kamera Tapo (RTSP lewat Wi-Fi)
dan/atau kamera belakang tablet itu sendiri, lalu mengirim ±1 gambar/detik per kamera ke
server **hanya saat CS sedang melayani pelanggan**. Protokolnya sama dengan agent Node
(`apps/agent`), jadi server tidak perlu diubah.

## Fitur

- **Sampai 3 kamera sekaligus**, satu per peran: **baki**, **timbangan**, **xrf**. Sumber per peran:
  Tapo (RTSP) atau kamera belakang tablet (kamera tablet untuk satu peran saja; paling tajam untuk
  membaca layar timbangan). Teruji di emulator: 2 stream RTSP + kamera tablet bersamaan.
- Jika kamera RTSP tidak tampil dalam 12 detik, aplikasi beralih otomatis antara decoder hardware
  dan software (beberapa tablet membatasi jumlah decoder hardware sekaligus).
- Layar status: pratinjau kamera, koneksi server, standby/melayani, baterai, kapan gambar terakhir terkirim.
- Mode kios: aplikasi bisa dijadikan *home app* (otomatis terbuka setelah tablet menyala),
  layar selalu menyala, dan terkunci bila tablet diset sebagai *device owner*.
- Pemasangan lewat QR dari `/admin/pengaturan` → **Pasang tablet edge**.
- Peringatan bila tablet terus dicas di 100% (risiko baterai menggembung).
- **▶ Uji kamera**: menyalakan semua kamera dan mengirim gambarnya ke server tanpa transaksi, untuk cek pemasangan; mati otomatis setelah 5 menit atau lewat **■ Hentikan uji**.
- **Portrait atau landscape**: tampilan mengikuti putaran tablet. Landscape = kamera berdampingan, portrait = kamera bertumpuk; gambar kamera tablet ikut tegak. Kunci rotasi Android tetap dihormati, jadi untuk memaku satu orientasi cukup aktifkan kunci rotasi di tablet.
- **Alat XRF TrueX**: tablet menarik hasil ukur langsung dari alat XRF (kabel USB OTG atau Wi-Fi ADB) dan mengirimkannya ke CS Monitor. Atur di Pengaturan → "Alat XRF TrueX"; chip "Alat XRF terhubung · #N" menunjukkan pembacaan terakhir yang terkirim. Lihat README utama bagian 5.5a.

## Dikelola dari website (`/edge`) — versi 1.1

Sejak versi **1.1** tablet edge mengirim status ke server tiap 5 detik dan menerima perintah dari
panel **https://<domain>/edge** (admin cabang / admin pusat), sama seperti edge Linux:

- status: server, standby/melayani, uji kamera, tiap kamera, alat XRF, baterai, versi;
- **Pratinjau** kamera, **Uji kamera**, **Jalankan ulang**;
- **Atur**: sumber tiap kamera (*Kamera tablet ini* / Tapo RTSP / mati), gambar per detik (1–5),
  lebar gambar, alat XRF (USB OTG / Wi-Fi ADB + IP / tidak dipakai).

Alamat server dan token hanya bisa diubah di tablet (Pengaturan / QR). Tablet versi lama (0.1.0)
tetap jalan, tetapi di panel hanya tampil online/offline — perbarui APK untuk fitur di atas.

APK siap pasang: `release/rajaemas-edge-1.1-debug.apk` (folder `release/` tidak di-commit; buat ulang
dengan perintah di bawah). Pasang di atas versi lama: `adb install -r …` atau buka file APK di tablet.

## Build

Butuh Android Studio (atau JDK 17+ dan Android SDK 36).

```bash
cd apps/edge-android
./gradlew :app:assembleDebug
# hasil: app/build/outputs/apk/debug/app-debug.apk
```

Pasang ke tablet: `adb install -r app/build/outputs/apk/debug/app-debug.apk`,
atau salin file APK ke tablet lalu buka.

## Memasang di counter

1. **Tablet**: Android 8+, sebaiknya punya fitur batas pengisian baterai
   (Samsung: Pengaturan → Baterai → *Lindungi baterai*). Hubungkan ke Wi-Fi 5 GHz cabang.
2. **Kamera Tapo**: buat *Akun Kamera* di app Tapo, matikan Mode Privasi, beri IP tetap di router.
   Sebaiknya kamera di 2.4 GHz, tablet di 5 GHz.
3. Buka aplikasi **Raja Emas Edge**.
4. Di laptop admin: `/admin/pengaturan` → baris counter → **Pasang tablet edge**. Isi URL tiap
   kamera (atau `tablet`), lalu pindai QR dengan kamera tablet. Alamat server, token, dan semua
   kamera terisi sekaligus. Format link:
   `rajaemas-edge://setup?server=…&token=…&baki=rtsp://…&timbangan=tablet&xrf=rtsp://…&fps=1&width=960`
   (parameter kamera opsional).
   Bila kamera tablet tidak membuka aplikasi dari QR, isi manual: alamat server dan token
   (token tampil di bawah QR).
5. Jika QR tidak membawa kamera, pilih sumber tiap kamera di layar pengaturan, mis.:
   - Baki → Kamera Tapo `rtsp://akun:pass@192.168.1.21:554/stream2`
   - Timbangan → **Kamera tablet ini** (pasang tablet di atas timbangan, menghadap layar angka)
   - XRF → Kamera Tapo `rtsp://akun:pass@192.168.1.23:554/stream2`
6. **Simpan & mulai**. Di konsol CS harus tampil **Kamera online**.
7. Tekan tombol Home → pilih **Raja Emas Edge** → *Selalu*. Tablet akan selalu kembali ke aplikasi ini.

Pengaturan dibuka lewat tombol **⚙ Pengaturan** di kanan atas (atau menekan lama tulisan *RAJA EMAS · EDGE*). Di halaman Pengaturan ada **← Kembali** dan **Wi-Fi** (pengaturan Wi-Fi Android). Tombol Back Android kembali dari Pengaturan ke layar utama; di layar utama Back tidak menutup aplikasi.

## Mode kios penuh (opsional, disarankan)

Pada tablet yang baru di-reset pabrik (belum ada akun Google), dari laptop:

```bash
adb shell dpm set-device-owner id.rajaemas.edge/.EdgeAdminReceiver
```

Aplikasi lalu mengunci tablet (tombol Home/Recent tidak keluar dari aplikasi).
Untuk 120 tablet, gunakan MDM (mis. Headwind MDM / Android Enterprise) agar instalasi dan
update aplikasi bisa dari pusat.

## Catatan teknis

- RTSP diputar dengan Media3 ExoPlayer (decode hardware, RTP lewat TCP), ditampilkan di
  `TextureView`, lalu gambar diambil dengan `getBitmap()` → JPEG → base64 → WebSocket.
- Kamera hanya menyala saat server mengirim `{"type":"active","on":true}` agar tablet tidak panas.
- Gambar diambil dari tampilan di layar, jadi aplikasi harus tetap di depan (kios) — ini
  disengaja untuk tablet khusus.
- Link pemasangan yang sama tidak diproses dua kali, sehingga Android yang mengulang intent
  lama (setelah update/restart) tidak menimpa pengaturan.
- Uji di emulator: emulator Android memakai port 8554 di laptop, jadi server RTSP uji harus
  memakai port lain (mis. MediaMTX dengan `MTX_RTSPADDRESS=:8555`).
