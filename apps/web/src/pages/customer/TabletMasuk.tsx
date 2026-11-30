import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Brand } from '../../components/ui';
import { TABLET_KEY } from './Home';

interface CounterOpt {
  id: string;
  nama: string;
  melayani: boolean;
}

async function call<T>(path: string, token: string | null, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(path, { method: body !== undefined ? 'POST' : 'GET', headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

/**
 * Memasang tablet pelanggan ke counter: petugas CS masuk dengan akunnya, lalu memilih counter
 * di cabangnya. Tablet hanya menyimpan token tampilan counter; sesi petugas dibuang (tidak disimpan),
 * jadi pelanggan tidak bisa membuka halaman petugas dari tablet ini.
 */
export default function TabletMasuk() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [username, setUsername] = useState('');
  const [pin, setPin] = useState('');
  const [staffToken, setStaffToken] = useState<string | null>(null);
  const [info, setInfo] = useState<{ staff: { nama: string }; branch: { nama: string }; counters: CounterOpt[] } | null>(null);
  const [current, setCurrent] = useState<{ counter: string; branch: string } | null>(null);
  const [err, setErr] = useState(params.get('alasan') === 'tidak-dikenal' ? 'Counter tablet ini sudah tidak berlaku. Masuk untuk memasang ulang.' : '');
  const [busy, setBusy] = useState(false);
  const saved = localStorage.getItem(TABLET_KEY);

  useEffect(() => {
    if (!saved) return;
    call<{ counter: string; branch: string }>(`/api/display/${encodeURIComponent(saved)}/info`, null)
      .then(setCurrent)
      .catch(() => setCurrent(null));
  }, [saved]);

  async function login(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const r = await call<{ token: string }>('/api/login', null, { username, pin });
      const list = await call<NonNullable<typeof info>>('/api/tablet/counters', r.token);
      setPin('');
      setStaffToken(r.token);
      setInfo(list);
      if (!list.counters.length) setErr('Cabang Anda belum punya counter. Minta admin menambahkannya di Pengaturan.');
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function pilih(c: CounterOpt) {
    setBusy(true);
    setErr('');
    try {
      const r = await call<{ displayToken: string }>('/api/tablet/pair', staffToken, { counterId: c.id });
      localStorage.setItem(TABLET_KEY, r.displayToken);
      setStaffToken(null);
      nav(`/tablet/${r.displayToken}`, { replace: true });
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  }

  function keluar() {
    setStaffToken(null);
    setInfo(null);
    setUsername('');
  }

  return (
    <div className="idle tablet-masuk">
      <div className="card tm-card">
        <header className="tm-head">
          <Brand />
        </header>
        <div className="body">
          {!info ? (
            <form onSubmit={login}>
              <h2 style={{ marginTop: 0 }}>Pasang tablet pelanggan</h2>
              <p className="muted" style={{ marginTop: -4 }}>
                Masuk dengan akun petugas CS, lalu pilih counter tempat tablet ini dipasang.
              </p>
              {current && saved && (
                <div className="tm-current">
                  <div>
                    Sekarang terpasang di <b>{current.counter}</b> · {current.branch}
                  </div>
                  <button type="button" className="btn ghost sm" onClick={() => nav(`/tablet/${saved}`, { replace: true })}>
                    Kembali ke layar pelanggan
                  </button>
                </div>
              )}
              <label className="f">Username atau email</label>
              <input className="in" value={username} onChange={(e) => setUsername(e.target.value)} autoCapitalize="off" autoComplete="username" autoFocus />
              <label className="f">PIN / Password</label>
              <input className="in" type="password" autoComplete="current-password" value={pin} onChange={(e) => setPin(e.target.value)} />
              {err && <div className="error">{err}</div>}
              <button className="btn" style={{ width: '100%', marginTop: 16 }} disabled={busy || !username || !pin}>
                {busy ? 'Memeriksa…' : 'Masuk'}
              </button>
            </form>
          ) : (
            <div>
              <h2 style={{ marginTop: 0 }}>Pilih counter</h2>
              <p className="muted" style={{ marginTop: -4 }}>
                {info.branch.nama} · masuk sebagai <b>{info.staff.nama}</b>
              </p>
              <div className="tm-list">
                {info.counters.map((c) => (
                  <button key={c.id} className="tm-counter" disabled={busy} onClick={() => pilih(c)}>
                    <span className="material-symbols-rounded" aria-hidden>
                      point_of_sale
                    </span>
                    <b>{c.nama}</b>
                    {c.melayani && <span className="pill live">Melayani</span>}
                  </button>
                ))}
              </div>
              {err && <div className="error">{err}</div>}
              <button className="btn ghost" style={{ width: '100%', marginTop: 16 }} onClick={keluar} disabled={busy}>
                Bukan saya — keluar
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
