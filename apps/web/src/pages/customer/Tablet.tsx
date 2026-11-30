import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ASAL_EMAS_OPTIONS,
  BANK_OPTIONS,
  DOC_TITLE,
  HUBUNGAN_OPTIONS,
  KEPEMILIKAN_OPTIONS,
  SUMBER_OPTIONS,
  XRF_POINTS,
  beratBersih,
  gram,
  persen,
  rupiah,
  terbilang,
  totalBersih,
  totalTx,
  pernyataanKepemilikan,
  pernyataanPersetujuan,
  type Item,
  type Ownership,
  type Phase,
  type Transaction,
} from '@rajaemas/shared';
import { api, useCounterLive } from '../../api';
import { LOGO_URL } from '../../config';
import { TABLET_KEY } from './Home';
import { CamPanel, ItemTable, Qr, ScaleBadge, TopBar, useToast } from '../../components/ui';
import { Timeline, XrfReveal } from '../../components/customer';

/** Customer-facing tablet. Authenticated by the counter's display token in the URL. */
export default function Tablet() {
  const { token = '' } = useParams();
  // Remember this tablet's counter so opening "/" returns here (kiosk refresh).
  useEffect(() => {
    if (token) localStorage.setItem(TABLET_KEY, token);
  }, [token]);
  // Counter dihapus / token diganti → kembali ke layar masuk petugas untuk memasang ulang.
  const nav = useNavigate();
  const [where, setWhere] = useState<{ counter: string; branch: string; cs: string | null } | null>(null);
  // Dicek berkala: tablet bisa dilepas (akun CS memasang tablet lain, counter dipakai tablet lain).
  useEffect(() => {
    if (!token) return;
    const check = () =>
      fetch(`/api/display/${encodeURIComponent(token)}/info`)
        .then(async (r) => {
          if (r.status === 404) {
            localStorage.removeItem(TABLET_KEY);
            nav('/tablet?alasan=tidak-dikenal', { replace: true });
          } else if (r.ok) setWhere(await r.json());
        })
        .catch(() => {});
    check();
    const t = window.setInterval(check, 60_000);
    return () => clearInterval(t);
  }, [token, nav]);
  // Tahan logo 3 detik di layar sambutan → layar masuk petugas (ganti counter; butuh login CS).
  const hold = useRef<number | undefined>(undefined);
  const holdStart = () => {
    hold.current = window.setTimeout(() => nav('/tablet'), 3000);
  };
  const holdEnd = () => clearTimeout(hold.current);
  const live = useCounterLive(`/ws/display?token=${encodeURIComponent(token)}`);
  const tx = live.tx;
  const [toast, showToast] = useToast();
  const post = (path: string, body: unknown) => api(`/api/display/${token}/${path}`, { body, auth: false }).catch((e) => showToast(e.message));

  if (!tx)
    return (
      <div className="display">
        <div className="idle">
          <div style={{ padding: 24 }}>
            <img
              className="logo"
              src={LOGO_URL}
              alt="Raja Emas Indonesia"
              draggable={false}
              onPointerDown={holdStart}
              onPointerUp={holdEnd}
              onPointerLeave={holdEnd}
              onPointerCancel={holdEnd}
              onContextMenu={(e) => e.preventDefault()}
              style={{ userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' } as React.CSSProperties}
            />
            <h1 style={{ fontSize: 36 }}>Selamat datang di Raja Emas</h1>
            <p style={{ color: 'var(--gold-2)' }}>
              {live.ready ? 'Petugas akan memulai pemeriksaan emas Anda.' : 'Menghubungkan…'}
            </p>
          </div>
          {where && (
            <div className="tablet-where">
              {where.branch} · {where.counter}
              {where.cs ? ` · ${where.cs}` : ''}
            </div>
          )}
        </div>
      </div>
    );

  return (
    <div className="display">
      <TopBar
        step={tx.step}
        where={
          <>
            {tx.branch.nama}
            <br />
            {tx.counter.nama}
          </>
        }
        right={
          <>
            <span style={{ opacity: 0.7, fontSize: 11 }}>Dilayani</span>
            <b>{tx.staff.nama}</b>
          </>
        }
      />
      <div className="page">
        {tx.status === 'batal' ? (
          <Center title="Transaksi dibatalkan" sub="Terima kasih sudah berkunjung. Emas Anda dikembalikan utuh oleh petugas." />
        ) : tx.step === 'welcome' ? (
          <Welcome tx={tx} post={post} />
        ) : tx.step === 'cek' || tx.step === 'validasi' ? (
          <Checking tx={tx} live={live} phase={tx.step === 'cek' ? 'awal' : 'validasi'} />
        ) : tx.step === 'persetujuan' ? (
          <Approval tx={tx} post={post} />
        ) : tx.step === 'tinjau' ? (
          <Review tx={tx} post={post} />
        ) : tx.step === 'pembayaran' ? (
          <Payment tx={tx} post={post} />
        ) : tx.step === 'tanda_terima' ? (
          <Receipt tx={tx} post={post} />
        ) : (
          <Finished tx={tx} />
        )}
      </div>
      {toast}
    </div>
  );
}

function Center({ title, sub }: { title: string; sub: string }) {
  return (
    <div style={{ textAlign: 'center', padding: '80px 0' }}>
      <h1>{title}</h1>
      <p className="muted">{sub}</p>
    </div>
  );
}

function Welcome({ tx, post }: { tx: Transaction; post: (p: string, b: unknown) => void }) {
  const [s, setS] = useState({ sumber: tx.survey?.sumber, kepemilikan: tx.survey?.kepemilikan, jumlah: tx.survey?.jumlah ?? 1 });
  const update = (patch: Partial<typeof s>) => {
    const next = { ...s, ...patch };
    setS(next);
    post('survey', next);
  };
  const nama = tx.customer.nama.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  return (
    <div className="row" style={{ marginTop: 40, gap: 40 }}>
      <div className="grow">
        <div className="eyebrow">Selamat datang di Raja Emas</div>
        <h1 style={{ fontSize: 48, marginTop: 10 }}>Selamat datang,</h1>
        <div className="hero-name">{nama}</div>
        <p className="muted" style={{ maxWidth: 520, lineHeight: 1.6 }}>
          Terima kasih telah mempercayakan emas Anda kepada kami. Seluruh pemeriksaan dilakukan di hadapan Anda dan hasilnya tampil langsung di
          layar ini.
        </p>
        <div className="eyebrow" style={{ marginTop: 24 }}>
          Tahapan pemeriksaan
        </div>
        {['Penimbangan dengan timbangan digital', 'Uji kadar dengan mesin XRF', 'Penawaran harga & persetujuan Anda'].map((t, i) => (
          <p key={t}>
            <span className="karat" style={{ marginRight: 10 }}>
              {i + 1}
            </span>
            {t}
          </p>
        ))}
      </div>
      <div className="card grow">
        <header>
          Mohon dilengkapi <small>ketuk pilihan Anda</small>
        </header>
        <div className="body">
          <label className="f">Dari mana Anda mengetahui Raja Emas?</label>
          <div className="chips">
            {SUMBER_OPTIONS.map((o) => (
              <button key={o} className={`chip ${s.sumber === o ? 'on' : ''}`} onClick={() => update({ sumber: o })}>
                {o}
              </button>
            ))}
          </div>
          <label className="f">Emas ini milik</label>
          <div className="chips">
            {KEPEMILIKAN_OPTIONS.map((o) => (
              <button key={o} className={`chip ${s.kepemilikan === o ? 'on' : ''}`} onClick={() => update({ kepemilikan: o })}>
                {o}
              </button>
            ))}
          </div>
          <label className="f">Jumlah barang yang dibawa</label>
          <div className="row" style={{ alignItems: 'center' }}>
            <button className="btn lg ghost" onClick={() => update({ jumlah: Math.max(1, s.jumlah - 1) })}>
              −
            </button>
            <span style={{ fontSize: 32, fontWeight: 800, minWidth: 80, textAlign: 'center' }}>{s.jumlah}</span>
            <button className="btn lg" onClick={() => update({ jumlah: s.jumlah + 1 })}>
              +
            </button>
            <span className="muted">item</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function currentItem(tx: Transaction, phase: Phase): Item | null {
  return tx.items.find((it) => it[phase].berat == null || it[phase].xrf.length < XRF_POINTS[phase]) ?? tx.items[tx.items.length - 1] ?? null;
}

function Checking({ tx, live, phase }: { tx: Transaction; live: ReturnType<typeof useCounterLive>; phase: Phase }) {
  const proc = live.xrfProcessing;
  const item = (proc && tx.items.find((i) => i.id === proc.itemId)) || currentItem(tx, phase);
  const p = item?.[phase] ?? null;
  const done = tx.items.filter((it) => it[phase].berat != null && it[phase].xrf.length >= XRF_POINTS[phase]).length;
  return (
    <>
      <div className="row" style={{ alignItems: 'baseline' }}>
        <h1 className="grow">{phase === 'awal' ? 'Emas Anda sedang diperiksa' : 'Emas Anda sedang divalidasi'}</h1>
        <span className="muted">
          {tx.items.length} item · {done} selesai
        </span>
      </div>
      {phase === 'validasi' && (
        <p className="muted">Petugas menimbang dan menguji kadar emas Anda sekali lagi. Harga final dihitung dari hasil validasi ini.</p>
      )}
      <div className="card" style={{ margin: '12px 0 16px' }}>
        <ItemTable tx={tx} phase={phase} selectedId={item?.id} />
      </div>
      {item && (
        <div className="grid3">
          <div className="card">
            <header>
              Foto emas <small>Item {item.no}</small>
            </header>
            <div className="body">
              <CamPanel src={p?.foto ?? live.frames.baki} empty="Menunggu foto" />
            </div>
          </div>
          <div className="card">
            <header>
              Timbangan digital <small>{p?.berat != null ? gram(p.berat) : ''}</small>
            </header>
            <div className="body">
              <CamPanel src={p?.berat != null && !live.weighing ? p.beratFoto ?? undefined : live.frames.timbangan} empty="Menunggu emas ditaruh">
                <ScaleBadge p={p} scale={live.scale} weighing={live.weighing} live={live.scaleLive} />
              </CamPanel>
            </div>
          </div>
          <div className="card">
            <header>
              Laporan uji XRF{' '}
              <small>
                {p?.xrf.length ?? 0}/{XRF_POINTS[phase]}
              </small>
            </header>
            <div className="body">
              <XrfReveal item={item} phase={phase} processing={!!proc && proc.itemId === item.id} />
            </div>
          </div>
        </div>
      )}
      <div style={{ marginTop: 16 }}>
        <Timeline entries={tx.timeline} />
      </div>
    </>
  );
}

function Approval({ tx, post }: { tx: Transaction; post: (p: string, b: unknown) => Promise<unknown> | void }) {
  const total = totalTx(tx, 'awal');
  const [signing, setSigning] = useState(false);
  if (signing && !tx.approvedAt) return <OwnershipSign tx={tx} post={post} onBack={() => setSigning(false)} />;
  return (
    <>
      <h1>Hasil pemeriksaan & penawaran</h1>
      <p className="muted">
        {tx.hargaTabel
          ? `Harga = berat bersih × harga per gram sesuai kelas karat hasil uji XRF, menurut daftar harga resmi Raja Emas wilayah ${tx.hargaTabel.wilayahKarat.nama} (diperbarui ${new Date(tx.hargaTabel.diperbarui).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}).`
          : `Harga dihitung dari berat bersih × kadar emas × harga emas murni hari ini (${rupiah(tx.hargaMurni)}/g).`}
      </p>
      <div className="card" style={{ margin: '16px 0' }}>
        <ItemTable tx={tx} phase="awal" />
      </div>
      <div className="row">
        <div className="total-card grow">
          <div className="eyebrow">Estimasi harga emas Anda</div>
          <div className="big">{rupiah(total)}</div>
          <div>
            {tx.items.length} item · berat bersih {gram(totalBersih(tx, 'awal'))} · harga final mengikuti hasil validasi
          </div>
        </div>
        <div className="card grow">
          <div className="body" style={{ textAlign: 'center' }}>
            {tx.approvedAt ? (
              <>
                <h2>✓ Terima kasih</h2>
                <p className="muted">Petugas akan memvalidasi emas Anda sekali lagi.</p>
              </>
            ) : (
              <>
                <h2>Apakah Anda setuju menjual dengan estimasi ini?</h2>
                <p className="muted" style={{ marginTop: 0 }}>Berikutnya Anda menandatangani surat keterangan kepemilikan emas.</p>
                <div className="row" style={{ justifyContent: 'center' }}>
                  <button className="btn ghost lg" onClick={() => confirm('Batalkan penjualan? Emas akan dikembalikan.') && post('approve', { setuju: false })}>
                    Tidak jadi
                  </button>
                  <button className="btn gold lg" onClick={() => setSigning(true)}>
                    Setuju, lanjutkan
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      <div style={{ marginTop: 16 }}>
        <Timeline entries={tx.timeline} />
      </div>
    </>
  );
}

/** Surat Keterangan Kepemilikan Emas: the customer states who owns the gold and signs, then the sale goes ahead. */
function OwnershipSign({ tx, post, onBack }: { tx: Transaction; post: (p: string, b: unknown) => Promise<unknown> | void; onBack: () => void }) {
  const [own, setOwn] = useState<Ownership>({
    status: tx.survey?.kepemilikan === 'Milik keluarga' ? 'Milik keluarga' : 'Milik sendiri',
    asal: '',
  });
  const [ok, setOk] = useState(false);
  const [sig, setSig] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const keluarga = own.status === 'Milik keluarga';
  const filled = !!own.asal && (!keluarga || ((own.pemilik ?? '').trim().length >= 3 && !!own.hubungan));
  return (
    <div className="row" style={{ gap: 20, alignItems: 'flex-start' }}>
      <div className="card grow" style={{ flex: 1.1 }}>
        <header>{DOC_TITLE.kepemilikan}</header>
        <div className="body" style={{ fontSize: 14, lineHeight: 1.6 }}>
          <p style={{ marginTop: 0 }}>Yang bertanda tangan di bawah ini:</p>
          <dl className="kv">
            <dt>Nama</dt>
            <dd>{tx.customer.nama}</dd>
            <dt>NIK</dt>
            <dd>{tx.customer.nik}</dd>
            {tx.customer.tglLahir && (
              <>
                <dt>Tanggal lahir</dt>
                <dd>{tx.customer.tglLahir}</dd>
              </>
            )}
            <dt>No. transaksi</dt>
            <dd>{tx.no}</dd>
          </dl>
          <table className="items" style={{ margin: '12px 0' }}>
            <thead>
              <tr>
                <th>No</th>
                <th>Barang</th>
                <th className="num">Berat bersih</th>
              </tr>
            </thead>
            <tbody>
              {tx.items.map((it) => (
                <tr key={it.id}>
                  <td>{it.no}</td>
                  <td>
                    {it.jenis}, {it.nama} <span className="muted">({it.kondisi})</span>
                  </td>
                  <td className="num">{gram(beratBersih(it.awal))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>dengan ini menyatakan:</p>
          <ol style={{ paddingLeft: 18 }}>
            {pernyataanKepemilikan({ ...own, asal: own.asal || '(asal perolehan)' }).map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ol>
        </div>
      </div>
      <div className="card grow">
        <header>
          Lengkapi & tanda tangani <small>ketuk pilihan Anda</small>
        </header>
        <div className="body">
          <label className="f">Emas ini milik</label>
          <div className="chips">
            {(['Milik sendiri', 'Milik keluarga'] as const).map((o) => (
              <button key={o} className={`chip ${own.status === o ? 'on' : ''}`} onClick={() => setOwn({ ...own, status: o })}>
                {o}
              </button>
            ))}
          </div>
          {keluarga && (
            <>
              <label className="f">Nama pemilik emas</label>
              <input className="in" value={own.pemilik ?? ''} onChange={(e) => setOwn({ ...own, pemilik: e.target.value })} placeholder="Sesuai KTP pemilik" />
              <label className="f">Hubungan Anda dengan pemilik</label>
              <div className="chips">
                {HUBUNGAN_OPTIONS.map((o) => (
                  <button key={o} className={`chip ${own.hubungan === o ? 'on' : ''}`} onClick={() => setOwn({ ...own, hubungan: o })}>
                    {o}
                  </button>
                ))}
              </div>
            </>
          )}
          <label className="f">Emas diperoleh dari</label>
          <div className="chips">
            {ASAL_EMAS_OPTIONS.map((o) => (
              <button key={o} className={`chip ${own.asal === o ? 'on' : ''}`} onClick={() => setOwn({ ...own, asal: o })}>
                {o}
              </button>
            ))}
          </div>
          <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', margin: '14px 0', fontSize: 15 }}>
            <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} style={{ width: 22, height: 22 }} />
            Saya telah membaca dan menyatakan isi surat di samping benar.
          </label>
          <label className="f">Tanda tangan Anda</label>
          <SignaturePad onChange={setSig} />
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn ghost lg" onClick={onBack} disabled={busy}>
              Kembali
            </button>
            <button
              className="btn gold lg grow"
              disabled={busy || !filled || !ok || !sig}
              onClick={async () => {
                setBusy(true);
                const own2 = keluarga ? own : { status: own.status, asal: own.asal };
                await post('approve', { setuju: true, kepemilikan: own2, pernyataan: ok, signature: sig });
                setBusy(false);
              }}
            >
              Tanda tangani & setuju menjual
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function SignaturePad({ onChange }: { onChange: (dataUrl: string | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const dirty = useRef(false);
  useEffect(() => {
    const c = ref.current!;
    c.width = c.offsetWidth * 2;
    c.height = c.offsetHeight * 2;
    const ctx = c.getContext('2d')!;
    ctx.scale(2, 2);
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#1f1a17';
  }, []);
  const pos = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  return (
    <div>
      <canvas
        ref={ref}
        className="sign"
        onPointerDown={(e) => {
          drawing.current = true;
          const ctx = ref.current!.getContext('2d')!;
          ctx.beginPath();
          ctx.moveTo(...pos(e));
          ref.current!.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const ctx = ref.current!.getContext('2d')!;
          ctx.lineTo(...pos(e));
          ctx.stroke();
          dirty.current = true;
        }}
        onPointerUp={() => {
          drawing.current = false;
          if (dirty.current) onChange(ref.current!.toDataURL('image/png'));
        }}
      />
      <button
        className="btn ghost sm"
        onClick={() => {
          const c = ref.current!;
          c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
          dirty.current = false;
          onChange(null);
        }}
      >
        Ulangi tanda tangan
      </button>
    </div>
  );
}

function Review({ tx, post }: { tx: Transaction; post: (p: string, b: unknown) => Promise<unknown> | void }) {
  const total = totalTx(tx, 'final');
  const [bank, setBank] = useState('');
  const [norek, setNorek] = useState('');
  const [sig, setSig] = useState<string | null>(null);
  const [setuju, setSetuju] = useState(false);
  const [busy, setBusy] = useState(false);
  const key = (k: string) => setNorek((n) => (k === 'del' ? n.slice(0, -1) : k === 'clr' ? '' : (n + k).slice(0, 20)));
  return (
    <div className="row" style={{ gap: 20 }}>
      <div className="card grow" style={{ flex: 1.1 }}>
        <header>{DOC_TITLE.persetujuan}</header>
        <div className="body" style={{ fontSize: 14, lineHeight: 1.6 }}>
          <dl className="kv">
            <dt>No. transaksi</dt>
            <dd>{tx.no}</dd>
            <dt>Penjual</dt>
            <dd>{tx.customer.nama}</dd>
            <dt>NIK</dt>
            <dd>{tx.customer.nik}</dd>
            <dt>Gerai</dt>
            <dd>{tx.branch.nama}</dd>
          </dl>
          <table className="items" style={{ margin: '12px 0' }}>
            <thead>
              <tr>
                <th>No</th>
                <th>Item</th>
                <th className="num">Berat bersih</th>
                <th className="num">Kadar</th>
                <th className="num">Nilai</th>
              </tr>
            </thead>
            <tbody>
              {tx.items.map((it) => (
                <tr key={it.id}>
                  <td>{it.no}</td>
                  <td>
                    {it.jenis}, {it.nama}
                  </td>
                  <td className="num">{gram(beratBersih(it.validasi))}</td>
                  <td className="num">{persen(it.validasi.xrf.length ? it.validasi.xrf.reduce((a, x) => a + x.au, 0) / it.validasi.xrf.length : null)}</td>
                  <td className="num">{rupiah(totalTx({ ...tx, items: [it] }, 'final'))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ol style={{ paddingLeft: 18, color: 'var(--muted)' }}>
            {pernyataanPersetujuan(tx.documents.find((d) => d.kind === 'kepemilikan')?.no ?? null).map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ol>
        </div>
      </div>
      <div className="grow" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="total-card">
          <div className="eyebrow">Total dibayarkan ke Anda</div>
          <div className="big">{rupiah(total)}</div>
          <div style={{ fontSize: 13, opacity: 0.85 }}>{terbilang(total)} rupiah</div>
        </div>
        <div className="card">
          <header>
            Rekening pembayaran <small>diisi oleh Anda</small>
          </header>
          <div className="body">
            <select className="in" value={bank} onChange={(e) => setBank(e.target.value)}>
              <option value="">Pilih bank…</option>
              {BANK_OPTIONS.map((b) => (
                <option key={b}>{b}</option>
              ))}
            </select>
            <div className="in" style={{ margin: '10px 0', fontSize: 22, fontWeight: 700, minHeight: 48, letterSpacing: 2 }}>
              {norek || <span className="muted" style={{ fontSize: 15, letterSpacing: 0 }}>Nomor rekening</span>}
            </div>
            <div className="keypad">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clr', '0', 'del'].map((k) => (
                <button key={k} onClick={() => key(k)}>
                  {k === 'del' ? '⌫' : k === 'clr' ? 'Hapus' : k}
                </button>
              ))}
            </div>
            <div className="muted" style={{ fontSize: 13, marginTop: 8 }}>
              Atas nama (sesuai KTP): <b>{tx.customer.nama}</b>
            </div>
            <label className="f">Tanda tangan Anda</label>
            <SignaturePad onChange={setSig} />
            <label style={{ display: 'flex', gap: 8, margin: '12px 0', fontSize: 14 }}>
              <input type="checkbox" checked={setuju} onChange={(e) => setSetuju(e.target.checked)} />
              Saya telah membaca dan menyetujui surat persetujuan transaksi di samping.
            </label>
            <button
              className="btn gold lg"
              style={{ width: '100%' }}
              disabled={busy || !bank || norek.length < 6 || !sig || !setuju}
              onClick={async () => {
                setBusy(true);
                await post('finalize', { bank, norek, signature: sig, setuju });
                setBusy(false);
              }}
            >
              Setujui & tanda tangani
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Payment({ tx, post }: { tx: Transaction; post: (p: string, b: unknown) => Promise<unknown> | void }) {
  return (
    <div className="row" style={{ gap: 20, alignItems: 'stretch', flexWrap: 'wrap' }}>
      <div className="grow" style={{ minWidth: 300 }}>
        <div className="eyebrow">Pembayaran</div>
        <h1>Dana sedang ditransfer</h1>
        <div className="total-card" style={{ margin: '12px 0' }}>
          <div className="eyebrow">Ke rekening Anda</div>
          <div className="big">{rupiah(totalTx(tx, 'final'))}</div>
          <div>
            {tx.bank?.bank} •••{tx.bank?.norek.slice(-4)} a.n. {tx.bank?.atasNama}
          </div>
        </div>
        <div className="analysing" style={{ color: 'var(--maroon)', justifyContent: 'flex-start' }}>
          <span className="dot" style={{ background: 'var(--gold)' }} /> Petugas sedang memproses transfer. Bukti transfer akan tampil di layar ini.
        </div>
        <Timeline entries={tx.timeline} limit={6} />
      </div>
      <div className="grow" style={{ minWidth: 300 }}>
        <RatingCard tx={tx} post={post} />
      </div>
    </div>
  );
}

function Receipt({ tx, post }: { tx: Transaction; post: (p: string, b: unknown) => Promise<unknown> | void }) {
  const total = totalTx(tx, 'final');
  const [sig, setSig] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const isPdf = tx.paidProofUrl?.endsWith('.pdf');
  return (
    <div className="row" style={{ gap: 20, alignItems: 'stretch', flexWrap: 'wrap' }}>
      <div className="card grow" style={{ minWidth: 300 }}>
        <header>
          Bukti transfer <small>dari petugas</small>
        </header>
        <div className="body">
          {tx.paidProofUrl && !isPdf && (
            <img src={tx.paidProofUrl} alt="Bukti transfer" style={{ width: '100%', maxHeight: 420, objectFit: 'contain', borderRadius: 12, background: '#f4efe6' }} />
          )}
          {tx.paidProofUrl && isPdf && (
            <a className="btn ghost" href={tx.paidProofUrl} target="_blank">
              Buka bukti transfer (PDF)
            </a>
          )}
          <p className="muted">
            Silakan cek mutasi rekening {tx.bank?.bank} •••{tx.bank?.norek.slice(-4)} di aplikasi bank Anda. Dana sebesar <b>{rupiah(total)}</b>{' '}
            seharusnya sudah masuk.
          </p>
          <RatingCard tx={tx} post={post} compact />
        </div>
      </div>
      <div className="card grow" style={{ minWidth: 300 }}>
        <header>
          Tanda terima dana <small>tahap terakhir</small>
        </header>
        <div className="body">
          <dl className="kv">
            <dt>No. transaksi</dt>
            <dd>{tx.no}</dd>
            <dt>Penerima</dt>
            <dd>{tx.customer.nama}</dd>
            <dt>Jumlah</dt>
            <dd>{rupiah(total)}</dd>
            <dt>Terbilang</dt>
            <dd style={{ fontWeight: 500 }}>{terbilang(total)} rupiah</dd>
          </dl>
          <label style={{ display: 'flex', gap: 8, margin: '14px 0', fontSize: 15 }}>
            <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />
            Saya menyatakan dana sebesar {rupiah(total)} sudah saya terima di rekening saya, dan transaksi ini selesai.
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

function RatingCard({ tx, post, compact }: { tx: Transaction; post: (p: string, b: unknown) => Promise<unknown> | void; compact?: boolean }) {
  const [stars, setStars] = useState(tx.rating ?? 0);
  const [comment, setComment] = useState(tx.ratingComment ?? '');
  if (tx.rating != null)
    return (
      <div className={compact ? '' : 'card'} style={{ textAlign: 'center', padding: compact ? 0 : 20 }}>
        <div className="stars" aria-label={`${tx.rating} bintang`}>
          {'★'.repeat(tx.rating)}
          <span style={{ opacity: 0.25 }}>{'★'.repeat(5 - tx.rating)}</span>
        </div>
        <div className="muted">Terima kasih atas penilaian Anda.</div>
      </div>
    );
  return (
    <div className={compact ? '' : 'card'}>
      {!compact && <header>Bagaimana pelayanan kami?</header>}
      <div className={compact ? '' : 'body'} style={{ textAlign: 'center' }}>
        {compact && <div style={{ fontWeight: 600, marginBottom: 6 }}>Bagaimana pelayanan kami?</div>}
        <div className="stars pick">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} className={n <= stars ? 'on' : ''} onClick={() => setStars(n)} aria-label={`${n} bintang`}>
              ★
            </button>
          ))}
        </div>
        {stars > 0 && (
          <>
            <textarea
              className="in"
              rows={compact ? 2 : 3}
              placeholder="Saran atau komentar (opsional)"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              style={{ marginTop: 10, resize: 'none' }}
            />
            <button className="btn" style={{ marginTop: 10 }} onClick={() => post('rating', { rating: stars, comment })}>
              Kirim penilaian
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function Finished({ tx }: { tx: Transaction }) {
  return (
    <div style={{ textAlign: 'center', padding: '30px 0' }}>
      <div className="eyebrow">Transaksi selesai</div>
      <h1 style={{ fontSize: 40 }}>Terima kasih, {tx.customer.nama.split(' ')[0]}</h1>
      <p className="muted">
        ✓ Dana {rupiah(totalTx(tx, 'final'))} sudah ditransfer ke {tx.bank?.bank} •••{tx.bank?.norek.slice(-4)} dan tanda terima
        sudah Anda tandatangani.
        {tx.waSentAt ? ' Nota & laporan juga sudah dikirim ke WhatsApp Anda.' : ''}
      </p>
      <div className="row" style={{ justifyContent: 'center', flexWrap: 'wrap', marginTop: 24 }}>
        {tx.notaUrl && (
          <div className="card">
            <div className="body">
              <Qr value={location.origin + tx.notaUrl} />
              <div>
                <b>Nota pembelian</b>
              </div>
            </div>
          </div>
        )}
        {tx.documents.map((d) => (
          <div className="card" key={d.no}>
            <div className="body">
              <Qr value={location.origin + d.url} />
              <div>
                <b>{d.kind === 'kepemilikan' ? 'Surat kepemilikan' : 'Surat persetujuan'}</b>
              </div>
            </div>
          </div>
        ))}
        {tx.items.map((it) => (
          <div className="card" key={it.id}>
            <div className="body">
              <Qr value={location.origin + it.reportUrl} />
              <div>
                <b>Laporan XRF · Item {it.no}</b>
              </div>
            </div>
          </div>
        ))}
      </div>
      <p className="muted">Pindai QR dengan HP Anda untuk menyimpan nota, surat, dan laporan uji kadar.</p>
      {tx.branch.googleReviewUrl && (
        <div className="card" style={{ display: 'inline-block', marginTop: 12 }}>
          <div className="body" style={{ display: 'flex', gap: 16, alignItems: 'center', textAlign: 'left' }}>
            <Qr value={tx.branch.googleReviewUrl} size={110} />
            <div>
              <b>Puas dengan pelayanan kami?</b>
              <div className="muted">Pindai untuk memberi ulasan di Google Maps.</div>
            </div>
          </div>
        </div>
      )}
      <div style={{ maxWidth: 720, margin: '20px auto', textAlign: 'left' }}>
        <Timeline entries={tx.timeline} limit={30} />
      </div>
    </div>
  );
}
