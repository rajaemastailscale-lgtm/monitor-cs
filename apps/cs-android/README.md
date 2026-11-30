# Raja Emas CS: aplikasi Android untuk CS / admin

APK: **`rajaemas-monitoring-cs.apk`** (`release/`, tidak di-commit; buat dengan `npm run build:debug`).

Aplikasi Android (Capacitor) yang membuka **konsol CS/admin** (`{server}/admin`) di server Raja Emas
(bawaan `https://monitor-cs.rajaemas.cloud`). Isinya diambil langsung dari server, jadi perubahan tampilan
ikut tanpa memasang ulang APK. Semua menu petugas tersedia sesuai peran (konsol, riwayat, kamera, edge,
pengaturan, finance, checker).

| | Raja Emas CS | Raja Emas Tablet Pelanggan |
|---|---|---|
| APK | `rajaemas-monitoring-cs.apk` | `rajaemas-tablet-pelanggan.apk` ([apps/customer-android](../customer-android/README.md)) |
| ID aplikasi | `id.rajaemas.cs` | `id.rajaemas.pelanggan` |
| Membuka | `/admin` (login petugas) | `/tablet` (layar pelanggan) |
| Mode | Aplikasi biasa (Back, aplikasi lain) | Kios (layar penuh, selalu menyala, Back mati) |
| Kamera | Foto KTP & foto emas (kamera perangkat) | Memindai QR pemasangan |

## Memasang tablet pelanggan dengan QR

1. CS login di **Raja Emas CS**.
2. Di konsol, tekan **Pasang tablet (QR)**, pilih counter (bawaan: counter yang sedang dipakai).
3. Di tablet, buka **Raja Emas Tablet Pelanggan** → kamera pemindai terbuka → arahkan ke QR.
4. Tablet langsung terpasang ke akun CS itu di counter tersebut; dialog di aplikasi CS menutup sendiri
   dan konsol menampilkan *Tablet Anda: Counter N*.

QR berisi link `{server}/tablet?pasang=<kode>`: kode acak 10 karakter, **sekali pakai**, berlaku
**3 menit**, hanya untuk counter di cabang sesi CS. Tablet lama akun itu dan tablet lain di counter itu
dilepas (sama seperti pemasangan lewat login). Tercatat di audit log (`tablet.pair`, `via: qr`).

API: `POST /api/staff/pair-code {counterId}` → `{code, counter, expiresAt}` (petugas) ·
`GET /api/staff/pair-code/:code` → `{used, expired}` · `POST /api/tablet/pair-code {code}` → `{displayToken, counter, branch, cs}` (tablet, tanpa login).

## Build

```bash
npm install
npm run build:debug      # android/app/build/outputs/apk/debug/app-debug.apk
cp android/app/build/outputs/apk/debug/app-debug.apk release/rajaemas-monitoring-cs.apk
```

APK debug ditandatangani kunci debug laptop yang membuatnya; untuk pemasangan massal pakai build rilis
bertanda tangan (`android/keystore.properties`, sama seperti aplikasi tablet pelanggan). Ganti server:
tombol **Ganti server** saat hitung mundur, atau link `rajaemas-cs://setup?server=<alamat>`.
