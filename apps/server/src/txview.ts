import type { Item, PhaseData, TimelineEntry, Transaction, XrfPoint } from '@rajaemas/shared';
import { STEPS, gram, hasNota, maskNik, persen } from '@rajaemas/shared';
import { one, q } from './db.ts';
import { fileUrl } from './storage.ts';
import { notaSlug, reportSlug } from './auth.ts';

function phase(row: any, prefix: 'awal' | 'val', xrf: XrfPoint[]): PhaseData {
  return {
    berat: row[`${prefix}_berat`],
    beratSumber: row[`${prefix}_berat_src`],
    beratFoto: fileUrl(row[`${prefix}_berat_foto`]),
    nonEmas: row[`${prefix}_non_emas`] ?? 0,
    foto: fileUrl(row[`${prefix}_foto`]),
    xrf,
  };
}

export async function loadTx(id: string): Promise<Transaction | null> {
  // Remote database (Layerbase): run the independent queries in parallel.
  const [t, itemRows, xrfRows, logs] = await Promise.all([
    one(
      `SELECT t.*, b.nama AS b_nama, b.alamat AS b_alamat, c.nama AS c_nama, s.nama AS s_nama
         FROM transactions t
         JOIN branches b ON b.id = t.branch_id
         JOIN counters c ON c.id = t.counter_id
         JOIN staff s ON s.id = t.staff_id
        WHERE t.id = $1`,
      [id],
    ),
    q('SELECT * FROM items WHERE tx_id = $1 ORDER BY no', [id]),
    q(
      `SELECT x.* FROM xrf_measurements x JOIN items i ON i.id = x.item_id
        WHERE i.tx_id = $1 AND NOT x.excluded ORDER BY x.measured_at, x.created_at`,
      [id],
    ),
    q('SELECT action, data, at FROM audit_log WHERE tx_id = $1 ORDER BY at, id', [id]),
  ]);
  if (!t) return null;

  const items: Item[] = itemRows.map((r) => {
    const pts = (ph: 'awal' | 'validasi') =>
      xrfRows
        .filter((x) => x.item_id === r.id && x.phase === ph)
        .map((x, i) => ({
          id: x.id,
          pointNo: i + 1,
          au: x.au,
          elements: x.elements,
          method: x.method,
          measuredAt: x.measured_at.toISOString(),
          pdfUrl: fileUrl(x.pdf_path),
        }));
    return {
      id: r.id,
      no: r.no,
      jenis: r.jenis,
      nama: r.nama,
      kondisi: r.kondisi,
      reportCode: r.report_code,
      reportUrl: `/laporan/${reportSlug(r.id)}`,
      awal: phase(r, 'awal', pts('awal')),
      validasi: phase(r, 'val', pts('validasi')),
    };
  });

  const timeline = buildTimeline(logs, items);

  return {
    id: t.id,
    no: t.no,
    step: t.step,
    status: t.status,
    branch: { id: t.branch_id, nama: t.b_nama, alamat: t.b_alamat },
    counter: { id: t.counter_id, nama: t.c_nama },
    staff: { id: t.staff_id, nama: t.s_nama },
    customer: t.customer,
    survey: t.survey,
    hargaMurni: t.harga_murni,
    approvedAt: t.approved_at?.toISOString() ?? null,
    bank: t.bank,
    signatureUrl: fileUrl(t.signature_path),
    notaUrl: hasNota(t.status) ? `/nota/${notaSlug(t.id)}` : null,
    hasKtp: !!t.ktp_path,
    idv: t.idv,
    rating: t.rating,
    ratingComment: t.rating_comment,
    paidProofUrl: fileUrl(t.paid_proof_path),
    receiptSignatureUrl: fileUrl(t.receipt_signature_path),
    receivedAt: t.received_at?.toISOString() ?? null,
    waSentAt: t.wa_sent_at?.toISOString() ?? null,
    items,
    timeline,
    createdAt: t.created_at.toISOString(),
    completedAt: t.completed_at?.toISOString() ?? null,
    paidAt: t.paid_at?.toISOString() ?? null,
  };
}

/** What the customer tablet receives: same data, NIK masked. */
export function forDisplay(tx: Transaction): Transaction {
  return { ...tx, customer: { ...tx.customer, nik: maskNik(tx.customer.nik) } };
}

/**
 * Turns the audit log into plain-language lines the customer sees on the tablet,
 * including corrections (removed XRF points, changed weights) so nothing is hidden.
 */
function buildTimeline(logs: any[], items: Item[]): TimelineEntry[] {
  const noOf = (itemId?: string) => items.find((i) => i.id === itemId)?.no ?? '?';
  const fase = (p?: string) => (p === 'validasi' ? ' (validasi)' : '');
  const out: TimelineEntry[] = [];
  for (const l of logs) {
    const d = l.data ?? {};
    const at = l.at.toISOString();
    const push = (kind: TimelineEntry['kind'], text: string, foto?: string | null) => out.push({ at, kind, text, foto });
    switch (l.action) {
      case 'tx.create':
        push('info', `Transaksi dimulai · harga emas murni hari ini Rp ${Number(d.hargaMurni).toLocaleString('id-ID')}/g`);
        break;
      case 'idv.verified':
        push(
          'info',
          d.source === 'pelanggan_terdaftar'
            ? 'Identitas Anda sudah terverifikasi (Dukcapil) pada kunjungan sebelumnya'
            : 'Identitas Anda terverifikasi ke data kependudukan resmi (Dukcapil)',
        );
        break;
      case 'item.add':
        push('info', `Item ${d.no} dicatat`);
        break;
      case 'item.photo':
        push('info', `Foto item ${noOf(d.itemId)} diambil${fase(d.phase)}`, fileUrl(d.foto));
        break;
      case 'item.weight':
        push('timbang', `Berat item ${noOf(d.itemId)} ditetapkan ${gram(d.value)}${fase(d.phase)}`, fileUrl(d.foto));
        break;
      case 'item.update':
        if ('awalNonEmas' in d || 'validasiNonEmas' in d)
          push('koreksi', `Berat non-emas (batu/pengait) item ${noOf(d.itemId)}: ${gram(Number(d.awalNonEmas ?? d.validasiNonEmas))}`);
        break;
      case 'xrf.upload':
        push(
          'xrf',
          `Uji kadar XRF item ${noOf(d.itemId)}${fase(d.phase)}: ${(d.points as number[]).map((a) => 'Au ' + persen(a)).join(', ')}`,
        );
        break;
      case 'xrf.exclude':
        push('koreksi', `Satu titik XRF (Au ${persen(Number(d.au))}) dibatalkan petugas${d.alasan ? ` — alasan: ${d.alasan}` : ''}`);
        break;
      case 'xrfdev.attach':
        push(
          'xrf',
          `Uji kadar XRF item ${noOf(d.itemId)}${fase(d.phase)}: ${(d.readings as { au: number }[]).map((x) => 'Au ' + persen(x.au)).join(', ')}`,
        );
        break;
      case 'xrfdev.detach':
        push('koreksi', `Satu titik XRF (Au ${persen(Number(d.au))}) dilepas petugas`);
        break;
      case 'tx.step':
        push('info', `Tahap ${STEPS.find((s) => s.key === d.to)?.label ?? d.to}`);
        break;
      case 'tx.approve':
        push('pelanggan', 'Anda menyetujui estimasi harga');
        break;
      case 'tx.decline':
        push('pelanggan', 'Anda memilih tidak menjual');
        break;
      case 'tx.finalize':
        push('pelanggan', 'Anda menandatangani BAST dan mengisi rekening tujuan');
        break;
      case 'tx.paid':
        push('info', 'Dana telah ditransfer ke rekening Anda — bukti transfer tersedia', fileUrl(d.bukti));
        break;
      case 'tx.rating':
        push('pelanggan', `Anda memberi penilaian ${'★'.repeat(Number(d.rating) || 0)}`);
        break;
      case 'tx.receipt':
        push('pelanggan', 'Anda menandatangani tanda terima dana — transaksi selesai');
        break;
      case 'tx.whatsapp':
        push('info', 'Nota & laporan dikirim ke WhatsApp Anda');
        break;
      case 'tx.cancel':
        push('koreksi', `Transaksi dibatalkan${d.alasan ? ` — ${d.alasan}` : ''}`);
        break;
    }
  }
  return out;
}
