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
