# API Status Layanan untuk Mesin Antrian — Raja Emas Indonesia

Panduan untuk tim yang membuat mesin antrian. Sistem counter Raja Emas memberi tahu mesin antrian saat sebuah counter selesai melayani pelanggan, supaya mesin bisa memanggil nomor berikutnya.

| | |
|---|---|
| **Versi** | 1.0 |
| **Alamat dasar** | `https://monitor-cs.rajaemas.cloud/api/antrian/v1` |
| **Format** | JSON UTF-8, waktu ISO 8601 UTC (akhiran `Z`; WIB = UTC+7) |
| **Data pelanggan** | Tidak ada. Nama, NIK, dan nomor HP tidak pernah dikirim. |

---

## 1. Cara kerja

```
CS menekan "Tutup & pelanggan berikutnya"
        │
        ▼
Sistem counter ── POST service.finished ──▶ Mesin antrian ──▶ panggil nomor berikutnya ke counter itu
```

| Event | Kapan dikirim | Yang dilakukan mesin antrian |
|---|---|---|
| `service.finished` | CS menekan **Tutup & pelanggan berikutnya**. Counter sudah kosong. | **Panggil nomor berikutnya** ke counter ini |
| `service.started` | CS membuka transaksi, setelah data identitas pelanggan diisi | Opsional: tampilkan "sedang dilayani" |

Yang perlu diketahui:

- **Selesai berarti counter kosong, bukan pembayaran lunas.** Event tetap dikirim bila pelanggan tidak jadi bertransaksi.
- **Nomor antrian diatur mesin antrian.** Sistem counter tidak tahu nomor tiket. Cocokkan lewat counter: tiket yang sedang dipanggil di counter itu sudah selesai.
- **Pelanggan yang tidak datang** saat dipanggil tidak menghasilkan event, karena CS belum membuka transaksi. Mesin antrian perlu tombol panggil ulang atau lewati sendiri.
- **Akun demo tidak mengirim apa pun**, jadi latihan CS tidak menggerakkan antrian.

---

## 2. Pilih cara menerima

| | A. Webhook (disarankan) | B. Ambil berkala |
|---|---|---|
| Cara | Sistem counter mengirim ke alamat Anda | Mesin antrian bertanya ke sistem counter |
| Jeda | Langsung | 0,5 detik ditambah jeda antarpermintaan |
| Syarat | Punya alamat HTTPS yang bisa dibuka dari internet | Cukup koneksi internet keluar |
| Cocok untuk | Server antrian pusat | Mesin di dalam jaringan toko |

Data eventnya sama. Pakai salah satu saja untuk memanggil nomor, supaya tidak memanggil dua kali.

---

## 3. Yang perlu disepakati

| Dari | Yang diberikan |
|---|---|
| Raja Emas | Kunci API. Satu kunci dipakai di dua arah. |
| Tim antrian | Alamat webhook, bila memakai cara A. Satu alamat untuk semua cabang. |
| Tim antrian | Pemetaan counter: nomor loket di mesin antrian ke `counter.id` dari `GET /counters`. Pakai `id`, karena nama counter bisa berubah dan sama di cabang lain. |

Kirim kunci lewat saluran yang aman, bukan grup chat. Jangan simpan kunci di kode atau halaman yang terbuka di browser.

---

## 4. Cara A: webhook

### 4.1 Permintaan yang Anda terima

```http
POST /alamat/webhook/anda HTTP/1.1
Content-Type: application/json
Authorization: Bearer <kunci API>
X-Event-Id: 1024
```

```json
{
  "id": 1024,
  "event": "service.finished",
  "occurred_at": "2026-12-03T04:21:09.512Z",
  "test": false,
  "branch": { "id": "d9026a01-9e16-4baa-aae6-2a81af75ec1c", "code": "PST", "name": "RAJA EMAS - PUSAT" },
  "counter": { "id": "042d2f6c-2ba3-4e3c-9395-4fb39a75411d", "name": "Counter 1", "status": "available" },
  "service": {
    "id": "c91274e3-0ffc-4332-9b51-f86f55e1d8ac",
    "no": "RE/2026/00012",
    "type": "jual",
    "type_label": "Jual (buyback)",
    "started_at": "2026-12-03T04:02:40.100Z",
    "finished_at": "2026-12-03T04:21:09.512Z",
    "result": "completed"
  }
}
```

### 4.2 Arti field

| Field | Isi |
|---|---|
| `id` | Nomor event, selalu naik. Pengiriman ulang memakai `id` yang sama. |
| `event` | `service.finished` atau `service.started`. Abaikan nilai lain yang belum dikenal. |
| `occurred_at` | Waktu kejadian |
| `test` | `true` = event percobaan. **Jangan memanggil nomor sungguhan.** |
| `branch` | Cabang. `code` adalah kode cabang. |
| `counter.status` | `available` (kosong) atau `serving` (sedang melayani) |
| `service.id`, `service.no` | ID dan nomor transaksi |
| `service.type` | `jual` (pelanggan menjual emas), `beli` (pelanggan membeli emas), `cek` (cek emas) |
| `service.started_at`, `service.finished_at` | Mulai dan selesai. `finished_at` bernilai `null` di `service.started`. |
| `service.result` | `completed` = selesai. `cancelled` = tidak jadi. `awaiting_payment` = counter ditutup, pembayaran menyusul. `null` di `service.started`. |

Ketiga nilai `result` sama-sama berarti counter kosong. Panggil nomor berikutnya apa pun hasilnya. Field baru bisa ditambahkan sewaktu-waktu, jadi abaikan field yang tidak dikenal.

### 4.3 Jawaban Anda

Jawab **HTTP 2xx dalam 8 detik**. Isi jawaban tidak dibaca. Simpan event dulu, jawab, baru proses pemanggilan. Pengalihan (3xx) dianggap gagal.

### 4.4 Bila pengiriman gagal

| Kejadian | Yang dilakukan sistem counter |
|---|---|
| Jawaban bukan 2xx, atau tidak ada jawaban | Dikirim ulang setelah 5, 10, 20, dan 40 detik, lalu setiap 1 menit |
| Ada event lebih baru di counter yang sama | Event lama yang gagal dilewati. Hanya keadaan terbaru yang dikirim. |
| Sudah 15 menit | Berhenti, supaya mesin tidak memanggil orang terlalu terlambat |

### 4.5 Aturan wajib di penerima

1. **Periksa `Authorization`.** Tolak dengan 401 bila kuncinya tidak sama.
2. **Proses setiap `id` sekali saja.** Event yang sama bisa datang dua kali, misalnya bila jawaban Anda hilang di jalan.
3. **Abaikan `id` yang lebih kecil** dari `id` terakhir yang sudah diproses untuk counter itu.
4. **Abaikan `test: true`** di antrian sungguhan.

### 4.6 Contoh penerima (Node.js)

```js
import express from 'express';

const KUNCI = process.env.RAJAEMAS_ANTRIAN_KEY;
const terakhir = new Map(); // counter.id → id event terakhir; simpan di database untuk produksi

const app = express();
app.use(express.json());

app.post('/webhook/layanan', (req, res) => {
  if (req.get('authorization') !== `Bearer ${KUNCI}`) return res.sendStatus(401);
  const e = req.body;
  res.sendStatus(200);

  if (e.test) return console.log('Event percobaan diterima', e);
  if (e.id <= (terakhir.get(e.counter.id) ?? 0)) return; // sudah diproses
  terakhir.set(e.counter.id, e.id);

  if (e.event === 'service.finished') panggilBerikutnya(e.branch.code, e.counter.id);
});

app.listen(3000);
```

`panggilBerikutnya` adalah fungsi di sistem antrian Anda.

---

## 5. Cara B: ambil berkala

Semua permintaan memakai header `Authorization: Bearer <kunci API>`.

### 5.1 `GET /events`

| Parameter | Isi |
|---|---|
| `after` | `id` event terakhir yang sudah diproses. Tanpa `after`, daftar kosong dan hanya `last_id` yang diberikan. |
| `branch` | Kode cabang, misalnya `PST`. Kosong = semua cabang. |
| `limit` | 1–200, bawaan 50 |

**Langkahnya:**

1. Saat pertama kali dipasang, panggil tanpa `after`. Simpan `last_id`. Event lama tidak ikut terpanggil.

   ```bash
   curl -s "https://monitor-cs.rajaemas.cloud/api/antrian/v1/events?branch=PST" \
     -H "Authorization: Bearer $RAJAEMAS_ANTRIAN_KEY"
   ```

   ```json
   { "data": [], "last_id": 1023, "has_more": false }
   ```

2. Setiap **2–3 detik**, panggil dengan `after` = `last_id` terakhir.

   ```bash
   curl -s "https://monitor-cs.rajaemas.cloud/api/antrian/v1/events?branch=PST&after=1023" \
     -H "Authorization: Bearer $RAJAEMAS_ANTRIAN_KEY"
   ```

3. Proses `data` berurutan, lalu simpan `last_id` yang baru. Bila `has_more` bernilai `true`, langsung panggil lagi.

Isi setiap event sama dengan [bagian 4.1](#41-permintaan-yang-anda-terima), ditambah `delivery` yang mencatat pengiriman webhook:

```json
"delivery": { "status": "delivered", "attempts": 1, "error": null, "delivered_at": "2026-12-03T04:21:09.640Z" }
```

| `delivery.status` | Arti |
|---|---|
| `delivered` | Diterima webhook |
| `pending` | Sedang dikirim atau menunggu kirim ulang |
| `superseded` | Dilewati karena ada event lebih baru di counter itu |
| `failed` | Tidak terkirim sampai 15 menit |
| `pull_only` | Webhook belum diatur |
| `test` | Event percobaan |

**Setelah mesin mati atau internet putus**, periksa `occurred_at`. Jangan memanggil nomor untuk event yang sudah lewat lebih dari 15 menit. Event disimpan 30 hari.

### 5.2 `GET /counters`

Daftar counter dan keadaannya saat ini. Pakai untuk pemetaan loket dan untuk mencocokkan tampilan setelah mesin menyala kembali. Parameter `branch` sama seperti di atas.

```json
{
  "server_time": "2026-12-03T04:22:00.000Z",
  "data": [
    {
      "id": "042d2f6c-2ba3-4e3c-9395-4fb39a75411d",
      "name": "Counter 1",
      "branch": { "id": "d9026a01-9e16-4baa-aae6-2a81af75ec1c", "code": "PST", "name": "RAJA EMAS - PUSAT" },
      "status": "available",
      "service": null
    }
  ]
}
```

> **Jangan memanggil nomor hanya karena `status` bernilai `available`.** Saat CS masih mengisi data identitas pelanggan, transaksi belum dibuka dan counter masih tampak `available`. Counter tanpa petugas juga tampak `available`. Pemanggilan harus berdasarkan event `service.finished`.

---

## 6. Mencoba sambungan

`POST /test` mengirim event contoh dengan `test: true` untuk satu counter. Event ini dikirim ke webhook (bila sudah diatur) dan muncul di `GET /events`. Tidak ada transaksi yang dibuat.

```bash
curl -s -X POST https://monitor-cs.rajaemas.cloud/api/antrian/v1/test \
  -H "Authorization: Bearer $RAJAEMAS_ANTRIAN_KEY" \
  -H "Content-Type: application/json" \
  -d '{"counter_id":"042d2f6c-2ba3-4e3c-9395-4fb39a75411d","event":"service.finished"}'
```

`event` boleh dikosongkan; bawaannya `service.finished`. Jawabannya berisi event yang dikirim (`sent`) dan hasil webhook:

```json
"webhook": { "configured": true, "delivered": true, "http_status": 200, "error": null }
```

**Daftar uji sebelum dipakai di toko:**

- [ ] `GET /counters` menampilkan semua counter cabang, dan setiap loket sudah dipetakan ke `counter.id`
- [ ] `POST /test` diterima dan tidak memanggil nomor sungguhan
- [ ] Permintaan dengan kunci salah ditolak penerima Anda
- [ ] Event dengan `id` yang sama dikirim dua kali, dan hanya satu nomor yang dipanggil
- [ ] Penerima dimatikan 1 menit lalu dinyalakan, dan event yang tertunda masuk
- [ ] Satu transaksi sungguhan di toko: CS menutup counter, nomor berikutnya terpanggil ke loket yang benar

---

## 7. Kode kesalahan

```json
{ "error": { "code": "unauthorized", "message": "Kunci API salah atau tidak dikirim" } }
```

| HTTP | `code` | Arti |
|---|---|---|
| 400 | `bad_request` | Parameter salah |
| 401 | `unauthorized` | Kunci salah atau tidak dikirim |
| 404 | `branch_not_found`, `counter_not_found` | Kode cabang atau `counter_id` tidak ada |
| 500 | `server_error` | Gangguan server. Coba lagi beberapa detik kemudian. |
| 503 | `not_configured` | Kunci API belum dipasang di server Raja Emas |
