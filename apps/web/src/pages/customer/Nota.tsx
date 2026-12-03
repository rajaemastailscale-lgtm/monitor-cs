import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { METODE_BAYAR_LABEL, STATUS_LABEL, finalPhase, subNo, gram, gramasi, hargaItem, kadar, kadarAcuan, nilaiPhase, persen, rupiah, terbilang, totalTx, type Transaction, identitas } from '@rajaemas/shared';
import { api, fmtDate } from '../../api';
import { Brand, PrintBar, Qr } from '../../components/ui';
import { COMPANY } from '../../config';

export default function Nota() {
  const { slug = '' } = useParams();
  const [tx, setTx] = useState<Transaction | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    api<Transaction>(`/api/public/nota/${slug}`, { auth: false }).then(setTx, (e) => setErr(e.message));
  }, [slug]);
  if (err) return <div className="doc">{err}</div>;
  if (!tx) return <div className="doc muted">Memuat…</div>;
  const total = totalTx(tx, 'final');
  if (tx.jenis === 'beli') return <NotaBeli tx={tx} />;

  return (
    <>
      <PrintBar />
      <div className="doc">
        <div className="head">
          <div style={{ background: 'var(--maroon)', color: '#fff', padding: '10px 14px', borderRadius: 10 }}>
            <Brand />
          </div>
          <div style={{ textAlign: 'right', fontSize: 12 }}>
            <b style={{ fontSize: 14 }}>{COMPANY.nama}</b>
            <div className="muted" style={{ maxWidth: 320 }}>
              {COMPANY.alamat}
            </div>
          </div>
        </div>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ letterSpacing: '.12em' }}>NOTA PEMBELIAN EMAS</h2>
          <b style={{ color: tx.status === 'lunas' ? 'var(--ok)' : 'var(--gold)' }}>{tx.status === 'lunas' ? (tx.receivedAt ? 'LUNAS · DANA DITERIMA' : 'LUNAS · DANA DIBAYARKAN') : STATUS_LABEL[tx.status].toUpperCase()}</b>
        </div>
        <div className="row" style={{ fontSize: 14, margin: '12px 0 24px' }}>
          <div className="grow">
            <div className="eyebrow">Penjual</div>
            <b>{tx.customer.nama}</b>
            <div>{tx.customer.hp}</div>
            <div>
              {identitas(tx.customer).label} {identitas(tx.customer).nomor}
            </div>
          </div>
          <div className="grow">
            <div className="eyebrow">Dokumen</div>
            No. <b>{tx.no}</b>
            <div>{fmtDate(tx.completedAt ?? tx.createdAt)}</div>
            <div>Pembayaran: {tx.bank ? 'Transfer bank' : 'Tunai'}</div>
          </div>
          <div className="grow">
            <div className="eyebrow">Gerai</div>
            <b>{tx.branch.nama}</b>
            <div className="muted">{tx.branch.alamat}</div>
            <div>Petugas: {tx.staff.nama}</div>
          </div>
        </div>
        <table>
          <thead>
            <tr>
              <th>No</th>
              <th>Uraian barang</th>
              <th style={{ textAlign: 'right' }}>Berat bersih</th>
              <th style={{ textAlign: 'right' }}>Jumlah</th>
            </tr>
          </thead>
          <tbody>
            {tx.items.map((it) => {
              const p = finalPhase(it);
              return (
                <tr key={it.id}>
                  <td>{it.no}</td>
                  <td>
                    {it.nama}
                    <div className="muted" style={{ fontSize: 12 }}>
                      {it.kondisi} · kadar {persen(kadarAcuan(p))} · {hargaItem(tx, it, p).kelas} {rupiah(hargaItem(tx, it, p).perGram)}/g · berat kotor {gram(p.berat)}
                    </div>
                    {(it.parts ?? []).length > 0 && (
                    <div className="muted" style={{ fontSize: 12 }}>
                      {(it.parts ?? []).map((pt, i) => (
                        <div key={pt.id}>
                          ↳ {subNo(it.no, i)} {pt.nama}
                          {pt.berat != null ? ` · ${gram(pt.berat)}` : ''} <i>(termasuk berat item)</i>
                        </div>
                      ))}
                    </div>
                  )}
                  </td>
                  <td style={{ textAlign: 'right' }}>{gram(Math.max(0, (p.berat ?? 0) - p.nonEmas))}</td>
                  <td style={{ textAlign: 'right' }}>{rupiah(nilaiPhase(tx, it, p))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="row" style={{ justifyContent: 'space-between', borderTop: '2px solid var(--ink)', marginTop: 20, paddingTop: 12 }}>
          <b>Total dibayarkan ke penjual</b>
          <b style={{ fontSize: 20 }}>{rupiah(total)}</b>
        </div>
        <div className="muted" style={{ textAlign: 'right', fontStyle: 'italic', fontSize: 13 }}>
          {terbilang(total)} rupiah
        </div>
        <p style={{ fontSize: 14 }}>
          {tx.bank ? (
            <>
              Dana ditransfer ke <b>rekening atas nama penjual sendiri</b> — {tx.bank.bank} · {tx.bank.norek} a.n. {tx.bank.atasNama}. Pembayaran ke
              rekening pihak lain tidak dilayani.
            </>
          ) : (
            <>Dana dibayarkan <b>tunai</b> langsung kepada penjual di gerai.</>
          )}
          {tx.status === 'lunas' && tx.receivedAt
            ? ` Penjual telah menyatakan dana diterima dan menandatangani tanda terima pada ${new Date(tx.receivedAt).toLocaleString('id-ID')}.`
            : tx.status === 'lunas'
              ? ` Dana dibayarkan${tx.paidAt ? ` pada ${new Date(tx.paidAt).toLocaleString('id-ID')}` : ''}.`
              : ' Dokumen ini bukan bukti pembayaran sampai dana dibayarkan (status LUNAS).'}
        </p>
        {tx.paidProofUrl && (
          <div style={{ margin: '16px 0' }}>
            <div className="eyebrow">Bukti transfer</div>
            {tx.paidProofUrl.endsWith('.pdf') ? (
              <a href={tx.paidProofUrl} target="_blank">
                Buka bukti transfer (PDF)
              </a>
            ) : (
              <img src={tx.paidProofUrl} alt="Bukti transfer" style={{ maxWidth: 260, maxHeight: 320, border: '1px solid var(--line)', borderRadius: 8, marginTop: 6 }} />
            )}
          </div>
        )}
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 30 }}>
          <div>
            <Qr value={location.href} size={90} />
          </div>
          <div style={{ textAlign: 'center' }}>
            <div>Penjual (BAST),</div>
            {tx.signatureUrl && <img src={tx.signatureUrl} style={{ height: 70 }} alt="Tanda tangan BAST" />}
            <div style={{ borderTop: '1px solid var(--ink)', paddingTop: 4, minWidth: 180 }}>
              <b>{tx.customer.nama}</b>
            </div>
          </div>
          {/* only transactions from before the Head Store flow have a signed receipt */}
          {tx.receiptSignatureUrl && (
            <div style={{ textAlign: 'center' }}>
              <div>Dana diterima,</div>
              <img src={tx.receiptSignatureUrl} style={{ height: 70 }} alt="Tanda tangan tanda terima" />
              <div style={{ borderTop: '1px solid var(--ink)', paddingTop: 4, minWidth: 180 }}>
                <b>{tx.customer.nama}</b>
              </div>
            </div>
          )}
          <div style={{ textAlign: 'center' }}>
            <div>Diterbitkan oleh,</div>
            <div style={{ height: 70 }} />
            <div style={{ borderTop: '1px solid var(--ink)', paddingTop: 4, minWidth: 200 }}>
              <b>{tx.staff.nama}</b>
            </div>
          </div>
        </div>
        <p className="muted" style={{ fontSize: 11, marginTop: 30 }}>
          Dokumen ini terbit otomatis dari sistem Raja Emas dan sah tanpa tanda tangan basah. Simpan sebagai bukti transaksi.
        </p>
      </div>
      <div className="noprint" style={{ textAlign: 'center', marginBottom: 30 }}>
        <button className="btn" onClick={() => print()}>
          Simpan / cetak PDF
        </button>
      </div>
    </>
  );
}

/** Nota for a purchase: gold bars sold to the customer (LM Raja Emas or another brand), serial numbers, payment and handover. */
function NotaBeli({ tx }: { tx: Transaction }) {
  const total = totalTx(tx, 'final');
  const m = tx.pembayaran?.metode;
  return (
    <>
      <PrintBar />
      <div className="doc">
        <div className="head">
          <div style={{ background: 'var(--maroon)', color: '#fff', padding: '10px 14px', borderRadius: 10 }}>
            <Brand />
          </div>
          <div style={{ textAlign: 'right', fontSize: 12 }}>
            <b style={{ fontSize: 14 }}>{COMPANY.nama}</b>
            <div className="muted" style={{ maxWidth: 320 }}>
              {COMPANY.alamat}
            </div>
          </div>
        </div>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ letterSpacing: '.12em' }}>NOTA PENJUALAN LOGAM MULIA</h2>
          <b style={{ color: tx.status === 'lunas' ? 'var(--ok)' : 'var(--gold)' }}>
            {tx.status === 'lunas' ? 'LUNAS · BARANG DITERIMA' : tx.status === 'dibayar' ? 'LUNAS · MENUNGGU SERAH TERIMA' : STATUS_LABEL[tx.status].toUpperCase()}
          </b>
        </div>
        <div className="row" style={{ fontSize: 14, margin: '12px 0 24px' }}>
          <div className="grow">
            <div className="eyebrow">Pembeli</div>
            <b>{tx.customer.nama}</b>
            <div>{tx.customer.hp}</div>
            <div>
              {identitas(tx.customer).label} {identitas(tx.customer).nomor}
            </div>
          </div>
          <div className="grow">
            <div className="eyebrow">Dokumen</div>
            No. <b>{tx.no}</b>
            <div>{fmtDate(tx.completedAt ?? tx.createdAt)}</div>
            <div>Pembayaran: {m ? METODE_BAYAR_LABEL[m] : '–'}</div>
          </div>
          <div className="grow">
            <div className="eyebrow">Gerai</div>
            <b>{tx.branch.nama}</b>
            <div className="muted">{tx.branch.alamat}</div>
            <div>Petugas: {tx.staff.nama}</div>
          </div>
        </div>
        <table>
          <thead>
            <tr>
              <th>No</th>
              <th>Uraian barang</th>
              <th>Nomor seri</th>
              <th style={{ textAlign: 'right' }}>Harga</th>
            </tr>
          </thead>
          <tbody>
            {tx.beli.map((b) => (
              <tr key={b.id}>
                <td>{b.no}</td>
                <td>
                  {b.nama}
                  <div className="muted" style={{ fontSize: 12 }}>
                    {[b.sku, b.sku && 'emas 24 karat (99,99%)', gramasi(b.berat)].filter(Boolean).join(' · ')}
                  </div>
                </td>
                <td>
                  {b.serial ? <b style={{ letterSpacing: 1 }}>{b.serial}</b> : 'tanpa nomor seri'}
                </td>
                <td style={{ textAlign: 'right' }}>{rupiah(b.harga)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="row" style={{ justifyContent: 'space-between', borderTop: '2px solid var(--ink)', marginTop: 20, paddingTop: 12 }}>
          <b>Total dibayar pembeli</b>
          <b style={{ fontSize: 20 }}>{rupiah(total)}</b>
        </div>
        <div className="muted" style={{ textAlign: 'right', fontStyle: 'italic', fontSize: 13 }}>
          {terbilang(total)} rupiah
        </div>
        <p style={{ fontSize: 14 }}>
          {tx.paidAt
            ? `Pembayaran ${m ? METODE_BAYAR_LABEL[m].toLowerCase() : ''} diterima ${new Date(tx.paidAt).toLocaleString('id-ID')}${tx.pembayaran?.diterima && tx.pembayaran.diterima > total ? ` (uang diterima ${rupiah(tx.pembayaran.diterima)}, kembalian ${rupiah(tx.pembayaran.diterima - total)})` : ''}.`
            : 'Pembayaran belum diterima — dokumen ini bukan bukti pembayaran.'}
          {tx.status === 'lunas' && tx.receivedAt
            ? ` Pembeli telah menerima logam mulia dengan nomor seri di atas dan menandatangani serah terima pada ${new Date(tx.receivedAt).toLocaleString('id-ID')}.`
            : ''}
        </p>
        {tx.paidProofUrl && (
          <div style={{ margin: '16px 0' }}>
            <div className="eyebrow">Bukti transfer</div>
            {tx.paidProofUrl.endsWith('.pdf') ? (
              <a href={tx.paidProofUrl} target="_blank">
                Buka bukti transfer (PDF)
              </a>
            ) : (
              <img src={tx.paidProofUrl} alt="Bukti transfer" style={{ maxWidth: 260, maxHeight: 320, border: '1px solid var(--line)', borderRadius: 8, marginTop: 6 }} />
            )}
          </div>
        )}
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 30 }}>
          <div>
            <Qr value={location.href} size={90} />
          </div>
          <div style={{ textAlign: 'center' }}>
            <div>Pembeli (persetujuan),</div>
            {tx.signatureUrl && <img src={tx.signatureUrl} style={{ height: 70, maxWidth: 170, objectFit: 'contain' }} alt="Tanda tangan persetujuan" />}
            <div style={{ borderTop: '1px solid var(--ink)', paddingTop: 4, minWidth: 150 }}>
              <b>{tx.customer.nama}</b>
            </div>
          </div>
          <div style={{ textAlign: 'center' }}>
            <div>Barang diterima,</div>
            {tx.receiptSignatureUrl ? (
              <img src={tx.receiptSignatureUrl} style={{ height: 70, maxWidth: 170, objectFit: 'contain' }} alt="Tanda tangan serah terima" />
            ) : (
              <div style={{ height: 70, display: 'grid', placeItems: 'center' }} className="muted">
                belum
              </div>
            )}
            <div style={{ borderTop: '1px solid var(--ink)', paddingTop: 4, minWidth: 150 }}>
              <b>{tx.customer.nama}</b>
            </div>
          </div>
          <div style={{ textAlign: 'center' }}>
            <div>Diterbitkan oleh,</div>
            <div style={{ height: 70 }} />
            <div style={{ borderTop: '1px solid var(--ink)', paddingTop: 4, minWidth: 150 }}>
              <b>{tx.staff.nama}</b>
            </div>
          </div>
        </div>
        <p className="muted" style={{ fontSize: 11, marginTop: 30 }}>
          Dokumen ini terbit otomatis dari sistem Raja Emas dan sah tanpa tanda tangan basah. Simpan sebagai bukti pembelian dan bukti kepemilikan
          logam mulia dengan nomor seri di atas.
        </p>
      </div>
      <div className="noprint" style={{ textAlign: 'center', marginBottom: 30 }}>
        <button className="btn" onClick={() => print()}>
          Simpan / cetak PDF
        </button>
      </div>
    </>
  );
}
