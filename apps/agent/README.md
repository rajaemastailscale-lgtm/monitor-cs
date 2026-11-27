# Raja Emas Edge — Linux (Orange Pi / mini PC / laptop)

Versi Linux dari tablet edge Android. Satu edge per counter:

- **Kamera counter** → server, hanya saat counter melayani pelanggan (atau saat **Uji kamera**):
  Tapo (RTSP), webcam USB (`v4l2:/dev/video0`), ~1 gambar/detik per kamera.
- **Alat XRF TrueX** → server: tarik database hasil ukur alat lewat **ADB** (kabel USB atau
  Wi-Fi), buka (SQLCipher v3), kirim setiap pembacaan baru + fotonya ke
  `POST /api/agent/xrf-readings`. Server hanya menerima data alat dari edge.
- **Halaman status** di jaringan lokal: `http://<ip-orange-pi>:8090` (status server, kamera,
  alat XRF, tombol *Uji kamera*). Tidak menampilkan token.

## Perangkat yang disarankan

| Kebutuhan | Saran |
|---|---|
| Papan | Orange Pi 5 / 5 Plus (RK3588, 4–8 GB) atau Orange Pi 3B; mini PC x86 juga bisa |
| OS | Armbian / Ubuntu 22.04+ / Debian 12 (arm64) |
| Penyimpanan | eMMC/NVMe lebih awet dari microSD |
| Jaringan | LAN kabel ke router counter (kamera Tapo di jaringan yang sama) |
| Alat XRF | Kabel USB-C/USB-A ke port USB Orange Pi; di alat: *Opsi pengembang → USB debugging* |
| Daya | Adaptor resmi (5V/4A untuk Orange Pi 5); idealnya UPS kecil |

Tidak perlu layar. Pemasangan cukup lewat SSH.

## Pasang

```bash
git clone https://github.com/syuhadahanif13/monitor-cs.git && cd monitor-cs
sudo bash apps/agent/linux/install.sh
```

Installer: Node.js 22 (bila belum ada), `ffmpeg`, `adb`, aplikasi ke `/opt/rajaemas-edge`,
pengguna layanan `rajaemas-edge`, aturan udev agar ADB bisa membuka USB tanpa root, layanan
systemd **`rajaemas-edge`** (menyala saat boot, jalan ulang otomatis bila berhenti), dan perintah
`rajaemas-edge`. Modul SQLCipher membawa biner siap pakai untuk linux-arm64/x64 — tidak ada
kompilasi di papan.

### Pasangkan ke counter

1. Admin buka **/admin/pengaturan → Counter → Pasang tablet edge**. Isi kamera bila perlu
   (`rtsp://…`, `tablet` = webcam USB `/dev/video0`, atau `v4l2:/dev/video1`) dan pilih **Alat XRF**
   (kabel USB / Wi-Fi ADB).
2. Tekan **"Salin perintah Linux / Orange Pi"** lalu tempel di terminal Orange Pi:

   ```bash
   sudo rajaemas-edge setup 'rajaemas-edge://setup?server=https://monitor-cs.rajaemas.cloud&token=…&xrfdevice=usb'
   ```

3. Colok alat XRF. Di layar alat muncul **"Allow USB debugging?"** → centang *Always allow* →
   *Allow*. Halaman status menampilkan "Alat XRF terhubung · #N".

## Perintah

```bash
rajaemas-edge status     # status layanan + JSON status
rajaemas-edge logs       # log berjalan (journalctl)
sudo rajaemas-edge restart
sudo rajaemas-edge setup '<link>'   # pasang ulang / pindah counter
```

Config: `/etc/rajaemas-edge/config.json` · status alat XRF terakhir: `/var/lib/rajaemas-edge/state.json`.
Update: `git pull && sudo bash apps/agent/linux/install.sh` (config tidak berubah).

## config.json

| Kunci | Contoh | Keterangan |
|---|---|---|
| `serverUrl` | `https://monitor-cs.rajaemas.cloud` | Alamat server |
| `agentToken` | dari *Pengaturan* admin | Token counter (rahasia) |
| `cameras.baki` / `timbangan` / `xrf` | `rtsp://…/stream1`, `v4l2:/dev/video0` | Kosong = mati; `lavfi:…` kamera tiruan; `avf:0` webcam macOS |
| `fps`, `width` | `1`, `960` | Gambar per detik per kamera, lebar gambar |
| `xrf.mode` | `usb` \| `wifi` \| `off` | Sambungan ke alat XRF TrueX |
| `xrf.host` | `192.168.1.50:5555` | Untuk `wifi` (alat dalam mode `adb tcpip 5555`) |
| `xrf.path` | `/mnt/media_rw/extsd/TrueX` | Folder TrueX di kartu SD alat |
| `statusPort` | `8090` | Halaman status lokal; `0` = mati |

## Catatan

- **Satu edge per counter.** Bila tablet Android dan Orange Pi memakai token counter yang sama,
  server memutus salah satunya bergantian. Pilih salah satu.
- Pertama kali tersambung ke sebuah alat XRF, hanya pembacaan 24 jam terakhir yang dikirim.
- Wi-Fi ADB hilang setiap alat XRF restart (`adb tcpip 5555` harus diulang dari komputer); kabel
  USB lebih andal.
- ffmpeg sistem dipakai bila ada (Orange Pi: bisa memakai dekoder hardware); di laptop tanpa
  ffmpeg dipakai `ffmpeg-static`.
