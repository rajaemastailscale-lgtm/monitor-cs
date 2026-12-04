import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import AdminLinks from './AdminLinks';
import { GOOGLE_REVIEW_LABEL, JENIS_TX_LABEL, STATUS_LABEL, hasNota, rupiah, teksPembatalan, type GoogleReview, type TxJenis, type TxStatus } from '@rajaemas/shared';
import { api, getToken } from '../../api';
import BranchSwitch from '../../components/BranchSwitch';
import { TopBar } from '../../components/ui';

interface Row {
  id: string;
  no: string;
  status: TxStatus;
  rating: number | null;
  step: string;
  nama: string;
  total: number | null;
  created_at: string;
  staff: string;
  notaUrl: string;
  hasilUrl: string | null;
  jenis: TxJenis;
  batal_kode: string | null;
  batal_alasan: string | null;
  batal_catatan: string | null;
  batal_oleh: string | null;
  google_review: GoogleReview;
  documents: { kind: string; no: string; url: string }[];
  xrf: { no: number; nama: string; url: string }[];
}

const OLEH: Record<string, string> = { pelanggan: 'Pelanggan', petugas: 'Petugas', head_store: 'Head Store' };

export default function Riwayat() {
  const nav = useNavigate();
  const [rows, setRows] = useState<Row[]>([]);
  const [me, setMe] = useState<{ staff: { role: string }; branch: { nama: string } } | null>(null);
  useEffect(() => {
    if (!getToken()) {
      nav('/admin/login');
      return;
    }
    load();
    api('/api/me').then(setMe, () => {});
  }, []);
  const load = () => api<Row[]>('/api/transactions').then(setRows);
  const setReview = (id: string, status: GoogleReview) => api(`/api/tx/${id}/google-review`, { body: { status } }).then(load);
  return (
    <>
      <TopBar where={me ? <BranchSwitch role={me.staff.role} nama={me.branch.nama} /> : undefined} right={<AdminLinks role={me?.staff.role} />} />
      <div className="page">
        <div className="page-head">
          <h1>Riwayat transaksi</h1>
          <p className="muted">Semua transaksi cabang ini, terbaru di atas. Buka nota untuk melihat detail & tanda tangan.</p>
        </div>
        <div className="card">
          <table className="items stackable riwayat">
            <thead>
              <tr>
                <th>Waktu</th>
                <th>No</th>
                <th>Pelanggan</th>
                <th>Petugas</th>
                <th>Status</th>
                <th>Alasan tidak jadi</th>
                <th className="num">Total</th>
                <th>Rating</th>
                <th>Ulasan Google</th>
                <th>Dokumen</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td data-label="Waktu">{new Date(r.created_at).toLocaleString('id-ID')}</td>
                  <td data-label="No">
                    {r.no}
                    <div className="muted" style={{ fontSize: 12 }}>{JENIS_TX_LABEL[r.jenis] ?? r.jenis}</div>
                  </td>
                  <td data-label="Pelanggan" className="m-title"><b>{r.nama}</b></td>
                  <td data-label="Petugas">{r.staff}</td>
                  <td data-label="Status">
                    <span className={`pill ${r.status === 'lunas' || r.status === 'dicek' ? 'ok' : r.status === 'batal' ? 'bad' : 'live'}`}>{STATUS_LABEL[r.status] ?? r.status}</span>
                  </td>
                  <td data-label="Alasan tidak jadi" className="alasan">
                    {r.status === 'batal' ? (
                      <>
                        {teksPembatalan({ kode: r.batal_kode, alasan: r.batal_alasan, catatan: r.batal_catatan }) ?? <span className="muted">Tidak dicatat</span>}
                        {r.batal_oleh && <div className="muted" style={{ fontSize: 12 }}>Oleh {OLEH[r.batal_oleh] ?? r.batal_oleh}</div>}
                      </>
                    ) : (
                      <span className="muted">–</span>
                    )}
                  </td>
                  <td className="num" data-label="Total">{r.jenis === 'cek' ? <span className="muted">–</span> : rupiah(r.total)}</td>
                  <td data-label="Rating" style={{ color: 'var(--gold)' }}>{r.rating ? '★'.repeat(r.rating) : <span className="muted">–</span>}</td>
                  <td data-label="Ulasan Google">
                    {hasNota(r.status) || r.hasilUrl ? (
                      <select
                        className="in"
                        style={{ width: 'auto', padding: '4px 8px', fontSize: 13 }}
                        value={r.google_review}
                        onChange={(e) => setReview(r.id, e.target.value as GoogleReview)}
                      >
                        {(Object.keys(GOOGLE_REVIEW_LABEL) as GoogleReview[]).map((g) => (
                          <option key={g} value={g}>
                            {GOOGLE_REVIEW_LABEL[g]}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="muted">–</span>
                    )}
                  </td>
                  <td data-label="Dokumen">
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {hasNota(r.status) && (
                        <a className="btn ghost sm" style={{ textDecoration: 'none' }} href={r.notaUrl} target="_blank">
                          Nota
                        </a>
                      )}
                      {r.hasilUrl && (
                        <a className="btn ghost sm" style={{ textDecoration: 'none' }} href={r.hasilUrl} target="_blank">
                          Hasil cek
                        </a>
                      )}
                      {r.xrf.map((x) => (
                        <a key={x.no} className="btn ghost sm" style={{ textDecoration: 'none' }} href={x.url} target="_blank" title={`Laporan uji XRF item ${x.no}: ${x.nama}`}>
                          {r.xrf.length > 1 ? `Uji XRF ${x.no}` : 'Uji XRF'}
                        </a>
                      ))}
                      {r.documents.map((d) => (
                        <a key={d.no} className="btn ghost sm" style={{ textDecoration: 'none' }} href={d.url} target="_blank" title={d.no}>
                          {d.kind === 'kepemilikan' ? 'Kepemilikan' : d.kind === 'pembelian' ? 'Pembelian' : 'Persetujuan'}
                        </a>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
