import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import AdminLinks from './AdminLinks';
import { STATUS_LABEL, hasNota, rupiah, type TxStatus } from '@rajaemas/shared';
import { api, getToken } from '../../api';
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
}


export default function Riwayat() {
  const nav = useNavigate();
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => {
    if (!getToken()) {
      nav('/admin/login');
      return;
    }
    api<Row[]>('/api/transactions').then(setRows);
  }, []);
  return (
    <>
      <TopBar right={<AdminLinks />} />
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
                <th className="num">Total</th>
                <th>Rating</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td data-label="Waktu">{new Date(r.created_at).toLocaleString('id-ID')}</td>
                  <td data-label="No">{r.no}</td>
                  <td data-label="Pelanggan" className="m-title"><b>{r.nama}</b></td>
                  <td data-label="Petugas">{r.staff}</td>
                  <td data-label="Status">
                    <span className={`pill ${r.status === 'lunas' ? 'ok' : r.status === 'batal' ? 'bad' : 'live'}`}>{STATUS_LABEL[r.status] ?? r.status}</span>
                  </td>
                  <td className="num" data-label="Total">{rupiah(r.total)}</td>
                  <td data-label="Rating" style={{ color: 'var(--gold)' }}>{r.rating ? '★'.repeat(r.rating) : <span className="muted">–</span>}</td>
                  <td data-label="Nota">
                    {hasNota(r.status) && (
                      <a className="btn ghost sm" style={{ textDecoration: 'none' }} href={r.notaUrl} target="_blank">
                        Nota
                      </a>
                    )}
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
