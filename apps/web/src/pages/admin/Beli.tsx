// CS console for a purchase (jenis 'beli'): the customer buys LM Raja Emas bars.
// Products and prices come from the list frozen in the transaction; one row per bar, each with
// its serial number (required, unique across all sales). Payment: cash or bank transfer.
import { useEffect, useRef, useState } from 'react';
import { METODE_BAYAR_LABEL, STATUS_LABEL, gram, rupiah, terbilang, totalTx, type BeliItem, type MetodeBayar, type Transaction } from '@rajaemas/shared';
import { api } from '../../api';

type Run = (fn: () => Promise<unknown>, ok?: string) => void;

const fileToDataUrl = (f: File) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = rej;
    r.readAsDataURL(f);
  });

/** Product picker + bar list with serial numbers (steps welcome / produk). */
export function BeliItems({ tx, run }: { tx: Transaction; run: Run }) {
  const produk = tx.hargaJual?.produk ?? [];
  const [sku, setSku] = useState(produk.find((p) => p.sku === 'LMB-1')?.sku ?? produk[0]?.sku ?? '');
  const [jumlah, setJumlah] = useState(1);
  const editable = tx.status === 'aktif' && (tx.step === 'welcome' || tx.step === 'produk');
  const p = produk.find((x) => x.sku === sku);
  const kurang = tx.beli.filter((b) => !b.serial).length;

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <header>
        Logam mulia dibeli · {tx.beli.length} keping
        <small>
          harga jual LM Raja Emas dikunci{' '}
          {tx.hargaJual && new Date(tx.hargaJual.diambil).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}
        </small>
      </header>
      {editable && (
        <div className="body row" style={{ alignItems: 'flex-end', flexWrap: 'wrap', gap: 10, borderBottom: '1px solid var(--line)' }}>
          <div style={{ flex: 2, minWidth: 260 }}>
            <label className="f">Produk</label>
            <select className="in" value={sku} onChange={(e) => setSku(e.target.value)}>
              {produk.map((x) => (
                <option key={x.sku} value={x.sku}>
                  {x.sku} · {x.nama} · {rupiah(x.harga)}
                </option>
              ))}
            </select>
          </div>
          <div style={{ width: 110 }}>
            <label className="f">Jumlah keping</label>
            <input className="in" type="number" min={1} max={50} value={jumlah} onChange={(e) => setJumlah(Math.max(1, Math.min(50, Number(e.target.value) || 1)))} />
          </div>
          <div className="muted" style={{ minWidth: 140, paddingBottom: 10 }}>
            = <b>{rupiah((p?.harga ?? 0) * jumlah)}</b>
          </div>
          <button
            className="btn gold"
            disabled={!p}
            onClick={() => run(() => api(`/api/tx/${tx.id}/beli`, { body: { sku, jumlah } }), `${jumlah} keping ditambahkan — isi nomor serinya`)}
          >
            + Tambah
          </button>
        </div>
      )}
      {!tx.beli.length ? (
        <div className="body muted">Belum ada logam mulia. Pilih produk dan jumlah keping, lalu isi nomor seri tiap keping.</div>
      ) : (
        <table className="items stackable">
          <thead>
            <tr>
              <th>No</th>
              <th>SKU</th>
              <th>Produk</th>
              <th className="num">Berat</th>
              <th>Nomor seri</th>
              <th className="num">Harga</th>
              {editable && <th />}
            </tr>
          </thead>
          <tbody>
            {tx.beli.map((b) => (
              <tr key={b.id}>
                <td data-label="No">{b.no}</td>
                <td className="muted" data-label="SKU">
                  {b.sku}
                </td>
                <td data-label="Produk" className="m-title">
                  <b>{b.nama}</b>
                </td>
                <td className="num" data-label="Berat">
                  {gram(b.berat, b.berat < 1 ? 1 : 0)}
                </td>
                <td data-label="Nomor seri">{editable ? <SerialInput b={b} run={run} /> : <b style={{ letterSpacing: 1 }}>{b.serial}</b>}</td>
                <td className="num" data-label="Harga">
                  <b>{rupiah(b.harga)}</b>
                </td>
                {editable && (
                  <td>
                    <button className="btn ghost sm" title="Hapus keping" onClick={() => run(() => api(`/api/beli/${b.id}`, { method: 'DELETE' }))}>
                      Hapus
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="body row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <span className={kurang ? 'pill bad' : tx.beli.length ? 'pill ok' : 'pill wait'}>
          {kurang ? `${kurang} keping belum ada nomor seri` : tx.beli.length ? '✓ Semua nomor seri terisi' : 'Belum ada keping'}
        </span>
        <span>
          Total: <b style={{ fontSize: 20 }}>{rupiah(totalTx(tx, 'final'))}</b>
        </span>
      </div>
    </div>
  );
}

/** Serial number field: saved on blur / Enter; the server rejects a serial already sold. */
function SerialInput({ b, run }: { b: BeliItem; run: Run }) {
  const [v, setV] = useState(b.serial ?? '');
  useEffect(() => setV(b.serial ?? ''), [b.serial]);
  const save = () => {
    if (v.trim().toUpperCase() === (b.serial ?? '')) return;
    run(() => api(`/api/beli/${b.id}`, { method: 'PATCH', body: { serial: v } }), 'Nomor seri disimpan');
  };
  return (
    <input
      className="in"
      style={{ minWidth: 170, textTransform: 'uppercase', letterSpacing: 1, borderColor: b.serial ? undefined : 'var(--bad, #c0392b)' }}
      placeholder="Ketik / scan nomor seri"
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          save();
          // next serial field (barcode scanners end with Enter)
          const all = [...document.querySelectorAll<HTMLInputElement>('input[placeholder="Ketik / scan nomor seri"]')];
          all[all.indexOf(e.currentTarget) + 1]?.focus();
        }
      }}
    />
  );
}

/** After the customer signed: record the payment (cash / transfer), then wait for the handover signature. */
export function BeliDone({ tx, run, close }: { tx: Transaction; run: Run; close: () => void }) {
  const total = totalTx(tx, 'final');
  const [metode, setMetode] = useState<MetodeBayar>(tx.pembayaran?.metode ?? 'tunai');
  const [diterima, setDiterima] = useState('');
  const [bukti, setBukti] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const uang = Number(diterima.replace(/\D/g, '')) || 0;

  return (
    <div className="row" style={{ flexWrap: 'wrap' }}>
      <div className="total-card grow" style={{ minWidth: 300 }}>
        <div className="eyebrow">Dibayar oleh {tx.customer.nama}</div>
        <div className="big">{rupiah(total)}</div>
        <div style={{ fontSize: 13, opacity: 0.85 }}>{terbilang(total)} rupiah</div>
        <div style={{ marginTop: 12, fontSize: 13, opacity: 0.85 }}>
          {tx.beli.length} keping · {tx.no}
          {tx.pembayaran && ` · ${METODE_BAYAR_LABEL[tx.pembayaran.metode]}`}
        </div>
        <ol style={{ margin: '10px 0 0', paddingLeft: 18, fontSize: 13 }}>
          {tx.beli.map((b) => (
            <li key={b.id}>
              {b.nama} · <b>{b.serial}</b>
            </li>
          ))}
        </ol>
      </div>

      <div className="card grow" style={{ minWidth: 320 }}>
        <header>
          {tx.status === 'menunggu_pembayaran' && 'Pembayaran'}
          {tx.status === 'dibayar' && 'Serah terima'}
          {tx.status === 'lunas' && 'Selesai'}
          <span className={`pill ${tx.status === 'lunas' ? 'ok' : 'live'}`}>{tx.status === 'dibayar' ? 'Menunggu serah terima' : STATUS_LABEL[tx.status]}</span>
        </header>
        <div className="body">
          {tx.status === 'menunggu_pembayaran' && (
            <>
              <p style={{ marginTop: 0 }}>
                Pembeli memilih <b>{tx.pembayaran ? METODE_BAYAR_LABEL[tx.pembayaran.metode] : '–'}</b>. Terima pembayaran <b>{rupiah(total)}</b>, lalu catat
                di sini. Setelah itu serahkan logam mulia — pembeli menandatangani serah terima di tablet.
              </p>
              <div className="chips">
                {(Object.keys(METODE_BAYAR_LABEL) as MetodeBayar[]).map((m) => (
                  <button key={m} type="button" className={`chip ${metode === m ? 'on' : ''}`} onClick={() => setMetode(m)}>
                    {METODE_BAYAR_LABEL[m]}
                  </button>
                ))}
              </div>
              {metode === 'tunai' ? (
                <>
                  <label className="f">Uang diterima (opsional, untuk kembalian)</label>
                  <input
                    className="in"
                    inputMode="numeric"
                    placeholder={String(total)}
                    value={diterima ? Number(diterima.replace(/\D/g, '')).toLocaleString('id-ID') : ''}
                    onChange={(e) => setDiterima(e.target.value.replace(/\D/g, ''))}
                  />
                  {uang > 0 && (
                    <div style={{ marginTop: 6 }} className={uang < total ? 'pill bad' : 'pill ok'}>
                      {uang < total ? `Kurang ${rupiah(total - uang)}` : `Kembalian ${rupiah(uang - total)}`}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div
                    className="panel"
                    style={{ minHeight: 110, marginTop: 10, cursor: 'pointer', background: '#fffaf0', color: 'var(--ink)', border: '2px dashed var(--gold)' }}
                    onClick={() => fileRef.current?.click()}
                  >
                    {bukti && bukti.startsWith('data:image') ? (
                      <img src={bukti} alt="Bukti transfer" style={{ objectFit: 'contain' }} />
                    ) : (
                      <div style={{ textAlign: 'center' }}>
                        <div style={{ fontSize: 26 }}>🧾</div>
                        <b>{bukti ? 'PDF bukti transfer dipilih' : 'Pilih bukti transfer dari pembeli (JPG, PNG, PDF)'}</b>
                      </div>
                    )}
                  </div>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/jpeg,image/png,application/pdf"
                    hidden
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (f) setBukti(await fileToDataUrl(f));
                      e.target.value = '';
                    }}
                  />
                </>
              )}
              <button
                className="btn gold"
                style={{ marginTop: 12 }}
                disabled={(metode === 'transfer' && !bukti) || (metode === 'tunai' && uang > 0 && uang < total)}
                onClick={() =>
                  run(
                    () => api(`/api/tx/${tx.id}/paid`, { body: { metode, bukti: metode === 'transfer' ? bukti : undefined, diterima: metode === 'tunai' && uang ? uang : undefined } }),
                    'Pembayaran dicatat — serahkan logam mulia',
                  )
                }
              >
                {metode === 'tunai' ? 'Uang tunai sudah diterima' : 'Simpan bukti transfer'}
              </button>
            </>
          )}

          {tx.status === 'dibayar' && (
            <p style={{ marginTop: 0 }}>
              ✓ Pembayaran {tx.pembayaran ? METODE_BAYAR_LABEL[tx.pembayaran.metode].toLowerCase() : ''} tercatat
              {tx.pembayaran?.diterima && tx.pembayaran.diterima > total ? ` · kembalian ${rupiah(tx.pembayaran.diterima - total)}` : ''}. Serahkan{' '}
              {tx.beli.length} keping logam mulia; pembeli mencocokkan nomor seri lalu menandatangani <b>serah terima</b> di tablet.
            </p>
          )}

          {tx.status === 'lunas' && (
            <p style={{ marginTop: 0 }}>
              ✓ Pembeli sudah menerima logam mulia dan menandatangani serah terima
              {tx.receivedAt && ` pukul ${new Date(tx.receivedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}`}.
              {tx.waSentAt && ' Nota sudah dikirim ke WhatsApp.'}
            </p>
          )}

          <p className="muted" style={{ fontSize: 13 }}>
            {tx.notaUrl && (
              <a href={tx.notaUrl} target="_blank">
                Nota
              </a>
            )}
            {tx.paidProofUrl && (
              <>
                {' · '}
                <a href={tx.paidProofUrl} target="_blank">
                  Bukti transfer
                </a>
              </>
            )}
          </p>
          <button
            className={tx.status === 'lunas' ? 'btn' : 'btn ghost'}
            onClick={() => {
              if (tx.status !== 'lunas' && !confirm('Serah terima belum ditandatangani pembeli. Tetap tutup counter?')) return;
              close();
            }}
          >
            Tutup & pelanggan berikutnya
          </button>
        </div>
      </div>
    </div>
  );
}
