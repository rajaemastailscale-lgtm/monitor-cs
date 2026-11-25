import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import AdminLinks from './AdminLinks';
import {
  JENIS_OPTIONS,
  STEPS,
  XRF_POINTS,
  gram,
  persen,
  rupiah,
  totalTx,
  type Item,
  type Phase,
  type StepKey,
  type Transaction,
} from '@rajaemas/shared';
import { api, fmtTime, getToken, useCounterLive } from '../../api';
import { CamPanel, ItemTable, ScaleBadge, TopBar, useToast } from '../../components/ui';

const fmtCounterUrl = (token: string) => `/tablet/${token}`;

interface Me {
  staff: { id: string; nama: string; role: string };
  branch: { id: string; nama: string; hargaMurni: number; hargaUpdatedAt: string | null };
  counters: { id: string; nama: string; displayToken: string; activeTxId: string | null }[];
  scaleOcr: boolean;
}

export default function Console() {
  const nav = useNavigate();
  const [me, setMe] = useState<Me | null>(null);
  const [counterId, setCounterId] = useState<string | null>(localStorage.getItem('re_counter'));
  const [toast, showToast] = useToast();

  useEffect(() => {
    if (!getToken()) {
      nav('/admin/login');
      return;
    }
    api<Me>('/api/me').then((m) => {
      setMe(m);
      if (!m.counters.some((c) => c.id === counterId)) setCounterId(m.counters[0]?.id ?? null);
    });
  }, []);
  useEffect(() => {
    if (counterId) localStorage.setItem('re_counter', counterId);
  }, [counterId]);

  const live = useCounterLive(counterId && getToken() ? `/ws/staff?token=${encodeURIComponent(getToken()!)}&counter=${counterId}` : null);
  const counter = me?.counters.find((c) => c.id === counterId);
  const tx = live.tx;

  async function run(fn: () => Promise<unknown>, ok?: string) {
    try {
      await fn();
      if (ok) showToast(ok);
    } catch (e: any) {
      showToast(e.message);
    }
  }

  if (!me) return <TopBar />;

  return (
    <>
      <TopBar
        step={tx?.status === 'aktif' || tx?.step === 'selesai' ? tx.step : undefined}
        where={
          <>
            {me.branch.nama} ·{' '}
            <select
              value={counterId ?? ''}
              onChange={(e) => setCounterId(e.target.value)}
              style={{ background: 'transparent', color: '#fff', border: 0 }}
            >
              {me.counters.map((c) => (
                <option key={c.id} value={c.id} style={{ color: '#000' }}>
                  {c.nama}
                </option>
              ))}
            </select>
          </>
        }
        right={
          <>
            <b>{me.staff.nama}</b>
            <span className={`pill ${live.agentOnline ? 'ok' : 'bad'}`}>Kamera {live.agentOnline ? 'online' : 'offline'}</span>{' '}
            <AdminLinks role={me.staff.role} />
          </>
        }
      />
      <div className="page">
        <HargaBar me={me} onSaved={() => api<Me>('/api/me').then(setMe)} run={run} />
        {counter && (
          <div className="muted" style={{ fontSize: 12, marginBottom: 12 }}>
            Tablet pelanggan: <a href={fmtCounterUrl(counter.displayToken)} target="_blank">{location.origin + fmtCounterUrl(counter.displayToken)}</a>
          </div>
        )}
        {!tx ? (
          <NewTx counterId={counterId!} run={run} />
        ) : tx.status === 'aktif' ? (
          <ActiveTx tx={tx} live={live} counterId={counterId!} run={run} scaleOcr={me.scaleOcr} />
        ) : (
          <DoneTx tx={tx} counterId={counterId!} run={run} />
        )}
      </div>
      {toast}
    </>
  );
}

function HargaBar({ me, onSaved, run }: { me: Me; onSaved: () => void; run: (fn: () => Promise<unknown>, ok?: string) => void }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(String(me.branch.hargaMurni));
  return (
    <div className="row" style={{ alignItems: 'center', marginBottom: 8, fontSize: 14 }}>
      <span>
        Harga emas murni (24K) hari ini: <b>{rupiah(me.branch.hargaMurni)}/g</b>
        {me.branch.hargaUpdatedAt && <span className="muted"> · diubah {new Date(me.branch.hargaUpdatedAt).toLocaleString('id-ID')}</span>}
      </span>
      {me.staff.role === 'admin' &&
        (edit ? (
          <>
            <input className="in sm" style={{ width: 140 }} value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, ''))} />
            <button
              className="btn sm"
              onClick={() =>
                run(async () => {
                  await api('/api/branch/harga', { method: 'PUT', body: { hargaMurni: Number(v) } });
                  setEdit(false);
                  onSaved();
                }, 'Harga disimpan')
              }
            >
              Simpan
            </button>
          </>
        ) : (
          <button className="btn ghost sm" onClick={() => setEdit(true)}>
            Ubah harga
          </button>
        ))}
    </div>
  );
}

function NewTx({ counterId, run }: { counterId: string; run: (fn: () => Promise<unknown>, ok?: string) => void }) {
  const [c, setC] = useState({ nama: '', nik: '', hp: '' });
  return (
    <div className="card" style={{ maxWidth: 520 }}>
      <header>Pelanggan baru</header>
      <form
        className="body"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => api(`/api/counters/${counterId}/transactions`, { body: { customer: c } }), 'Transaksi dibuat — tablet pelanggan menampilkan sapaan');
        }}
      >
        <label className="f">Nama sesuai KTP</label>
        <input className="in" value={c.nama} onChange={(e) => setC({ ...c, nama: e.target.value })} />
        <label className="f">NIK (16 digit)</label>
        <input className="in" inputMode="numeric" value={c.nik} onChange={(e) => setC({ ...c, nik: e.target.value.replace(/\D/g, '').slice(0, 16) })} />
        <label className="f">No. HP / WhatsApp</label>
        <input className="in" inputMode="tel" value={c.hp} onChange={(e) => setC({ ...c, hp: e.target.value })} />
        <button className="btn" style={{ marginTop: 16 }} disabled={!c.nama || c.nik.length !== 16}>
          Mulai transaksi
        </button>
      </form>
    </div>
  );
}

function ActiveTx({
  tx,
  live,
  counterId,
  run,
  scaleOcr,
}: {
  tx: Transaction;
  live: ReturnType<typeof useCounterLive>;
  counterId: string;
  run: (fn: () => Promise<unknown>, ok?: string) => void;
  scaleOcr: boolean;
}) {
  const phase: Phase = tx.step === 'validasi' ? 'validasi' : 'awal';
  const [sel, setSel] = useState<string | null>(null);
  const item = useMemo(() => tx.items.find((i) => i.id === sel) ?? tx.items[0] ?? null, [tx, sel]);
  const p = item ? item[phase] : null;
  const keys = STEPS.map((s) => s.key);
  const idx = keys.indexOf(tx.step);
  const goto = (step: StepKey) => run(() => api(`/api/tx/${tx.id}/step`, { body: { step } }));
  const measuring = tx.step === 'cek' || tx.step === 'validasi' || tx.step === 'welcome';

  return (
    <>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="body row" style={{ alignItems: 'center' }}>
          <div className="grow">
            <div className="eyebrow">{tx.no}</div>
            <h2 style={{ margin: 0 }}>{tx.customer.nama}</h2>
            <div className="muted" style={{ fontSize: 13 }}>
              NIK {tx.customer.nik} · {tx.customer.hp || 'tanpa HP'}
              {tx.survey && (
                <>
                  {' '}
                  · tahu dari <b>{tx.survey.sumber ?? '–'}</b> · {tx.survey.kepemilikan ?? '–'} · bawa {tx.survey.jumlah ?? '–'} item
                </>
              )}
            </div>
          </div>
          <StepHint tx={tx} />
          <button
            className="btn danger"
            onClick={() => {
              const alasan = prompt('Alasan pembatalan?');
              if (alasan) run(() => api(`/api/tx/${tx.id}/cancel`, { body: { alasan } }));
            }}
          >
            Batalkan
          </button>
          {idx > 0 && tx.step !== 'tinjau' && (
            <button className="btn ghost" onClick={() => goto(keys[idx - 1])}>
              ← Kembali
            </button>
          )}
          {tx.step !== 'tinjau' && tx.step !== 'persetujuan' && (
            <button className="btn gold" onClick={() => goto(keys[idx + 1])}>
              Lanjut: {STEPS[idx + 1].label} →
            </button>
          )}
          {tx.step === 'persetujuan' && tx.approvedAt && (
            <button className="btn gold" onClick={() => goto('validasi')}>
              Lanjut: Validasi →
            </button>
          )}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <header>
          Item emas · {phase === 'awal' ? 'cek awal' : 'validasi'}
          <small>klik baris untuk memilih item yang sedang diperiksa</small>
        </header>
        <ItemTable
          tx={tx}
          phase={phase}
          selectedId={item?.id}
          onSelect={setSel}
          renderNonEmas={(it) => <NonEmas it={it} phase={phase} run={run} />}
        />
        {(tx.step === 'welcome' || tx.step === 'cek') && <AddItem txId={tx.id} run={run} />}
        {tx.step === 'persetujuan' && (
          <div className="body" style={{ textAlign: 'right' }}>
            Estimasi total: <b style={{ fontSize: 20 }}>{rupiah(totalTx(tx, 'awal'))}</b>
          </div>
        )}
        {(tx.step === 'validasi' || tx.step === 'tinjau') && (
          <div className="body" style={{ textAlign: 'right' }}>
            Estimasi awal {rupiah(totalTx(tx, 'awal'))} → total final <b style={{ fontSize: 20 }}>{rupiah(totalTx(tx, 'final'))}</b>
          </div>
        )}
      </div>

      {measuring && item && p && (
        <div className="grid3">
          <div className="card">
            <header>
              Foto emas <small>Item {item.no}</small>
            </header>
            <div className="body">
              <CamPanel src={live.frames.baki} empty="Kamera baki belum mengirim gambar" />
              <div className="row" style={{ marginTop: 10, alignItems: 'center' }}>
                <button className="btn sm" onClick={() => run(() => api(`/api/items/${item.id}/photo`, { body: { phase } }), 'Foto disimpan')}>
                  📷 Ambil foto
                </button>
                {p.foto && (
                  <a href={p.foto} target="_blank" style={{ fontSize: 13 }}>
                    lihat foto tersimpan
                  </a>
                )}
              </div>
            </div>
          </div>

          <div className="card">
            <header>
              Timbangan digital <small>{scaleOcr ? 'dibaca dari kamera' : 'input manual + foto bukti'}</small>
            </header>
            <div className="body">
              <CamPanel src={live.frames.timbangan} empty="Kamera timbangan belum mengirim gambar">
                <ScaleBadge p={p} scale={live.scale} weighing={live.weighing} />
              </CamPanel>
              <WeighControls item={item} phase={phase} counterId={counterId} live={live} run={run} />
            </div>
          </div>

          <div className="card">
            <header>
              Laporan uji XRF{' '}
              <small>
                {p.xrf.length}/{XRF_POINTS[phase]} titik
              </small>
            </header>
            <div className="body">
              <XrfUpload item={item} phase={phase} run={run} />
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function StepHint({ tx }: { tx: Transaction }) {
  const hint: Partial<Record<StepKey, string>> = {
    welcome: 'Pelanggan mengisi survei di tablet. Tambahkan item emas.',
    cek: 'Timbang, foto, dan upload PDF XRF tiap item.',
    persetujuan: tx.approvedAt ? '✓ Pelanggan setuju estimasi' : 'Menunggu pelanggan menyetujui estimasi di tablet…',
    validasi: 'Timbang ulang dan upload PDF XRF validasi.',
    tinjau: 'Menunggu pelanggan mengisi rekening & tanda tangan BAST di tablet…',
  };
  return <div className="muted" style={{ maxWidth: 280, fontSize: 13 }}>{hint[tx.step]}</div>;
}

function NonEmas({ it, phase, run }: { it: Item; phase: Phase; run: (fn: () => Promise<unknown>) => void }) {
  const [v, setV] = useState(String(it[phase].nonEmas));
  useEffect(() => setV(String(it[phase].nonEmas)), [it, phase]);
  return (
    <input
      className="in sm"
      value={v}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setV(e.target.value.replace(',', '.'))}
      onBlur={() => {
        if (Number(v) !== it[phase].nonEmas)
          run(() => api(`/api/items/${it.id}`, { method: 'PATCH', body: { [phase === 'awal' ? 'awalNonEmas' : 'validasiNonEmas']: Number(v) || 0 } }));
      }}
    />
  );
}

function AddItem({ txId, run }: { txId: string; run: (fn: () => Promise<unknown>, ok?: string) => void }) {
  const [jenis, setJenis] = useState(JENIS_OPTIONS[0]);
  const [nama, setNama] = useState('');
  return (
    <div className="body row" style={{ alignItems: 'center', borderTop: '1px solid var(--line)' }}>
      <select className="in" style={{ width: 160 }} value={jenis} onChange={(e) => setJenis(e.target.value)}>
        {JENIS_OPTIONS.map((j) => (
          <option key={j}>{j}</option>
        ))}
      </select>
      <input className="in" style={{ width: 240 }} placeholder="Nama item (cincin, kalung, anting…)" value={nama} onChange={(e) => setNama(e.target.value)} />
      <button
        className="btn sm"
        onClick={() =>
          run(async () => {
            await api(`/api/tx/${txId}/items`, { body: { jenis, nama: nama || jenis } });
            setNama('');
          })
        }
      >
        + Tambah item
      </button>
    </div>
  );
}

function WeighControls({
  item,
  phase,
  counterId,
  live,
  run,
}: {
  item: Item;
  phase: Phase;
  counterId: string;
  live: ReturnType<typeof useCounterLive>;
  run: (fn: () => Promise<unknown>, ok?: string) => void;
}) {
  const [v, setV] = useState('');
  const ocr = live.scale?.value;
  useEffect(() => {
    if (live.weighing && ocr != null) setV(String(ocr));
  }, [ocr, live.weighing]);
  const source = live.weighing && ocr != null && Number(v) === ocr ? 'kamera' : 'manual';
  return (
    <div style={{ marginTop: 10 }}>
      <div className="row" style={{ alignItems: 'center' }}>
        {!live.weighing ? (
          <button className="btn ghost sm" onClick={() => run(() => api(`/api/counters/${counterId}/weighing`, { body: { on: true } }))}>
            ⚖ Mulai menimbang
          </button>
        ) : (
          <button className="btn ghost sm" onClick={() => run(() => api(`/api/counters/${counterId}/weighing`, { body: { on: false } }))}>
            Stop
          </button>
        )}
        <input className="in sm" style={{ width: 90 }} placeholder="0,00" value={v} onChange={(e) => setV(e.target.value.replace(',', '.'))} />
        <span>g</span>
        <button
          className="btn sm"
          disabled={!(Number(v) > 0)}
          onClick={() =>
            run(async () => {
              await api(`/api/items/${item.id}/weight`, { body: { phase, value: Number(v), source } });
              setV('');
            }, 'Berat ditetapkan — foto timbangan disimpan')
          }
        >
          Tetapkan berat
        </button>
      </div>
      <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>
        {live.weighing && live.scale?.stable && '✓ Angka stabil dari kamera. '}
        Foto layar timbangan disimpan saat berat ditetapkan.
        {item[phase].beratFoto && (
          <>
            {' '}
            <a href={item[phase].beratFoto!} target="_blank">
              Lihat foto
            </a>
          </>
        )}
      </div>
    </div>
  );
}

function XrfUpload({ item, phase, run }: { item: Item; phase: Phase; run: (fn: () => Promise<unknown>, ok?: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [warn, setWarn] = useState<string[]>([]);
  const p = item[phase];

  async function onFile(f: File) {
    setBusy(true);
    setWarn([]);
    try {
      const b64 = await new Promise<string>((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(String(r.result).split(',')[1]);
        r.onerror = rej;
        r.readAsDataURL(f);
      });
      await run(async () => {
        const out = await api<{ points: { au: number }[]; warnings: string[]; source: string }>(`/api/items/${item.id}/xrf-pdf`, {
          body: { phase, fileName: f.name, pdf: b64 },
        });
        setWarn(out.warnings);
      }, 'PDF XRF terbaca');
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = '';
    }
  }

  return (
    <div>
      <div
        className="panel"
        style={{ minHeight: 140, cursor: 'pointer', background: '#fffaf0', color: 'var(--ink)', border: '2px dashed var(--gold)' }}
        onClick={() => ref.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer.files[0];
          if (f) onFile(f);
        }}
      >
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 28 }}>📄</div>
          <b>{busy ? 'Membaca PDF…' : `Upload PDF PEDX — Item ${item.no}`}</b>
          <div className="muted" style={{ fontSize: 12 }}>
            klik atau tarik file ke sini · {phase === 'awal' ? 'cek awal' : 'validasi'}
          </div>
        </div>
      </div>
      <input ref={ref} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
      {warn.map((w) => (
        <div key={w} className="error">
          {w}
        </div>
      ))}
      <table className="items" style={{ marginTop: 8 }}>
        <tbody>
          {p.xrf.map((x) => (
            <tr key={x.id}>
              <td>Titik {x.pointNo}</td>
              <td className="num">
                <b>Au {persen(x.au)}</b>
                <div className="arrow">
                  {Object.entries(x.elements)
                    .filter(([k]) => k !== 'Au')
                    .map(([k, v]) => `${k} ${v}`)
                    .join(' · ')}
                </div>
              </td>
              <td className="muted" style={{ fontSize: 12 }}>
                {fmtTime(x.measuredAt)}
                {x.pdfUrl && (
                  <>
                    {' '}
                    · <a href={x.pdfUrl} target="_blank">PDF</a>
                  </>
                )}
              </td>
              <td>
                <button
                  className="btn danger sm"
                  onClick={() => {
                    const alasan = prompt(`Hapus titik ${x.pointNo} (Au ${x.au}%)? Tulis alasannya:`);
                    if (alasan) run(() => api(`/api/xrf/${x.id}/exclude`, { body: { alasan } }), 'Titik dihapus');
                  }}
                >
                  ✕
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DoneTx({ tx, counterId, run }: { tx: Transaction; counterId: string; run: (fn: () => Promise<unknown>, ok?: string) => void }) {
  const close = () => run(() => api(`/api/counters/${counterId}/close`, { body: {} }));
  if (tx.status === 'batal')
    return (
      <div className="card" style={{ maxWidth: 560 }}>
        <div className="body">
          <span className="pill bad">DIBATALKAN</span>
          <h2 style={{ marginTop: 10 }}>
            {tx.no} · {tx.customer.nama}
          </h2>
          <button className="btn" onClick={close}>
            Tutup & layani pelanggan berikutnya
          </button>
        </div>
      </div>
    );
  return (
    <div className="row">
      <div className="total-card grow">
        <div className="eyebrow">Total dibayarkan ke {tx.customer.nama}</div>
        <div className="big">{rupiah(totalTx(tx, 'final'))}</div>
        <div>
          {tx.items.length} item · {tx.bank?.bank} {tx.bank?.norek} a.n. {tx.bank?.atasNama}
        </div>
      </div>
      <div className="card grow">
        <div className="body">
          <span className={`pill ${tx.status === 'lunas' ? 'ok' : 'live'}`}>{tx.status === 'lunas' ? 'LUNAS' : 'MENUNGGU PEMBAYARAN'}</span>
          <h2 style={{ marginTop: 10 }}>{tx.no}</h2>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {tx.status === 'menunggu_pembayaran' && (
              <button className="btn gold" onClick={() => confirm('Transfer sudah dikirim ke rekening pelanggan?') && run(() => api(`/api/tx/${tx.id}/paid`, { body: {} }), 'Ditandai lunas')}>
                ✓ Tandai sudah ditransfer
              </button>
            )}
            <button className="btn" onClick={close}>
              Tutup & pelanggan berikutnya
            </button>
          </div>
          <p className="muted" style={{ fontSize: 13 }}>
            {tx.notaUrl && (
              <>
                <a href={tx.notaUrl} target="_blank">Nota</a> ·{' '}
              </>
            )}
            Laporan XRF:{' '}
            {tx.items.map((it) => (
              <a key={it.id} href={it.reportUrl!} target="_blank" style={{ marginRight: 8 }}>
                Item {it.no} ({gram(it.validasi.berat)})
              </a>
            ))}
          </p>
        </div>
      </div>
    </div>
  );
}
