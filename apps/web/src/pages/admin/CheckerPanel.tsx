// Checker dashboard (queue, work per day / per branch, where the gold is), surat mutasi and per-item tracking.
// Server: /api/checker/dashboard (routes.ts), /api/mutasi*, /api/items/:id/lacak (mutasi.ts).
import { useEffect, useState } from 'react';
import { MUTASI_STATUS_LABEL, POSISI_LABEL, STATUS_LABEL, gram, persen, rupiah, teksSni, type PosisiEmas, type TxStatus } from '@rajaemas/shared';
import { api, fmtDate } from '../../api';
import { SuratMutasiIsi, type MutasiDoc } from '../customer/SuratMutasi';

const tgl = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' });
const jam = (iso: string) => new Date(iso).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
const LANGKAH: Record<string, string> = { welcome: 'Data penjual', cek: 'Pemeriksaan', validasi: 'Validasi', persetujuan: 'Persetujuan', tinjau: 'Tinjau', headstore: 'Head Store', pembayaran: 'Pembayaran' };

interface Dash {
  hari: number;
  semuaCabang: boolean;
  antrean: { id: string; no: string; status: TxStatus; step: string; created_at: string; nama: string; counter: string; cs: string; branch: string; item: number; ditimbang: number }[];
  perHari: { hari: string; transaksi: number; dibeli: number; item: number; berat: number; nilai: number }[];
  perCabang: { id: string; nama: string; transaksi: number; dibeli: number; item: number; berat: number }[];
  posisi: { posisi: PosisiEmas; n: number; berat: number }[];
  penerimaan: Penerimaan[];
  mutasiMasuk: number;
}
interface Penerimaan {
  id: string;
  no: string;
  status: string;
  dari: string;
  ke: string;
  created_at: string;
  dibuat_nama: string;
  diterima_at: string | null;
  diterima_nama: string | null;
  n: number;
  n_diterima: number;
  n_tidak: number;
  berat: number;
  berat_terima: number;
  selisih: number;
}

const singkat = (nama: string) => nama.replace(/^RAJA EMAS\s*-\s*/i, '');
const selisihGram = (g: number) => (Math.abs(g) < 0.0005 ? '0 g' : `${g > 0 ? '+' : '−'}${gram(Math.abs(g))}`);

export function CheckerDashboard({ toast, keMutasi }: { toast: (m: string) => void; keMutasi: (id?: string) => void }) {
  const [hari, setHari] = useState(14);
  const [d, setD] = useState<Dash | null>(null);
  useEffect(() => {
    const load = () => api<Dash>(`/api/checker/dashboard?hari=${hari}`).then(setD, (e) => toast(e.message));
    load();
    const t = setInterval(load, 20_000); // the queue moves with the counters
    return () => clearInterval(t);
  }, [hari]);
  if (!d) return <div className="card"><div className="body muted">Memuat…</div></div>;
  const pos = (k: PosisiEmas) => d.posisi.find((p) => p.posisi === k);
  return (
    <>
      <div className="chk-stats">
        {(['stok', 'dikirim', 'bermasalah'] as const).map((k) => (
          <div key={k} className={`chk-stat ${k === 'bermasalah' && pos(k)?.n ? 'bad' : ''}`}>
            <span className="muted">{POSISI_LABEL[k]}</span>
            <b>{pos(k)?.n ?? 0} barang</b>
            <span>{gram(pos(k)?.berat ?? 0)}</span>
          </div>
        ))}
        <button className={`chk-stat ${d.mutasiMasuk ? 'live' : ''}`} onClick={() => keMutasi()}>
          <span className="muted">Mutasi masuk menunggu diterima</span>
          <b>{d.mutasiMasuk}</b>
          <span>buka mutasi →</span>
        </button>
      </div>

      <PanelPenerimaan rows={d.penerimaan} hari={d.hari} semuaCabang={d.semuaCabang} buka={keMutasi} />

      <div className="card" style={{ marginTop: 16 }}>
        <header>
          Antrean pemeriksaan <small>transaksi berjalan, urut dari yang paling awal</small>
        </header>
        {!d.antrean.length ? (
          <div className="body muted">Tidak ada transaksi yang sedang berjalan.</div>
        ) : (
          <table className="items stackable">
            <thead>
              <tr>
                <th>#</th>
                <th>Transaksi</th>
                {d.semuaCabang && <th>Cabang</th>}
                <th>Counter · CS</th>
                <th>Tahap</th>
                <th className="num">Item ditimbang</th>
                <th>Mulai</th>
              </tr>
            </thead>
            <tbody>
              {d.antrean.map((r, i) => (
                <tr key={r.id}>
                  <td data-label="#">{i + 1}</td>
                  <td data-label="Transaksi" className="m-title">
                    <b>{r.no}</b>
                    <div className="muted" style={{ fontSize: 12 }}>{r.nama}</div>
                  </td>
                  {d.semuaCabang && <td data-label="Cabang">{r.branch.replace(/^RAJA EMAS\s*-\s*/i, '')}</td>}
                  <td data-label="Counter · CS">
                    {r.counter} · {r.cs}
                  </td>
                  <td data-label="Tahap">
                    <span className="pill live">{r.status === 'aktif' ? (LANGKAH[r.step] ?? r.step) : STATUS_LABEL[r.status]}</span>
                  </td>
                  <td className="num" data-label="Item ditimbang">
                    {r.ditimbang}/{r.item}
                  </td>
                  <td data-label="Mulai">{jam(r.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="row" style={{ marginTop: 16, alignItems: 'center', gap: 8 }}>
        <b>Periode</b>
        {[7, 14, 30].map((n) => (
          <button key={n} className={`chip ${hari === n ? 'on' : ''}`} onClick={() => setHari(n)}>
            {n} hari
          </button>
        ))}
      </div>
      <div className="chk-dua">
        <div className="card">
          <header>Pekerjaan per hari</header>
          <table className="items">
            <thead>
              <tr>
                <th>Hari</th>
                <th className="num">Transaksi</th>
                <th className="num">Dibeli</th>
                <th className="num">Item</th>
                <th className="num">Berat bersih</th>
                <th className="num">Nilai</th>
              </tr>
            </thead>
            <tbody>
              {d.perHari.map((r) => (
                <tr key={r.hari}>
                  <td>{tgl(r.hari)}</td>
                  <td className="num">{r.transaksi}</td>
                  <td className="num">{r.dibeli}</td>
                  <td className="num">{r.item}</td>
                  <td className="num">{gram(r.berat)}</td>
                  <td className="num">{rupiah(r.nilai)}</td>
                </tr>
              ))}
              {!d.perHari.length && (
                <tr>
                  <td colSpan={6} className="muted">
                    Belum ada transaksi dalam periode ini.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="card">
          <header>Pekerjaan per cabang</header>
          <table className="items">
            <thead>
              <tr>
                <th>Cabang</th>
                <th className="num">Transaksi</th>
                <th className="num">Dibeli</th>
                <th className="num">Item</th>
                <th className="num">Berat bersih</th>
              </tr>
            </thead>
            <tbody>
              {d.perCabang.map((r) => (
                <tr key={r.id}>
                  <td>{r.nama.replace(/^RAJA EMAS\s*-\s*/i, '')}</td>
                  <td className="num">{r.transaksi}</td>
                  <td className="num">{r.dibeli}</td>
                  <td className="num">{r.item}</td>
                  <td className="num">{gram(r.berat)}</td>
                </tr>
              ))}
              {!d.perCabang.length && (
                <tr>
                  <td colSpan={5} className="muted">
                    Belum ada transaksi dalam periode ini.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function PanelPenerimaan({ rows, hari, semuaCabang, buka }: { rows: Penerimaan[]; hari: number; semuaCabang: boolean; buka: (id: string) => void }) {
  const selesai = rows.filter((r) => r.status !== 'dikirim');
  const menunggu = rows.length - selesai.length;
  const jumlah = (f: (r: Penerimaan) => number) => selesai.reduce((a, r) => a + f(r), 0);
  const selisih = jumlah((r) => r.selisih);
  const tidak = jumlah((r) => r.n_tidak);
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <header>
        Penerimaan mutasi <small>surat yang menunggu diterima, dan yang diterima dalam {hari} hari terakhir</small>
      </header>
      {!rows.length ? (
        <div className="body muted">Tidak ada mutasi masuk dalam periode ini.</div>
      ) : (
        <>
          <div className="chk-terima-ringkas">
            <span>
              <b>{menunggu}</b> menunggu diterima
            </span>
            <span>
              <b>{selesai.length}</b> surat diterima · {jumlah((r) => r.n_diterima)} barang · {gram(jumlah((r) => r.berat_terima))}
            </span>
            <span className={Math.abs(selisih) >= 0.0005 ? 'warn' : ''}>
              Selisih timbang ulang <b>{selisihGram(selisih)}</b>
            </span>
            <span className={tidak ? 'bad' : ''}>
              <b>{tidak}</b> barang tidak datang
            </span>
          </div>
          <table className="items stackable">
            <thead>
              <tr>
                <th>No. surat</th>
                <th>{semuaCabang ? 'Dari → Ke' : 'Dari'}</th>
                <th className="num">Barang</th>
                <th className="num">Berat kirim</th>
                <th className="num">Berat terima</th>
                <th className="num">Selisih</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const tunggu = r.status === 'dikirim';
                return (
                  <tr key={r.id}>
                    <td data-label="No. surat" className="m-title">
                      <b>{r.no}</b>
                      <div className="muted" style={{ fontSize: 12 }}>
                        {tunggu ? `dikirim ${jam(r.created_at)} · ${r.dibuat_nama}` : `diterima ${jam(r.diterima_at!)} · ${r.diterima_nama ?? ''}`}
                      </div>
                    </td>
                    <td data-label={semuaCabang ? 'Dari → Ke' : 'Dari'}>
                      {singkat(r.dari)}
                      {semuaCabang && <> → {singkat(r.ke)}</>}
                    </td>
                    <td className="num" data-label="Barang">
                      {tunggu ? r.n : `${r.n_diterima}/${r.n}`}
                      {r.n_tidak > 0 && <div className="chk-tidak">{r.n_tidak} tidak datang</div>}
                    </td>
                    <td className="num" data-label="Berat kirim">{gram(r.berat)}</td>
                    <td className="num" data-label="Berat terima">{tunggu ? '–' : gram(r.berat_terima)}</td>
                    <td className="num" data-label="Selisih">
                      {tunggu ? '–' : <span className={Math.abs(r.selisih) >= 0.0005 ? 'chk-selisih' : 'muted'}>{selisihGram(r.selisih)}</span>}
                    </td>
                    <td data-label="Status">
                      <span className={`pill ${r.status === 'diterima' ? 'ok' : tunggu ? 'live' : 'bad'}`}>{MUTASI_STATUS_LABEL[r.status] ?? r.status}</span>
                    </td>
                    <td>
                      <button className={`btn sm ${tunggu ? 'gold' : 'ghost'}`} onClick={() => buka(r.id)}>
                        {tunggu ? 'Terima' : 'Buka'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

interface MutasiRow {
  id: string;
  no: string;
  status: string;
  dari: string;
  ke: string;
  created_at: string;
  dibuat_nama: string;
  diterima_nama: string | null;
  n: number;
  n_diterima: number;
  berat: number;
  keluar: boolean;
  masuk: boolean;
  url: string;
}
interface Stok {
  id: string;
  kode: string;
  no: number;
  jenis: string;
  nama: string;
  tx_no: string;
  tanggal: string;
  berat: number | null;
  kadar: number | null;
  tidak_berlaku: boolean;
}

export function CheckerMutasi({ toast, onLacak, awal }: { toast: (m: string) => void; onLacak: (itemId: string) => void; awal?: string | null }) {
  const [arah, setArah] = useState('');
  const [rows, setRows] = useState<MutasiRow[] | null>(null);
  const [buka, setBuka] = useState<string | null>(awal ?? null);
  const [buat, setBuat] = useState(false);
  const load = () => api<MutasiRow[]>(`/api/mutasi?arah=${arah}`).then(setRows, (e) => toast(e.message));
  useEffect(() => {
    load();
  }, [arah]);
  if (buat) return <BuatMutasi toast={toast} selesai={(id) => (setBuat(false), id && setBuka(id), load())} />;
  if (buka) return <DetailMutasi id={buka} toast={toast} onLacak={onLacak} tutup={() => (setBuka(null), load())} />;
  return (
    <>
      <div className="row" style={{ gap: 8, alignItems: 'center', marginBottom: 12, flexWrap: 'wrap' }}>
        {[
          ['', 'Semua'],
          ['masuk', 'Masuk'],
          ['keluar', 'Keluar'],
        ].map(([k, l]) => (
          <button key={k} className={`chip ${arah === k ? 'on' : ''}`} onClick={() => setArah(k)}>
            {l}
          </button>
        ))}
        <span className="grow" />
        <button className="btn gold" onClick={() => setBuat(true)}>
          + Buat surat mutasi
        </button>
      </div>
      <div className="card">
        {!rows ? (
          <div className="body muted">Memuat…</div>
        ) : !rows.length ? (
          <div className="body muted">Belum ada surat mutasi.</div>
        ) : (
          <table className="items stackable">
            <thead>
              <tr>
                <th>No. surat</th>
                <th>Dari → Ke</th>
                <th className="num">Barang</th>
                <th className="num">Berat</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td data-label="No. surat" className="m-title">
                    <b>{r.no}</b>
                    <div className="muted" style={{ fontSize: 12 }}>
                      {fmtDate(r.created_at)} · {r.dibuat_nama}
                    </div>
                  </td>
                  <td data-label="Dari → Ke">
                    {r.dari.replace(/^RAJA EMAS\s*-\s*/i, '')} → {r.ke.replace(/^RAJA EMAS\s*-\s*/i, '')}
                    {r.masuk && <span className="pill live" style={{ marginLeft: 6 }}>masuk</span>}
                  </td>
                  <td className="num" data-label="Barang">
                    {r.status === 'dikirim' || r.status === 'batal' ? r.n : `${r.n_diterima}/${r.n}`}
                  </td>
                  <td className="num" data-label="Berat">{gram(r.berat)}</td>
                  <td data-label="Status">
                    <span className={`pill ${r.status === 'diterima' ? 'ok' : r.status === 'dikirim' ? 'live' : 'bad'}`}>{MUTASI_STATUS_LABEL[r.status] ?? r.status}</span>
                  </td>
                  <td>
                    <button className="btn ghost sm" onClick={() => setBuka(r.id)}>
                      {r.masuk && r.status === 'dikirim' ? 'Terima' : 'Buka'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

function BuatMutasi({ toast, selesai }: { toast: (m: string) => void; selesai: (id?: string) => void }) {
  const [stok, setStok] = useState<Stok[] | null>(null);
  const [cabang, setCabang] = useState<{ id: string; nama: string }[]>([]);
  const [ke, setKe] = useState('');
  const [pilih, setPilih] = useState<Set<string>>(new Set());
  const [catatan, setCatatan] = useState('');
  const [cari, setCari] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<Stok[]>('/api/mutasi/stok').then(setStok, (e) => toast(e.message));
    api<typeof cabang>('/api/mutasi/cabang').then(setCabang, () => {});
  }, []);
  const k = cari.trim().toLowerCase();
  const tampil = (stok ?? []).filter((r) => !k || `${r.kode} ${r.tx_no} ${r.nama} ${r.jenis}`.toLowerCase().includes(k));
  const dipilih = (stok ?? []).filter((r) => pilih.has(r.id));
  const kirim = async () => {
    setBusy(true);
    try {
      const m = await api<{ id: string; no: string }>('/api/mutasi', { body: { ke, itemIds: [...pilih], catatan } });
      toast(`Surat mutasi ${m.no} dibuat`);
      selesai(m.id);
    } catch (e: any) {
      toast(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card">
      <header>
        Buat surat mutasi <small>barang di stok cabang ini dikirim ke cabang lain atau pusat</small>
      </header>
      <div className="body">
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select className="in" style={{ maxWidth: 320 }} value={ke} onChange={(e) => setKe(e.target.value)}>
            <option value="">Pilih cabang tujuan…</option>
            {cabang.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nama}
              </option>
            ))}
          </select>
          <input className="in" style={{ maxWidth: 260 }} placeholder="Cari kode / transaksi / nama" value={cari} onChange={(e) => setCari(e.target.value)} />
          <span className="muted">
            {dipilih.length} barang · {gram(dipilih.reduce((a, r) => a + (r.berat ?? 0), 0))}
          </span>
        </div>
        {!stok ? (
          <p className="muted">Memuat stok…</p>
        ) : !stok.length ? (
          <p className="muted">Tidak ada barang di stok cabang ini (barang masuk stok setelah transaksinya dibayar).</p>
        ) : (
          <table className="items stackable" style={{ marginTop: 10 }}>
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    aria-label="Pilih semua"
                    checked={tampil.length > 0 && tampil.every((r) => pilih.has(r.id))}
                    onChange={(e) => setPilih(e.target.checked ? new Set([...pilih, ...tampil.map((r) => r.id)]) : new Set([...pilih].filter((x) => !tampil.some((r) => r.id === x))))}
                  />
                </th>
                <th>Kode barang</th>
                <th>Barang</th>
                <th>Transaksi</th>
                <th className="num">Berat bersih</th>
                <th className="num">Kadar</th>
              </tr>
            </thead>
            <tbody>
              {tampil.map((r) => (
                <tr key={r.id} className={pilih.has(r.id) ? 'sel' : ''}>
                  <td>
                    <input
                      type="checkbox"
                      checked={pilih.has(r.id)}
                      onChange={() => setPilih((p) => (p.has(r.id) ? new Set([...p].filter((x) => x !== r.id)) : new Set([...p, r.id])))}
                      aria-label={`Pilih ${r.kode}`}
                    />
                  </td>
                  <td data-label="Kode barang">
                    <b className="kode-barang">{r.kode}</b>
                    {r.tidak_berlaku && <span className="pill bad" style={{ marginLeft: 6 }}>Tidak berlaku</span>}
                  </td>
                  <td data-label="Barang">
                    {r.jenis} · {r.nama}
                  </td>
                  <td data-label="Transaksi">
                    {r.tx_no}
                    <div className="muted" style={{ fontSize: 12 }}>{fmtDate(r.tanggal)}</div>
                  </td>
                  <td className="num" data-label="Berat bersih">{gram(r.berat)}</td>
                  <td className="num" data-label="Kadar">
                    {persen(r.kadar)}
                    {r.kadar != null && <div className="muted" style={{ fontSize: 12 }}>SNI {teksSni(r.kadar)}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <textarea className="in" rows={2} style={{ marginTop: 10 }} placeholder="Catatan (opsional), mis. dikirim lewat kurir internal" value={catatan} onChange={(e) => setCatatan(e.target.value)} />
        <div className="row" style={{ gap: 8, marginTop: 10 }}>
          <button className="btn gold" disabled={busy || !ke || !pilih.size} onClick={kirim}>
            Terbitkan surat mutasi ({pilih.size} barang)
          </button>
          <button className="btn ghost" onClick={() => selesai()}>
            Batal
          </button>
        </div>
      </div>
    </div>
  );
}

function DetailMutasi({ id, toast, onLacak, tutup }: { id: string; toast: (m: string) => void; onLacak: (itemId: string) => void; tutup: () => void }) {
  const [m, setM] = useState<(MutasiDoc & { dari_branch_id: string; ke_branch_id: string }) | null>(null);
  const [me, setMe] = useState<{ staff: { role: string }; branch: { id: string } } | null>(null);
  const [isian, setIsian] = useState<Record<string, { diterima: boolean; berat: string; catatan: string }>>({});
  const [catatan, setCatatan] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () =>
    api<NonNullable<typeof m>>(`/api/mutasi/${id}`).then((x) => {
      setM(x);
      setIsian(Object.fromEntries(x.items.map((it) => [it.item_id!, { diterima: true, berat: '', catatan: '' }])));
    }, (e) => toast(e.message));
  useEffect(() => {
    load();
    api('/api/me').then(setMe, () => {});
  }, [id]);
  if (!m) return <div className="card"><div className="body muted">Memuat…</div></div>;
  const pusat = me?.staff.role === 'superadmin';
  const bisaTerima = m.status === 'dikirim' && (pusat || me?.branch.id === m.ke_branch_id);
  const bisaBatal = m.status === 'dikirim' && (pusat || me?.branch.id === m.dari_branch_id);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast(ok);
      await load();
    } catch (e: any) {
      toast(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="row noprint" style={{ gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <button className="btn ghost" onClick={tutup}>
          ← Daftar mutasi
        </button>
        <a className="btn ghost" href={`${m.url}?print=1`} target="_blank" rel="noreferrer">
          <span className="ms" aria-hidden>print</span> Cetak surat
        </a>
        {bisaBatal && (
          <button
            className="btn ghost"
            disabled={busy}
            onClick={() => {
              const alasan = prompt('Alasan membatalkan mutasi ini? Barang kembali ke stok cabang pengirim.');
              if (alasan) run(() => api(`/api/mutasi/${id}/batal`, { body: { alasan } }), 'Mutasi dibatalkan');
            }}
          >
            Batalkan mutasi
          </button>
        )}
      </div>
      {bisaTerima && (
        <div className="card" style={{ marginBottom: 16 }}>
          <header>
            Terima barang <small>periksa setiap barang; timbang ulang bila perlu</small>
          </header>
          <table className="items stackable">
            <thead>
              <tr>
                <th>Kode barang</th>
                <th className="num">Berat dikirim</th>
                <th>Diterima?</th>
                <th>Berat terima (g)</th>
                <th>Catatan</th>
              </tr>
            </thead>
            <tbody>
              {m.items.map((it) => {
                const v = isian[it.item_id!];
                const ubah = (p: Partial<typeof v>) => setIsian({ ...isian, [it.item_id!]: { ...v, ...p } });
                return (
                  <tr key={it.kode}>
                    <td data-label="Kode barang">
                      <b>{it.kode}</b>
                      <div className="muted" style={{ fontSize: 12 }}>
                        {it.jenis} · {it.nama}
                      </div>
                    </td>
                    <td className="num" data-label="Berat dikirim">{gram(it.berat)}</td>
                    <td data-label="Diterima?">
                      <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <input type="checkbox" checked={v?.diterima ?? true} onChange={(e) => ubah({ diterima: e.target.checked })} /> {v?.diterima ? 'Ya' : 'Tidak'}
                      </label>
                    </td>
                    <td data-label="Berat terima">
                      <input className="in" style={{ maxWidth: 110 }} inputMode="decimal" placeholder="opsional" value={v?.berat ?? ''} onChange={(e) => ubah({ berat: e.target.value })} />
                    </td>
                    <td data-label="Catatan">
                      <input className="in" placeholder={v?.diterima ? 'opsional' : 'wajib: alasan'} value={v?.catatan ?? ''} onChange={(e) => ubah({ catatan: e.target.value })} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="body">
            <input className="in" placeholder="Catatan penerimaan (opsional)" value={catatan} onChange={(e) => setCatatan(e.target.value)} />
            <button
              className="btn gold"
              style={{ marginTop: 10 }}
              disabled={busy}
              onClick={() =>
                run(
                  () =>
                    api(`/api/mutasi/${id}/terima`, {
                      body: {
                        catatan,
                        items: m.items.map((it) => {
                          const v = isian[it.item_id!];
                          const b = Number(String(v.berat).replace(',', '.'));
                          return { id: it.item_id, diterima: v.diterima, berat: v.berat.trim() ? b : null, catatan: v.catatan };
                        }),
                      },
                    }),
                  'Penerimaan mutasi dicatat',
                )
              }
            >
              Simpan penerimaan
            </button>
          </div>
        </div>
      )}
      <SuratMutasiIsi m={m} />
      <div className="card noprint" style={{ marginTop: 16 }}>
        <header>Lacak barang</header>
        <div className="body" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {m.items.map((it) => (
            <button key={it.kode} className="btn ghost sm" onClick={() => onLacak(it.item_id!)}>
              {it.kode}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

interface Lacak {
  id: string;
  kode: string;
  jenis: string;
  nama: string;
  txNo: string;
  posisi: PosisiEmas;
  lokasi: string;
  berat: number | null;
  kadar: number | null;
  riwayat: { at: string; judul: string; ket?: string | null; cabang?: string | null; url?: string }[];
}

/** One item's journey, from the counter to where it is now; staff of its current branch can record its fate. */
export function LacakBarang({ id, tutup, toast }: { id: string; tutup: () => void; toast: (m: string) => void }) {
  const [d, setD] = useState<Lacak | null>(null);
  const load = () => api<Lacak>(`/api/items/${id}/lacak`).then(setD, (e) => (toast(e.message), tutup()));
  useEffect(() => {
    load();
  }, [id]);
  const ubah = (posisi: string, tanya: string) => {
    const catatan = prompt(tanya);
    if (catatan) api(`/api/items/${id}/posisi`, { body: { posisi, catatan } }).then(() => (toast('Posisi barang dicatat'), load()), (e) => toast(e.message));
  };
  return (
    <div className="lacak-latar" onClick={tutup}>
      <div className="card lacak" onClick={(e) => e.stopPropagation()}>
        <header>
          Lacak barang {d && <b className="kode-barang">{d.kode}</b>}
          <button className="btn ghost sm" style={{ marginLeft: 'auto' }} onClick={tutup}>
            Tutup
          </button>
        </header>
        {!d ? (
          <div className="body muted">Memuat…</div>
        ) : (
          <div className="body">
            <div style={{ marginBottom: 10 }}>
              <b>
                {d.jenis} · {d.nama}
              </b>{' '}
              <span className="muted">
                {d.txNo} · {gram(d.berat)} · {persen(d.kadar)}
                {d.kadar != null && ` · SNI ${teksSni(d.kadar)}`}
              </span>
            </div>
            <div className={`pill ${d.posisi === 'stok' ? 'ok' : d.posisi === 'bermasalah' ? 'bad' : 'live'}`}>
              {POSISI_LABEL[d.posisi]} · {d.lokasi.replace(/^RAJA EMAS\s*-\s*/i, '')}
            </div>
            <ol className="lacak-garis">
              {d.riwayat.map((e, i) => (
                <li key={i}>
                  <b>{POSISI_LABEL[e.judul as PosisiEmas] ?? e.judul}</b>
                  <span className="muted">
                    {' '}
                    · {jam(e.at)}
                    {e.cabang && ` · ${e.cabang.replace(/^RAJA EMAS\s*-\s*/i, '')}`}
                  </span>
                  {e.ket && <div style={{ fontSize: 13 }}>{e.ket}</div>}
                  {e.url && (
                    <a href={e.url} target="_blank" rel="noreferrer" style={{ fontSize: 13 }}>
                      Buka surat mutasi
                    </a>
                  )}
                </li>
              ))}
            </ol>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              {d.posisi === 'stok' && (
                <>
                  <button className="btn ghost sm" onClick={() => ubah('dilebur', 'Keterangan peleburan (mis. batch / tempat lebur)?')}>
                    Tandai dilebur
                  </button>
                  <button className="btn ghost sm" onClick={() => ubah('dijual', 'Keterangan penjualan (mis. dijual ke / no. nota)?')}>
                    Tandai dijual
                  </button>
                  <button className="btn ghost sm" onClick={() => ubah('bermasalah', 'Apa masalahnya (mis. tidak ditemukan di brankas)?')}>
                    Tandai bermasalah
                  </button>
                </>
              )}
              {d.posisi === 'bermasalah' && (
                <button className="btn ghost sm" onClick={() => ubah('stok', 'Keterangan (mis. ditemukan di brankas)?')}>
                  Kembalikan ke stok
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
