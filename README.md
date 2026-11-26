# Raja Emas — Cek Emas Transparan (MVP)

Pelanggan melihat penimbangan dan uji kadar XRF langsung di tablet, menyetujui harga,
mengisi rekening sendiri, tanda tangan BAST, lalu menerima nota + laporan XRF lewat QR.

Login hanya untuk **CS dan admin** (`/admin`). Pelanggan tidak pernah login:
tablet counter dibuka dengan link berisi token counter (`/tablet/<token>`), sedangkan
nota dan laporan XRF memakai link bertanda tangan yang dibuka dari QR.

```
apps/server   API + realtime (Node, Fastify, Postgres)
apps/web      Konsol CS, tablet pelanggan, nota, laporan XRF (Vite + React)
apps/agent    Agent di laptop/mini PC counter: stream 3 kamera Tapo ke server (Node)
apps/edge-android  Alternatif agent: aplikasi Android untuk tablet edge khusus (Kotlin)
packages/shared  Rumus harga, karat, format — dipakai server & web
```

## Alur di counter

| Tahap | CS (laptop) | Pelanggan (tablet) |
|---|---|---|
| 1 Selamat datang | Isi nama/NIK/HP, tambah item | Sapaan + survei (sumber, kepemilikan, jumlah) |
| 2 Cek emas | Per item: ambil foto, timbang, **upload PDF PEDX** | Lihat kamera baki, timbangan, dan titik XRF live |
| 3 Persetujuan | Menunggu | Estimasi harga → Setuju / Tidak jadi |
| 4 Validasi | Timbang ulang + upload PDF XRF validasi | Lihat awal → validasi |
| 5 Tinjau | Menunggu | BAST, pilih bank, ketik no. rekening, tanda tangan |
| 6 Selesai | Tandai sudah ditransfer, tutup | QR nota + QR laporan XRF |

**Timbangan** tidak punya port data → layarnya difoto kamera. Tanpa API key, CS mengetik
berat dan foto layar timbangan disimpan sebagai bukti. Dengan `AI_API_KEY` (+ `AI_BASE_URL` untuk router seperti router.classai.id), angka
dibaca otomatis dari kamera lalu CS menekan "Tetapkan berat".

**XRF (PEDX)** → CS export PDF di PEDX lalu upload di konsol pada item yang dipilih.
Server membaca teks PDF; bila format tidak dikenali dan `AI_API_KEY` diisi, PDF dibaca oleh AI.
PDF asli disimpan dan bisa diunduh dari laporan. Titik yang salah dihapus dengan alasan
(tetap tercatat di `audit_log`).

**Harga** = berat bersih × kadar Au rata-rata × harga emas murni per gram cabang
(diatur admin, dikunci saat transaksi dibuat). Karat: pita n/24 (18K = 75,00–79,16%) —
cek ulang ke teks SNI 8880:2025 sebelum go-live (`packages/shared/src/index.ts`).

## Menjalankan (development)

```bash
npm install
cp apps/server/.env.example apps/server/.env   # isi DATABASE_URL (Layerbase) & APP_SECRET
npm run db:seed        # buat tabel + 1 cabang, 1 counter, user admin/cs1 (PIN 123456)
npm run dev:server     # http://localhost:8787
npm run dev:web        # http://localhost:5173
```

Agent simulasi (kamera palsu dari ffmpeg, tanpa Tapo): salin `apps/agent/config.sim.json`
ke `apps/agent/config.json`, isi `agentToken` dari tabel `counters`, lalu `npm run dev:agent`.

Contoh PDF untuk uji upload: `apps/server/test-fixtures/sample-pedx-sim.pdf`.
Tes parser: `cd apps/server && node --import tsx --test src/*.test.ts`.

## Setup per counter (120 cabang)

1. **Kamera Tapo C200C** (3 per counter): di app Tapo → Pengaturan → Lanjutan →
   *Akun Kamera*, buat username/password. RTSP: `rtsp://user:pass@IP:554/stream1`
   (stream2 = resolusi rendah). Beri IP tetap di router.
   - baki: di atas meja periksa · timbangan: mengarah tegak ke layar timbangan · xrf: ke mesin XRF
2. **Laptop counter**: install Node 22+, salin folder `apps/agent`, buat `config.json` dari
   `config.example.json` (URL server, `agentToken` counter, URL RTSP). Jalankan `npm install && npm start`
   (jadikan service Windows, mis. dengan NSSM, agar jalan otomatis).
3. **Tablet pelanggan**: buka `https://<web>/tampilan/<display_token>` dalam mode kios.
4. Kamera hanya streaming saat ada transaksi aktif (±1 fps, 640–960 px) untuk menghemat bandwidth.

## Sebelum produksi

- Isi `apps/web/src/config.ts` (alamat perusahaan, model & kalibrasi XRF) dan salin logo ke `apps/web/public/`.
- Kirim beberapa PDF asli PEDX untuk menyetel parser (`apps/server/src/xrfpdf.ts`).
- Simpan file (`storage/`) di object storage (S3/R2) dan batasi akses foto/tanda tangan.
- Halaman admin untuk cabang/counter/staf (saat ini lewat database / `seed.ts`).
- Server berjalan dengan zona waktu `Asia/Jakarta` (waktu di PDF dibaca sebagai waktu lokal).
