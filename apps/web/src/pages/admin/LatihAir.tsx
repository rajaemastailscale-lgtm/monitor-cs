// Head office: checks the water-scale pictures collected from "Baca layar dengan AI" and downloads the
// checked ones as training material for the on-device display reader.
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, fmtDate, getToken } from '../../api';
import { TopBar, useToast } from '../../components/ui';
import AdminLinks from './AdminLinks';

type Layar = 'berat' | 'hasil' | 'hi' | 'lo' | 'kosong';
type Label = { layar: Layar; besar: string | null; persen: string | null; stabil: boolean | null };
type Status = 'belum' | 'cs' | 'benar' | 'buang';
interface Foto { id: number; url: string; label: Label; status: Status; created_at: string; counter: string; cabang: string }
interface Data { n: Record<Status, number>; layar: Partial<Record<Layar, number>>; max: number; lagi: boolean; rows: Foto[] }

const TABS: { key: Status; label: string }[] = [
  { key: 'belum', label: 'Perlu dicek' },
  { key: 'cs', label: 'Cocok dengan CS' },
  { key: 'benar', label: 'Sudah dicek' },
  { key: 'buang', label: 'Dibuang' },
];
const LAYAR: Record<Layar, string> = { berat: 'Berat (g)', hasil: 'Karat', hi: 'Gold Hi', lo: 'Gold Lo', kosong: 'Tidak terbaca' };

export default function LatihAir() {
  const nav = useNavigate();
  const [role, setRole] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>('belum');
  const [data, setData] = useState<Data | null>(null);
  const [unduh, setUnduh] = useState(false);
  const [toast, showToast] = useToast();
  const tab = useRef(status);

  const load = async (st: Status, before?: number) => {
    tab.current = st;
    try {
      const d = await api<Data>(`/api/admin/latih-air?status=${st}${before ? `&before=${before}` : ''}`);
      if (tab.current === st) setData((x) => (before && x ? { ...d, rows: [...x.rows, ...d.rows] } : d));
    } catch (e) {
      showToast((e as Error).message);
    }
  };
  useEffect(() => {
    if (!getToken()) {
      nav('/admin/login?next=/admin/latih-air');
      return;
    }
    api('/api/me').then((m) => setRole(m.staff.role), () => nav('/admin/login?next=/admin/latih-air'));
  }, []);
  useEffect(() => {
    if (role !== 'superadmin') return;
    setData(null);
    void load(status);
  }, [role, status]);

  const simpan = async (f: Foto, ke: 'benar' | 'buang', label?: Label) => {
    try {
      await api(`/api/admin/latih-air/${f.id}`, { body: { status: ke, label } });
    } catch (e) {
      showToast((e as Error).message);
      return;
    }
    showToast(ke === 'benar' ? 'Foto ditandai benar' : 'Foto dibuang');
    if (ke === f.status) return;
    setData((d) => d && { ...d, n: { ...d.n, [f.status]: d.n[f.status] - 1, [ke]: d.n[ke] + 1 }, rows: d.rows.filter((r) => r.id !== f.id) });
  };
  const download = async () => {
    setUnduh(true);
    try {
      const r = await fetch('/api/admin/latih-air.tar', { headers: { authorization: `Bearer ${getToken()}` } });
      if (!r.ok) throw new Error('Foto latih tidak bisa diunduh, coba lagi');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await r.blob());
      a.download = 'latih-timbangan-air.tar';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    } catch (e) {
      showToast((e as Error).message);
    } finally {
      setUnduh(false);
    }
  };

  const siap = data ? data.n.cs + data.n.benar : 0;
  return (
    <>
      <TopBar where={<b>Admin pusat</b>} right={<AdminLinks role={role ?? undefined} />} />
      <div className="page">
        {role && role !== 'superadmin' && 'Halaman ini khusus admin pusat.'}
        {role === 'superadmin' && (
          <>
            <div className="page-head">
              <h1>Foto latih timbangan air</h1>
              <p className="muted">
                Foto terkumpul setiap kali CS menekan “Baca layar dengan AI”. Cocokkan angkanya dengan gambar. Target awal 300–500 foto yang sudah dicek.
              </p>
            </div>
            {data && (
              <div className="row" style={{ flexWrap: 'wrap', alignItems: 'center', marginBottom: 16 }}>
                <b>{siap} foto siap dipakai</b>
                <span className="muted">
                  {(Object.keys(LAYAR) as Layar[]).map((k) => `${LAYAR[k]} ${data.layar[k] ?? 0}`).join(' · ')}
                </span>
                <button className="btn gold sm" disabled={!siap || unduh} onClick={download}>
                  {unduh ? 'Menyiapkan…' : 'Unduh foto + label'}
                </button>
              </div>
            )}
            {data && data.max === 0 && <p>Pengumpulan foto dimatikan di server (AIR_LATIH_MAX=0).</p>}
            {data && data.max > 0 && siap + data.n.belum >= data.max && <p>Batas {data.max} foto tercapai, foto baru tidak disimpan.</p>}
            <div className="chips" style={{ marginBottom: 16 }}>
              {TABS.map((t) => (
                <button key={t.key} className={`chip ${status === t.key ? 'on' : ''}`} onClick={() => setStatus(t.key)}>
                  {t.label} {data ? `(${data.n[t.key]})` : ''}
                </button>
              ))}
            </div>
            {data && !data.rows.length && <p className="muted">Belum ada foto di sini.</p>}
            <div className="latih-grid">
              {data?.rows.map((f) => <Kartu key={f.id} f={f} simpan={simpan} />)}
            </div>
            {data?.lagi && (
              <button className="btn ghost" style={{ marginTop: 16 }} onClick={() => load(status, data.rows.at(-1)?.id)}>
                Tampilkan lagi
              </button>
            )}
          </>
        )}
      </div>
      {toast}
    </>
  );
}

function Kartu({ f, simpan }: { f: Foto; simpan: (f: Foto, ke: 'benar' | 'buang', label?: Label) => Promise<void> }) {
  const [l, setL] = useState(f.label);
  const [sibuk, setSibuk] = useState(false);
  const kirim = async (ke: 'benar' | 'buang') => {
    setSibuk(true);
    await simpan(f, ke, l);
    setSibuk(false);
  };
  const angka = l.layar === 'berat' || l.layar === 'hasil';
  return (
    <div className="card latih">
      <a href={f.url} target="_blank" rel="noreferrer">
        <img src={f.url} alt="Layar timbangan air" loading="lazy" />
      </a>
      <div className="body">
        <div className="muted" style={{ fontSize: 12 }}>
          {f.cabang} · {f.counter} · {fmtDate(f.created_at)}
        </div>
        <label className="f">Jenis layar</label>
        <select className="in" aria-label="Jenis layar" value={l.layar} onChange={(e) => setL({ layar: e.target.value as Layar, besar: null, persen: null, stabil: null })}>
          {(Object.keys(LAYAR) as Layar[]).map((k) => (
            <option key={k} value={k}>
              {LAYAR[k]}
            </option>
          ))}
        </select>
        <div className="row" style={{ gap: 8, marginTop: 8 }}>
          {angka && (
            <input
              className="in grow"
              aria-label="Angka besar"
              placeholder={l.layar === 'berat' ? 'Angka besar, mis. 1.335' : 'Karat, mis. 16'}
              inputMode="decimal"
              value={l.besar ?? ''}
              onChange={(e) => setL({ ...l, besar: e.target.value })}
            />
          )}
          {l.layar !== 'berat' && l.layar !== 'kosong' && (
            <input className="in grow" aria-label="Angka persen kecil" placeholder="%, mis. 64.7" inputMode="decimal" value={l.persen ?? ''} onChange={(e) => setL({ ...l, persen: e.target.value })} />
          )}
        </div>
        {l.layar === 'berat' && (
          <select
            className="in"
            style={{ marginTop: 8 }}
            aria-label="Tanda stabil"
            value={l.stabil == null ? '' : l.stabil ? '1' : '0'}
            onChange={(e) => setL({ ...l, stabil: e.target.value === '' ? null : e.target.value === '1' })}
          >
            <option value="1">Tanda o menyala (stabil)</option>
            <option value="0">Tanda o tidak menyala</option>
            <option value="">Tanda o tidak terlihat jelas</option>
          </select>
        )}
        <div className="row" style={{ gap: 8, marginTop: 12 }}>
          <button className="btn sm" disabled={sibuk} onClick={() => kirim('benar')}>
            {f.status === 'benar' ? 'Simpan' : 'Angka benar'}
          </button>
          {f.status !== 'buang' && (
            <button className="btn ghost sm" disabled={sibuk} onClick={() => kirim('buang')}>
              Buang foto
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
