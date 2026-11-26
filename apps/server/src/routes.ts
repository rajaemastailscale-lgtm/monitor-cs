import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import crypto from 'node:crypto';
import {
  STEPS,
  XRF_POINTS,
  finalPhase,
  totalTx,
  type Phase,
  type StepKey,
  type Transaction,
} from '@rajaemas/shared';
import { audit, one, pool, q } from './db.ts';
import {
  checkPin,
  hashPin,
  randomToken,
  issueStaffToken,
  notaSlug,
  parseNotaSlug,
  parseReportSlug,
  readStaffToken,
  type StaffSession,
} from './auth.ts';
import { loadTx } from './txview.ts';
import { saveFile, fileUrl } from './storage.ts';
import { broadcast, latestFrame, publishTx, room, joinAgent, joinClient } from './realtime.ts';
import { readXrfPdf } from './xrfpdf.ts';
import { startWeighing, stopWeighing } from './scale.ts';
import { env } from './env.ts';

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
const bad = (msg: string) => new HttpError(400, msg);

function staffOf(req: FastifyRequest): StaffSession {
  const h = req.headers.authorization;
  const s = readStaffToken(h?.startsWith('Bearer ') ? h.slice(7) : undefined);
  if (!s) throw new HttpError(401, 'Sesi berakhir, silakan login ulang');
  return s;
}

async function counterForStaff(s: StaffSession, counterId: string) {
  const c = await one('SELECT * FROM counters WHERE id = $1 AND branch_id = $2', [counterId, s.branchId]);
  if (!c) throw new HttpError(404, 'Counter tidak ditemukan');
  return c;
}

async function txForStaff(s: StaffSession, txId: string) {
  const t = await one('SELECT * FROM transactions WHERE id = $1 AND branch_id = $2', [txId, s.branchId]);
  if (!t) throw new HttpError(404, 'Transaksi tidak ditemukan');
  return t;
}

async function itemForStaff(s: StaffSession, itemId: string) {
  const it = await one(
    `SELECT i.*, t.counter_id, t.status, t.step FROM items i JOIN transactions t ON t.id = i.tx_id
      WHERE i.id = $1 AND t.branch_id = $2`,
    [itemId, s.branchId],
  );
  if (!it) throw new HttpError(404, 'Item tidak ditemukan');
  if (it.status !== 'aktif') throw bad('Transaksi sudah tidak aktif');
  return it;
}

async function txForDisplay(token: string) {
  const c = await one('SELECT * FROM counters WHERE display_token = $1', [token]);
  if (!c) throw new HttpError(404, 'Tablet tidak dikenal');
  if (!c.active_tx_id) throw bad('Belum ada transaksi aktif');
  const tx = await loadTx(c.active_tx_id);
  if (!tx || tx.status !== 'aktif') throw bad('Transaksi tidak aktif');
  return { counter: c, tx };
}

const phaseCols = (p: Phase) => (p === 'awal' ? 'awal' : 'val');
const parsePhase = (v: unknown): Phase => {
  if (v !== 'awal' && v !== 'validasi') throw bad('phase harus awal/validasi');
  return v;
};

async function nextTxNo(): Promise<string> {
  const year = new Date().getFullYear();
  const r = await one<{ last: number }>(
    `INSERT INTO doc_sequences (year, last) VALUES ($1, 1)
     ON CONFLICT (year) DO UPDATE SET last = doc_sequences.last + 1 RETURNING last`,
    [year],
  );
  return `RE/${year}/${String(r!.last).padStart(5, '0')}`;
}

function stepGuard(tx: Transaction, to: StepKey) {
  const need = (cond: boolean, msg: string) => {
    if (!cond) throw bad(msg);
  };
  if (to === 'persetujuan') {
    need(tx.items.length > 0, 'Tambahkan minimal 1 item');
    for (const it of tx.items) {
      need(it.awal.berat != null, `Item ${it.no}: berat belum ditetapkan`);
      need(it.awal.xrf.length > 0, `Item ${it.no}: belum ada hasil XRF`);
    }
  }
  if (to === 'validasi') need(!!tx.approvedAt, 'Pelanggan belum menyetujui estimasi');
  if (to === 'tinjau') {
    for (const it of tx.items) {
      need(it.validasi.berat != null, `Item ${it.no}: berat validasi belum ditetapkan`);
      need(it.validasi.xrf.length > 0, `Item ${it.no}: XRF validasi belum ada`);
    }
  }
  if (to === 'selesai') throw bad('Langkah selesai terjadi setelah pelanggan menandatangani');
}

export async function routes(app: FastifyInstance) {
  app.setErrorHandler((err: any, _req, reply: FastifyReply) => {
    const status = err instanceof HttpError ? err.status : (err.statusCode ?? 500);
    if (status >= 500) app.log.error(err);
    reply.status(status).send({ error: status >= 500 ? 'Terjadi kesalahan server' : err.message });
  });

  // ---------- Auth ----------
  app.post('/api/login', async (req) => {
    const { username, pin } = req.body as { username: string; pin: string };
    const s = await one('SELECT * FROM staff WHERE username = $1', [String(username ?? '').toLowerCase()]);
    if (!s || !checkPin(String(pin ?? ''), s.pin_hash)) throw new HttpError(401, 'Username atau PIN salah');
    return { token: issueStaffToken({ sid: s.id, branchId: s.branch_id, nama: s.nama, role: s.role }) };
  });

  app.get('/api/me', async (req) => {
    const s = staffOf(req);
    const branch = await one('SELECT id, kode, nama, alamat, harga_murni, harga_updated_at FROM branches WHERE id = $1', [
      s.branchId,
    ]);
    const counters = await q('SELECT id, nama, display_token, active_tx_id FROM counters WHERE branch_id = $1 ORDER BY nama', [
      s.branchId,
    ]);
    return {
      staff: { id: s.sid, nama: s.nama, role: s.role },
      branch: { ...branch, hargaMurni: branch.harga_murni, hargaUpdatedAt: branch.harga_updated_at },
      counters: counters.map((c) => ({
        id: c.id,
        nama: c.nama,
        displayToken: c.display_token,
        activeTxId: c.active_tx_id,
        agentOnline: !!room(c.id).agent,
      })),
      scaleOcr: env.aiEnabled,
    };
  });

  app.put('/api/branch/harga', async (req) => {
    const s = staffOf(req);
    if (s.role !== 'admin') throw new HttpError(403, 'Hanya admin yang bisa mengubah harga');
    const { hargaMurni } = req.body as { hargaMurni: number };
    if (!Number.isInteger(hargaMurni) || hargaMurni < 100_000) throw bad('Harga tidak valid');
    await q('UPDATE branches SET harga_murni = $1, harga_updated_at = now() WHERE id = $2', [hargaMurni, s.branchId]);
    await audit(null, s.nama, 'harga.update', { branchId: s.branchId, hargaMurni });
    return { ok: true };
  });

  // ---------- Admin: counters & staff of the admin's branch ----------
  const adminOf = (req: FastifyRequest) => {
    const s = staffOf(req);
    if (s.role !== 'admin') throw new HttpError(403, 'Khusus admin');
    return s;
  };

  app.get('/api/admin/overview', async (req) => {
    const s = adminOf(req);
    const counters = await q('SELECT id, nama, display_token, agent_token, active_tx_id FROM counters WHERE branch_id = $1 ORDER BY nama', [s.branchId]);
    const staff = await q('SELECT id, nama, username, role FROM staff WHERE branch_id = $1 ORDER BY nama', [s.branchId]);
    const today = await one(
      `SELECT count(*)::int AS n,
              count(*) FILTER (WHERE status IN ('menunggu_pembayaran','lunas'))::int AS deal,
              count(*) FILTER (WHERE status = 'batal')::int AS batal,
              COALESCE(sum(total) FILTER (WHERE status IN ('menunggu_pembayaran','lunas')),0)::bigint AS nilai
         FROM transactions WHERE branch_id = $1 AND created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta'`,
      [s.branchId],
    );
    return {
      today,
      counters: counters.map((c) => ({
        id: c.id,
        nama: c.nama,
        displayToken: c.display_token,
        agentToken: c.agent_token,
        busy: !!c.active_tx_id,
        agentOnline: !!room(c.id).agent,
      })),
      staff,
    };
  });

  app.post('/api/admin/counters', async (req) => {
    const s = adminOf(req);
    const nama = String((req.body as any)?.nama ?? '').trim();
    if (!nama) throw bad('Nama counter wajib');
    const c = await one(
      'INSERT INTO counters (branch_id, nama, display_token, agent_token) VALUES ($1,$2,$3,$4) RETURNING id',
      [s.branchId, nama, randomToken(), randomToken()],
    );
    await audit(null, s.nama, 'counter.create', { id: c.id, nama });
    return { id: c.id };
  });

  app.post('/api/admin/staff', async (req) => {
    const s = adminOf(req);
    const b = req.body as { nama: string; username: string; pin: string; role: string };
    const username = String(b.username ?? '').trim().toLowerCase();
    if (!b.nama?.trim() || !/^[a-z0-9._-]{3,30}$/.test(username)) throw bad('Nama & username (3–30 huruf/angka) wajib');
    if (!/^\d{6}$/.test(String(b.pin ?? ''))) throw bad('PIN harus 6 digit');
    const role = b.role === 'admin' ? 'admin' : 'cs';
    const exists = await one('SELECT 1 FROM staff WHERE username = $1', [username]);
    if (exists) throw bad('Username sudah dipakai');
    await q('INSERT INTO staff (branch_id, nama, username, pin_hash, role) VALUES ($1,$2,$3,$4,$5)', [
      s.branchId,
      b.nama.trim().toUpperCase(),
      username,
      hashPin(b.pin),
      role,
    ]);
    await audit(null, s.nama, 'staff.create', { username, role });
    return { ok: true };
  });

  // ---------- Transactions ----------
  app.post('/api/counters/:cid/transactions', async (req) => {
    const s = staffOf(req);
    const { cid } = req.params as { cid: string };
    const c = await counterForStaff(s, cid);
    if (c.active_tx_id) {
      const cur = await one('SELECT status FROM transactions WHERE id = $1', [c.active_tx_id]);
      if (cur?.status === 'aktif') throw bad('Masih ada transaksi aktif di counter ini');
    }
    const body = req.body as { customer: { nama: string; nik: string; hp: string } };
    const cust = {
      nama: String(body.customer?.nama ?? '').trim().toUpperCase(),
      nik: String(body.customer?.nik ?? '').replace(/\D/g, ''),
      hp: String(body.customer?.hp ?? '').replace(/[^\d+]/g, ''),
    };
    if (!cust.nama) throw bad('Nama pelanggan wajib diisi');
    if (cust.nik.length !== 16) throw bad('NIK harus 16 digit');
    const branch = await one('SELECT harga_murni FROM branches WHERE id = $1', [s.branchId]);
    if (!branch.harga_murni) throw bad('Harga emas hari ini belum diatur admin');
    const no = await nextTxNo();
    const t = await one(
      `INSERT INTO transactions (no, branch_id, counter_id, staff_id, customer, harga_murni)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [no, s.branchId, cid, s.sid, JSON.stringify(cust), branch.harga_murni],
    );
    await q('UPDATE counters SET active_tx_id = $1 WHERE id = $2', [t.id, cid]);
    await audit(t.id, s.nama, 'tx.create', { no, hargaMurni: branch.harga_murni });
    await publishTx(cid);
    return { id: t.id };
  });

  app.post('/api/counters/:cid/close', async (req) => {
    const s = staffOf(req);
    const { cid } = req.params as { cid: string };
    const c = await counterForStaff(s, cid);
    if (c.active_tx_id) {
      const t = await one('SELECT status FROM transactions WHERE id = $1', [c.active_tx_id]);
      if (t?.status === 'aktif') throw bad('Selesaikan atau batalkan transaksi dulu');
    }
    stopWeighing(cid);
    await q('UPDATE counters SET active_tx_id = NULL WHERE id = $1', [cid]);
    await publishTx(cid);
    return { ok: true };
  });

  app.get('/api/tx/:id', async (req) => {
    const s = staffOf(req);
    const { id } = req.params as { id: string };
    await txForStaff(s, id);
    return loadTx(id);
  });

  app.get('/api/transactions', async (req) => {
    const s = staffOf(req);
    const rows = await q(
      `SELECT t.id, t.no, t.status, t.step, t.customer->>'nama' AS nama, t.total, t.created_at, s.nama AS staff
         FROM transactions t JOIN staff s ON s.id = t.staff_id
        WHERE t.branch_id = $1 ORDER BY t.created_at DESC LIMIT 100`,
      [s.branchId],
    );
    return rows.map((r) => ({ ...r, notaUrl: `/nota/${notaSlug(r.id)}` }));
  });

  app.post('/api/tx/:id/step', async (req) => {
    const s = staffOf(req);
    const { id } = req.params as { id: string };
    const t = await txForStaff(s, id);
    if (t.status !== 'aktif') throw bad('Transaksi tidak aktif');
    const { step } = req.body as { step: StepKey };
    const keys = STEPS.map((x) => x.key) as string[];
    if (!keys.includes(step)) throw bad('Langkah tidak dikenal');
    const tx = (await loadTx(id))!;
    if (keys.indexOf(step) > keys.indexOf(tx.step)) stepGuard(tx, step);
    stopWeighing(t.counter_id);
    await q('UPDATE transactions SET step = $1 WHERE id = $2', [step, id]);
    await audit(id, s.nama, 'tx.step', { from: tx.step, to: step });
    await publishTx(t.counter_id);
    return { ok: true };
  });

  app.post('/api/tx/:id/cancel', async (req) => {
    const s = staffOf(req);
    const { id } = req.params as { id: string };
    const t = await txForStaff(s, id);
    if (t.status !== 'aktif') throw bad('Transaksi tidak aktif');
    const { alasan } = (req.body ?? {}) as { alasan?: string };
    await q(`UPDATE transactions SET status = 'batal', completed_at = now() WHERE id = $1`, [id]);
    await audit(id, s.nama, 'tx.cancel', { alasan });
    stopWeighing(t.counter_id);
    await publishTx(t.counter_id);
    return { ok: true };
  });

  app.post('/api/tx/:id/paid', async (req) => {
    const s = staffOf(req);
    const { id } = req.params as { id: string };
    const t = await txForStaff(s, id);
    if (t.status !== 'menunggu_pembayaran') throw bad('Transaksi belum siap dibayar');
    await q(`UPDATE transactions SET status = 'lunas', paid_at = now() WHERE id = $1`, [id]);
    await audit(id, s.nama, 'tx.paid');
    await publishTx(t.counter_id);
    return { ok: true };
  });

  // ---------- Items ----------
  app.post('/api/tx/:id/items', async (req) => {
    const s = staffOf(req);
    const { id } = req.params as { id: string };
    const t = await txForStaff(s, id);
    if (t.status !== 'aktif') throw bad('Transaksi tidak aktif');
    const { jenis, nama } = (req.body ?? {}) as { jenis?: string; nama?: string };
    const n = await one('SELECT COALESCE(MAX(no),0)+1 AS no FROM items WHERE tx_id = $1', [id]);
    const code = crypto.randomBytes(3).toString('hex').toUpperCase();
    const it = await one(
      `INSERT INTO items (tx_id, no, jenis, nama, report_code) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [id, n.no, jenis || 'Perhiasan', nama || 'Perhiasan', code],
    );
    await audit(id, s.nama, 'item.add', { itemId: it.id, no: n.no });
    await publishTx(t.counter_id);
    return { id: it.id };
  });

  app.patch('/api/items/:id', async (req) => {
    const s = staffOf(req);
    const { id } = req.params as { id: string };
    const it = await itemForStaff(s, id);
    const b = req.body as Record<string, unknown>;
    const allowed: Record<string, string> = {
      jenis: 'jenis',
      nama: 'nama',
      kondisi: 'kondisi',
      awalNonEmas: 'awal_non_emas',
      validasiNonEmas: 'val_non_emas',
    };
    const sets: string[] = [];
    const vals: unknown[] = [];
    for (const [k, col] of Object.entries(allowed)) {
      if (k in b) {
        let v = b[k];
        if (col.endsWith('non_emas')) {
          v = Number(v);
          if (!Number.isFinite(v as number) || (v as number) < 0) throw bad('Berat non-emas tidak valid');
        }
        vals.push(v);
        sets.push(`${col} = $${vals.length}`);
      }
    }
    if (!sets.length) return { ok: true };
    vals.push(id);
    await q(`UPDATE items SET ${sets.join(', ')} WHERE id = $${vals.length}`, vals);
    await audit(it.tx_id, s.nama, 'item.update', { itemId: id, ...b });
    await publishTx(it.counter_id);
    return { ok: true };
  });

  app.delete('/api/items/:id', async (req) => {
    const s = staffOf(req);
    const { id } = req.params as { id: string };
    const it = await itemForStaff(s, id);
    if (it.step !== 'welcome' && it.step !== 'cek') throw bad('Item hanya bisa dihapus sebelum persetujuan');
    await q('DELETE FROM items WHERE id = $1', [id]);
    await audit(it.tx_id, s.nama, 'item.delete', { itemId: id, no: it.no });
    await publishTx(it.counter_id);
    return { ok: true };
  });

  // ---------- Weighing (camera-read scale) ----------
  app.post('/api/counters/:cid/weighing', async (req) => {
    const s = staffOf(req);
    const { cid } = req.params as { cid: string };
    await counterForStaff(s, cid);
    const { on } = req.body as { on: boolean };
    if (on) startWeighing(cid);
    else stopWeighing(cid);
    return { ok: true };
  });

  app.post('/api/items/:id/weight', async (req) => {
    const s = staffOf(req);
    const { id } = req.params as { id: string };
    const it = await itemForStaff(s, id);
    const body = req.body as { phase: Phase; value: number; source: 'kamera' | 'manual' };
    const phase = parsePhase(body.phase);
    const value = Math.round(Number(body.value) * 100) / 100;
    if (!Number.isFinite(value) || value <= 0 || value > 5000) throw bad('Berat tidak valid');
    const frame = latestFrame(it.counter_id, 'timbangan');
    if (!frame) throw bad('Kamera timbangan tidak mengirim gambar. Cek agent di laptop counter.');
    const foto = await saveFile('timbangan', frame);
    const p = phaseCols(phase);
    await q(`UPDATE items SET ${p}_berat = $1, ${p}_berat_src = $2, ${p}_berat_foto = $3 WHERE id = $4`, [
      value,
      body.source === 'kamera' ? 'kamera' : 'manual',
      foto,
      id,
    ]);
    stopWeighing(it.counter_id);
    await audit(it.tx_id, s.nama, 'item.weight', { itemId: id, phase, value, source: body.source, foto });
    await publishTx(it.counter_id);
    return { ok: true, foto: fileUrl(foto) };
  });

  app.post('/api/items/:id/photo', async (req) => {
    const s = staffOf(req);
    const { id } = req.params as { id: string };
    const it = await itemForStaff(s, id);
    const phase = parsePhase((req.body as any)?.phase);
    const frame = latestFrame(it.counter_id, 'baki');
    if (!frame) throw bad('Kamera baki tidak mengirim gambar');
    const foto = await saveFile('baki', frame);
    await q(`UPDATE items SET ${phaseCols(phase)}_foto = $1 WHERE id = $2`, [foto, id]);
    await audit(it.tx_id, s.nama, 'item.photo', { itemId: id, phase, foto });
    await publishTx(it.counter_id);
    return { ok: true };
  });

  // ---------- XRF (PDF export from PEDX, uploaded by CS) ----------
  app.post('/api/items/:id/xrf-pdf', { bodyLimit: 20 * 1024 * 1024 }, async (req) => {
    const s = staffOf(req);
    const { id } = req.params as { id: string };
    const it = await itemForStaff(s, id);
    const body = req.body as { phase: Phase; fileName?: string; pdf: string };
    const phase = parsePhase(body.phase);
    const pdf = Buffer.from(String(body.pdf ?? ''), 'base64');
    if (pdf.subarray(0, 5).toString() !== '%PDF-') throw bad('File bukan PDF');
    const pdfHash = crypto.createHash('sha1').update(pdf).digest('hex');
    const dup = await one('SELECT 1 FROM xrf_measurements WHERE counter_id = $1 AND row_hash LIKE $2 LIMIT 1', [
      it.counter_id,
      pdfHash + ':%',
    ]);
    if (dup) throw bad('PDF ini sudah pernah diupload');

    // Customer tablet shows "XRF sedang menganalisis…" while the PDF is read.
    broadcast(it.counter_id, { type: 'xrf_processing', itemId: id, phase, on: true });
    let result;
    try {
      result = await readXrfPdf(pdf);
    } finally {
      broadcast(it.counter_id, { type: 'xrf_processing', itemId: id, phase, on: false });
    }
    if (!result.points.length) {
      throw bad(['Kadar emas tidak ditemukan di PDF.', ...result.warnings].join(' '));
    }
    const existing = await one(
      'SELECT count(*)::int AS n FROM xrf_measurements WHERE item_id = $1 AND phase = $2 AND NOT excluded',
      [id, phase],
    );
    const pdfPath = await saveFile('xrf', pdf, 'pdf');
    for (const [i, p] of result.points.entries()) {
      await q(
        `INSERT INTO xrf_measurements (counter_id, item_id, phase, au, elements, method, measured_at, pdf_path, source_file, row_hash)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [it.counter_id, id, phase, p.au, JSON.stringify(p.elements), p.method ?? null, p.measuredAt ?? new Date().toISOString(), pdfPath, body.fileName ?? null, `${pdfHash}:${i}`],
      );
    }
    await audit(it.tx_id, s.nama, 'xrf.upload', {
      itemId: id,
      phase,
      source: result.source,
      pdf: pdfPath,
      points: result.points.map((p) => p.au),
    });
    await publishTx(it.counter_id);
    const total = existing.n + result.points.length;
    const warnings = [...result.warnings];
    if (total > XRF_POINTS[phase]) warnings.push(`Item ini sekarang punya ${total} titik uji (standar ${XRF_POINTS[phase]}). Hapus titik yang tidak dipakai.`);
    return { points: result.points, source: result.source, warnings };
  });

  // Remove a wrong point. Kept in the database (excluded) and in the audit log.
  app.post('/api/xrf/:mid/exclude', async (req) => {
    const s = staffOf(req);
    const { mid } = req.params as { mid: string };
    const m = await one(
      `SELECT x.*, i.tx_id FROM xrf_measurements x JOIN counters c ON c.id = x.counter_id
         LEFT JOIN items i ON i.id = x.item_id
        WHERE x.id = $1 AND c.branch_id = $2`,
      [mid, s.branchId],
    );
    if (!m) throw new HttpError(404, 'Data XRF tidak ditemukan');
    if (m.item_id) await itemForStaff(s, m.item_id); // transaction must still be active
    const { alasan } = (req.body ?? {}) as { alasan?: string };
    await q('UPDATE xrf_measurements SET excluded = true WHERE id = $1', [mid]);
    await audit(m.tx_id, s.nama, 'xrf.exclude', { mid, au: m.au, alasan });
    await publishTx(m.counter_id);
    return { ok: true };
  });

  // ---------- Customer tablet ----------
  app.post('/api/display/:token/survey', async (req) => {
    const { token } = req.params as { token: string };
    const { counter, tx } = await txForDisplay(token);
    const b = req.body as { sumber?: string; kepemilikan?: string; jumlah?: number };
    const survey = {
      sumber: b.sumber ? String(b.sumber).slice(0, 60) : undefined,
      kepemilikan: b.kepemilikan ? String(b.kepemilikan).slice(0, 60) : undefined,
      jumlah: b.jumlah ? Math.max(1, Math.min(50, Math.floor(Number(b.jumlah)))) : undefined,
    };
    await q('UPDATE transactions SET survey = $1 WHERE id = $2', [JSON.stringify(survey), tx.id]);
    await publishTx(counter.id);
    return { ok: true };
  });

  app.post('/api/display/:token/approve', async (req) => {
    const { token } = req.params as { token: string };
    const { counter, tx } = await txForDisplay(token);
    if (tx.step !== 'persetujuan') throw bad('Bukan tahap persetujuan');
    const { setuju } = req.body as { setuju: boolean };
    if (setuju) {
      await q('UPDATE transactions SET approved_at = now() WHERE id = $1', [tx.id]);
      await audit(tx.id, 'pelanggan', 'tx.approve', { estimasi: totalTx(tx, 'awal') });
    } else {
      await q(`UPDATE transactions SET status = 'batal', completed_at = now() WHERE id = $1`, [tx.id]);
      await audit(tx.id, 'pelanggan', 'tx.decline', { estimasi: totalTx(tx, 'awal') });
    }
    await publishTx(counter.id);
    return { ok: true };
  });

  app.post('/api/display/:token/finalize', { bodyLimit: 5 * 1024 * 1024 }, async (req) => {
    const { token } = req.params as { token: string };
    const { counter, tx } = await txForDisplay(token);
    if (tx.step !== 'tinjau') throw bad('Bukan tahap tinjau');
    const b = req.body as { bank: string; norek: string; signature: string; setuju: boolean };
    if (!b.setuju) throw bad('Centang persetujuan BAST');
    const norek = String(b.norek ?? '').replace(/\D/g, '');
    if (!b.bank) throw bad('Pilih bank');
    if (norek.length < 6 || norek.length > 20) throw bad('Nomor rekening tidak valid');
    const m = /^data:image\/png;base64,(.+)$/.exec(b.signature ?? '');
    if (!m) throw bad('Tanda tangan wajib');
    const sig = await saveFile('ttd', Buffer.from(m[1], 'base64'), 'png');
    const total = totalTx(tx, 'final');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE transactions SET bank = $1, signature_path = $2, total = $3, step = 'selesai',
                status = 'menunggu_pembayaran', completed_at = now() WHERE id = $4 AND status = 'aktif'`,
        [JSON.stringify({ bank: b.bank, norek, atasNama: tx.customer.nama }), sig, total, tx.id],
      );
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
    await audit(tx.id, 'pelanggan', 'tx.finalize', {
      total,
      items: tx.items.map((it) => ({ no: it.no, ...finalPhase(it), xrf: undefined })),
    });
    await publishTx(counter.id);
    return { ok: true, notaUrl: `/nota/${notaSlug(tx.id)}` };
  });

  // ---------- Public documents ----------
  app.get('/api/public/laporan/:slug', async (req) => {
    const { slug } = req.params as { slug: string };
    const itemId = parseReportSlug(slug);
    if (!itemId) throw new HttpError(404, 'Laporan tidak ditemukan');
    const it = await one('SELECT tx_id FROM items WHERE id = $1', [itemId]);
    if (!it) throw new HttpError(404, 'Laporan tidak ditemukan');
    const tx = (await loadTx(it.tx_id))!;
    const item = tx.items.find((x) => x.id === itemId)!;
    return {
      item,
      tx: { no: tx.no, branch: tx.branch, staff: tx.staff, status: tx.status, createdAt: tx.createdAt },
    };
  });

  app.get('/api/public/nota/:slug', async (req) => {
    const { slug } = req.params as { slug: string };
    const id = parseNotaSlug(slug);
    const tx = id ? await loadTx(id) : null;
    if (!tx || (tx.status !== 'menunggu_pembayaran' && tx.status !== 'lunas')) throw new HttpError(404, 'Nota tidak ditemukan');
    return tx;
  });

  // ---------- WebSockets ----------
  app.get('/ws/staff', { websocket: true }, async (ws, req) => {
    const { token, counter } = req.query as { token: string; counter: string };
    const s = readStaffToken(token);
    const c = s && (await one('SELECT id FROM counters WHERE id = $1 AND branch_id = $2', [counter, s.branchId]));
    if (!c) return ws.close(4001, 'unauthorized');
    await joinClient(c.id, ws, 'staff');
  });

  app.get('/ws/display', { websocket: true }, async (ws, req) => {
    const { token } = req.query as { token: string };
    const c = await one('SELECT id FROM counters WHERE display_token = $1', [token]);
    if (!c) return ws.close(4001, 'unauthorized');
    await joinClient(c.id, ws, 'display');
  });

  app.get('/ws/agent', { websocket: true }, async (ws, req) => {
    const token = req.headers['x-agent-token'];
    const c = await one('SELECT id, nama FROM counters WHERE agent_token = $1', [token]);
    if (!c) return ws.close(4001, 'unauthorized');
    // The token lookup is async: a socket that closed meanwhile must not replace a newer one.
    if (ws.readyState !== ws.OPEN) return;
    app.log.info(`agent online: ${c.nama}`);
    joinAgent(c.id, ws);
  });
}
