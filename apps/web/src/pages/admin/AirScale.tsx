// Timbangan air (Alfa Mirage / Matsuhaku TWS-153) in the CS console: the device's last measurement
// arrives over RS232 through the edge; CS fixes it for the selected item, or types it when the cable
// sends nothing (weight in air + in water, density, or the Au % on the device's display).
// Without a cable the edge can read the device's display from the water-scale camera: the number
// shown goes into the form with one tap (as weight in air, weight in water or Au %), CS records it.
import { useState } from 'react';
import { densitasDariBerat, gram, kadar, kadarAcuan, kadarDariDensitas, karat, labelAcuan, persen, type Item, type Phase } from '@rajaemas/shared';
import { api, fmtTime, type CounterLive } from '../../api';
import { LiveImg } from '../../components/ui';

type Run = (fn: () => Promise<unknown>, ok?: string) => void;
const ALAT: Record<string, string> = { 'alfa-mirage': 'Alfa Mirage', 'tws-153': 'Matsuhaku TWS-153', auto: 'timbangan air' };
const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));

export function AirScalePanel({ item, phase, live, run, cek }: { item: Item; phase: Phase; live: CounterLive; run: Run; cek?: boolean }) {
  const airs = item[phase].airs ?? [];
  const chosen = item[phase].acuan;
  const d = live.airLive;
  const cam = live.airCam;
  const camFresh = !!cam && cam.value != null && Date.now() - new Date(cam.at).getTime() < 10_000;
  const [manual, setManual] = useState(false);
  const [f, setF] = useState({ udara: '', air: '', densitas: '', kadar: '' });
  const [dariKamera, setDariKamera] = useState(false);
  const ambil = (field: 'udara' | 'air' | 'kadar') => {
    if (!cam || cam.value == null) return;
    setF((x) => ({ ...x, [field]: String(cam.value).replace('.', ','), ...(field === 'kadar' ? {} : { kadar: '', densitas: '' }) }));
    setDariKamera(true);
    setManual(true);
  };
  const rho = num(f.densitas) ?? densitasDariBerat(num(f.udara), num(f.air));
  const preview = num(f.kadar) ?? kadarDariDensitas(rho);
  const post = (body: object, ok: string) => run(() => api(`/api/items/${item.id}/air`, { body: { phase, ...body } }), ok);

  return (
    <div className="air-panel">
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
          {cam ? (
            <div className="badge">
              <small>{camFresh ? (cam.stable ? '● STABIL · KAMERA' : '● BERGERAK · KAMERA') : 'LAYAR ALAT'}</small>
              <b>{camFresh ? cam.value!.toLocaleString('id-ID', { maximumFractionDigits: 4 }) : '–'}</b>
            </div>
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
      {cam && (
        <div className="air-cam-take">
          <span className="muted">Angka di layar alat dipakai sebagai:</span>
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
      {d && !airs.some((x) => x.deviceAt === d.at) && (
        <button className="btn gold sm" style={{ marginTop: 8 }} onClick={() => post({ from: 'device' }, `Hasil timbangan air ditetapkan untuk item ${item.no}`)}>
          Catat sebagai pengukuran #{airs.length + 1} item {item.no}
        </button>
      )}
      {airs.map((a, i) => (
        <div key={a.id} className={`air-saved ${chosen?.sumber === 'air' && chosen.id === a.id ? 'on' : ''}`}>
          <span className="pill ok">#{i + 1}</span> <b>{persen(a.kadar)}</b>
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
              <input className="in" inputMode="decimal" value={f.udara} onChange={(e) => setF({ ...f, udara: e.target.value })} />
            </label>
            <label className="grow">
              <span className="f">Berat di air (g)</span>
              <input className="in" inputMode="decimal" value={f.air} onChange={(e) => setF({ ...f, air: e.target.value })} />
            </label>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <label className="grow">
              <span className="f">atau densitas (g/cm³)</span>
              <input className="in" inputMode="decimal" value={f.densitas} onChange={(e) => setF({ ...f, densitas: e.target.value })} />
            </label>
            <label className="grow">
              <span className="f">atau kadar Au % di alat</span>
              <input className="in" inputMode="decimal" value={f.kadar} onChange={(e) => setF({ ...f, kadar: e.target.value })} />
            </label>
          </div>
          <div className="muted" style={{ fontSize: 13, margin: '6px 0' }}>
            {rho != null && `Densitas ${rho.toLocaleString('id-ID')} g/cm³ · `}
            {preview != null ? `kadar ≈ ${persen(preview)} (${karat(preview)}K)` : 'Isi salah satu.'}
          </div>
          <button
            className="btn sm"
            disabled={preview == null}
            onClick={() =>
              (post(
                { from: dariKamera ? 'kamera' : 'manual', beratUdara: num(f.udara), beratAir: num(f.air), densitas: num(f.densitas), kadar: num(f.kadar) },
                'Timbangan air dicatat',
              ),
              setF({ udara: '', air: '', densitas: '', kadar: '' }),
              setDariKamera(false))
            }
          >
            Catat pengukuran #{airs.length + 1}
          </button>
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
  const opts: { key: string; label: string; sub: string; value: number | null; on: boolean; body: object }[] = [
    { key: 'rata', label: 'Rata-rata XRF', sub: `${p.xrf.length} titik`, value: kadar(p), on: !a, body: { sumber: 'rata' } },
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
      sub: x.densitas != null ? `densitas ${x.densitas.toLocaleString('id-ID')}` : x.sumber === 'manual' ? 'manual' : 'RS232',
      value: x.kadar,
      on: a?.sumber === 'air' && a.id === x.id,
      body: { sumber: 'air', id: x.id },
    })),
  ];
  return (
    <div className="card acuan-card">
      <header>
        Kadar untuk {cek ? 'hasil cek' : 'harga'} · item {item.no}
        <small>
          {k != null ? (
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
            <b className="acuan-val">{o.value != null ? persen(o.value) : '–'}</b>
          </button>
        ))}
        {locked && <div className="muted" style={{ fontSize: 12 }}>Terkunci — fase ini sudah disetujui pelanggan.</div>}
      </div>
    </div>
  );
}
