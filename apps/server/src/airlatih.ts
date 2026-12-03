import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { ScaleRoi } from '@rajaemas/shared';
import { one, q } from './db.ts';
import { env } from './env.ts';
import { fileUrl, saveFile } from './storage.ts';

/**
 * Training pictures for a small on-device reader of the water scale's display (Alfa Mirage GKS-300).
 * Every "Baca layar dengan AI" keeps its picture with what the AI read. A label counts as checked only
 * after CS recorded the same number ('cs') or the head-office admin confirmed it ('benar').
 */
export const LAYAR = ['berat', 'hasil', 'hi', 'lo', 'kosong'] as const;
export interface LabelLatih {
  /** berat = "1.335 g" · hasil = "Gold 16" · hi / lo = "Gold Hi" / "Gold Lo" · kosong = not readable */
  layar: (typeof LAYAR)[number];
  /** The big number exactly as shown ("1.340" keeps its zero); null on hi / lo / kosong. */
  besar: string | null;
  /** The small % exactly as shown. */
  persen: string | null;
  /** The "o" next to STABLE, on the weight display only. */
  stabil: boolean | null;
}
export const STATUS_LATIH = ['belum', 'cs', 'benar', 'buang'] as const;

const teks = (v: unknown) => (v == null ? null : String(v).trim().replace(',', '.') || null);

/** Checks a label (from the AI or typed by the admin); null = it cannot be what the display shows. */
export function cleanLabel(x: any): LabelLatih | null {
  if (!x || !LAYAR.includes(x.layar)) return null;
  const besar = teks(x.besar);
  const persen = teks(x.persen);
  if (persen != null && (!/^\d{1,3}(\.\d{1,2})?$/.test(persen) || x.layar === 'berat' || x.layar === 'kosong')) return null;
  if (x.layar === 'berat') return besar && /^-?\d{1,4}\.\d{1,3}$/.test(besar) ? { layar: 'berat', besar, persen: null, stabil: typeof x.stabil === 'boolean' ? x.stabil : null } : null;
  if (x.layar === 'hasil') {
    if (!besar || !/^\d{1,2}(\.\d)?$/.test(besar) || Number(besar) < 1 || Number(besar) > 24) return null;
    return { layar: 'hasil', besar, persen, stabil: null };
  }
  return { layar: x.layar, besar: null, persen, stabil: null };
}

/** The AI's raw answer as a label. Anything that does not fit is 'kosong': the admin fills it in. */
export function labelDariJawaban(text: string): LabelLatih {
  const kosong: LabelLatih = { layar: 'kosong', besar: null, persen: null, stabil: null };
  let o: any;
  try {
    o = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] ?? '');
  } catch {
    return kosong;
  }
  const rs: any[] = Array.isArray(o?.readings) ? o.readings.filter(Boolean) : [];
  const persen = rs.find((r) => r.unit === '%')?.value ?? null;
  if (o?.range === 'hi' || o?.range === 'lo') return cleanLabel({ layar: o.range, persen }) ?? kosong;
  if (o?.readable !== true) return kosong;
  const g = rs.find((r) => /^(g|gr|gram)$/i.test(r.unit ?? ''));
  if (g) return cleanLabel({ layar: 'berat', besar: g.value, stabil: o.stable }) ?? kosong;
  const k = rs.find((r) => /^(k|kt|karat|carat)$/i.test(r.unit ?? '')) ?? rs.find((r) => r.main === true && !r.unit);
  return (k && cleanLabel({ layar: 'hasil', besar: k.value, persen })) || kosong;
}

/** Same numbers as CS recorded? Compares as numbers: "1.340" is 1.34 in the form. */
export function cocokDenganCatatan(l: LabelLatih, c: { beratUdara?: number | null; beratAir?: number | null; kadar?: number | null }): boolean {
  if (l.layar === 'berat') return l.stabil !== false && [c.beratUdara, c.beratAir].some((v) => v != null && v === Number(l.besar));
  // Without the % CS only confirmed the karat, not the whole display: left for the admin.
  if (l.layar === 'hasil') return l.persen != null && c.kadar === Number(l.persen);
  return false;
}

const PER_HARI = 60; // per counter

/** Keeps the picture. Never throws: collecting must not get in the way of a reading. */
export async function simpanLatih(counterId: string, frame: Buffer, roi: ScaleRoi | null, label: LabelLatih): Promise<void> {
  if (!env.airLatihMax) return;
  try {
    const n = await one(
      `SELECT count(*) FILTER (WHERE status <> 'buang')::int AS semua,
              count(*) FILTER (WHERE counter_id = $1 AND created_at > now() - interval '1 day')::int AS hari FROM air_latih`,
      [counterId],
    );
    if (n.semua >= env.airLatihMax || n.hari >= PER_HARI) return;
    const foto = await saveFile('latih-air', frame);
    await q('INSERT INTO air_latih (counter_id, foto, roi, ai, label) VALUES ($1,$2,$3,$4,$4)', [counterId, foto, roi && JSON.stringify(roi), JSON.stringify(label)]);
  } catch (err) {
    console.warn('[latih] foto tidak tersimpan:', err instanceof Error ? err.message : err);
  }
}

/** CS recorded these numbers: the last pictures of this counter that show them are checked. */
export async function cocokkanLatih(counterId: string, catatan: Parameters<typeof cocokDenganCatatan>[1]): Promise<void> {
  try {
    const rows = await q(`SELECT id, label FROM air_latih WHERE counter_id = $1 AND status = 'belum' AND created_at > now() - interval '10 minutes'`, [counterId]);
    const ids = rows.filter((r) => cocokDenganCatatan(r.label, catatan)).map((r) => r.id);
    if (ids.length) await q(`UPDATE air_latih SET status = 'cs' WHERE id = ANY($1) AND status = 'belum'`, [ids]);
  } catch (err) {
    console.warn('[latih] label tidak tercocokkan:', err instanceof Error ? err.message : err);
  }
}

export async function daftarLatih(status: string, before: string | null) {
  const n: Record<string, number> = { belum: 0, cs: 0, benar: 0, buang: 0 };
  for (const r of await q('SELECT status, count(*)::int AS n FROM air_latih GROUP BY status')) n[r.status] = r.n;
  const layar: Record<string, number> = {};
  for (const r of await q(`SELECT label->>'layar' AS layar, count(*)::int AS n FROM air_latih WHERE status IN ('cs', 'benar') GROUP BY 1`)) layar[r.layar] = r.n;
  const rows = await q(
    `SELECT l.id, l.foto, l.roi, l.label, l.status, l.created_at, c.nama AS counter, b.nama AS cabang
       FROM air_latih l JOIN counters c ON c.id = l.counter_id JOIN branches b ON b.id = c.branch_id
      WHERE l.status = $1 AND ($2::bigint IS NULL OR l.id < $2::bigint) ORDER BY l.id DESC LIMIT 25`,
    [status, before],
  );
  return { n, layar, max: env.airLatihMax, lagi: rows.length > 24, rows: rows.slice(0, 24).map(({ foto, ...r }) => ({ ...r, url: fileUrl(foto) })) };
}

function tarHeader(name: string, size: number): Buffer {
  const h = Buffer.alloc(512);
  h.write(name, 0, 100);
  h.write('0000644\0', 100);
  h.write('0000000\0', 108);
  h.write('0000000\0', 116);
  h.write(`${size.toString(8).padStart(11, '0')}\0`, 124);
  h.write(`${Math.floor(Date.now() / 1000).toString(8).padStart(11, '0')}\0`, 136);
  h.write('        ', 148);
  h.write('0', 156);
  h.write('ustar\0' + '00', 257);
  h.write(`${h.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0')}\0 `, 148);
  return h;
}
const isi = (name: string, buf: Buffer) => [tarHeader(name, buf.length), buf, Buffer.alloc((512 - (buf.length % 512)) % 512)];

/** All checked pictures as .tar: gambar/<id>.jpg + label.jsonl (one line per picture). */
export async function unduhLatih(): Promise<Readable> {
  const rows = await q(`SELECT id, foto, roi, label, status, counter_id, created_at FROM air_latih WHERE status IN ('cs', 'benar') ORDER BY id`);
  async function* tar() {
    const lines: string[] = [];
    for (const r of rows) {
      const buf = await fs.readFile(path.join(env.storageDir, r.foto)).catch(() => null);
      if (!buf) continue;
      const gambar = `gambar/${r.id}.jpg`;
      lines.push(JSON.stringify({ gambar, ...r.label, roi: r.roi, dicek: r.status, counter: r.counter_id, at: r.created_at }));
      yield* isi(gambar, buf);
    }
    yield* isi('label.jsonl', Buffer.from(lines.map((l) => l + '\n').join('')));
    yield Buffer.alloc(1024);
  }
  return Readable.from(tar(), { objectMode: false });
}
