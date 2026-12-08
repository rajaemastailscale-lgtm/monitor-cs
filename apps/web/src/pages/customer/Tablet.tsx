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
  itemSelesai,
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
  finalPhase,
  kadarAcuan,
  hargaItem,
  nilaiPhase,
  phaseStarted, teksSni } from '@rajaemas/shared';
import TidakJadi from '../../components/TidakJadi';
import { api, useCounterLive } from '../../api';
import { LOGO_MARK_URL } from '../../config';
import { TABLET_KEY } from './Home';
import { FotoCs } from '../../components/FotoProfil';
import { SignaturePad } from '../../components/SignaturePad';
import { CamPanel, CheckSlider, Qr, TimbangProses, TopBar, useToast } from '../../components/ui';
import { AirReveal, BatasTunai, Timeline, XrfReveal } from '../../components/customer';
import { BeliApproval, BeliPayment, BeliProduk, BeliReceipt } from './TabletBeli';
import { useFotoTahap } from '../../components/fotoTahap';

/** Customer-facing tablet. Authenticated by the counter's display token in the URL. */
export default function Tablet() {
  const { token = '' } = useParams();
  // Remember this tablet's counter so opening "/" returns here (kiosk refresh).
  useEffect(() => {
    if (token) localStorage.setItem(TABLET_KEY, token);
  }, [token]);
  // Counter dihapus / token diganti → kembali ke layar masuk petugas untuk memasang ulang.
  const nav = useNavigate();
  const [where, setWhere] = useState<{ counter: string; branch: string; cs: string | null; csFoto?: string | null } | null>(null);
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
  // Ganti shift: CS keluar dari tablet ini, lalu akun lain masuk / memindai QR.
  const [keluar, setKeluar] = useState<'tanya' | 'proses' | null>(null);
  const [keluarErr, setKeluarErr] = useState('');
  const logout = async () => {
    setKeluar('proses');
    setKeluarErr('');
    const r = await fetch(`/api/display/${encodeURIComponent(token)}/logout`, { method: 'POST' }).catch(() => null);
    if (r && (r.ok || r.status === 404)) {
      localStorage.removeItem(TABLET_KEY);
      nav('/tablet?alasan=keluar', { replace: true });
      return;
    }
    setKeluar('tanya');
    setKeluarErr(r ? ((await r.json().catch(() => null))?.error ?? 'Gagal keluar') : 'Tidak terhubung ke server');
  };
  const live = useCounterLive(`/ws/display?token=${encodeURIComponent(token)}`);
  const tx = live.tx;
  useFotoTahap(token, tx);
  const [toast, showToast] = useToast();
  const post = (path: string, body: unknown) => api(`/api/display/${token}/${path}`, { body, auth: false }).catch((e) => showToast(e.message));
  // a new step starts at its title, not where the customer had scrolled in the previous one
  useEffect(() => {
    window.scrollTo(0, 0); // braces: newer Chrome returns a Promise here, which React would call as a cleanup
  }, [tx?.id, tx?.step, tx?.status]);

  if (!tx)
    return (
      <div className="display standby">
        <header className="sb-header">
          <img
            className="sb-logo"
            src={LOGO_MARK_URL}
            alt="Raja Emas Indonesia"
            draggable={false}
            onPointerDown={holdStart}
            onPointerUp={holdEnd}
            onPointerLeave={holdEnd}
            onPointerCancel={holdEnd}
            onContextMenu={(e) => e.preventDefault()}
            style={{ userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' } as React.CSSProperties}
          />
          <span className="sb-brand">RAJA EMAS INDONESIA</span>
        </header>
        <main className="sb-main">
          <section className="sb-teks">
            <h1>Selamat datang di Raja Emas Indonesia</h1>
            <p>{live.ready ? 'Petugas kami akan segera melayani Anda' : 'Menghubungkan…'}</p>
            {where && (
              <span className="sb-lokasi">
                <span className="ms" aria-hidden>location_on</span>
                {where.branch}
              </span>
            )}
            <div className="sb-layanan">
              <small>LAYANAN KAMI</small>
              <div>
                <span><span className="ms" aria-hidden>paid</span>Jual emas</span>
                <span><span className="ms" aria-hidden>search_check</span>Cek emas</span>
                <span><span className="ms" aria-hidden>shopping_bag</span>Beli emas</span>
              </div>
            </div>
          </section>
          <section className="sb-kartu">
            <FotoCs foto={where?.csFoto} nama={where?.cs ?? '—'} size={112} />
            {where?.cs ? (
              <>
                <small>Anda dilayani oleh</small>
                <b>{where.cs}</b>
              </>
            ) : (
              <small>Petugas sedang bersiap</small>
            )}
            {where && <span className="sb-loket">{where.counter}</span>}
          </section>
        </main>
          {where && (
            <button type="button" className="tablet-keluar" onClick={() => setKeluar('tanya')}>
              <span className="ms" aria-hidden>logout</span> Keluar / ganti akun
            </button>
          )}
        {keluar && (
          <div className="tablet-keluar-dialog" role="dialog" aria-modal="true" onClick={() => keluar === 'tanya' && setKeluar(null)}>
            <div className="card" onClick={(e) => e.stopPropagation()}>
              <span className="ms tkd-ikon" aria-hidden>logout</span>
              <h2>Keluar dari tablet ini?</h2>
              <p>
                Tablet dilepas dari {where?.cs ? <>akun <b>{where.cs}</b></> : 'counter'} ({where?.counter}). Setelah itu petugas berikutnya masuk dengan akunnya
                atau memindai QR "Pasang tablet" dari aplikasi CS.
              </p>
              {keluarErr && <p className="tkd-err">{keluarErr}</p>}
              <div className="tkd-aksi">
                <button type="button" className="btn ghost" disabled={keluar === 'proses'} onClick={() => setKeluar(null)}>
                  Batal
                </button>
                <button type="button" className="btn" disabled={keluar === 'proses'} onClick={logout}>
                  {keluar === 'proses' ? 'Keluar…' : 'Ya, keluar'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );

  return (
    <div className="display">
      <TopBar
        compact
        step={tx.step}
        jenis={tx.jenis}
        right={
          <span className="tablet-cs">
            <span className="tc-lokasi">{tx.branch.nama}</span>
            <i className="tc-garis" aria-hidden />
            <span className="tc-loket">{tx.counter.nama}</span>
            <span className="tc-oleh">
              Dilayani oleh <b>{tx.staff.nama}</b>
            </span>
          </span>
        }
      />
      <div className="page">
        {tx.status === 'batal' ? (
          <Center title={tx.jenis === 'cek' ? 'Pemeriksaan dibatalkan' : 'Transaksi dibatalkan'} sub={tx.jenis === 'beli' ? 'Terima kasih sudah berkunjung. Kami tunggu kedatangan Anda kembali.' : 'Terima kasih sudah berkunjung. Emas Anda dikembalikan utuh oleh petugas.'} />
        ) : tx.status === 'dicek' ? (
          <CekSelesai tx={tx} post={post} />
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
        ) : tx.step === 'validasi' && !tx.items.some((it) => phaseStarted(it.validasi)) ? (
          <Validating tx={tx} />
        ) : tx.step === 'cek' || tx.step === 'validasi' ? (
          <Checking tx={tx} live={live} phase={tx.step === 'cek' ? 'awal' : 'validasi'} />
        ) : tx.step === 'persetujuan' ? (
          <Approval tx={tx} post={post} />
        ) : tx.step === 'tinjau' ? (
          <Review tx={tx} post={post} token={token} />
        ) : tx.step === 'headstore' || tx.status === 'menunggu_validasi' ? (
          <LayarTunggu tx={tx} post={post} token={token} />
        ) : tx.step === 'pembayaran' ? (
          <Payment tx={tx} post={post} />
        ) : (
          <PromoLaluSelesai tx={tx} token={token} />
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
        <div className="served-by served-by-foto">
          <FotoCs foto={tx.staff.foto} nama={tx.staff.nama} size={72} />
          <span>
            <small>Anda dilayani oleh</small>
            <b>{tx.staff.nama}</b>
            <small>{tx.counter.nama}</small>
          </span>
        </div>
        <p className="greet-text">
          {beli
            ? 'Terima kasih telah membeli emas di Raja Emas. Setiap keping beserta nomor serinya dicatat di hadapan Anda dan tampil langsung di layar ini.'
            : 'Terima kasih telah mempercayakan emas Anda kepada kami. Seluruh pemeriksaan dilakukan di hadapan Anda dan hasilnya tampil langsung di layar ini.'}
        </p>
        <div className="eyebrow">{beli ? 'Tahapan pembelian' : 'Tahapan pemeriksaan'}</div>
        <ol className="steps-list">
          {(beli
            ? ['Pilih jenis emas & cocokkan nomor seri', 'Persetujuan & pembayaran (tunai / transfer)', 'Serah terima emas']
            : ['Penimbangan dengan timbangan digital', 'Uji kadar dengan mesin XRF', tx.jenis === 'cek' ? 'Hasil dikirim ke WhatsApp Anda' : 'Penawaran harga & persetujuan Anda']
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
          <button className="btn gold lg block" disabled={siap} onClick={() => (post('survey', s), setSiap(true))}>
            {siap ? '✓ Terima kasih, mohon tunggu petugas' : beli ? 'Siap memilih emas' : 'Mulai pemeriksaan'}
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

/**
 * Results for the customer, one short block per item: gross weight, kadar, price per gram, price.
 * Validasi: the re-measured values once CS started re-measuring an item, else the first check.
 */
function HasilRingkas({ tx, phase, selectedId }: { tx: Transaction; phase: Phase; selectedId?: string | null }) {
  const cek = tx.jenis === 'cek';
  if (!tx.items.length) return <p className="muted">Belum ada item. Petugas sedang menyiapkan emas Anda.</p>;
  let jumlah = 0;
  const rows = tx.items.map((it) => {
    const p = phase === 'validasi' && phaseStarted(it.validasi) ? it.validasi : it.awal;
    const k = kadarAcuan(p);
    const h = k != null ? hargaItem(tx, it, p) : null;
    const nilai = nilaiPhase(tx, it, p);
    jumlah += nilai ?? 0;
    return (
      <li key={it.id} className={selectedId === it.id ? 'sel' : ''}>
        <div className="hr-nama">
          <b>
            {it.no}. {it.nama}
          </b>{' '}
          <span className="muted">{it.jenis}</span>
        </div>
        <div className="hr-isi">
          <span>
            Berat kotor <b>{gram(p.berat)}</b>
          </span>
          {p.nonEmas > 0 && (
            <span>
              Berat bersih <b>{gram(beratBersih(p))}</b>
            </span>
          )}
          <span>
            Kadar <b>{k != null ? persen(k) : '–'}</b>
            {h?.kelas ? ` · ${h.kelas}` : ''}
          </span>
          {k != null && (
            <span>
              Kode SNI <b>{teksSni(k)}</b>
            </span>
          )}
          {!cek && (
            <span>
              Harga/gram <b>{rupiah(h?.perGram)}</b>
            </span>
          )}
          {!cek && (
            <span className="hr-nilai">
              Harga <b>{rupiah(nilai)}</b>
            </span>
          )}
        </div>
        {!!it.parts?.length && (
          <div className="muted hr-sub">
            Termasuk {it.parts.map((pt) => `${pt.nama}${pt.berat != null ? ` (${gram(pt.berat)})` : ''}`).join(', ')}
          </div>
        )}
      </li>
    );
  });
  return (
    <div className="card hasil-ringkas">
      <ul>{rows}</ul>
      {!cek && (
        <div className="hr-total">
          Jumlah harga <b>{rupiah(jumlah)}</b>
        </div>
      )}
    </div>
  );
}

function currentItem(tx: Transaction, phase: Phase): Item | null {
  return tx.items.find((it) => !itemSelesai(it[phase], phase, it.jenis)) ?? tx.items[tx.items.length - 1] ?? null;
}

/** Step 4 without re-measuring: CS reviews the first check, the customer sees its results. */
function Validating({ tx }: { tx: Transaction }) {
  return (
    <>
      <div className="row" style={{ alignItems: 'baseline' }}>
        <h1 className="grow">Emas Anda sedang divalidasi</h1>
        <span className="muted">{tx.items.length} item</span>
      </div>
      <p className="muted">Petugas memeriksa kembali hasil pemeriksaan emas Anda. Mohon tunggu sebentar.</p>
      <h2 className="section-title">Hasil pemeriksaan</h2>
      <HasilRingkas tx={tx} phase="awal" />
      <div style={{ marginTop: 16 }}>
        <Timeline entries={tx.timeline} />
      </div>
    </>
  );
}

function Checking({ tx, live, phase }: { tx: Transaction; live: ReturnType<typeof useCounterLive>; phase: Phase }) {
  const proc = live.xrfProcessing;
  const item = (proc && tx.items.find((i) => i.id === proc.itemId)) || currentItem(tx, phase);
  const p = item?.[phase] ?? null;
  const done = tx.items.filter((it) => itemSelesai(it[phase], phase, it.jenis)).length;
  return (
    <>
      <div className="row" style={{ alignItems: 'baseline' }}>
        <h1 className="grow">{phase === 'awal' ? 'Emas Anda sedang diperiksa' : 'Emas Anda sedang divalidasi'}</h1>
        <span className="muted">
          {tx.items.length} item · {done} selesai
        </span>
      </div>
      {phase === 'validasi' && (
        <p className="muted">Petugas menimbang dan menguji ulang kadar emas Anda. Harga final dihitung dari hasil validasi ini.</p>
      )}
      {item && (
        <CheckSlider pageKey={`${item.id}:${phase}`} weighed={p?.berat != null && !live.weighing}>
          <div className="card">
            <header>
              Foto emas <small>Item {item.no}</small>
            </header>
            <div className="body">
              <CamPanel src={p?.foto ?? live.frames.baki} live={p?.foto ? undefined : { feed: live.feed, cam: 'baki' }} empty="Menunggu foto" />
            </div>
          </div>
          <div className="card">
            <header>
              Timbangan digital <small>{p?.berat != null ? gram(p.berat) : ''}</small>
            </header>
            <div className="body">
              {/* final result only: the photo of the scale at the moment the weight was fixed, and that weight */}
              {p?.berat != null && !live.weighing ? (
                <CamPanel src={p.beratFoto ?? undefined} empty="Berat ditetapkan">
                  <div className="badge">
                    <small>✓ BERAT</small>
                    <b>{gram(p.berat)}</b>
                  </div>
                </CamPanel>
              ) : (
                live.weighing ? <TimbangProses /> : <CamPanel empty="Menunggu uji timbangan dimulai" />
              )}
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
              <XrfReveal cek={tx.jenis === 'cek'} item={item} phase={phase} processing={!!proc && proc.itemId === item.id} since={proc?.itemId === item.id ? proc.startedAt : undefined} />
            </div>
          </div>
          <div className="card">
            <header>
              Timbangan air <small>uji kepadatan emas</small>
            </header>
            <div className="body">
              <AirReveal cek={tx.jenis === 'cek'} item={item} phase={phase} live={live.airLive} feed={live.frames.air ? live.feed : undefined} running={live.airRun?.itemId === item.id && live.airRun.phase === phase} since={live.airRun?.startedAt} />
            </div>
          </div>
        </CheckSlider>
      )}
      <h2 className="section-title">Hasil pemeriksaan</h2>
      <HasilRingkas tx={tx} phase={phase} selectedId={item?.id} />
      <div style={{ marginTop: 16 }}>
        <Timeline entries={tx.timeline} />
      </div>
    </>
  );
}

function Approval({ tx, post }: { tx: Transaction; post: (p: string, b: unknown) => Promise<unknown> | void }) {
  const total = totalTx(tx, 'awal');
  const [signing, setSigning] = useState(false);
  const [batal, setBatal] = useState(false);
  if (signing && !tx.approvedAt) return <OwnershipSign tx={tx} post={post} onBack={() => setSigning(false)} />;
  return (
    <>
      <h1>Hasil pemeriksaan & penawaran</h1>
      <div className="row card-row split">
        <div className="total-card grow">
          <div className="eyebrow">Jumlah harga emas Anda</div>
          <div className="big">{rupiah(total)}</div>
          <div className="sub">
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
                <h2>Apakah Anda setuju menjual dengan harga ini?</h2>
                <p className="muted" style={{ marginTop: 0 }}>Berikutnya Anda menandatangani surat keterangan kepemilikan emas.</p>
                <div className="row">
                  <button className="btn ghost lg" onClick={() => setBatal(true)}>
                    Tidak jadi
                  </button>
                  {batal && <TidakJadi jenis={tx.jenis} onClose={() => setBatal(false)} onSubmit={(b) => post('approve', { setuju: false, ...b })} />}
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
      <HasilRingkas tx={tx} phase="awal" />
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
    <div className="row split letter-row">
      <div className="card grow letter">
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
            {tx.customer.alamat && (
              <>
                <dt>Alamat</dt>
                <dd>{tx.customer.alamat}</dd>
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
      <div className={`card grow ${tx.items.length > 6 ? 'sign-sticky' : ''}`}>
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
            Saya telah membaca dan menyatakan isi surat ini benar.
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
    <div className={`review-grid ${metode}`}>
      <div className="card letter">
        <header>{DOC_TITLE.persetujuan}</header>
        <div className="body" style={{ fontSize: 14, lineHeight: 1.6 }}>
          <dl className="kv">
            <dt>No. transaksi</dt>
            <dd>{tx.no}</dd>
            <dt>Penjual</dt>
            <dd>{tx.customer.nama}</dd>
            <dt>{identitas(tx.customer).label}</dt>
            <dd>{identitas(tx.customer).nomor}</dd>
            {tx.customer.alamat && (
              <>
                <dt>Alamat</dt>
                <dd>{tx.customer.alamat}</dd>
              </>
            )}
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
                  <td className="num">{gram(beratBersih(finalPhase(it)))}</td>
                  <td className="num">{persen(kadarAcuan(finalPhase(it)))}</td>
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
      <div className="review-side">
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
                Uang tunai <b>{rupiah(total)}</b> diserahkan petugas di counter ini setelah divalidasi Head Store. Hitung bersama petugas saat menerimanya.
              </p>
            )}
            <BatasTunai total={total} tunai={metode === 'tunai'} />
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
            <div className="in" style={{ margin: '10px 0', padding: '0 16px', display: 'flex', alignItems: 'center', fontSize: 22, fontWeight: 700, minHeight: 48, letterSpacing: 2 }}>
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
      </div>
      <div className="card review-sign">
        <header>Tanda tangan</header>
        <div className="body">
          <label className="f">Tanda tangan Anda</label>
          <SignaturePad onChange={setSig} />
          <label style={{ display: 'flex', gap: 8, margin: '12px 0', fontSize: 14 }}>
            <input type="checkbox" checked={setuju} onChange={(e) => setSetuju(e.target.checked)} />
            Saya telah membaca dan menyetujui surat persetujuan transaksi ini.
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
  );
}

/** Cek Emas finished: weight & kadar of every item (no price), and where the result was sent. */
function CekSelesai({ tx, post }: { tx: Transaction; post: (p: string, b: unknown) => Promise<unknown> | void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {open && <DocViewer url={tx.hasilUrl!} title="Hasil Cek Emas" onClose={() => setOpen(false)} />}
      <div className="row" style={{ alignItems: 'baseline' }}>
        <h1 className="grow">Pemeriksaan emas Anda selesai</h1>
        <span className="muted">{tx.no}</span>
      </div>
      <div style={{ marginBottom: 16 }}>
        <HasilRingkas tx={tx} phase="awal" />
      </div>
      <div className="row status-row">
        <div className="grow status-col">
          <div className="card">
            <header>Simpan hasil pemeriksaan</header>
            <div className="body">
              <div className="wa-wait" style={{ marginTop: 0 }}>
                <span className="ms" aria-hidden>
                  mark_chat_unread
                </span>
                <div>
                  <b>{tx.waSentAt ? 'Hasil sudah dikirim ke WhatsApp Anda' : 'Hasil dikirim ke WhatsApp Anda'}</b>
                  <div className="muted">{tx.customer.hp ? `Nomor ${tx.customer.hp.replace(/\d(?=\d{4})/g, '•')}` : 'Petugas akan membantu Anda.'}</div>
                </div>
              </div>
              <div className="doc-tiles" style={{ marginTop: 16 }}>
                <div className="doc-tile">
                  <Qr value={location.origin + tx.hasilUrl} size={110} />
                  <b>Hasil Cek Emas</b>
                  <button className="btn ghost sm" onClick={() => setOpen(true)}>
                    <span className="ms" aria-hidden>
                      description
                    </span>{' '}
                    Lihat
                  </button>
                </div>
                {tx.branch.googleReviewUrl && (
                  <div className="doc-tile">
                    <Qr value={tx.branch.googleReviewUrl} size={110} />
                    <b>Ulasan Google Maps</b>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
        <div className="grow status-side">
          <RatingCard tx={tx} post={post} />
          <Timeline entries={tx.timeline} limit={5} />
        </div>
      </div>
    </>
  );
}

/** Step 6 (jual): signed — the Head Store checks the transaction before the money is paid. */
/** Seconds the details (total, rating) show first, and again after the customer taps the graphic. */
const TUNGGU_DETAIL_AWAL = 15;
const TUNGGU_DETAIL_SENTUH = 30;

/**
 * Waiting for the Head Store: the details first (total, rating), then the graphics uploaded by admin pusat
 * (Pengaturan → Materi grafis layar tunggu) full screen, one after another. A tap shows the details again for a while.
 * Without graphics: the details only.
 */
function LayarTunggu({ tx, post, token }: { tx: Transaction; post: (p: string, b: unknown) => Promise<unknown> | void; token: string }) {
  const [materi, setMateri] = useState<Promo[]>([]);
  const [i, setI] = useState(0);
  const [detailSampai, setDetailSampai] = useState(() => Date.now() + TUNGGU_DETAIL_AWAL * 1000);
  const [, setDetik] = useState(0);
  useEffect(() => {
    api<Promo[]>(`/api/display/${encodeURIComponent(token)}/promo?tempat=tunggu`, { auth: false }).then(
      (p) => {
        const list = Array.isArray(p) ? p : [];
        for (const m of list) new Image().src = m.gambarUrl; // no blank screen between graphics
        setMateri(list);
      },
      () => setMateri([]),
    );
  }, [token, tx.id]);
  const detail = !materi.length || Date.now() < detailSampai;
  useEffect(() => {
    if (!detail) return;
    const t = window.setTimeout(() => setDetik((n) => n + 1), Math.max(200, detailSampai - Date.now()));
    return () => clearTimeout(t);
  }, [detail, detailSampai]);
  const m = materi.length ? materi[i % materi.length] : null;
  useEffect(() => {
    if (detail || !m) return;
    const t = window.setTimeout(() => setI((n) => n + 1), m.durasi * 1000);
    return () => clearTimeout(t);
  }, [detail, i, m?.id]);
  if (detail || !m)
    return (
      <>
        <HeadStoreWait tx={tx} post={post} />
        {!!materi.length && (
          <button className="btn ghost tunggu-ke-grafis" onClick={() => setDetailSampai(0)}>
            Tampilkan info Raja Emas
          </button>
        )}
      </>
    );
  return (
    <div className="layar-tunggu" onClick={() => setDetailSampai(Date.now() + TUNGGU_DETAIL_SENTUH * 1000)} role="button" aria-label="Lihat detail transaksi">
      <img key={m.id} src={m.gambarUrl} alt={m.judul} />
      {m.tautan && (
        <div className="layar-tunggu-qr">
          <Qr value={m.tautan} size={110} />
        </div>
      )}
      <div className="layar-tunggu-bar">
        <span className="ms" aria-hidden>
          hourglass_top
        </span>
        <div>
          <b>Transaksi Anda sedang divalidasi Head Store</b>
          <div>{rupiah(totalTx(tx, 'final'))} · sentuh layar untuk melihat detail</div>
        </div>
        {materi.length > 1 && (
          <div className="layar-tunggu-titik">
            {materi.map((x, n) => (
              <i key={x.id} className={n === i % materi.length ? 'on' : ''} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function HeadStoreWait({ tx, post }: { tx: Transaction; post: (p: string, b: unknown) => Promise<unknown> | void }) {
  return (
    <div className="row status-row">
      <div className="grow status-col">
        <div className="card status-card">
          <div className="body">
            <div className="eyebrow">Validasi Head Store</div>
            <h1>Transaksi Anda sedang divalidasi</h1>
            <p className="status-text">Head Store sedang memeriksa transaksi Anda. Mohon tunggu sebentar di counter.</p>
            <div className="total-card">
              <div className="eyebrow">{tx.bank ? 'Akan ditransfer ke rekening Anda' : 'Akan dibayar tunai'}</div>
              <div className="big">{rupiah(totalTx(tx, 'final'))}</div>
              {tx.bank && (
                <div className="sub">
                  ke {tx.bank.bank} •••{tx.bank.norek.slice(-4)} a.n. {tx.bank.atasNama}
                </div>
              )}
            </div>
            <div className="promo-poin">
              <span className="ms" aria-hidden>
                redeem
              </span>
              <div>
                <b>Install Aplikasi Raja Emas Indonesia di Play Store dan App Store</b>
                <div>Dapatkan point dan reward menarik!</div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="grow status-side">
        <RatingCard tx={tx} post={post} />
        <Timeline entries={tx.timeline} limit={5} />
      </div>
    </div>
  );
}

/** Step 7 (jual): validated by the Head Store — transfer by Finance (customer may leave) or cash at the counter. */
function Payment({ tx, post }: { tx: Transaction; post: (p: string, b: unknown) => Promise<unknown> | void }) {
  return (
    <div className="row status-row">
      <div className="grow status-col">
        <div className="card status-card">
          <div className="body">
            <div className="eyebrow">{tx.bank ? 'Menunggu transfer' : 'Pembayaran tunai'}</div>
            <h1>{tx.bank ? 'Dana sedang dalam proses pengiriman' : 'Petugas menyiapkan uang tunai'}</h1>
            <p className="status-text">
              {tx.bank
                ? 'Transaksi Anda sudah divalidasi. Dana sedang dikirim ke rekening Anda.'
                : 'Transaksi sudah divalidasi. Uang tunai dihitung dan diserahkan kepada Anda di counter.'}
            </p>
            <div className="total-card">
              <div className="eyebrow">Total dibayarkan ke Anda</div>
              <div className="big">{rupiah(totalTx(tx, 'final'))}</div>
              <div className="sub">{tx.bank ? `ke ${tx.bank.bank} •••${tx.bank.norek.slice(-4)} a.n. ${tx.bank.atasNama}` : 'dibayar tunai di counter'}</div>
            </div>
            {tx.bank && (
              <div className="wa-wait">
                <span className="ms" aria-hidden>
                  mark_chat_unread
                </span>
                <div>
                  <b>Silakan tunggu notifikasi via WhatsApp</b>
                  <div className="muted">
                    Kami mengirim pemberitahuan ke {tx.customer.hp ? `nomor ${tx.customer.hp.replace(/\d(?=\d{4})/g, '•')}` : 'WhatsApp Anda'} setelah dana ditransfer.
                    Anda boleh meninggalkan counter.
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="grow status-side">
        <RatingCard tx={tx} post={post} />
        <Timeline entries={tx.timeline} limit={5} />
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
        <UlasanGoogle tx={tx} />
      </div>
    );
  return (
    <div className={compact ? '' : 'card'}>
      {!compact && <header>Bagaimana pelayanan kami?</header>}
      <div className={`rating-form ${compact ? 'compact' : 'body'}`}>
        {compact && <div className="rating-judul">Bagaimana pelayanan kami?</div>}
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
            />
            <button className="btn" onClick={() => post('rating', { rating: stars, comment })}>
              Kirim penilaian
            </button>
          </>
        )}
        <UlasanGoogle tx={tx} />
      </div>
    </div>
  );
}

/** QR to the branch's Google review page (or its Maps page), next to the CS rating. */
function UlasanGoogle({ tx }: { tx: Transaction }) {
  const url = tx.branch.googleReviewUrl || tx.branch.mapsUrl;
  if (!url) return null;
  return (
    <div className="rating-ulasan">
      <Qr value={url} size={88} />
      <div>
        <b>
          <span className="ms" aria-hidden>
            map
          </span>{' '}
          Ulas kami di Google Maps
        </b>
        <div className="muted">{tx.branch.googleReviewUrl ? 'Pindai dengan kamera HP untuk memberi ulasan.' : 'Pindai untuk membuka toko kami di Google Maps, lalu beri ulasan.'}</div>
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

interface Promo {
  id: string;
  judul: string;
  teks: string | null;
  gambarUrl: string;
  tautan: string | null;
  durasi: number;
}

/** After a finished transaction: the active promos (admin pusat, Pengaturan) once, then the thank-you page with Maps. */
function PromoLaluSelesai({ tx, token }: { tx: Transaction; token: string }) {
  const kunci = `promo-dilihat-${tx.id}`;
  const [promo, setPromo] = useState<Promo[] | null>(() => (sessionStorage.getItem(kunci) ? [] : null));
  const [i, setI] = useState(0);
  useEffect(() => {
    if (promo) return;
    api<Promo[]>(`/api/display/${encodeURIComponent(token)}/promo`, { auth: false }).then(
      (p) => setPromo(Array.isArray(p) ? p : []),
      () => setPromo([]),
    );
  }, [token, tx.id]);
  const p = promo?.[i];
  const lanjut = () => {
    if (promo && i + 1 < promo.length) setI(i + 1);
    else {
      sessionStorage.setItem(kunci, '1');
      setPromo([]);
    }
  };
  useEffect(() => {
    if (!p) return;
    const t = window.setTimeout(lanjut, p.durasi * 1000);
    return () => clearTimeout(t);
  }, [p?.id]);
  if (promo === null) return null;
  if (!p) return <Finished tx={tx} />;
  return (
    <div className="promo-layar" key={p.id}>
      <div className="promo-gambar">
        <img src={p.gambarUrl} alt={p.judul} />
      </div>
      <div className="promo-info">
        <div className="eyebrow">Promo Raja Emas</div>
        <h2>{p.judul}</h2>
        {p.teks && <p className="muted">{p.teks}</p>}
        {p.tautan && (
          <div className="promo-qr">
            <Qr value={p.tautan} size={120} />
            <span className="muted">Pindai untuk info lengkap</span>
          </div>
        )}
        <div className="promo-bar">
          <span style={{ animationDuration: `${p.durasi}s` }} />
        </div>
        <button className="btn ghost" onClick={lanjut}>
          {promo.length > 1 ? `Lanjut (${i + 1}/${promo.length})` : 'Lanjut'}
          <span className="ms" aria-hidden>
            arrow_forward
          </span>
        </button>
      </div>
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
          : `✓ Dana ${rupiah(totalTx(tx, 'final'))} sudah ${tx.bank ? `ditransfer ke ${tx.bank.bank} •••${tx.bank.norek.slice(-4)}` : 'dibayarkan tunai'}${tx.receivedAt ? ' dan tanda terima sudah Anda tandatangani' : ''}.`}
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
        {(tx.branch.googleReviewUrl || tx.branch.mapsUrl) && (
          <div className="card finish-review">
            <div className="body">
              <div className="doc-tile">
                <Qr value={(tx.branch.googleReviewUrl || tx.branch.mapsUrl)!} size={96} />
                <b>
                  <span className="ms" aria-hidden style={{ fontSize: 18, verticalAlign: -3 }}>
                    map
                  </span>{' '}
                  Google Maps
                </b>
              </div>
              <h3>Puas dengan pelayanan kami?</h3>
              <div className="muted">
                {tx.branch.googleReviewUrl ? 'Pindai untuk memberi ulasan di Google Maps.' : 'Pindai untuk membuka toko kami di Google Maps, lalu beri ulasan.'}
              </div>
            </div>
          </div>
        )}
      </div>
      <div style={{ marginTop: 20, textAlign: 'left' }}>
        <Timeline entries={tx.timeline} limit={30} />
      </div>
    </div>
  );
}
