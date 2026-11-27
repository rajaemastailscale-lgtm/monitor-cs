-- Idempotent schema; applied on server start.

CREATE TABLE IF NOT EXISTS branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kode text UNIQUE NOT NULL,
  nama text NOT NULL,
  alamat text NOT NULL DEFAULT '',
  harga_murni bigint NOT NULL DEFAULT 0,          -- Rp per gram Au 100%
  harga_updated_at timestamptz
);

CREATE TABLE IF NOT EXISTS counters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES branches(id),
  nama text NOT NULL,
  display_token text UNIQUE NOT NULL,
  agent_token text UNIQUE NOT NULL,
  active_tx_id uuid
);

CREATE TABLE IF NOT EXISTS staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES branches(id),
  nama text NOT NULL,
  username text UNIQUE NOT NULL,
  pin_hash text NOT NULL,
  role text NOT NULL DEFAULT 'cs'                  -- cs | admin
);

CREATE TABLE IF NOT EXISTS doc_sequences (
  year int PRIMARY KEY,
  last int NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  no text UNIQUE NOT NULL,
  branch_id uuid NOT NULL REFERENCES branches(id),
  counter_id uuid NOT NULL REFERENCES counters(id),
  staff_id uuid NOT NULL REFERENCES staff(id),
  step text NOT NULL DEFAULT 'welcome',
  status text NOT NULL DEFAULT 'aktif',
  customer jsonb NOT NULL,
  survey jsonb,
  harga_murni bigint NOT NULL,
  approved_at timestamptz,
  bank jsonb,
  signature_path text,
  total bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  paid_at timestamptz
);

CREATE TABLE IF NOT EXISTS items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tx_id uuid NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  no int NOT NULL,
  jenis text NOT NULL DEFAULT 'Perhiasan',
  nama text NOT NULL DEFAULT 'Perhiasan',
  kondisi text NOT NULL DEFAULT 'Baik',
  report_code text UNIQUE NOT NULL,
  -- per phase: awal / validasi
  awal_berat numeric(10,2),
  awal_berat_src text,
  awal_berat_foto text,
  awal_non_emas numeric(10,2) NOT NULL DEFAULT 0,
  awal_foto text,
  val_berat numeric(10,2),
  val_berat_src text,
  val_berat_foto text,
  val_non_emas numeric(10,2) NOT NULL DEFAULT 0,
  val_foto text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS xrf_measurements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  counter_id uuid NOT NULL REFERENCES counters(id),
  item_id uuid REFERENCES items(id) ON DELETE SET NULL,
  phase text,
  au numeric(7,3) NOT NULL,
  elements jsonb NOT NULL,
  method text,
  sample_name text,
  measured_at timestamptz NOT NULL,
  pdf_path text,                                   -- original PEDX PDF
  source_file text,
  row_hash text NOT NULL,
  excluded boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (counter_id, row_hash)
);
CREATE INDEX IF NOT EXISTS xrf_item_idx ON xrf_measurements(item_id, phase);

-- Every change that affects money/weight/kadar is recorded here.
CREATE TABLE IF NOT EXISTS audit_log (
  id bigserial PRIMARY KEY,
  tx_id uuid,
  actor text NOT NULL,
  action text NOT NULL,
  data jsonb,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_tx_idx ON audit_log(tx_id);

-- v2: KTP, rating, bukti transfer, tanda terima akhir, WhatsApp
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS ktp_path text;              -- private, staff only
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS rating int;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS rating_comment text;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS rated_at timestamptz;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS paid_proof_path text;       -- bukti transfer
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS receipt_signature_path text; -- TTD tanda terima (tahap akhir)
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS received_at timestamptz;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS wa_sent_at timestamptz;

-- v3: verifikasi identitas ke data kependudukan (api.co.id)
CREATE TABLE IF NOT EXISTS idv_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nik text NOT NULL,
  name text NOT NULL,
  dob text NOT NULL,                 -- DD-MM-YYYY
  result text NOT NULL,              -- verified | rejected
  reference_number text,
  message text,
  reject_code text,
  reject_reason text,
  raw jsonb,
  staff_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idv_lookup_idx ON idv_checks(nik, dob, created_at DESC);
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS idv jsonb;   -- hasil verifikasi atau override

-- v4: data pelanggan; identitas yang sudah terverifikasi tidak diverifikasi ulang
CREATE TABLE IF NOT EXISTS customers (
  nik text PRIMARY KEY,
  nama text NOT NULL,
  tgl_lahir text,                    -- DD-MM-YYYY
  hp text,
  verified_at timestamptz,           -- null = belum terverifikasi
  idv_reference text,
  idv_check_id uuid,
  tx_count int NOT NULL DEFAULT 0,
  last_tx_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Pindahkan hasil verifikasi yang sudah ada (paling baru per NIK).
INSERT INTO customers (nik, nama, tgl_lahir, verified_at, idv_reference, idv_check_id)
SELECT DISTINCT ON (nik) nik, name, dob, created_at, reference_number, id
  FROM idv_checks WHERE result = 'verified' AND reference_number NOT LIKE 'IDV-UJI-%'
 ORDER BY nik, created_at DESC
ON CONFLICT (nik) DO NOTHING;

-- v5: feed hasil ukur langsung dari alat XRF TrueX (LANScientific) handheld.
-- Aliran mentah per pembacaan, belum tertaut ke transaksi/item. CS menautkan
-- (menempelkan) pembacaan ke sebuah item pada tahap lanjutan. Idempoten:
-- satu baris per (serial_number, reading_no) dari alat.
CREATE TABLE IF NOT EXISTS xrf_device_readings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  serial_number text NOT NULL,            -- SN alat (TrueX: "1537369")
  reading_no int NOT NULL,                -- nomor pembacaan di alat (cocok dgn foto pic/#N.png)
  name text,                              -- label alat (mis. "#1")
  mode text,                              -- mode uji (mis. 贵金属 = logam mulia)
  method text,                            -- metode (mis. "Factory_Default")
  best_match text,                        -- grade terbaik (mis. "23.61K")
  au numeric(7,3),                        -- kadar Au (%), null bila Au tak terdeteksi
  elements jsonb NOT NULL,                -- {Au:98.42, Ag:0.96, ...} simbol->nilai (%)
  unit text,                              -- satuan nilai (biasanya "%")
  measured_at timestamptz NOT NULL,       -- dari timestamp epoch-ms alat
  device_time text,                       -- string waktu lokal alat (mis. "2026-11-24 18:02:22")
  photo_path text,                        -- foto pembacaan bila sudah ditarik (pic/#N.png)
  item_id uuid REFERENCES items(id) ON DELETE SET NULL,  -- terisi saat CS menautkan ke item
  phase text,                             -- awal | validasi, terisi saat ditautkan
  attached_at timestamptz,                -- kapan ditautkan ke item
  raw jsonb NOT NULL,                     -- record JSON utuh dari ekstraksi (± dan LOD per unsur)
  source_file text,                       -- nama file sumber ekstraksi
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (serial_number, reading_no)
);
CREATE INDEX IF NOT EXISTS xrf_device_measured_idx ON xrf_device_readings(serial_number, measured_at DESC);
CREATE INDEX IF NOT EXISTS xrf_device_item_idx ON xrf_device_readings(item_id, phase);
-- Counter tempat alat dipakai (diisi ingestor di laptop counter bila diketahui; boleh null untuk
-- ingest ad-hoc). measurement_id = titik xrf_measurements yang dibuat saat pembacaan ditautkan.
ALTER TABLE xrf_device_readings ADD COLUMN IF NOT EXISTS counter_id uuid REFERENCES counters(id);
ALTER TABLE xrf_device_readings ADD COLUMN IF NOT EXISTS measurement_id uuid REFERENCES xrf_measurements(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS xrf_device_unassigned_idx ON xrf_device_readings(counter_id, item_id, measured_at DESC);
