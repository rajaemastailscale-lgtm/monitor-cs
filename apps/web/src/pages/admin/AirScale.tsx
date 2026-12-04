// Timbangan air (Alfa Mirage / Matsuhaku TWS-153) in the CS console: the device's last measurement
// arrives over RS232 through the edge; CS fixes it for the selected item, or types it when the cable
// sends nothing (weight in air + in water, density, or the Au % on the device's display).
// Without a cable the edge can read the device's display from the water-scale camera: the number
// shown goes into the form with one tap (as weight in air, weight in water or Au %), CS records it.
// With AI on the server the display is read by itself whenever it changes (airAuto.ts): weight or result goes into the right field.
import { useEffect, useRef, useState } from 'react';
import { densitasDariBerat, gram, kadar, kadarAcuan, kadarDariDensitas, karat, labelAcuan, perluPilihKadar, persen, type Item, type Phase, type ScaleRoi } from '@rajaemas/shared';
import { api, fmtTime, type CounterLive } from '../../api';
import { LiveImg, SedangDiperiksa } from '../../components/ui';
import { tandaiDicatat, useBacaOtomatis } from './airAuto';

type Run = (fn: () => Promise<unknown>, ok?: string) => void;
const ALAT: Record<string, string> = { 'alfa-mirage': 'Alfa Mirage', 'tws-153': 'Matsuhaku TWS-153', auto: 'timbangan air' };
type Baca = { id: string | null; berat: number | null; tempat: 'udara' | 'air' | null; densitas: number | null; kadar: number | null; karat: number | null; karatDugaan: boolean; kadarDariKarat: boolean; note: string | null; foto: string };
const KOSONG = { udara: '', air: '', densitas: '', kadar: '' };
const teks = (n: number) => String(n).replace('.', ',');
const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));

export function AirScalePanel({ item, phase, counterId, live, run, cek, ai, roi }: { item: Item; phase: Phase; counterId: string; live: CounterLive; /** AI is configured on the server */ ai?: boolean; /** display area in the camera picture */ roi?: ScaleRoi | null; run: Run; cek?: boolean }) {
  const airs = item[phase].airs ?? [];
  const chosen = item[phase].acuan;
  const d = live.airLive;
  const cam = live.airCam;
  const camFresh = !!cam && cam.value != null && Date.now() - new Date(cam.at).getTime() < 10_000;
  const [manual, setManual] = useState(false);
  const [f, setF] = useState(KOSONG);
  const [dariKamera, setDariKamera] = useState(false);
  const ambil = (field: 'udara' | 'air' | 'kadar') => {
    if (!cam || cam.value == null) return;
    ketik({ ...f, [field]: String(cam.value).replace('.', ','), ...(field === 'kadar' ? {} : { kadar: '', densitas: '' }) });
    setDariKamera(true);
    setBacaId(null); // the number is from the picture of this moment, not from an earlier AI reading
    setManual(true);
  };
  const [baca, setBaca] = useState<{ itemKey: string; r: Baca; isi: string } | null>(null);
  const [bacaId, setBacaId] = useState<string | null>(null); // last successful reading: its picture is the proof
  const [diketik, setDiketik] = useState(false);
  const [gagal, setGagal] = useState<string | null>(null); // why the latest display could not be read
  const fRef = useRef(f);
  fRef.current = f;
  // Numbers read for one item must never be recorded on another one.
  const itemKey = `${item.id}:${phase}`;
  const keyRef = useRef(itemKey);
  useEffect(() => {
    if (keyRef.current === itemKey) return;
    keyRef.current = itemKey;
    kosongkan();
  }, [itemKey]);
  // Weights seen so far; also while a result waits in the form to be recorded. Gold lifted off the scale afterwards
  // must not wipe that result, but a repeated test needs its new weights.
  const kerja = useRef(KOSONG);
  const gen = useRef(0); // changes when the form is taken over: a reading still on its way is then dropped
  const kosongkan = () => {
    gen.current++;
    kerja.current = KOSONG;
    setF(KOSONG);
    setBaca(null);
    setBacaId(null);
    setDariKamera(false);
    setDiketik(false);
    setGagal(null);
  };
  /** Numbers typed or corrected by CS are never overwritten: automatic reading waits until they are recorded or cleared. */
  const ketik = (next: typeof KOSONG) => {
    gen.current++;
    kerja.current = next;
    setF(next);
    setGagal(null);
    const ada = Object.values(next).some((v) => v.trim() !== '');
    setDiketik(ada);
    if (!ada) setBaca(null); // emptied by hand: the display may be read again
  };
  const bacaAi = async () => {
    const g = gen.current;
    let r: Baca;
    try {
      r = await api<Baca>(`/api/counters/${counterId}/air-baca`, { body: {} });
    } catch (e) {
      r = { id: null, berat: null, tempat: null, densitas: null, kadar: null, karat: null, karatDugaan: false, kadarDariKarat: false, note: (e as Error).message, foto: '' };
    }
    if (keyRef.current !== itemKey || gen.current !== g) return true;
    const isi: string[] = [];
    let next = { ...kerja.current };
    if (r.berat != null) {
      // Gold loses about 5-20 % of its weight in water: a weight in that range after the weight in
      // air is the one in water, anything else starts a new measurement.
      const udara = num(next.udara);
      const rasio = udara ? r.berat / udara : 0;
      const diAir = r.tempat ? r.tempat === 'air' : rasio >= 0.75 && rasio <= 0.97;
      next = diAir ? { ...next, air: teks(r.berat) } : { ...KOSONG, udara: teks(r.berat) };
      isi.push(`berat di ${diAir ? 'air' : 'udara'} ${teks(r.berat)} g`);
    }
    const hasil = r.densitas != null || r.kadar != null;
    if (hasil) {
      next = { ...next, densitas: r.densitas != null ? teks(r.densitas) : '', kadar: r.kadar != null ? teks(r.kadar) : '' };
      if (r.densitas != null) isi.push(`densitas ${teks(r.densitas)} g/cm³`);
      if (r.kadar != null) isi.push(`kadar ${persen(r.kadar)}${r.karat != null ? ` (layar: ${teks(r.karat)}K${r.karatDugaan ? ', satuan tidak terbaca' : ''}${r.kadarDariKarat ? '; % tidak terbaca, dihitung dari karat dan bisa selisih ±2%' : ''})` : ''}`);
    }
    const menunggu = !!(fRef.current.kadar || fRef.current.densitas); // a result not recorded yet
    setGagal(isi.length ? null : (r.note ?? 'Layar timbangan air tidak terbaca'));
    if (!isi.length) {
      // A note about an empty display must not hide the numbers already read.
      setBaca((x) => (x?.itemKey === itemKey && x.isi ? x : { itemKey, r, isi: '' }));
      return false;
    }
    kerja.current = next;
    if (menunggu && !hasil) return true;
    setBaca({ itemKey, r, isi: isi.join(' · ') });
    setF(next);
    setBacaId(r.id);
    setDariKamera(true);
    return true;
  };
  const kartu = useRef<HTMLDivElement>(null);
  const otomatis = useBacaOtomatis({
    aktif: !!ai && !!live.frames.air && !diketik,
    counterId,
    feed: live.feed,
    roi: roi ?? null,
    itemKey,
    terisi: !!baca?.isi && baca.itemKey === itemKey,
    kartu,
    baca: bacaAi,
  });
  const rho = num(f.densitas) ?? densitasDariBerat(num(f.udara), num(f.air));
  const preview = num(f.kadar) ?? kadarDariDensitas(rho);
  // Only computed from the two weights while the display that came after them was not read: it may show another kadar.
  const ragu = gagal != null && preview != null && num(f.kadar) == null && num(f.densitas) == null;
  // "Ambil Data" locks what is on the card: the numbers read or typed, else the device's own result (RS232).
  const alatBaru = !!d && !airs.some((x) => x.deviceAt === d.at);
  const [mengambil, setMengambil] = useState(false);
  const ambilData = () => {
    if (ragu && !confirm(`Hasil di layar alat belum terbaca. ${persen(preview)} hanya hitungan dari berat. Tetap ambil?`)) return;
    run(async () => {
      setMengambil(true);
      try {
        gen.current++;
        const body =
          preview != null
            ? { phase, from: dariKamera ? 'kamera' : 'manual', beratUdara: num(f.udara), beratAir: num(f.air), densitas: num(f.densitas), kadar: num(f.kadar), bacaId }
            : { phase, from: 'device' };
        try {
          await api(`/api/items/${item.id}/air`, { body });
        } catch (e) {
          // Proof picture expired: empty the form, so the display is read again with a new picture.
          if ((e as { status?: number }).status === 410 && keyRef.current === itemKey) kosongkan();
          throw e;
        }
        if (preview == null) return;
        tandaiDicatat(counterId);
        if (keyRef.current === itemKey) kosongkan();
        setManual(false);
      } finally {
        setMengambil(false);
      }
    }, `Timbangan air #${airs.length + 1} item ${item.no} dikunci. Pilih di "Kadar untuk ${cek ? 'hasil cek' : 'harga'}"`);
  };
  const terisi = Object.values(f).some((v) => v.trim() !== '');
  const post = (body: object, ok: string) => run(() => api(`/api/items/${item.id}/air`, { body: { phase, ...body } }), ok);

  return (
    <div className="air-panel" ref={kartu}>
      {/* same layout as the digital scale: dark panel, measurement box in the bottom-right corner */}
      <div className="panel air-display has-overlay">
        {/* with a water-scale camera (edge camera "air"): its live picture; the device text goes under it */}
        {live.frames.air ? (
          <LiveImg feed={live.feed} cam="air" alt="Kamera timbangan air" />
        ) : (
          <div className="empty">
          {d ? (
            <>
              <span className="air-display-dev">
                ● {ALAT[d.alat ?? 'auto'] ?? d.alat} · {fmtTime(d.at)}
              </span>
              <span>
                {d.densitas != null && `densitas ${d.densitas.toLocaleString('id-ID')} g/cm³`}
                {d.karat != null && ` · ${d.karat}K`}
                {d.kadar == null && d.densitas != null && ` · ≈ ${persen(kadarDariDensitas(d.densitas))}`}
              </span>
              <span>
                {d.beratUdara != null && `udara ${gram(d.beratUdara)}`}
                {d.beratAir != null && ` · air ${gram(d.beratAir)}`}
              </span>
            </>
          ) : (
            'Belum ada data dari timbangan air. Ukur di alat — hasilnya tampil di sini, atau isi manual.'
          )}
        </div>
        )}
        <div className="overlay">
          {(cam || live.frames.air) && !(alatBaru && Date.now() - new Date(d!.at).getTime() < 120_000) ? (
            // Camera: the numbers are in the picture itself; the box says whether this item is still being measured.
            airs.length && !terisi && !otomatis.membaca ? (
              <div className="badge">
                <small>✓ Pengukuran {airs.length}</small>
                <b>{persen(airs[airs.length - 1].kadar)}</b>
              </div>
            ) : (
              <SedangDiperiksa />
            )
          ) : (
            <div className="badge">
              <small>{d ? (d.kadar != null ? '● KADAR ALAT' : '● DENSITAS') : 'TIMBANGAN AIR'}</small>
              <b>{d ? (d.kadar != null ? persen(d.kadar) : d.densitas != null ? `${d.densitas.toLocaleString('id-ID')} g/cm³` : '–') : '–'}</b>
            </div>
          )}
        </div>
      </div>
      {live.frames.air && d && (
        <div className="air-caption">
          ● {ALAT[d.alat ?? 'auto'] ?? d.alat} · {fmtTime(d.at)}
          {d.densitas != null && ` · densitas ${d.densitas.toLocaleString('id-ID')} g/cm³`}
          {d.beratUdara != null && ` · udara ${gram(d.beratUdara)}`}
          {d.beratAir != null && ` · air ${gram(d.beratAir)}`}
        </div>
      )}
      {terisi && (
        <div className="air-siap">
          <small>{ragu ? 'Hitungan dari berat' : preview != null ? 'Siap diambil' : 'Terbaca'} · item {item.no}</small>
          <b>{preview != null ? `${persen(preview)} (${karat(preview)}K)` : 'Menunggu kadar'}</b>
          <span>
            {[num(f.udara) != null && `udara ${f.udara} g`, num(f.air) != null && `air ${f.air} g`, rho != null && `densitas ${rho.toLocaleString('id-ID')} g/cm³`].filter(Boolean).join(' · ')}
          </span>
          {ragu && <span className="bad" role="alert">Hasil di layar alat belum terbaca ({gagal}). Cocokkan dengan layar, atau isi kadarnya manual.</span>}
          {num(f.udara) != null && num(f.udara)! < 2 && <span className="bad">Di bawah 2 g, batas minimum Alfa Mirage GKS-300: hasil kadar bisa meleset.</span>}
        </div>
      )}
      <button className="btn gold air-ambil" disabled={mengambil || airs.length >= 10 || (preview == null && !alatBaru)} onClick={ambilData}>
        <span className="ms" aria-hidden>lock</span> {mengambil ? 'Mengambil…' : 'Ambil Data'}
      </button>
      {ai && live.frames.air && (
        <div className="air-cam-take">
          <span className="muted" role="status">
            {diketik
              ? 'Baca otomatis berhenti karena angka diisi manual.'
              : otomatis.membaca
                ? '● AI membaca layar…'
                : otomatis.itemLain
                  ? 'Angka di layar ini sudah dibaca untuk item lain. Ukur item ini di alat.'
                  : 'AI membaca otomatis setiap angka di layar berubah.'}
          </span>
          {diketik && (
            <button className="btn ghost sm" onClick={kosongkan}>
              Kosongkan & baca otomatis lagi
            </button>
          )}
          {!diketik && otomatis.itemLain && (
            <button className="btn ghost sm" onClick={otomatis.bacaUntukItemIni}>
              Layar ini milik item {item.no}
            </button>
          )}
          {baca?.itemKey === itemKey && (
            <>
              {baca.r.foto && <img src={baca.r.foto} alt="Gambar yang dibaca AI" style={{ width: '100%', borderRadius: 8 }} />}
              <span>{baca.isi ? <>Terbaca: <b>{baca.isi}</b>. Cocokkan dengan gambar sebelum Ambil Data.</> : baca.r.note}</span>
            </>
          )}
        </div>
      )}
      {cam && (
        <div className="air-cam-take">
          <span className="muted">Angka di layar alat{camFresh && <> <b>{cam.value!.toLocaleString('id-ID', { maximumFractionDigits: 4 })}</b> ({cam.stable ? 'stabil' : 'masih bergerak'})</>} dipakai sebagai:</span>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <button className="btn ghost sm" disabled={!camFresh} onClick={() => ambil('udara')}>
              Berat di udara
            </button>
            <button className="btn ghost sm" disabled={!camFresh} onClick={() => ambil('air')}>
              Berat di air
            </button>
            <button className="btn ghost sm" disabled={!camFresh} onClick={() => ambil('kadar')}>
              Kadar Au %
            </button>
          </div>
          {cam.note && !camFresh && <span className="muted" style={{ fontSize: 12 }}>{cam.note}</span>}
        </div>
      )}
      {d && airs.some((x) => x.deviceAt === d.at) && (
        <div className="muted" style={{ fontSize: 13, marginTop: 8 }}>
          ✓ Hasil alat ini sudah dicatat sebagai #{airs.findIndex((x) => x.deviceAt === d.at) + 1}. Ukur ulang di alat untuk pengukuran berikutnya.
        </div>
      )}
      {airs.map((a, i) => (
        <div key={a.id} className={`air-saved ${chosen?.sumber === 'air' && chosen.id === a.id ? 'on' : ''}`}>
          <span className="pill ok"><span className="ms" aria-hidden style={{ fontSize: 14 }}>lock</span> #{i + 1}</span> <b>{persen(a.kadar)}</b>
          {a.kadar != null && <span className="karat">{karat(a.kadar)}K</span>}
          {chosen?.sumber === 'air' && chosen.id === a.id && <span className="pill live">dipakai untuk {cek ? 'hasil' : 'harga'}</span>}
          <div className="muted" style={{ fontSize: 12, width: '100%' }}>
            {a.densitas != null && `densitas ${a.densitas.toLocaleString('id-ID')} g/cm³ · `}
            {a.kadarDari === 'alat' ? 'kadar dari alat' : 'dihitung dari densitas'} · {a.sumber === 'manual' ? 'input manual' : a.sumber === 'kamera' ? 'dibaca kamera' : 'RS232'} · {fmtTime(a.at)}
          </div>
          <button className="btn ghost sm" onClick={() => confirm(`Batalkan hasil timbangan air #${i + 1}?`) && post({ hapus: a.id }, 'Hasil timbangan air dibatalkan')}>
            Batalkan
          </button>
        </div>
      ))}
      <button className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => setManual((m) => !m)}>
        {manual ? 'Tutup input manual' : 'Isi manual'}
      </button>
      {manual && (
        <div className="air-manual">
          <div className="row" style={{ gap: 8 }}>
            <label className="grow">
              <span className="f">Berat di udara (g)</span>
              <input className="in" inputMode="decimal" value={f.udara} onChange={(e) => ketik({ ...f, udara: e.target.value })} />
            </label>
            <label className="grow">
              <span className="f">Berat di air (g)</span>
              <input className="in" inputMode="decimal" value={f.air} onChange={(e) => ketik({ ...f, air: e.target.value })} />
            </label>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <label className="grow">
              <span className="f">atau densitas (g/cm³)</span>
              <input className="in" inputMode="decimal" value={f.densitas} onChange={(e) => ketik({ ...f, densitas: e.target.value })} />
            </label>
            <label className="grow">
              <span className="f">atau kadar Au % di alat</span>
              <input className="in" inputMode="decimal" value={f.kadar} onChange={(e) => ketik({ ...f, kadar: e.target.value })} />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * CS chooses which single measurement sets the kadar for the price of this item in this phase:
 * one of the XRF points, one of the water-scale readings, or the XRF average (default).
 */
export function AcuanPicker({ item, phase, run, locked, cek }: { item: Item; phase: Phase; run: Run; locked: boolean; cek?: boolean }) {
  const p = item[phase];
  const a = p.acuan ?? null;
  const pick = (body: object) => run(() => api(`/api/items/${item.id}/acuan`, { body: { phase, ...body } }), `Pengukuran untuk ${cek ? 'hasil' : 'harga'} dipilih`);
  const k = kadarAcuan(p);
  const perlu = !locked && perluPilihKadar(p);
  const opts: { key: string; label: string; sub: string; value: number | null; on: boolean; body: object }[] = [
    { key: 'rata', label: 'Rata-rata XRF', sub: `${p.xrf.length} titik`, value: kadar(p), on: a ? a.sumber === 'rata' : !perlu, body: { sumber: 'rata' } },
    ...p.xrf.map((x, i) => ({
      key: x.id,
      label: `XRF titik ${i + 1}`,
      sub: new Date(x.measuredAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
      value: x.au,
      on: a?.sumber === 'xrf' && a.id === x.id,
      body: { sumber: 'xrf', id: x.id },
    })),
    ...(p.airs ?? []).map((x, i) => ({
      key: x.id,
      label: `Timbangan air #${i + 1}`,
      sub: x.densitas != null ? `densitas ${x.densitas.toLocaleString('id-ID')}` : x.sumber === 'manual' ? 'manual' : x.sumber === 'kamera' ? 'kamera' : 'RS232',
      value: x.kadar,
      on: a?.sumber === 'air' && a.id === x.id,
      body: { sumber: 'air', id: x.id },
    })),
  ];
  return (
    <div className={`card acuan-card ${perlu ? 'perlu' : ''}`}>
      <header>
        Kadar untuk {cek ? 'hasil cek' : 'harga'} · item {item.no}
        <small>
          {perlu ? (
            <b className="acuan-perlu">Pilih kadar yang dipakai{p.berat != null ? ' — setelah itu item ini selesai' : ''}</b>
          ) : k != null ? (
            <>
              dipakai: <b>{labelAcuan(p)}</b> {persen(k)} ({karat(k)}K)
            </>
          ) : (
            <b style={{ color: 'var(--bad, #c0392b)' }}>{labelAcuan(p)}</b>
          )}
        </small>
      </header>
      <div className="body acuan-opts">
        {opts.map((o) => (
          <button key={o.key} type="button" className={`acuan-opt ${o.on ? 'on' : ''}`} disabled={locked || o.value == null} onClick={() => !o.on && pick(o.body)}>
            <span className="acuan-radio" aria-hidden />
            <span>
              <b>{o.label}</b>
              <small>{o.sub}</small>
            </span>
            <b className="acuan-val">
              {o.value != null ? persen(o.value) : '–'}
              {o.value != null && <small>{karat(o.value)}K</small>}
            </b>
          </button>
        ))}
        {locked && <div className="muted" style={{ fontSize: 12 }}>Terkunci — fase ini sudah disetujui pelanggan.</div>}
      </div>
    </div>
  );
}
