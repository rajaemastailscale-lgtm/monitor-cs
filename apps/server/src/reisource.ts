// Branch details from the REI API (REI-CMS, the store list on the website): GET branches.php, Bearer token,
// pages of limit/offset until pagination.total. REI is the accurate source for a branch's name, address,
// phone, opening hours and map link. The CRM still decides which branches exist, their CRM ID, city and CS
// (crmsource.ts), and stops writing name, address and phone once a branch is linked here.
//
// Not taken from REI: city, province, district, latitude, longitude. On 2026-12-05 they were shifted to the
// wrong shop for about 80 of 135 records (Makassar in "Kota Ambon", Balikpapan in "Kota Tarakan"). They are
// not used for matching either. Take them once REI has fixed them.
//
// Linking: a branch gets rei_branch_id automatically when the name matcher (crmmatch.ts) and the phone number
// agree, or when only one of them finds a pair and nothing contradicts it. Admin pusat corrects a pairing in
// Pengaturan (rei_manual: the sync never touches that choice again, "not in REI" included).
// An incomplete answer (fewer records than pagination.total) changes nothing.
import type { PoolClient } from 'pg';
import { audit, pool, q } from './db.ts';
import { matchOutlets } from './crmmatch.ts';

const reiUrl = () => (process.env.REI_API_URL ?? '').trim() || 'https://rei-api.rajaemas.dev/api/branches.php';
const reiKey = () => (process.env.REI_API_KEY ?? '').trim();
export const reiEnabled = () => !!reiKey();

const SYNC_EVERY_MS = 6 * 3600_000;
const PAGE = 100;

export interface ReiBranch {
  id: number;
  branch_number?: number | string | null;
  title: string;
  address?: string | null;
  phone?: string | null;
  hours?: string | null;
  notes?: string | null;
  map_link?: string | null;
}

interface ReiChanges {
  linked: string[];
  updated: string[];
}
export type ReiResult = { ok: true; branches: number; changes: ReiChanges } | { ok: false; error: string };

let status: { at: string | null; ok: boolean; error: string | null; branches: number; changes: ReiChanges | null } = {
  at: null,
  ok: false,
  error: null,
  branches: 0,
  changes: null,
};
let running: Promise<ReiResult> | null = null;

async function page(offset: number): Promise<{ data: ReiBranch[]; total: number }> {
  const res = await fetch(`${reiUrl()}?limit=${PAGE}&offset=${offset}`, {
    headers: { authorization: `Bearer ${reiKey()}`, accept: 'application/json', 'user-agent': 'RajaEmas-CSMonitor/1.0' },
    signal: AbortSignal.timeout(20_000),
  });
  const body: any = await res.json().catch(() => null);
  if (res.status === 401) throw new Error('kunci API REI ditolak (401)');
  if (!res.ok || !body?.success || !Array.isArray(body.data) || typeof body.pagination?.total !== 'number')
    throw new Error(`HTTP ${res.status}: ${body?.message ?? 'format respons tidak dikenal'}`);
  return { data: body.data, total: body.pagination.total };
}

/** Every record, or an error: a short list would otherwise look like closed branches. */
export async function fetchRei(): Promise<ReiBranch[]> {
  const out: ReiBranch[] = [];
  let total = 0;
  for (let i = 0; i < 100; i++) {
    const p = await page(out.length);
    total = p.total;
    out.push(...p.data);
    if (!p.data.length || out.length >= total) break;
  }
  const ids = new Set(out.map((b) => b.id));
  if (!total || out.length !== total || ids.size !== out.length)
    throw new Error(`data REI tidak lengkap (${ids.size} cabang unik dari ${total}) — sinkron dibatalkan, data cabang tidak diubah`);
  return out;
}

const teks = (s: unknown) => (typeof s === 'string' && s.trim() ? s.trim().replace(/\s+/g, ' ') : null);
const angka = (s: unknown) => (s == null || s === '' || !Number.isFinite(Number(s)) ? null : Number(s));
/** "Jam Operasional : Pukul 10.00-20.00 WIB" → "10.00-20.00 WIB" */
export const jamBuka = (s: unknown) => teks(s)?.replace(/^jam\s+operasional\s*:?\s*/i, '').replace(/^pukul\s*/i, '') || null;
export const namaCabang = (title: string) => `RAJA EMAS - ${title.trim().replace(/\s+/g, ' ').replace(/\s*-\s*/g, ' - ').toUpperCase()}`;
/** Digits only, 62… → 0…: for matching, never stored. */
const nomor = (s: unknown) => {
  const d = String(s ?? '').replace(/\D/g, '');
  return d.startsWith('62') ? '0' + d.slice(2) : d;
};

/** Pairs for branches without a link: REI id → branch id. */
export function pasangkan(rei: ReiBranch[], branches: { id: string; nama: string; alamat: string | null; telepon: string | null }[]) {
  const byName = matchOutlets(
    rei.map((r) => ({ id: r.id, name: r.title, address: r.address })),
    branches.map((b) => ({ id: b.id, nama: b.nama, alamat: b.alamat })),
  );
  // A number only counts when exactly one shop on each side has it.
  const unik = <T>(xs: T[], f: (x: T) => string) => {
    const m = new Map<string, T | null>();
    for (const x of xs) {
      const k = f(x);
      if (k.length >= 8) m.set(k, m.has(k) ? null : x);
    }
    return m;
  };
  const telB = unik(branches, (b) => nomor(b.telepon));
  const telR = unik(rei, (r) => nomor(r.phone));
  const want = new Map<number, string>();
  for (const r of rei) {
    const t = nomor(r.phone);
    const byTel = telR.get(t) ? telB.get(t)?.id : undefined;
    const name = byName.get(r.id)?.branchId;
    const id = name && byTel ? (name === byTel ? name : undefined) : (name ?? byTel);
    if (id) want.set(r.id, id);
  }
  // A branch wanted by two REI records is left for the admin.
  const n = new Map<string, number>();
  for (const id of want.values()) n.set(id, (n.get(id) ?? 0) + 1);
  return new Map([...want].filter(([, id]) => n.get(id) === 1));
}

/** Pairs the matcher cannot make (name or phone differs between CRM and REI), checked by hand on 2026-12-05:
 *  branch code → REI id. Applied once as an admin choice, only while the branch and the REI record are free.
 *  Mall Ambassador: outlet 33 (KUNINGAN-MALL-AMBASSADOR) has the CS; outlet 28 was a duplicate, deleted. */
export const PASANGAN_AWAL: Record<string, number> = {
  'KUNINGAN-MALL-AMBASSADOR': 173, // Jakarta Selatan - Mall Ambassador Kuningan
  'BOGOR-CILEUNGSI': 205, // Bogor - Cileungsi
  BINJAI: 275, // Medan - Binjai
  RANGKAS: 285, // Rangkas
  'YOGYA-MALIOBORO': 248, // Yogyakarta - Plaza Malioboro
  'YOGYA-SLEMAN': 249, // Yogyakarta - Sleman
};

async function simpan(c: PoolClient, rei: ReiBranch[], ch: ReiChanges) {
  for (const r of rei)
    await c.query(
      `INSERT INTO rei_branches (id, branch_number, title, address, phone, synced_at) VALUES ($1,$2,$3,$4,$5, now())
       ON CONFLICT (id) DO UPDATE SET branch_number = EXCLUDED.branch_number, title = EXCLUDED.title, address = EXCLUDED.address,
         phone = EXCLUDED.phone, synced_at = now()`,
      [r.id, angka(r.branch_number), teks(r.title) ?? `#${r.id}`, teks(r.address), teks(r.phone)],
    );
  // Gone from REI: off the list. A branch keeps its link and its last details until the admin changes it.
  await c.query('DELETE FROM rei_branches WHERE NOT (id = ANY($1::int[]))', [rei.map((r) => r.id)]);

  const ada = new Set(rei.map((r) => r.id));
  for (const [kode, reiId] of Object.entries(PASANGAN_AWAL)) {
    if (!ada.has(reiId)) continue;
    const r = await c.query(
      `UPDATE branches SET rei_branch_id = $2, rei_manual = true
        WHERE kode = $1 AND rei_branch_id IS NULL AND NOT rei_manual AND NOT gudang AND NOT EXISTS (SELECT 1 FROM branches WHERE rei_branch_id = $2)`,
      [kode, reiId],
    );
    if (r.rowCount) ch.linked.push(`${kode} ← ${rei.find((x) => x.id === reiId)!.title}`);
  }

  const rows = (await c.query('SELECT id, kode, nama, alamat, telepon, rei_branch_id, rei_manual FROM branches WHERE NOT gudang')).rows;
  const linked = new Set(rows.filter((b) => b.rei_branch_id != null).map((b) => b.rei_branch_id));
  const free = rows.filter((b) => b.rei_branch_id == null && !b.rei_manual);
  const pairs = pasangkan(rei.filter((r) => !linked.has(r.id)), free);
  for (const [reiId, branchId] of pairs) {
    const b = rows.find((x) => x.id === branchId)!;
    b.rei_branch_id = reiId;
    await c.query('UPDATE branches SET rei_branch_id = $1 WHERE id = $2', [reiId, branchId]);
    ch.linked.push(`${b.kode} ← ${rei.find((r) => r.id === reiId)!.title}`);
  }

  const byId = new Map(rei.map((r) => [r.id, r]));
  for (const b of rows) {
    const r = b.rei_branch_id != null ? byId.get(b.rei_branch_id) : undefined;
    if (!r) continue;
    const res = await c.query(
      `UPDATE branches SET nama = $2, alamat = coalesce($3, alamat), telepon = coalesce($4, telepon),
              jam_buka = $5, catatan_buka = $6, maps_url = $7, rei_synced_at = now()
        WHERE id = $1
        RETURNING (nama, alamat, telepon) IS DISTINCT FROM ($8::text, $9::text, $10::text) AS beda`,
      [b.id, namaCabang(r.title), teks(r.address), teks(r.phone), jamBuka(r.hours), teks(r.notes), teks(r.map_link), b.nama, b.alamat, b.telepon],
    );
    if (res.rows[0]?.beda) ch.updated.push(`${b.kode}: ${namaCabang(r.title)}`);
  }
}

async function doSync(actor: string): Promise<ReiResult> {
  try {
    const rei = await fetchRei();
    const changes: ReiChanges = { linked: [], updated: [] };
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await simpan(c, rei, changes);
      await c.query('COMMIT');
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      c.release();
    }
    status = { at: new Date().toISOString(), ok: true, error: null, branches: rei.length, changes };
    if (changes.linked.length || changes.updated.length) {
      await audit(null, actor, 'rei.sync', changes);
      console.log(`[rei] ${rei.length} cabang REI · tertaut baru ${changes.linked.length}, data cabang berubah ${changes.updated.length}`);
    }
    return { ok: true, branches: rei.length, changes };
  } catch (e) {
    const error = (e as Error).message;
    if (error !== status.error) console.warn(`[rei] sinkron dari ${reiUrl()} gagal: ${error}`);
    status = { ...status, at: new Date().toISOString(), ok: false, error };
    return { ok: false, error };
  }
}

/** One sync at a time; a second caller waits for the running one. */
export function syncRei(actor = 'sistem'): Promise<ReiResult> {
  if (!reiEnabled()) return Promise.resolve({ ok: false, error: 'REI_API_KEY belum diisi' });
  running ??= doSync(actor).finally(() => (running = null));
  return running;
}

export function startReiSync() {
  if (!reiEnabled()) {
    console.log('[rei] REI_API_KEY kosong — nama, alamat, telepon cabang mengikuti CRM');
    return;
  }
  // Not awaited: a slow REI server must not hold up the server start.
  void syncRei().then((r) => console.log(`[rei] sumber ${reiUrl()} — ${r.ok ? `${r.branches} cabang` : 'GAGAL: ' + r.error}`));
  setInterval(() => void syncRei(), SYNC_EVERY_MS).unref();
}

/** For the admin pusat page: every branch with its link, and the REI list to pick from. */
export async function reiStatus() {
  const [branches, rei] = await Promise.all([
    q(
      `SELECT b.id, b.kode, b.nama, b.rei_branch_id, b.rei_manual, b.rei_synced_at, r.title AS rei_title
         FROM branches b LEFT JOIN rei_branches r ON r.id = b.rei_branch_id ORDER BY b.kode`,
    ),
    q('SELECT id, branch_number, title FROM rei_branches ORDER BY branch_number NULLS LAST, title'),
  ]);
  return { enabled: reiEnabled(), url: reiUrl(), everyHours: SYNC_EVERY_MS / 3600_000, lastSync: status, branches, rei };
}
