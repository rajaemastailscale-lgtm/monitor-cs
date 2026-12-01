import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ASAL_EMAS_OPTIONS,
  BANK_OPTIONS,
  DOC_SHORT,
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
  umur,
  type Item,
  type Ownership,
  type Phase,
  type Transaction,
  identitas,
} from '@rajaemas/shared';
import { api, useCounterLive } from '../../api';
import { LOGO_URL } from '../../config';
import { TABLET_KEY } from './Home';
import { CamPanel, ItemTable, Qr, ScaleBadge, TopBar, useToast } from '../../components/ui';
import { AirReveal, Timeline, XrfReveal } from '../../components/customer';
import { BeliApproval, BeliPayment, BeliProduk, BeliReceipt } from './TabletBeli';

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
            {where?.cs && (
              <p style={{ color: '#fff', fontSize: 20, marginTop: 8 }}>
                Anda dilayani oleh <b>{where.cs}</b>
              </p>
            )}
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
        compact
        step={tx.step}
        jenis={tx.jenis}
        where={
          <>
            <span>{tx.branch.nama}</span>
            <small>{tx.counter.nama}</small>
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
        ) : tx.jenis === 'beli' && tx.step === 'produk' ? (
          <BeliProduk tx={tx} />
        ) : tx.jenis === 'beli' && tx.step === 'persetujuan' ? (
          <BeliApproval tx={tx} post={post} SignaturePad={SignaturePad} />
        ) : tx.jenis === 'beli' && tx.step === 'pembayaran' ? (
          <BeliPayment tx={tx} rating={<RatingCard tx={tx} post={post} />} />
        ) : tx.jenis === 'beli' && tx.step === 'tanda_terima' ? (
          <BeliReceipt tx={tx} post={post} SignaturePad={SignaturePad} rating={<RatingCard tx={tx} post={post} compact />} />
        ) : tx.step === 'welcome' ? (
          <Welcome tx={tx} post={post} />
        ) : tx.step === 'cek' || tx.step === 'validasi' ? (
          <Checking tx={tx} live={live} phase={tx.step === 'cek' ? 'awal' : 'validasi'} />
        ) : tx.step === 'persetujuan' ? (
          <Approval tx={tx} post={post} />
        ) : tx.step === 'tinjau' ? (
          <Review tx={tx} post={post} token={token} />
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
  const beli = tx.jenis === 'beli';
  const [siap, setSiap] = useState(false);
  return (
    <div className="welcome">
      <div className="greet">
        <div className="eyebrow">Selamat datang di Raja Emas</div>
        <h1 className="greet-title">Selamat datang,</h1>
        <div className="hero-name">{nama}</div>
        <div className="served-by">
          <span className="ms" aria-hidden>
            support_agent
          </span>
          Anda dilayani oleh <b>{tx.staff.nama}</b> · {tx.counter.nama}
        </div>
        <p className="greet-text">
          {beli
            ? 'Terima kasih telah memilih logam mulia Raja Emas. Setiap keping beserta nomor serinya dicatat di hadapan Anda dan tampil langsung di layar ini.'
            : 'Terima kasih telah mempercayakan emas Anda kepada kami. Seluruh pemeriksaan dilakukan di hadapan Anda dan hasilnya tampil langsung di layar ini.'}
        </p>
        <div className="eyebrow">{beli ? 'Tahapan pembelian' : 'Tahapan pemeriksaan'}</div>
        <ol className="steps-list">
          {(beli
            ? ['Pilih produk & cocokkan nomor seri', 'Persetujuan & pembayaran (tunai / transfer)', 'Serah terima logam mulia']
            : ['Penimbangan dengan timbangan digital', 'Uji kadar dengan mesin XRF', 'Penawaran harga & persetujuan Anda']
          ).map((t, i) => (
            <li key={t}>
              <span className="num">{i + 1}</span>
              {t}
            </li>
          ))}
        </ol>
      </div>
      <div className="card survey">
        <header>
          Mohon dilengkapi <small>ketuk pilihan Anda</small>
        </header>
        <div className="body">
          {!beli && (<>
          <label className="f">Emas ini milik</label>
          <div className="chips">
            {KEPEMILIKAN_OPTIONS.map((o) => (
              <button key={o} className={`chip ${s.kepemilikan === o ? 'on' : ''}`} onClick={() => update({ kepemilikan: o })}>
                {o}
              </button>
            ))}
          </div>
          <label className="f">Jumlah barang yang dibawa</label>
          <div className="row qty">
            <button className="btn lg ghost" onClick={() => update({ jumlah: Math.max(1, s.jumlah - 1) })}>
              −
            </button>
            <span className="qty-n">{s.jumlah}</span>
            <button className="btn lg" onClick={() => update({ jumlah: s.jumlah + 1 })}>
              +
            </button>
            <span className="muted">item</span>
          </div>
          </>)}
          <label className="f">Dari mana Anda mengetahui Raja Emas?</label>
          <div className="chips">
            {SUMBER_OPTIONS.map((o) => (
              <button key={o} className={`chip ${s.sumber === o ? 'on' : ''}`} onClick={() => update({ sumber: o })}>
                {o}
              </button>
            ))}
          </div>
          <button className="btn gold lg block" style={{ marginTop: 8 }} disabled={siap} onClick={() => (post('survey', s), setSiap(true))}>
            {siap ? `✓ Terima kasih — petugas segera ${beli ? 'menyiapkan logam mulia Anda' : 'memulai pemeriksaan'}` : beli ? 'Siap memilih logam mulia' : 'Mulai pemeriksaan'}
            {!siap && (
              <span className="ms" aria-hidden>
                arrow_forward
              </span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

function currentItem(tx: Transaction, phase: Phase): Item | null {
  return tx.items.find((it) => it[phase].berat == null || it[phase].xrf.length < XRF_POINTS[phase]) ?? tx.items[tx.items.length - 1] ?? null;
}

/**
 * The four check cards as one swipeable row, two cards per view: photo + scale first, then water
 * scale + XRF. Once the weight is set the row slides to cards 3–4 by itself (and back to 1–2 for the
 * next item); the customer can always swipe or tap the dots.
 */
function CheckSlider({ pageKey, weighed, children }: { pageKey: string; weighed: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  const pages = 2;
  // page i starts at card i*2 (cards 1–2, cards 3–4), measured from the layout so 1-card phones work too
  const cardLeft = (el: HTMLDivElement, idx: number) => {
    const c = el.children[idx] as HTMLElement | undefined;
    const first = el.children[0] as HTMLElement | undefined;
    return c && first ? c.offsetLeft - first.offsetLeft : 0;
  };
  const goTo = (i: number, smooth = true) => {
    const el = ref.current;
    if (!el) return;
    el.scrollTo({ left: cardLeft(el, i * 2), behavior: smooth ? 'smooth' : 'auto' });
  };
  // auto-slide only when the step changes (new item, or weight just set) — never fights a manual swipe
  const target = weighed ? 1 : 0;
  const last = useRef<{ key: string; target: number } | null>(null);
  useEffect(() => {
    const prev = last.current;
    last.current = { key: pageKey, target };
    if (prev && prev.key === pageKey && prev.target === target) return;
    goTo(target, !!prev);
  }, [pageKey, target]);
  return (
    <div className="check-slider-wrap">
      <div
        ref={ref}
        className="grid3 grid4 check-slider"
        onScroll={(e) => {
          const el = e.currentTarget;
          setPage(el.scrollLeft >= cardLeft(el, 2) - el.clientWidth / 2 ? 1 : 0);
        }}
      >
        {children}
      </div>
      <div className="check-dots" role="tablist" aria-label="Kartu pemeriksaan">
        {Array.from({ length: pages }).map((_, i) => (
          <button key={i} type="button" role="tab" aria-selected={page === i} className={page === i ? 'on' : ''} onClick={() => goTo(i)}>
            {i === 0 ? 'Foto & timbangan' : 'Timbangan air & XRF'}
          </button>
        ))}
      </div>
    </div>
  );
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
      {item && (
        <CheckSlider pageKey={`${item.id}:${phase}`} weighed={p?.berat != null && !live.weighing}>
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
                <ScaleBadge p={p} scale={live.scale} weighing={live.weighing} live={live.scaleLive} source={live.scaleSource} />
              </CamPanel>
            </div>
          </div>
          <div className="card">
            <header>
              Timbangan air <small>{(p?.airs ?? []).length ? `${p!.airs!.length} pengukuran` : 'massa jenis'}</small>
            </header>
            <div className="body">
              <AirReveal item={item} phase={phase} live={live.airLive} />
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
        </CheckSlider>
      )}
      <h2 className="section-title">Rincian pemeriksaan</h2>
      <div className="card">
        <ItemTable tx={tx} phase={phase} selectedId={item?.id} />
      </div>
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
      <div className="row">
        <div className="total-card grow">
          <div className="eyebrow">Estimasi harga emas Anda</div>
          <div className="big">{rupiah(total)}</div>
          <div>
            {tx.items.length} item · berat bersih {gram(totalBersih(tx, 'awal'))} · harga final mengikuti hasil validasi
          </div>
        </div>
        <div className="card grow approve">
          <div className="body">
            {tx.approvedAt ? (
              <>
                <h2>✓ Terima kasih</h2>
                <p className="muted approve-note">Petugas akan memvalidasi emas Anda sekali lagi.</p>
              </>
            ) : (
              <>
                <h2>Apakah Anda setuju menjual dengan estimasi ini?</h2>
                <p className="muted" style={{ marginTop: 0 }}>Berikutnya Anda menandatangani surat keterangan kepemilikan emas.</p>
                <div className="row">
                  <button className="btn ghost lg" onClick={() => confirm('Batalkan penjualan? Emas akan dikembalikan.') && post('approve', { setuju: false })}>
                    Tidak jadi
                  </button>
                  <button className="btn gold lg" onClick={() => setSigning(true)}>
                    Setuju, lanjutkan
                    <span className="ms" aria-hidden>
                      arrow_forward
                    </span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      <p className="muted">
        {tx.hargaTabel
          ? `Harga = berat bersih × harga per gram sesuai kelas karat hasil uji XRF, menurut daftar harga resmi Raja Emas wilayah ${tx.hargaTabel.wilayahKarat.nama} (diperbarui ${new Date(tx.hargaTabel.diperbarui).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}).`
          : `Harga dihitung dari berat bersih × kadar emas × harga emas murni hari ini (${rupiah(tx.hargaMurni)}/g).`}
      </p>
      <div className="card" style={{ margin: '0 0 16px' }}>
        <ItemTable tx={tx} phase="awal" />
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
            <dt>{identitas(tx.customer).label}</dt>
            <dd>{identitas(tx.customer).nomor}</dd>
            {tx.customer.tglLahir && (
              <>
                <dt>Tanggal lahir</dt>
                <dd>{tx.customer.tglLahir}</dd>
              </>
            )}
            {umur(tx.customer.tglLahir) != null && (
              <>
                <dt>Umur</dt>
                <dd>{umur(tx.customer.tglLahir)} tahun</dd>
              </>
            )}
            <dt>No. HP</dt>
            <dd>{tx.customer.hp || '–'}</dd>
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

type BankCheckRes = { status: 'cocok' | 'tidak_cocok' | 'tidak_dicek'; score?: number | null; namaBank?: string | null; pesan?: string; alasan?: string };

function Review({ tx, post, token }: { tx: Transaction; post: (p: string, b: unknown) => Promise<unknown> | void; token: string }) {
  const total = totalTx(tx, 'final');
  const [metode, setMetode] = useState<'transfer' | 'tunai'>('transfer');
  const [bank, setBankRaw] = useState('');
  const [norek, setNorekRaw] = useState('');
  // "Lainnya": the customer picks one of every bank the account check supports
  const [others, setOthers] = useState<{ name: string; code: string }[] | null>(null);
  const [otherCode, setOtherCode] = useState('');
  const [check, setCheck] = useState<BankCheckRes | null>(null);
  const [checking, setChecking] = useState(false);
  const setBank = (v: string) => {
    setBankRaw(v);
    setCheck(null);
    if (v === 'Lainnya' && !others)
      api<{ banks: { name: string; code: string }[] }>(`/api/display/${token}/banks`, { auth: false })
        .then((r) => setOthers(r.banks))
        .catch(() => setOthers([]));
  };
  const setNorek: typeof setNorekRaw = (v) => {
    setNorekRaw(v);
    setCheck(null);
  };
  const otherBank = others?.find((b) => b.code === otherCode) ?? null;
  const bankName = bank === 'Lainnya' && otherBank ? otherBank.name : bank;
  const bankCode = bank === 'Lainnya' ? otherCode || undefined : undefined;
  const bankReady = !!bank && (bank !== 'Lainnya' || !others?.length || !!otherCode) && norek.length >= 6;
  const runCheck = async () => {
    setChecking(true);
    const r = (await post('check-bank', { bank: bankName, bankCode, norek })) as BankCheckRes | undefined;
    setChecking(false);
    if (r) setCheck(r);
  };
  const rekeningOk = metode === 'tunai' || check?.status === 'cocok' || check?.status === 'tidak_dicek';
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
            <dt>{identitas(tx.customer).label}</dt>
            <dd>{identitas(tx.customer).nomor}</dd>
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
            {pernyataanPersetujuan(tx.documents.find((d) => d.kind === 'kepemilikan')?.no ?? null, metode).map((t) => (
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
            Cara menerima pembayaran <small>pilih salah satu</small>
          </header>
          <div className="body">
            <div className="chips">
              <button className={`chip ${metode === 'transfer' ? 'on' : ''}`} style={{ fontSize: 17, padding: '12px 20px' }} onClick={() => setMetode('transfer')}>
                🏦 Transfer ke rekening
              </button>
              <button className={`chip ${metode === 'tunai' ? 'on' : ''}`} style={{ fontSize: 17, padding: '12px 20px' }} onClick={() => setMetode('tunai')}>
                💵 Tunai (cash)
              </button>
            </div>
            {metode === 'tunai' && (
              <p className="muted" style={{ fontSize: 14, marginBottom: 0 }}>
                Uang tunai <b>{rupiah(total)}</b> diserahkan petugas di counter ini. Hitung bersama petugas sebelum menandatangani tanda terima.
              </p>
            )}
          </div>
        </div>
        {metode === 'transfer' && (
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
            {bank === 'Lainnya' && !!others?.length && (
              <select
                className="in"
                style={{ marginTop: 10 }}
                value={otherCode}
                onChange={(e) => {
                  setOtherCode(e.target.value);
                  setCheck(null);
                }}
              >
                <option value="">Pilih bank lain…</option>
                {others.map((b) => (
                  <option key={b.code} value={b.code}>
                    {b.name}
                  </option>
                ))}
              </select>
            )}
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
            {(!check || check.status === 'tidak_cocok') && (
              <button className="btn lg" style={{ width: '100%', marginTop: 10 }} disabled={!bankReady || checking} onClick={runCheck}>
                {checking ? 'Mengecek rekening ke bank… (maks. ±25 detik)' : check ? 'Cek ulang rekening' : 'Cek rekening'}
              </button>
            )}
            {check?.status === 'cocok' && (
              <div className="bank-check ok">
                ✓ Rekening terverifikasi — pemilik {check.namaBank ? <b>{check.namaBank}</b> : 'rekening'} cocok dengan nama di KTP.
              </div>
            )}
            {check?.status === 'tidak_cocok' && <div className="bank-check bad">✕ {check.pesan}</div>}
            {check?.status === 'tidak_dicek' && (
              <div className="bank-check warn">
                Rekening belum bisa dicek otomatis saat ini. Petugas keuangan akan memastikan nama pemilik rekening sebelum mentransfer.
              </div>
            )}
          </div>
        </div>
        )}
        <div className="card">
          <header>Tanda tangan</header>
          <div className="body">
            <label className="f">Tanda tangan Anda</label>
            <SignaturePad onChange={setSig} />
            <label style={{ display: 'flex', gap: 8, margin: '12px 0', fontSize: 14 }}>
              <input type="checkbox" checked={setuju} onChange={(e) => setSetuju(e.target.checked)} />
              Saya telah membaca dan menyetujui surat persetujuan transaksi di samping.
            </label>
            <button
              className="btn gold lg"
              style={{ width: '100%' }}
              disabled={busy || (metode === 'transfer' && (!bankReady || !rekeningOk)) || !sig || !setuju}
              onClick={async () => {
                setBusy(true);
                await post('finalize', { metode, bank: bankName, bankCode, norek, signature: sig, setuju });
                setBusy(false);
              }}
            >
              Setujui & tanda tangani
            </button>
            {metode === 'transfer' && bankReady && !rekeningOk && (
              <div className="muted" style={{ fontSize: 13, marginTop: 8, textAlign: 'center' }}>
                Tekan <b>Cek rekening</b> dulu — rekening harus atas nama Anda sendiri.
              </div>
            )}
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
        <h1>{tx.bank ? 'Dana sedang ditransfer' : 'Petugas menyiapkan uang tunai'}</h1>
        <div className="total-card" style={{ margin: '12px 0' }}>
          <div className="eyebrow">{tx.bank ? 'Ke rekening Anda' : 'Dibayar tunai'}</div>
          <div className="big">{rupiah(totalTx(tx, 'final'))}</div>
          {tx.bank && (
            <div>
              {tx.bank.bank} •••{tx.bank.norek.slice(-4)} a.n. {tx.bank.atasNama}
            </div>
          )}
        </div>
        <div className="analysing" style={{ color: 'var(--maroon)', justifyContent: 'flex-start' }}>
          <span className="dot" style={{ background: 'var(--gold)' }} />{' '}
          {tx.bank ? 'Petugas sedang memproses transfer. Bukti transfer akan tampil di layar ini.' : 'Uang tunai dihitung dan diserahkan kepada Anda di counter.'}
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
          {tx.bank ? 'Bukti transfer' : 'Pembayaran tunai'} <small>dari petugas</small>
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
            {tx.bank ? (
              <>
                Silakan cek mutasi rekening {tx.bank.bank} •••{tx.bank.norek.slice(-4)} di aplikasi bank Anda. Dana sebesar <b>{rupiah(total)}</b>{' '}
                seharusnya sudah masuk.
              </>
            ) : (
              <>
                Hitung uang tunai <b>{rupiah(total)}</b> yang diserahkan petugas.
              </>
            )}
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
            Saya menyatakan dana sebesar {rupiah(total)} sudah saya terima {tx.bank ? 'di rekening saya' : 'secara tunai'}, dan transaksi ini selesai.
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

/** Every document of a finished transaction, opened right on the tablet (no QR scan needed). */
function DocViewer({ url, title, onClose }: { url: string; title: string; onClose: () => void }) {
  return (
    <div className="docviewer" role="dialog" aria-label={title}>
      <div className="docviewer-bar">
        <b>{title}</b>
        <button className="btn gold" onClick={onClose}>
          Tutup
        </button>
      </div>
      <iframe src={url} title={title} />
    </div>
  );
}

function Finished({ tx }: { tx: Transaction }) {
  const [open, setOpen] = useState<{ url: string; title: string } | null>(null);
  const docs = [
    ...(tx.notaUrl ? [{ url: tx.notaUrl, title: tx.jenis === 'beli' ? 'Nota' : 'Nota pembelian' }] : []),
    ...tx.documents.map((d) => ({ url: d.url, title: DOC_SHORT[d.kind] })),
    ...tx.items.filter((it) => it.reportUrl).map((it) => ({ url: it.reportUrl!, title: `Laporan XRF · Item ${it.no}` })),
  ];
  return (
    <div style={{ textAlign: 'center', padding: '30px 0' }}>
      {open && <DocViewer url={open.url} title={open.title} onClose={() => setOpen(null)} />}
      <div className="eyebrow">Transaksi selesai</div>
      <h1 className="finish-title">Terima kasih, {tx.customer.nama.split(' ')[0].toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}</h1>
      <p className="muted finish-text">
        {tx.jenis === 'beli'
          ? `✓ ${tx.beli.length} keping logam mulia (${rupiah(totalTx(tx, 'final'))}) sudah Anda terima dan serah terima sudah ditandatangani.`
          : `✓ Dana ${rupiah(totalTx(tx, 'final'))} sudah ${tx.bank ? `ditransfer ke ${tx.bank.bank} •••${tx.bank.norek.slice(-4)}` : 'dibayarkan tunai'} dan tanda terima sudah Anda tandatangani.`}
        {tx.waSentAt ? ' Nota & laporan juga sudah dikirim ke WhatsApp Anda.' : ''}
      </p>
      <div className="finish-grid">
        <div className="card finish-docs">
          <header>Dokumen transaksi</header>
          <div className="body">
            <div className="doc-tiles">
              {docs.map((d) => (
                <div className="doc-tile" key={d.url}>
                  <Qr value={location.origin + d.url} size={96} />
                  <b>{d.title}</b>
                  <button className="btn ghost sm" onClick={() => setOpen(d)}>
                    <span className="ms" aria-hidden>
                      description
                    </span>{' '}
                    Lihat
                  </button>
                </div>
              ))}
            </div>
            <p className="muted" style={{ margin: '16px 0 0', textAlign: 'left' }}>
              Ketuk “Lihat” untuk membaca dokumen di sini, atau pindai QR dengan HP Anda untuk menyimpan nota, surat, dan laporan uji kadar.
            </p>
          </div>
        </div>
        {tx.branch.googleReviewUrl && (
          <div className="card finish-review">
            <div className="body">
              <div className="doc-tile">
                <Qr value={tx.branch.googleReviewUrl} size={96} />
                <b>Google Maps</b>
              </div>
              <h3>Puas dengan pelayanan kami?</h3>
              <div className="muted">Pindai untuk memberi ulasan di Google Maps.</div>
            </div>
          </div>
        )}
      </div>
      <div style={{ maxWidth: 720, margin: '20px auto', textAlign: 'left' }}>
        <Timeline entries={tx.timeline} limit={30} />
      </div>
    </div>
  );
}
