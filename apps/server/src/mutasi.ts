// Gold tracked per item (items.posisi / lokasi_branch_id, item_log) and surat mutasi between branches.
// An item follows its transaction until it moves: dibayar/lunas = in stock at the branch, batal/cek = given back.
// Mutasi: the sending branch lists items in stock → "dikirim" (surat mutasi, verifiable by QR) → the receiving
// branch checks each item (and may re-weigh it) → in stock there, or "bermasalah" when not received.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { beratBersih, finalPhase, kadarAcuan, type Item, type PosisiEmas, type Transaction } from '@rajaemas/shared';
import { readStaffToken, sign, verify, type StaffSession } from './auth.ts';
import { audit, one, pool, q } from './db.ts';
import { loadTxMany } from './txview.ts';

class Galat extends Error {
  constructor(public statusCode: number, message: string) {
    super(message);
  }
}
const bad = (m: string) => new Galat(400, m);
const UUID = /^[0-9a-f-]{36}$/;

/** Effective position and branch of an item (i = items, t = transactions). */
export const POSISI_SQL = `COALESCE(i.posisi, CASE WHEN t.status IN ('dibayar','lunas') THEN 'stok' WHEN t.status IN ('batal','dicek') THEN 'dikembalikan' ELSE 'diperiksa' END)`;
export const LOKASI_SQL = `COALESCE(i.lokasi_branch_id, t.branch_id)`;

export const mutasiSlug = (id: string) => id + '.' + sign('mutasi:' + id);
export function parseMutasiSlug(slug: string): string | null {
  const i = slug.lastIndexOf('.');
  if (i < 0) return null;
  const id = slug.slice(0, i);
  return UUID.test(id) && verify('mutasi:' + id, slug.slice(i + 1)) ? id : null;
}
export const mutasiUrl = (id: string) => `/mutasi/${mutasiSlug(id)}`;

/** Net weight and gold content an item left the counter with (validation phase when it was re-measured). */
function ringkas(tx: Transaction, it: Item) {
  const p = finalPhase(it);
  return { berat: beratBersih(p), kadar: kadarAcuan(p) };
}

async function itemsWithTx(ids: string[]) {
  const rows = await q(`SELECT id, tx_id FROM items WHERE id = ANY($1::uuid[])`, [ids]);
  const txs = await loadTxMany([...new Set(rows.map((r) => r.tx_id as string))]);
  const map = new Map<string, { tx: Transaction; it: Item }>();
  for (const tx of txs) for (const it of tx.items) map.set(it.id, { tx, it });
  return map;
}

export async function mutasiRoutes(app: FastifyInstance, o: { assignKodeBarang: (branchId: string, txIds: string[]) => Promise<void> }) {
  const staffOf = (req: FastifyRequest): StaffSession => {
    const h = req.headers.authorization;
    const s = readStaffToken(h?.startsWith('Bearer ') ? h.slice(7) : undefined);
    if (!s) throw new Galat(401, 'Sesi berakhir, silakan login ulang');
    return s;
  };
  /** Checker, Head Store and admins of a branch move its gold; admin pusat sees every branch. */
  const gudangOf = (req: FastifyRequest) => {
    const s = staffOf(req);
    if (!['checker', 'headstore', 'admin', 'superadmin'].includes(s.role)) throw new Galat(403, 'Khusus checker, Head Store, atau admin');
    return s;
  };
  const pelaku = (s: StaffSession) => `${s.nama} (${s.role})`;

  // Items in stock at this branch, ready to be sent.
  app.get('/api/mutasi/stok', async (req) => {
    const s = gudangOf(req);
    const cari = String((req.query as any)?.q ?? '').trim().slice(0, 60) || null;
    const txIds = await q(
      `SELECT DISTINCT t.id FROM items i JOIN transactions t ON t.id = i.tx_id
        WHERE ${LOKASI_SQL} = $1 AND ${POSISI_SQL} = 'stok' AND t.jenis <> 'beli' AND NOT t.demo`,
      [s.branchId],
    );
    await o.assignKodeBarang(s.branchId, txIds.map((r) => r.id));
    const rows = await q(
      `SELECT i.id, i.no, i.kode_barang, i.report_code, i.jenis, i.nama, t.no AS tx_no, COALESCE(t.completed_at, t.created_at) AS tanggal,
              t.invalid_at IS NOT NULL AS tidak_berlaku, b.nama AS asal
         FROM items i JOIN transactions t ON t.id = i.tx_id JOIN branches b ON b.id = t.branch_id
        WHERE ${LOKASI_SQL} = $1 AND ${POSISI_SQL} = 'stok' AND t.jenis <> 'beli' AND NOT t.demo
          AND ($2::text IS NULL OR i.kode_barang ILIKE '%' || $2 || '%' OR t.no ILIKE '%' || $2 || '%' OR i.nama ILIKE '%' || $2 || '%')
        ORDER BY tanggal, t.no, i.no LIMIT 500`,
      [s.branchId, cari],
    );
    const map = await itemsWithTx(rows.map((r) => r.id));
    return rows.map((r) => {
      const x = map.get(r.id);
      return { ...r, kode: r.kode_barang ?? r.report_code, ...(x ? ringkas(x.tx, x.it) : { berat: null, kadar: null }) };
    });
  });

  app.get('/api/mutasi/cabang', async (req) => {
    const s = gudangOf(req);
    return q(`SELECT id, kode, nama, kota, gudang FROM branches WHERE id <> $1 ORDER BY gudang DESC, nama`, [s.branchId]);
  });

  // Surat mutasi of this branch (sent or received); admin pusat: all, or one branch with ?branch=.
  app.get('/api/mutasi', async (req) => {
    const s = gudangOf(req);
    const f = req.query as { arah?: string; status?: string; branch?: string };
    const semua = s.role === 'superadmin' && !f.branch;
    const cabang = s.role === 'superadmin' && f.branch && UUID.test(f.branch) ? f.branch : s.branchId;
    const rows = await q(
      `SELECT m.*, bd.nama AS dari, bk.nama AS ke,
              count(mi.item_id)::int AS n, COALESCE(sum(mi.berat), 0)::float AS berat,
              count(mi.item_id) FILTER (WHERE mi.diterima)::int AS n_diterima
         FROM mutasi m JOIN branches bd ON bd.id = m.dari_branch_id JOIN branches bk ON bk.id = m.ke_branch_id
         LEFT JOIN mutasi_item mi ON mi.mutasi_id = m.id
        WHERE ($1 OR (($2 <> 'masuk' AND m.dari_branch_id = $3) OR ($2 <> 'keluar' AND m.ke_branch_id = $3)))
          AND ($4::text IS NULL OR m.status = $4)
        GROUP BY m.id, bd.nama, bk.nama ORDER BY m.created_at DESC LIMIT 200`,
      [semua, f.arah ?? '', cabang, f.status && /^[a-z_]{3,20}$/.test(f.status) ? f.status : null],
    );
    return rows.map((r) => ({ ...r, url: mutasiUrl(r.id), keluar: r.dari_branch_id === cabang, masuk: r.ke_branch_id === cabang }));
  });

  const detail = async (id: string) => {
    const m = await one(
      `SELECT m.*, bd.nama AS dari, bd.alamat AS dari_alamat, bk.nama AS ke, bk.alamat AS ke_alamat
         FROM mutasi m JOIN branches bd ON bd.id = m.dari_branch_id JOIN branches bk ON bk.id = m.ke_branch_id WHERE m.id = $1`,
      [id],
    );
    if (!m) return null;
    const items = await q(
      `SELECT mi.*, i.no, i.jenis, i.nama, t.no AS tx_no FROM mutasi_item mi JOIN items i ON i.id = mi.item_id JOIN transactions t ON t.id = i.tx_id
        WHERE mi.mutasi_id = $1 ORDER BY mi.kode`,
      [id],
    );
    const num = (v: unknown) => (v == null ? null : Number(v));
    return {
      ...m,
      url: mutasiUrl(m.id),
      items: items.map((r) => ({ ...r, berat: num(r.berat), kadar: num(r.kadar), berat_terima: num(r.berat_terima) })),
    };
  };
  const bolehLihat = (s: StaffSession, m: { dari_branch_id: string; ke_branch_id: string }) =>
    s.role === 'superadmin' || m.dari_branch_id === s.branchId || m.ke_branch_id === s.branchId;

  app.get('/api/mutasi/:id', async (req) => {
    const s = gudangOf(req);
    const { id } = req.params as { id: string };
    const m = UUID.test(id) ? await detail(id) : null;
    if (!m || !bolehLihat(s, m)) throw new Galat(404, 'Surat mutasi tidak ditemukan');
    return m;
  });

  // Issue a surat mutasi: the chosen items leave this branch's stock ("dikirim").
  app.post('/api/mutasi', async (req) => {
    const s = gudangOf(req);
    const b = (req.body ?? {}) as { ke?: string; itemIds?: string[]; catatan?: string };
    if (!b.ke || !UUID.test(b.ke) || b.ke === s.branchId) throw bad('Pilih cabang tujuan (bukan cabang ini)');
    const ids = Array.isArray(b.itemIds) ? [...new Set(b.itemIds.map(String))] : [];
    if (!ids.length) throw bad('Pilih barang yang dikirim');
    if (ids.length > 500 || ids.some((x) => !UUID.test(x))) throw bad('Daftar barang tidak valid');
    const ke = await one('SELECT id, nama FROM branches WHERE id = $1', [b.ke]);
    if (!ke) throw bad('Cabang tujuan tidak dikenal');
    const catatan = String(b.catatan ?? '').trim().slice(0, 300) || null;
    const map = await itemsWithTx(ids);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const cek = (
        await client.query(
          `SELECT i.id, i.kode_barang, i.report_code, ${POSISI_SQL} AS posisi, ${LOKASI_SQL} AS lokasi, t.demo, t.jenis
             FROM items i JOIN transactions t ON t.id = i.tx_id WHERE i.id = ANY($1::uuid[]) FOR UPDATE OF i`,
          [ids],
        )
      ).rows;
      if (cek.length !== ids.length) throw bad('Ada barang yang tidak dikenal');
      const salah = cek.find((r) => r.lokasi !== s.branchId || r.posisi !== 'stok' || r.demo || r.jenis === 'beli');
      if (salah) throw bad(`Barang ${salah.kode_barang ?? salah.report_code} tidak ada di stok cabang ini`);
      const hari = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' }).replace(/-/g, '').slice(2);
      const seq = (
        await client.query(
          `INSERT INTO mutasi_seq (branch_id, hari, n) VALUES ($1, $2, 1) ON CONFLICT (branch_id, hari) DO UPDATE SET n = mutasi_seq.n + 1 RETURNING n`,
          [s.branchId, hari],
        )
      ).rows[0].n;
      const kode = (await client.query('SELECT kode FROM branches WHERE id = $1', [s.branchId])).rows[0].kode;
      const no = `MT-${String(kode).toUpperCase()}-${hari}-${String(seq).padStart(3, '0')}`;
      const m = (
        await client.query(
          `INSERT INTO mutasi (no, dari_branch_id, ke_branch_id, catatan, dibuat_id, dibuat_nama) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
          [no, s.branchId, ke.id, catatan, s.sid, s.nama],
        )
      ).rows[0];
      for (const r of cek) {
        const x = map.get(r.id);
        const v = x ? ringkas(x.tx, x.it) : { berat: null, kadar: null };
        await client.query(`INSERT INTO mutasi_item (mutasi_id, item_id, kode, berat, kadar) VALUES ($1,$2,$3,$4,$5)`, [
          m.id,
          r.id,
          r.kode_barang ?? r.report_code,
          v.berat,
          v.kadar,
        ]);
        await client.query(`UPDATE items SET posisi = 'dikirim', lokasi_branch_id = $2 WHERE id = $1`, [r.id, s.branchId]);
        await client.query(`INSERT INTO item_log (item_id, posisi, branch_id, mutasi_id, catatan, oleh) VALUES ($1,'dikirim',$2,$3,$4,$5)`, [
          r.id,
          s.branchId,
          m.id,
          `Surat mutasi ${no} ke ${ke.nama}`,
          s.nama,
        ]);
      }
      await client.query('COMMIT');
      await audit(null, pelaku(s), 'mutasi.kirim', { id: m.id, no, ke: ke.nama, item: ids.length });
      return detail(m.id);
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  });

  // The receiving branch checks each item: received (optionally re-weighed) or not (bermasalah).
  app.post('/api/mutasi/:id/terima', async (req) => {
    const s = gudangOf(req);
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as { items?: { id: string; diterima: boolean; berat?: number | null; catatan?: string }[]; catatan?: string };
    const m = UUID.test(id) ? await one('SELECT * FROM mutasi WHERE id = $1', [id]) : null;
    if (!m || !bolehLihat(s, m)) throw new Galat(404, 'Surat mutasi tidak ditemukan');
    if (m.ke_branch_id !== s.branchId && s.role !== 'superadmin') throw new Galat(403, 'Hanya cabang tujuan yang menerima mutasi ini');
    if (m.status !== 'dikirim') throw bad('Mutasi ini sudah diproses');
    const daftar = await q('SELECT item_id FROM mutasi_item WHERE mutasi_id = $1', [id]);
    const isian = new Map((b.items ?? []).map((x) => [String(x.id), x]));
    if (daftar.some((r) => !isian.has(r.item_id))) throw bad('Periksa setiap barang: diterima atau tidak');
    for (const r of daftar) {
      const x = isian.get(r.item_id)!;
      if (typeof x.diterima !== 'boolean') throw bad('Periksa setiap barang: diterima atau tidak');
      if (!x.diterima && String(x.catatan ?? '').trim().length < 3) throw bad('Tulis alasan untuk barang yang tidak diterima');
      if (x.berat != null && !(Number(x.berat) > 0 && Number(x.berat) < 100000)) throw bad('Berat terima tidak valid');
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const kunci = await client.query(`SELECT 1 FROM mutasi WHERE id = $1 AND status = 'dikirim' FOR UPDATE`, [id]);
      if (!kunci.rowCount) throw bad('Mutasi ini sudah diproses');
      let semua = true;
      for (const r of daftar) {
        const x = isian.get(r.item_id)!;
        semua &&= x.diterima;
        const catatan = String(x.catatan ?? '').trim().slice(0, 200) || null;
        await client.query(`UPDATE mutasi_item SET diterima = $3, berat_terima = $4, catatan = $5 WHERE mutasi_id = $1 AND item_id = $2`, [
          id,
          r.item_id,
          x.diterima,
          x.berat == null ? null : Number(x.berat),
          catatan,
        ]);
        const posisi: PosisiEmas = x.diterima ? 'stok' : 'bermasalah';
        await client.query(`UPDATE items SET posisi = $2, lokasi_branch_id = $3 WHERE id = $1`, [r.item_id, posisi, m.ke_branch_id]);
        await client.query(`INSERT INTO item_log (item_id, posisi, branch_id, mutasi_id, catatan, oleh) VALUES ($1,$2,$3,$4,$5,$6)`, [
          r.item_id,
          posisi,
          m.ke_branch_id,
          id,
          x.diterima ? `Diterima${x.berat != null ? `, berat terima ${Number(x.berat)} g` : ''}${catatan ? ` · ${catatan}` : ''}` : `Tidak diterima: ${catatan}`,
          s.nama,
        ]);
      }
      const status = semua ? 'diterima' : 'diterima_sebagian';
      await client.query(`UPDATE mutasi SET status = $2, diterima_nama = $3, diterima_at = now(), catatan_terima = $4 WHERE id = $1`, [
        id,
        status,
        s.nama,
        String(b.catatan ?? '').trim().slice(0, 300) || null,
      ]);
      await client.query('COMMIT');
      await audit(null, pelaku(s), 'mutasi.terima', { id, no: m.no, status });
      return detail(id);
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  });

  // Cancelled before it was received: the items are back in the sender's stock.
  app.post('/api/mutasi/:id/batal', async (req) => {
    const s = gudangOf(req);
    const { id } = req.params as { id: string };
    const alasan = String((req.body as any)?.alasan ?? '').trim().slice(0, 200);
    if (alasan.length < 5) throw bad('Tulis alasan pembatalan');
    const m = UUID.test(id) ? await one('SELECT * FROM mutasi WHERE id = $1', [id]) : null;
    if (!m || !bolehLihat(s, m)) throw new Galat(404, 'Surat mutasi tidak ditemukan');
    if (m.dari_branch_id !== s.branchId && s.role !== 'superadmin') throw new Galat(403, 'Hanya cabang pengirim yang membatalkan mutasi');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const r = await client.query(`UPDATE mutasi SET status = 'batal', batal_alasan = $2 WHERE id = $1 AND status = 'dikirim' RETURNING id`, [id, alasan]);
      if (!r.rowCount) throw bad('Hanya mutasi yang belum diterima yang bisa dibatalkan');
      const items = (await client.query('SELECT item_id FROM mutasi_item WHERE mutasi_id = $1', [id])).rows;
      for (const it of items) {
        await client.query(`UPDATE items SET posisi = 'stok', lokasi_branch_id = $2 WHERE id = $1`, [it.item_id, m.dari_branch_id]);
        await client.query(`INSERT INTO item_log (item_id, posisi, branch_id, mutasi_id, catatan, oleh) VALUES ($1,'stok',$2,$3,$4,$5)`, [
          it.item_id,
          m.dari_branch_id,
          id,
          `Mutasi ${m.no} dibatalkan: ${alasan}`,
          s.nama,
        ]);
      }
      await client.query('COMMIT');
      await audit(null, pelaku(s), 'mutasi.batal', { id, no: m.no, alasan });
      return detail(id);
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  });

  // Final destination of an item in stock (melted down, sold on) or a problem item found again.
  app.post('/api/items/:id/posisi', async (req) => {
    const s = gudangOf(req);
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as { posisi?: string; catatan?: string };
    const boleh: Record<string, string[]> = { dilebur: ['stok'], dijual: ['stok'], stok: ['bermasalah'], bermasalah: ['stok'] };
    if (!b.posisi || !boleh[b.posisi]) throw bad('Posisi tidak dikenal');
    const catatan = String(b.catatan ?? '').trim().slice(0, 200);
    if (catatan.length < 3) throw bad('Tulis keterangan');
    const r = UUID.test(id)
      ? await one(
          `SELECT i.id, i.tx_id, ${POSISI_SQL} AS posisi, ${LOKASI_SQL} AS lokasi FROM items i JOIN transactions t ON t.id = i.tx_id WHERE i.id = $1`,
          [id],
        )
      : null;
    if (!r || (r.lokasi !== s.branchId && s.role !== 'superadmin')) throw new Galat(404, 'Barang tidak ada di cabang ini');
    if (!boleh[b.posisi].includes(r.posisi)) throw bad(`Barang berposisi "${r.posisi}" tidak bisa diubah ke "${b.posisi}"`);
    await q(`UPDATE items SET posisi = $2, lokasi_branch_id = $3 WHERE id = $1`, [id, b.posisi, r.lokasi]);
    await q(`INSERT INTO item_log (item_id, posisi, branch_id, catatan, oleh) VALUES ($1,$2,$3,$4,$5)`, [id, b.posisi, r.lokasi, catatan, s.nama]);
    await audit(r.tx_id, pelaku(s), 'item.posisi', { itemId: id, dari: r.posisi, ke: b.posisi, catatan });
    return { ok: true };
  });

  // Tracking of one item: from the counter to where it is now.
  app.get('/api/items/:id/lacak', async (req) => {
    const s = gudangOf(req);
    const { id } = req.params as { id: string };
    const r = UUID.test(id)
      ? await one(
          `SELECT i.id, i.no, i.kode_barang, i.report_code, i.jenis, i.nama, i.label_printed_at, ${POSISI_SQL} AS posisi, ${LOKASI_SQL} AS lokasi,
                  t.id AS tx_id, t.no AS tx_no, t.branch_id, t.status, t.created_at, t.hs_validated_at, t.hs_validated_nama, t.paid_at, t.paid_by_nama,
                  t.completed_at, t.invalid_at, t.invalid_alasan, s.nama AS cs, b.nama AS cabang, bl.nama AS lokasi_nama
             FROM items i JOIN transactions t ON t.id = i.tx_id JOIN staff s ON s.id = t.staff_id JOIN branches b ON b.id = t.branch_id
             JOIN branches bl ON bl.id = ${LOKASI_SQL} WHERE i.id = $1`,
          [id],
        )
      : null;
    const lewat = r && (s.role === 'superadmin' || r.branch_id === s.branchId || r.lokasi === s.branchId ||
      (await one('SELECT 1 FROM item_log WHERE item_id = $1 AND branch_id = $2 LIMIT 1', [id, s.branchId])));
    if (!r || !lewat) throw new Galat(404, 'Barang tidak ditemukan');
    const map = await itemsWithTx([id]);
    const x = map.get(id);
    const log = await q(
      `SELECT l.posisi, l.catatan, l.oleh, l.at, b.nama AS cabang, m.no AS mutasi_no, m.id AS mutasi_id
         FROM item_log l LEFT JOIN branches b ON b.id = l.branch_id LEFT JOIN mutasi m ON m.id = l.mutasi_id WHERE l.item_id = $1 ORDER BY l.at, l.id`,
      [id],
    );
    const ev: { at: string; judul: string; ket?: string | null; cabang?: string | null; url?: string }[] = [];
    const t = (d: Date | null) => d?.toISOString();
    ev.push({ at: t(r.created_at)!, judul: 'Diterima dan diperiksa di counter', ket: `${r.tx_no} · CS ${r.cs}`, cabang: r.cabang });
    if (r.hs_validated_at) ev.push({ at: t(r.hs_validated_at)!, judul: 'Divalidasi Head Store', ket: r.hs_validated_nama, cabang: r.cabang });
    if (r.paid_at) ev.push({ at: t(r.paid_at)!, judul: 'Dibayar — masuk stok cabang', ket: r.paid_by_nama, cabang: r.cabang });
    if (r.label_printed_at) ev.push({ at: t(r.label_printed_at)!, judul: 'Label checker dicetak', cabang: r.cabang });
    if (r.status === 'batal' || r.status === 'dicek') ev.push({ at: t(r.completed_at ?? r.created_at)!, judul: 'Dikembalikan ke pelanggan', cabang: r.cabang });
    if (r.invalid_at) ev.push({ at: t(r.invalid_at)!, judul: 'Transaksi diinvalidasi', ket: r.invalid_alasan, cabang: r.cabang });
    for (const l of log)
      ev.push({ at: t(l.at)!, judul: l.posisi, ket: [l.catatan, l.oleh].filter(Boolean).join(' · '), cabang: l.cabang, url: l.mutasi_id ? mutasiUrl(l.mutasi_id) : undefined });
    ev.sort((a, b) => a.at.localeCompare(b.at));
    return {
      id: r.id,
      kode: r.kode_barang ?? r.report_code,
      no: r.no,
      jenis: r.jenis,
      nama: r.nama,
      txNo: r.tx_no,
      posisi: r.posisi as PosisiEmas,
      lokasi: r.lokasi_nama,
      ...(x ? ringkas(x.tx, x.it) : { berat: null, kadar: null }),
      riwayat: ev,
    };
  });

  // Public (QR on the printed letter): the letter as issued and its current state. No customer data.
  app.get('/api/public/mutasi/:slug', async (req) => {
    const id = parseMutasiSlug((req.params as { slug: string }).slug);
    const m = id ? await detail(id) : null;
    if (!m) throw new Galat(404, 'Surat mutasi tidak ditemukan');
    const { dibuat_id, ...rest } = m;
    return { ...rest, items: m.items.map(({ item_id, ...it }: any) => it) };
  });
}
