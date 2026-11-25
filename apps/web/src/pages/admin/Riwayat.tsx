import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import AdminLinks from './AdminLinks';
import { rupiah } from '@rajaemas/shared';
import { api, getToken } from '../../api';
import { TopBar } from '../../components/ui';

interface Row {
  id: string;
  no: string;
  status: string;
  step: string;
  nama: string;
  total: number | null;
  created_at: string;
  staff: string;
  notaUrl: string;
}

const LABEL: Record<string, string> = { aktif: 'Aktif', batal: 'Batal', menunggu_pembayaran: 'Menunggu pembayaran', lunas: 'Lunas' };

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
        <h2>Riwayat transaksi</h2>
        <div className="card">
          <table className="items">
            <thead>
              <tr>
                <th>Waktu</th>
                <th>No</th>
                <th>Pelanggan</th>
                <th>Petugas</th>
                <th>Status</th>
                <th className="num">Total</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{new Date(r.created_at).toLocaleString('id-ID')}</td>
                  <td>{r.no}</td>
                  <td>{r.nama}</td>
                  <td>{r.staff}</td>
                  <td>
                    <span className={`pill ${r.status === 'lunas' ? 'ok' : r.status === 'batal' ? 'bad' : 'live'}`}>{LABEL[r.status] ?? r.status}</span>
                  </td>
                  <td className="num">{rupiah(r.total)}</td>
                  <td>
                    {(r.status === 'lunas' || r.status === 'menunggu_pembayaran') && (
                      <a href={r.notaUrl} target="_blank">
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
