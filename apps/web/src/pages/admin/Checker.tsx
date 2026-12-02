// Checker emas: gold the branch bought, item by item, with a 58 mm thermal label per item
// (kode barang + Code 128 barcode, jenis, gramasi, kadar, karat, no. transaksi + QR to the XRF report). Printed from the browser to the
// thermal printer installed on this PC; the page is sized 58 mm wide.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { STATUS_LABEL, beratBersih, finalPhase, gram, hargaItem, kadar, kadarAcuan, karat, subNo, persen, type Item, type PriceTable, type TxStatus } from '@rajaemas/shared';
import { api, fmtDate, getToken } from '../../api';
import { Qr, TopBar, useToast } from '../../components/ui';
import { Barcode } from '../../components/Barcode';
import BranchSwitch from '../../components/BranchSwitch';
import AdminLinks from './AdminLinks';

type CItem = Item & { labelPrintedAt: string | null };
interface CTx {
  id: string;
  no: string;
  status: TxStatus;
  tanggal: string;
  staff: string;
  branch: string;
  demo: boolean;
  hargaMurni: number;
  hargaTabel: PriceTable | null;
  jenis: 'jual' | 'beli' | 'tukar';
  items: CItem[];
}
interface Label {
  tx: CTx;
  it: CItem;
}

export default function Checker() {
  const nav = useNavigate();
  const [me, setMe] = useState<{ staff: { nama: string; role: string }; branch: { nama: string } } | null>(null);
  const [rows, setRows] = useState<CTx[] | null>(null);
  const [query, setQuery] = useState('');
  const [onlyNew, setOnlyNew] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [printing, setPrinting] = useState<Label[]>([]);
  const [toast, showToast] = useToast();

  const load = () => api<CTx[]>(`/api/checker/items?q=${encodeURIComponent(query)}`).then(setRows, (e) => showToast(e.message));
  useEffect(() => {
    if (!getToken()) {
      nav('/admin/login?next=/checker');
      return;
    }
    api('/api/me').then(setMe, () => nav('/admin/login?next=/checker'));
  }, []);
  useEffect(() => {
    load();
  }, [query]);

  // Print the chosen labels: render them, open the print dialog, then record them as printed.
  useEffect(() => {
    if (!printing.length) return;
    document.documentElement.classList.add('print-thermal');
    const done = () => {
      document.documentElement.classList.remove('print-thermal');
      api('/api/checker/printed', { body: { itemIds: printing.map((l) => l.it.id) } })
        .then(load)
        .catch(() => {});
      setPrinting([]);
    };
    window.addEventListener('afterprint', done, { once: true });
    const t = setTimeout(() => window.print(), 400); // QR images render first
    return () => {
      clearTimeout(t);
      window.removeEventListener('afterprint', done);
    };
  }, [printing]);

  const all: Label[] = (rows ?? []).flatMap((tx) => tx.items.map((it) => ({ tx, it })));
  const shown = onlyNew ? all.filter((l) => !l.it.labelPrintedAt) : all;
  const toggle = (id: string) => setPicked((p) => (p.has(id) ? new Set([...p].filter((x) => x !== id)) : new Set([...p, id])));

  return (
    <>
      <TopBar
        where={me && <BranchSwitch role={me.staff.role} nama={me.branch.nama} />}
        right={
          <>
            <b>{me?.staff.nama}</b> <AdminLinks role={me?.staff.role} />
          </>
        }
      />
      <div className="page">
        <div className="page-title">
          <h1>Checker emas</h1>
        </div>
        <div className="row" style={{ flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 16 }}>
          <input className="in" style={{ width: 280 }} placeholder="Cari kode barang / no. transaksi / penjual" value={query} onChange={(e) => setQuery(e.target.value)} />
          <label className="muted" style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 14 }}>
            <input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} /> hanya yang belum dicetak
          </label>
          <span className="grow" />
          <button
            className="btn gold"
            disabled={!picked.size}
            onClick={() => setPrinting(all.filter((l) => picked.has(l.it.id)))}
          >
            <span className="ms" aria-hidden>print</span> Cetak {picked.size || ''} label terpilih
          </button>
        </div>
        <div className="card">
          {!rows ? (
            <div className="body muted">Memuat…</div>
          ) : !shown.length ? (
            <div className="body muted">Belum ada emas yang dibeli cabang ini.</div>
          ) : (
            <table className="items stackable">
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      aria-label="Pilih semua"
                      checked={shown.length > 0 && shown.every((l) => picked.has(l.it.id))}
                      onChange={(e) => setPicked(e.target.checked ? new Set(shown.map((l) => l.it.id)) : new Set())}
                    />
                  </th>
                  <th>Kode barang</th>
                  <th>Transaksi</th>
                  <th>Item</th>
                  <th className="num">Berat bersih</th>
                  <th className="num">Kadar</th>
                  <th>Karat</th>
                  <th>Label</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {shown.map(({ tx, it }) => {
                  const p = finalPhase(it);
                  const k = kadarAcuan(p);
                  return (
                    <tr key={it.id} className={picked.has(it.id) ? 'sel' : ''}>
                      <td>
                        <input type="checkbox" checked={picked.has(it.id)} onChange={() => toggle(it.id)} aria-label={`Pilih item ${it.no}`} />
                      </td>
                      <td data-label="Kode barang">
                        <b className="kode-barang">{it.kodeBarang ?? '–'}</b>
                      </td>
                      <td data-label="Transaksi">
                        <b>{tx.no}</b>
                        {tx.demo && <span className="pill live" style={{ marginLeft: 6 }}>DEMO</span>}
                        <div className="muted" style={{ fontSize: 12 }}>
                          {fmtDate(tx.tanggal)} · {STATUS_LABEL[tx.status]}
                        </div>
                      </td>
                      <td data-label="Item" className="m-title">
                        <b>
                          {it.no}. {it.nama}
                        </b>
                        <div className="muted" style={{ fontSize: 12 }}>
                          {it.jenis} · {it.kondisi}
                        </div>
                        {(it.parts ?? []).map((pt, i) => (
                          <div key={pt.id} className="muted" style={{ fontSize: 12 }}>
                            ↳ {subNo(it.no, i)} {pt.nama}
                            {pt.berat != null ? ` · ${gram(pt.berat)}` : ''}
                          </div>
                        ))}
                      </td>
                      <td className="num" data-label="Berat bersih">
                        <b>{gram(beratBersih(p))}</b>
                      </td>
                      <td className="num" data-label="Kadar">
                        {persen(k)}
                      </td>
                      <td data-label="Karat">{k != null && <span className="karat">{hargaItem(tx, it, p).kelas ?? `${karat(k)}K`}</span>}</td>
                      <td data-label="Label">
                        {it.labelPrintedAt ? <span className="pill ok">✓ {fmtDate(it.labelPrintedAt)}</span> : <span className="pill wait">Belum</span>}
                      </td>
                      <td>
                        <button className="btn ghost sm" onClick={() => setPrinting([{ tx, it }])}>
                          <span className="ms" aria-hidden>print</span> Cetak
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
      <div className="thermal-sheet" aria-hidden>
        {printing.map((l) => (
          <ThermalLabel key={l.it.id} {...l} />
        ))}
      </div>
      {toast}
    </>
  );
}

/** One 58 mm label: what the gold is, its weight and fineness, where it came from. */
function ThermalLabel({ tx, it }: Label) {
  const p = finalPhase(it);
  const k = kadarAcuan(p);
  return (
    <div className="thermal-label">
      <div className="tl-brand">RAJA EMAS INDONESIA</div>
      <div className="tl-sub">{tx.branch}</div>
      {it.kodeBarang && (
        <div className="tl-kode">
          <Barcode value={it.kodeBarang} height={42} module={1.4} />
          <b>{it.kodeBarang}</b>
        </div>
      )}
      <div className="tl-rule" />
      <div className="tl-row">
        <span>No. transaksi</span>
        <b>{tx.no}</b>
      </div>
      <div className="tl-row">
        <span>Tanggal</span>
        <b>{new Date(tx.tanggal).toLocaleDateString('id-ID')}</b>
      </div>
      <div className="tl-row">
        <span>Item</span>
        <b>
          #{it.no} · {it.reportCode}
        </b>
      </div>
      <div className="tl-rule" />
      <div className="tl-big">{it.jenis.toUpperCase()}</div>
      <div className="tl-name">
        {it.nama}
        {it.produkLm ? ` · ${it.produkLm}` : ''}
      </div>
      <div className="tl-grid">
        <div>
          <span>Berat bersih</span>
          <b>{gram(beratBersih(p))}</b>
        </div>
        <div>
          <span>Kadar Au</span>
          <b>{persen(k)}</b>
        </div>
        <div>
          <span>Karat</span>
          <b>{k != null ? (hargaItem(tx, it, p).kelas ?? `${karat(k)}K`) : '–'}</b>
        </div>
        <div>
          <span>Berat kotor</span>
          <b>{gram(p.berat)}</b>
        </div>
      </div>
      {p.nonEmas > 0 && <div className="tl-row"><span>Non-emas</span><b>{gram(p.nonEmas)}</b></div>}
      <div className="tl-row">
        <span>Kondisi</span>
        <b>{it.kondisi}</b>
      </div>
      {(it.parts ?? []).map((pt, i) => (
        <div className="tl-row" key={pt.id}>
          <span>
            {subNo(it.no, i)} {pt.nama}
          </span>
          <b>{pt.berat != null ? gram(pt.berat) : '–'}</b>
        </div>
      ))}
      <div className="tl-row">
        <span>Petugas</span>
        <b>{tx.staff}</b>
      </div>
      {it.reportUrl && (
        <div className="tl-qr">
          <Qr value={location.origin + it.reportUrl} size={90} />
          <span>Laporan uji XRF</span>
        </div>
      )}
    </div>
  );
}
