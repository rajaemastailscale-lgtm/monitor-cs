// Hasil ukur alat XRF TrueX (LANScientific) handheld → tabel xrf_device_readings.
//
// Satu-satunya jalur masuk: tablet edge di counter. Tablet menarik database hasil ukur dari alat
// (ADB lewat USB OTG atau Wi-Fi), mendekripsinya, lalu mengirim tiap pembacaan baru ke
// POST /api/agent/xrf-readings dengan token agent counter. Server tidak pernah menyentuh alat.
//
// Idempoten: satu baris per (serial_number, reading_no); kiriman ulang tidak menduplikasi.
import { one, q } from './db.ts';
import { saveFile } from './storage.ts';

/** Satu pembacaan, bentuknya sama dengan record ekstraksi TrueX (satu baris tabel `sample`). */
export interface TruexElement {
  element: string; // simbol unsur, mis. "Au"
  value: string | number | null;
  error?: string | number | null; // ± marginal error
  lod?: string | number | null; // limit of detection
  units?: string | null;
}
export interface TruexReading {
  readingNo: number;
  name?: string | null;
  mode?: string | null;
  method?: string | null;
  unit?: string | null;
  time?: string | null; // waktu lokal alat
  timestamp: number; // epoch-ms
  serialNumber: string;
  bestMatch?: string | null;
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
    const v = num(e?.value);
    if (e?.element && /^[A-Z][a-z]?$/.test(e.element) && v != null) out[e.element] = v;
  }
  return out;
}

/** Validasi bentuk kiriman; null = ditolak (alasan dalam string). */
export function checkReading(r: any): string | null {
  if (!r || typeof r !== 'object') return 'bukan objek';
  if (!Number.isInteger(r.readingNo) || r.readingNo < 0) return 'readingNo tidak valid';
  if (!Number.isFinite(r.timestamp)) return 'timestamp tidak valid';
  if (!r.serialNumber || String(r.serialNumber).length > 64) return 'serialNumber tidak valid';
  if (!Array.isArray(r.elements) || r.elements.length > 80) return 'elements tidak valid';
  return null;
}

/**
 * Simpan satu pembacaan (bila belum ada) untuk counter pengirim, plus foto kamera alat bila
 * dikirim dan belum tersimpan. Mengembalikan apakah pembacaan itu baru.
 */
export async function saveReading(
  r: TruexReading,
  counterId: string,
  photo?: { buf: Buffer; ext: string },
): Promise<{ id: string; created: boolean }> {
  const elements = elementMap(r.elements);
  const row = await one<{ id: string; created: boolean; photo_path: string | null }>(
    `INSERT INTO xrf_device_readings
       (serial_number, reading_no, name, mode, method, best_match, au, elements,
        unit, measured_at, device_time, raw, source_file, counter_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'tablet-edge',$13)
     ON CONFLICT (serial_number, reading_no)
       DO UPDATE SET counter_id = COALESCE(xrf_device_readings.counter_id, EXCLUDED.counter_id)
     RETURNING id, (xmax = 0) AS created, photo_path`,
    [
      String(r.serialNumber),
      r.readingNo,
      r.name ?? null,
      r.mode ?? null,
      r.method ?? null,
      r.bestMatch ?? null,
      elements.Au ?? null,
      JSON.stringify(elements),
      r.unit ?? null,
      new Date(r.timestamp).toISOString(),
      r.time ?? null,
      JSON.stringify(r),
      counterId,
    ],
  );
  if (photo && row && !row.photo_path) {
    const rel = await saveFile('xrf-device', photo.buf, photo.ext);
    await q('UPDATE xrf_device_readings SET photo_path = $1 WHERE id = $2', [rel, row.id]);
  }
  return { id: row!.id, created: !!row!.created };
}
