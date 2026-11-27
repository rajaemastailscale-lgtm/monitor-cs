// Ingestor hasil ukur XRF TrueX (LANScientific) handheld → penyimpanan aplikasi.
//
// Membaca output ekstraksi TrueX (file JSON, satu record per pembacaan — hasil
// dari truex_extract.sh / truex_pull.sh di folder /Downloads/xrf/TrueX) lalu
// memasukkan tiap pembacaan ke tabel `xrf_device_readings`.
//
// Idempoten: satu baris per (serial_number, reading_no). Menjalankan ulang pada
// file yang sama tidak menduplikasi; hanya pembacaan baru yang masuk
// (ON CONFLICT DO NOTHING).
//
// Jalankan:
//   npm -w apps/server run ingest:truex -- <path/ke/sample_live.json>
// atau beri folder export (akan mencari *.json di dalamnya):
//   npm -w apps/server run ingest:truex -- /Users/.../Downloads/xrf/TrueX/live/export
// atau lewat env:
//   TRUEX_JSON=/path/sample_live.json npm -w apps/server run ingest:truex
//
// Opsional: tandai pembacaan milik counter tertentu (dijalankan di laptop counter), agar muncul
// sebagai "hasil XRF alat" di konsol counter itu:
//   npm -w apps/server run ingest:truex -- <path> --counter <uuid-counter>
//   COUNTER_ID=<uuid> npm -w apps/server run ingest:truex -- <path>
import fs from 'node:fs';
import path from 'node:path';
import { applySchema, pool, q } from './db.ts';
import { saveFile } from './storage.ts';

// ---- Bentuk record dari ekstraksi TrueX --------------------------------
interface TruexElement {
  element: string; // simbol unsur, mis. "Au"
  value: string; // nilai (biasanya %) sebagai string
  error?: string; // ± marginal error
  lod?: string; // limit of detection
  units?: string;
}
interface TruexReading {
  readingNo: number;
  name?: string;
  mode?: string;
  method?: string;
  unit?: string;
  time?: string; // string waktu lokal alat
  timestamp: number; // epoch-ms
  serialNumber: string;
  bestMatch?: string;
  elements: TruexElement[];
  [k: string]: unknown;
}

const num = (v: unknown): number | null => {
  if (v == null || v === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

/** {Au:98.42, Ag:0.96, ...} simbol→nilai, hanya unsur bernilai numerik. */
function elementMap(els: TruexElement[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of els ?? []) {
    const v = num(e.value);
    if (e.element && v != null) out[e.element] = v;
  }
  return out;
}

/** Ambil argumen bukan-flag pertama sebagai path; --counter <uuid> opsional. */
function parseArgs(argv: string[]): { path?: string; counterId?: string } {
  let path: string | undefined;
  let counterId = process.env.COUNTER_ID || undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--counter' || a === '-c') counterId = argv[++i];
    else if (a.startsWith('--counter=')) counterId = a.slice('--counter='.length);
    else if (!a.startsWith('-') && path === undefined) path = a;
  }
  return { path, counterId };
}

function resolveInput(arg?: string): string {
  const p = arg || process.env.TRUEX_JSON;
  if (!p) {
    console.error(
      'Beri path file JSON hasil ekstraksi TrueX, mis.:\n' +
        '  npm -w apps/server run ingest:truex -- /path/ke/sample_live.json',
    );
    process.exit(1);
  }
  const abs = path.resolve(p);
  if (!fs.existsSync(abs)) {
    console.error(`File/folder tidak ditemukan: ${abs}`);
    process.exit(1);
  }
  if (fs.statSync(abs).isDirectory()) {
    // Folder export: ambil *.json (selain *_flat / sqlite); pilih yang paling baru.
    const jsons = fs
      .readdirSync(abs)
      .filter((f) => f.endsWith('.json'))
      .map((f) => path.join(abs, f))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    if (!jsons.length) {
      console.error(`Tidak ada file .json di folder: ${abs}`);
      process.exit(1);
    }
    return jsons[0];
  }
  return abs;
}

/** Cari foto alat untuk sebuah pembacaan. Alat menyimpan `pic/#<readingNo>.png`.
 * Dari `.../live/export/sample_live.json`, folder foto ada di `.../live/pic/`. */
function findPhoto(jsonFile: string, readingNo: number): string | null {
  const dir = path.dirname(jsonFile);
  const base = process.env.TRUEX_PIC_DIR
    ? [process.env.TRUEX_PIC_DIR]
    : [path.resolve(dir, '..', 'pic'), path.resolve(dir, 'pic'), path.resolve(dir, '..', 'sample_data', 'pic')];
  for (const d of base) {
    const p = path.join(d, `#${readingNo}.png`);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

async function main() {
  const { path: inPath, counterId } = parseArgs(process.argv.slice(2));
  const file = resolveInput(inPath);
  const rows = JSON.parse(fs.readFileSync(file, 'utf8')) as TruexReading[];
  if (!Array.isArray(rows)) {
    console.error('File JSON bukan array pembacaan.');
    process.exit(1);
  }
  const sourceFile = path.basename(file);
  console.log(`Membaca ${rows.length} pembacaan dari ${file}${counterId ? ` (counter ${counterId})` : ''}`);

  await applySchema(); // pastikan tabel xrf_device_readings ada

  if (counterId) {
    const c = await q('SELECT 1 FROM counters WHERE id = $1', [counterId]);
    if (!c.length) {
      console.error(`Counter ${counterId} tidak ditemukan di database.`);
      process.exit(1);
    }
  }

  let inserted = 0;
  let skipped = 0;
  const seen = new Set<string>();
  for (const r of rows) {
    if (r?.serialNumber == null || r?.readingNo == null || !Number.isFinite(r.timestamp)) {
      console.warn(`  lewati pembacaan tak lengkap: ${JSON.stringify(r?.readingNo)}`);
      continue;
    }
    const key = `${r.serialNumber}:${r.readingNo}`;
    if (seen.has(key)) continue; // duplikat dalam satu file
    seen.add(key);

    const elements = elementMap(r.elements);
    const au = elements.Au ?? null;
    const measuredAt = new Date(r.timestamp).toISOString();

    const res = await q<{ id: string }>(
      `INSERT INTO xrf_device_readings
         (serial_number, reading_no, name, mode, method, best_match, au, elements,
          unit, measured_at, device_time, raw, source_file, counter_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (serial_number, reading_no) DO NOTHING
       RETURNING id`,
      [
        String(r.serialNumber),
        r.readingNo,
        r.name ?? null,
        r.mode ?? null,
        r.method ?? null,
        r.bestMatch ?? null,
        au,
        JSON.stringify(elements),
        r.unit ?? null,
        measuredAt,
        r.time ?? null,
        JSON.stringify(r),
        sourceFile,
        counterId ?? null,
      ],
    );
    if (res.length) inserted++;
    else skipped++;
  }

  // Foto kamera alat (pic/#N.png) → simpan ke storage aplikasi, isi photo_path.
  // Hanya untuk pembacaan yang belum punya foto (idempoten; tidak menyimpan ulang).
  const serials = [...new Set(rows.map((r) => String(r?.serialNumber)).filter(Boolean))];
  let photos = 0;
  for (const sn of serials) {
    const need = await q<{ id: string; reading_no: number }>(
      'SELECT id, reading_no FROM xrf_device_readings WHERE serial_number = $1 AND photo_path IS NULL',
      [sn],
    );
    for (const row of need) {
      const src = findPhoto(file, row.reading_no);
      if (!src) continue;
      try {
        const rel = await saveFile('xrf-device', fs.readFileSync(src), 'png');
        await q('UPDATE xrf_device_readings SET photo_path = $1 WHERE id = $2', [rel, row.id]);
        photos++;
      } catch (e) {
        console.warn(`  foto #${row.reading_no} gagal disimpan: ${(e as Error).message}`);
      }
    }
  }

  const total = await q<{ n: number; sn: string }>(
    `SELECT count(*)::int AS n, serial_number AS sn FROM xrf_device_readings GROUP BY serial_number`,
  );
  console.log(`Selesai: ${inserted} baru, ${skipped} sudah ada (dilewati)${photos ? `, ${photos} foto diimpor` : ''}.`);
  for (const t of total) console.log(`  alat ${t.sn}: ${t.n} pembacaan tersimpan`);
  await pool.end();
}

main().catch((e) => {
  console.error('Ingest gagal:', e);
  process.exit(1);
});
