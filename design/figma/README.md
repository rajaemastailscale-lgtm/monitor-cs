# Desain UI untuk Figma

Folder ini berisi 30 layar aplikasi Raja Emas dalam format **SVG**. File SVG bisa langsung diimpor ke Figma sebagai layer yang bisa diedit: teks tetap berupa teks, kotak dan tombol tetap berupa bentuk, ikon berupa vektor, dan foto tertanam di dalam file.

Semua layar diekspor langsung dari tampilan aplikasi yang berjalan (bukan digambar ulang), memakai data contoh fiktif. Nama, NIK, dan nomor HP di layar tidak mewakili orang sungguhan.

## Cara impor

1. Buka file Figma (atau buat baru).
2. Seret satu atau beberapa file `.svg` dari folder ini ke kanvas Figma. Cara lain: menu **File → Place image…**, atau `Ctrl/Cmd + Shift + K`.
3. Setiap file menjadi satu frame dengan ukuran layar aslinya.

**Font:** aplikasi dan file Figma kini memakai **Nunito** (Google Fonts, tersedia di Figma). SVG di folder ini diekspor sebelum pergantian font dan masih memakai Roboto: setelah impor, pilih teksnya lalu ganti ke Nunito, atau minta ekspor ulang.

**Catatan:** hasil impor berupa layer bebas (*absolute position*), bukan *auto layout* atau komponen. Untuk dijadikan design system, rapikan menjadi komponen di Figma, misalnya tombol, chip, kartu, dan tabel.

## Daftar layar

| Folder | Ukuran | Isi |
|---|---|---|
| `tablet/` | 1280 × 800 | Tablet pelanggan di counter, 9 tahap transaksi |
| `admin/` | lebar 1280 | Konsol petugas CS dan admin |
| `hp/` | lebar 390 | Layar petugas dan dokumen di HP |
| `dokumen/` | lebar 1280 | Dokumen yang diterima pelanggan |

Halaman yang panjang diekspor utuh sampai bawah, sehingga tingginya bisa lebih dari ukuran layar.

### Tablet pelanggan (`tablet/`)

| File | Layar |
|---|---|
| `01-selamat-datang` | Sapaan + survei (sumber info, kepemilikan, jumlah barang) |
| `02-cek-emas` | Pemeriksaan awal: tabel item, foto, timbangan, XRF |
| `03-persetujuan` | Hasil pemeriksaan & estimasi harga |
| `04-surat-kepemilikan` | Form + tanda tangan Surat Keterangan Kepemilikan Emas |
| `05-validasi` | Validasi ulang (perbandingan awal → validasi) |
| `06-surat-persetujuan` | Surat Persetujuan Transaksi + rekening + tanda tangan |
| `07-pembayaran` | Menunggu transfer + rating |
| `08-tanda-terima` | Bukti transfer + tanda tangan terima dana |
| `09-selesai` | Selesai: QR nota, surat, laporan XRF, ulasan Google |

### Konsol petugas (`admin/`)

| File | Layar |
|---|---|
| `01-login` | Masuk petugas |
| `02-konsol-transaksi-baru` | Foto KTP + data pelanggan + jenis transaksi |
| `03-konsol-cek-emas` | Cek emas: item, foto, timbangan, XRF |
| `04-konsol-persetujuan` | Menunggu persetujuan pelanggan |
| `05-konsol-validasi` | Validasi |
| `06-konsol-pembayaran` | Unggah bukti transfer |
| `07-konsol-selesai` | Transaksi selesai, dokumen, ulasan Google |
| `08-riwayat` | Riwayat transaksi |
| `09-pengaturan` | Pengaturan cabang (admin) |
| `10-kamera` | Kamera perangkat |

### HP (`hp/`)

`01-login`, `02-konsol-cek-emas`, `03-konsol-transaksi-baru`, `04-riwayat`, `05-pengaturan`, `06-nota`, `07-surat-persetujuan`.

### Dokumen pelanggan (`dokumen/`)

`01-nota`, `02-laporan-xrf`, `03-surat-kepemilikan`, `04-surat-persetujuan`.

## Warna dan tipografi utama

| Token | Nilai | Dipakai untuk |
|---|---|---|
| Ungu utama | `#3A1B47` | App bar, tombol utama, sidebar aktif |
| Ungu tua / teks | `#281A2D` | Teks utama, kartu total gelap |
| Ungu kedua | `#4A2358` | Gradasi app bar |
| Emas | `#C9A24A` / gradasi `#E6C770 → #C9A24A` | Aksen, tombol emas, nama pelanggan |
| Latar | `#FFF7FB` | Latar halaman (`--md-surface`) |
| Teks redup | `#6F6175` | Keterangan, label kecil |
| Font | Nunito 400 / 500 / 600 / 700 / 800 | Semua teks |
| Ikon | Material Symbols Rounded | Navigasi dan aksi |

Nilai lengkap ada di `apps/web/src/styles.css` (variabel `--md-*`, `--maroon`, `--gold`).

## Membuat ulang

Layar ini diekspor pada 29 Nov 2026 dari versi aplikasi saat itu. Bila tampilan aplikasi berubah, minta ekspor ulang. Prosesnya:

1. Menjalankan aplikasi dengan data contoh di database uji lokal.
2. Membuka setiap layar di browser.
3. Mengubahnya ke SVG dengan `dom-to-svg`, sambil mengganti ikon font menjadi SVG dan menanamkan semua gambar.
