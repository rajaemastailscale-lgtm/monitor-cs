import type { Item, PhaseData, TimelineEntry, Transaction, XrfPoint } from '@rajaemas/shared';
import { STEPS, gram, hasNota, maskNik, persen } from '@rajaemas/shared';
import { q } from './db.ts';
import { fileUrl } from './storage.ts';
import { notaSlug, reportSlug } from './auth.ts';
import { docUrl } from './documents.ts';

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
  return (await loadTxMany([id]))[0] ?? null;
}

/** Same as loadTx for many transactions in 4 queries (API CRM pages). Order follows `ids`. */
export async function loadTxMany(ids: string[]): Promise<Transaction[]> {
  if (!ids.length) return [];
  // Remote database (Layerbase): run the independent queries in parallel.
  const [txRows, itemRows, xrfRows, logs, docRows] = await Promise.all([
    q(
      `SELECT t.*, b.nama AS b_nama, b.alamat AS b_alamat, b.google_review_url AS b_review_url, c.nama AS c_nama, s.nama AS s_nama
         FROM transactions t
         JOIN branches b ON b.id = t.branch_id
         JOIN counters c ON c.id = t.counter_id
         JOIN staff s ON s.id = t.staff_id
        WHERE t.id = ANY($1::uuid[])`,
      [ids],
    ),
    q('SELECT * FROM items WHERE tx_id = ANY($1::uuid[]) ORDER BY no', [ids]),
    q(
      `SELECT x.*, i.tx_id FROM xrf_measurements x JOIN items i ON i.id = x.item_id
        WHERE i.tx_id = ANY($1::uuid[]) AND NOT x.excluded ORDER BY x.measured_at, x.created_at`,
      [ids],
    ),
    q('SELECT tx_id, action, data, at FROM audit_log WHERE tx_id = ANY($1::uuid[]) ORDER BY at, id', [ids]),
    q('SELECT id, tx_id, kind, no, signed_at FROM documents WHERE tx_id = ANY($1::uuid[]) ORDER BY signed_at', [ids]),
  ]);
  const byId = new Map(txRows.map((t) => [t.id, t]));
  return ids.filter((id) => byId.has(id)).map((id) =>
    buildTx(
      byId.get(id),
      itemRows.filter((r) => r.tx_id === id),
      xrfRows.filter((x) => x.tx_id === id),
      logs.filter((l) => l.tx_id === id),
      docRows.filter((d) => d.tx_id === id),
    ),
  );
}

function buildTx(t: any, itemRows: any[], xrfRows: any[], logs: any[], docRows: any[]): Transaction {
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
      produkLm: r.produk_lm ?? null,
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
    branch: { id: t.branch_id, nama: t.b_nama, alamat: t.b_alamat, googleReviewUrl: t.b_review_url },
    counter: { id: t.counter_id, nama: t.c_nama },
    staff: { id: t.staff_id, nama: t.s_nama },
    customer: t.customer,
    survey: t.survey,
    hargaMurni: t.harga_murni,
    hargaTabel: t.harga_tabel ?? null,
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
    jenis: t.jenis ?? 'jual',
    googleReview: {
      status: t.google_review ?? 'belum',
      requestedAt: t.google_review_requested_at?.toISOString() ?? null,
      reviewedAt: t.google_reviewed_at?.toISOString() ?? null,
    },
    documents: docRows.map((d) => ({ kind: d.kind, no: d.no, url: docUrl(d.id), signedAt: d.signed_at.toISOString() })),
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
        push('pelanggan', d.skk ? `Anda menyetujui estimasi harga dan menandatangani Surat Keterangan Kepemilikan Emas (${d.skk})` : 'Anda menyetujui estimasi harga');
        break;
      case 'tx.decline':
        push('pelanggan', 'Anda memilih tidak menjual');
        break;
      case 'tx.finalize':
        push('pelanggan', d.spt ? `Anda menandatangani Surat Persetujuan Transaksi (${d.spt}) dan mengisi rekening tujuan` : 'Anda menandatangani BAST dan mengisi rekening tujuan');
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
