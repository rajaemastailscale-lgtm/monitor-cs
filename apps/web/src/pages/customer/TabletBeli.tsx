// Customer tablet for a purchase (jenis 'beli'): the customer watches the bars and serial numbers being
// recorded, picks how to pay and signs the purchase agreement, then signs the handover after paying.
import { useState, type ReactNode } from 'react';
import { DOC_TITLE, METODE_BAYAR_LABEL, gram, pernyataanPembelian, rupiah, terbilang, totalTx, type MetodeBayar, type Transaction, identitas } from '@rajaemas/shared';
import { Timeline } from '../../components/customer';

type Post = (p: string, b: unknown) => Promise<unknown> | void;

export function BeliTable({ tx }: { tx: Transaction }) {
  if (!tx.beli.length) return <div className="body muted">Petugas sedang menyiapkan logam mulia pilihan Anda…</div>;
  return (
    <table className="items stackable">
      <thead>
        <tr>
          <th>No</th>
          <th>Produk</th>
          <th className="num">Berat</th>
          <th>Nomor seri</th>
          <th className="num">Harga</th>
        </tr>
      </thead>
      <tbody>
        {tx.beli.map((b) => (
          <tr key={b.id}>
            <td data-label="No">{b.no}</td>
            <td data-label="Produk" className="m-title">
              <b>{b.nama}</b>
              <div className="muted" style={{ fontSize: 12 }}>
                {b.sku}
              </div>
            </td>
            <td className="num" data-label="Berat">
              {gram(b.berat, b.berat < 1 ? 1 : 0)}
            </td>
            <td data-label="Nomor seri">{b.serial ? <b style={{ letterSpacing: 1 }}>{b.serial}</b> : <span className="pill wait">menunggu</span>}</td>
            <td className="num" data-label="Harga">
              <b>{rupiah(b.harga)}</b>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Total({ tx, label, children }: { tx: Transaction; label: string; children?: ReactNode }) {
  const total = totalTx(tx, 'final');
  return (
    <div className="total-card">
      <div className="eyebrow">{label}</div>
      <div className="big">{rupiah(total)}</div>
      <div style={{ fontSize: 13, opacity: 0.85 }}>{terbilang(total)} rupiah</div>
      {children}
    </div>
  );
}

/** Step "produk": the list fills live while CS adds bars and serial numbers. */
export function BeliProduk({ tx }: { tx: Transaction }) {
  return (
    <>
      <h1>Logam mulia pilihan Anda</h1>
      <p className="muted">Petugas mencatat setiap keping beserta nomor serinya. Cocokkan nomor seri dengan yang tertera di kemasan.</p>
      <div className="card" style={{ margin: '16px 0' }}>
        <BeliTable tx={tx} />
      </div>
      <Total tx={tx} label={`Total · ${tx.beli.length} keping`}>
        <div style={{ fontSize: 13, opacity: 0.85, marginTop: 6 }}>Harga jual LM Raja Emas hari ini, dikunci untuk transaksi ini.</div>
      </Total>
      <div style={{ marginTop: 16 }}>
        <Timeline entries={tx.timeline} />
      </div>
    </>
  );
}

/** Step "persetujuan": pick cash / transfer, read the agreement, sign. */
export function BeliApproval({ tx, post, SignaturePad }: { tx: Transaction; post: Post; SignaturePad: (p: { onChange: (v: string | null) => void }) => ReactNode }) {
  const [metode, setMetode] = useState<MetodeBayar | null>(null);
  const [sig, setSig] = useState<string | null>(null);
  const [setuju, setSetuju] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="row" style={{ gap: 20, alignItems: 'flex-start', flexWrap: 'wrap' }}>
      <div className="card grow" style={{ flex: 1.1, minWidth: 320 }}>
        <header>{DOC_TITLE.pembelian}</header>
        <div className="body" style={{ fontSize: 14, lineHeight: 1.6 }}>
          <dl className="kv">
            <dt>No. transaksi</dt>
            <dd>{tx.no}</dd>
            <dt>Pembeli</dt>
            <dd>{tx.customer.nama}</dd>
            <dt>{identitas(tx.customer).label}</dt>
            <dd>{identitas(tx.customer).nomor}</dd>
            {tx.customer.alamat && (
              <>
                <dt>Alamat</dt>
                <dd>{tx.customer.alamat}</dd>
              </>
            )}
            <dt>Gerai</dt>
            <dd>{tx.branch.nama}</dd>
          </dl>
          <div style={{ margin: '12px 0' }}>
            <BeliTable tx={tx} />
          </div>
          <ol style={{ paddingLeft: 18, color: 'var(--muted)' }}>
            {pernyataanPembelian(metode ?? 'tunai').map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ol>
        </div>
      </div>
      <div className="grow" style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 300 }}>
        <Total tx={tx} label="Total yang Anda bayar" />
        <div className="card">
          <header>
            Cara pembayaran <small>pilih salah satu</small>
          </header>
          <div className="body">
            <div className="chips">
              {(Object.keys(METODE_BAYAR_LABEL) as MetodeBayar[]).map((m) => (
                <button key={m} className={`chip ${metode === m ? 'on' : ''}`} style={{ fontSize: 17, padding: '12px 20px' }} onClick={() => setMetode(m)}>
                  {m === 'tunai' ? '💵 ' : '🏦 '}
                  {METODE_BAYAR_LABEL[m]}
                </button>
              ))}
            </div>
            <div className="muted" style={{ fontSize: 13, marginTop: 8 }}>
              {metode === 'transfer'
                ? 'Transfer ke rekening resmi Raja Emas yang ditunjukkan petugas. Logam mulia diserahkan setelah dana diterima.'
                : metode === 'tunai'
                  ? 'Bayar tunai kepada petugas di counter ini.'
                  : 'Pilih tunai atau transfer bank.'}
            </div>
            <label className="f">Tanda tangan Anda</label>
            <SignaturePad onChange={setSig} />
            <label style={{ display: 'flex', gap: 8, margin: '12px 0', fontSize: 14 }}>
              <input type="checkbox" checked={setuju} onChange={(e) => setSetuju(e.target.checked)} />
              Saya telah memeriksa nomor seri dan menyetujui surat pembelian di samping.
            </label>
            <div className="row">
              <button className="btn ghost lg" onClick={() => confirm('Batalkan pembelian?') && post('approve', { setuju: false })}>
                Tidak jadi
              </button>
              <button
                className="btn gold lg grow"
                disabled={busy || !metode || !sig || !setuju}
                onClick={async () => {
                  setBusy(true);
                  await post('approve', { setuju: true, metode, signature: sig, pernyataan: setuju });
                  setBusy(false);
                }}
              >
                Setujui & tanda tangani
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Step "pembayaran": waiting for CS to record the payment. */
export function BeliPayment({ tx, rating }: { tx: Transaction; rating: ReactNode }) {
  const m = tx.pembayaran?.metode ?? 'tunai';
  return (
    <div className="row status-row">
      <div className="grow status-col">
        <div className="card status-card">
          <div className="body">
            <div className="eyebrow">Pembayaran · {METODE_BAYAR_LABEL[m]}</div>
            <h1>{m === 'tunai' ? 'Silakan bayar tunai ke petugas' : 'Silakan transfer ke rekening Raja Emas'}</h1>
            <p className="status-text">
              {m === 'tunai' ? 'Petugas menghitung uang dan mencatat pembayaran.' : 'Tunjukkan bukti transfer kepada petugas. Petugas mencatat pembayaran setelah dana diterima.'}
            </p>
            <Total tx={tx} label="Jumlah dibayar" />
          </div>
        </div>
        <Timeline entries={tx.timeline} limit={6} />
      </div>
      <div className="grow status-side">{rating}</div>
    </div>
  );
}

/** Step "tanda_terima": the customer checks the bars against the serial numbers and signs the handover. */
export function BeliReceipt({ tx, post, SignaturePad, rating }: { tx: Transaction; post: Post; SignaturePad: (p: { onChange: (v: string | null) => void }) => ReactNode; rating: ReactNode }) {
  const [sig, setSig] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="row" style={{ gap: 20, alignItems: 'stretch', flexWrap: 'wrap' }}>
      <div className="card grow" style={{ minWidth: 300 }}>
        <header>
          Cocokkan logam mulia Anda <small>nomor seri di kemasan</small>
        </header>
        <BeliTable tx={tx} />
        <div className="body">
          <p className="muted" style={{ marginTop: 0 }}>
            ✓ Pembayaran {METODE_BAYAR_LABEL[tx.pembayaran?.metode ?? 'tunai'].toLowerCase()} {rupiah(totalTx(tx, 'final'))} sudah diterima
            {tx.pembayaran?.diterima && tx.pembayaran.diterima > totalTx(tx, 'final') ? ` · kembalian ${rupiah(tx.pembayaran.diterima - totalTx(tx, 'final'))}` : ''}.
          </p>
          {rating}
        </div>
      </div>
      <div className="card grow" style={{ minWidth: 300 }}>
        <header>
          Serah terima logam mulia <small>tahap terakhir</small>
        </header>
        <div className="body">
          <label style={{ display: 'flex', gap: 8, margin: '0 0 14px', fontSize: 15 }}>
            <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />
            Saya telah menerima {tx.beli.length} keping logam mulia dengan nomor seri sesuai daftar, dalam kemasan utuh, dan transaksi ini selesai.
          </label>
          <label className="f">Tanda tangan Anda</label>
          <SignaturePad onChange={setSig} />
          <button
            className="btn gold lg"
            style={{ width: '100%', marginTop: 12 }}
            disabled={busy || !ok || !sig}
            onClick={async () => {
              setBusy(true);
              await post('receipt', { signature: sig, konfirmasi: ok });
              setBusy(false);
            }}
          >
            Tanda tangani & selesai
          </button>
        </div>
      </div>
    </div>
  );
}
