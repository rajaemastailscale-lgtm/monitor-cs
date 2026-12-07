// Timbangan air in the CS console: CS reads the water scale's own display and types its kadar (Au %) and karat.
// No AI and no camera reading. Each recorded result can be chosen as the kadar for the price (AcuanPicker).
import { useEffect, useState } from 'react';
import { kadar, kadarAcuan, karat, karatAcuan, labelAcuan, perluPilihKadar, persen, type AirReading, type Item, type Phase } from '@rajaemas/shared';
import { api, fmtTime, type CounterLive } from '../../api';
import { RunClock } from '../../components/ui';

type Run = (fn: () => Promise<unknown>, ok?: string) => void;
const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));
const teks = (n: number) => n.toLocaleString('id-ID', { maximumFractionDigits: 2 });
/** Karat of a water-scale result: as typed by CS, else from its kadar. */
export const karatAir = (a: Pick<AirReading, 'kadar' | 'karat'>) => a.karat ?? karat(a.kadar);

export function AirScalePanel({ item, phase, run, cek, live }: { item: Item; phase: Phase; run: Run; cek?: boolean; live: Pick<CounterLive, 'airRun'> }) {
  const airs = item[phase].airs ?? [];
  const chosen = item[phase].acuan;
  const [kadarIn, setKadarIn] = useState('');
  const [karatIn, setKaratIn] = useState('');
  const [simpan, setSimpan] = useState(false);
  // what is typed for one item is never saved on another one
  useEffect(() => {
    setKadarIn('');
    setKaratIn('');
  }, [item.id, phase]);
  const k = num(kadarIn);
  const kt = num(karatIn);
  const kadarOk = k != null && Number.isFinite(k) && k > 0 && k <= 100;
  const karatOk = kt != null && Number.isFinite(kt) && kt > 0 && kt <= 24;
  // karat on the display that does not belong to the kadar typed: probably a typo
  const beda = kadarOk && karatOk && Math.floor(kt! + 1e-9) !== karat(k!);
  const jalan = live.airRun;
  const running = !!jalan && jalan.itemId === item.id && jalan.phase === phase;
  const setUji = (on: boolean) =>
    run(() => api(`/api/items/${item.id}/air-run`, { body: { phase, on } }), on ? `Uji timbangan air item ${item.no} dimulai — tablet pelanggan menampilkan "Sedang Diuji"` : 'Uji timbangan air dibatalkan');
  const kirim = () => {
    if (beda && !confirm(`Kadar ${persen(k)} biasanya ${karat(k)}K, bukan ${teks(kt!)}K. Tetap simpan?`)) return;
    run(async () => {
      setSimpan(true);
      try {
        await api(`/api/items/${item.id}/air`, { body: { phase, from: 'manual', kadar: k, karat: kt } });
        setKadarIn('');
        setKaratIn('');
      } finally {
        setSimpan(false);
      }
    }, `Timbangan air #${airs.length + 1} item ${item.no} disimpan. Pilih di "Kadar untuk ${cek ? 'hasil cek' : 'harga'}"`);
  };

  return (
    <div className="air-panel">
      <div className={`xrf-run ${running ? 'on' : ''}`} style={{ marginTop: 0, marginBottom: 10 }}>
        {running ? (
          <>
            <span className="xrf-run-state">
              <span className="dot" /> Uji timbangan air berjalan <RunClock since={jalan!.startedAt} />
            </span>
            <button type="button" className="btn ghost sm" onClick={() => setUji(false)}>
              ■ Batal
            </button>
          </>
        ) : (
          <button type="button" className="btn gold" onClick={() => setUji(true)}>
            ▶ {airs.length ? 'Uji timbangan air ulang' : 'Mulai uji timbangan air'}
            {jalan ? ` item ${item.no}` : ''}
          </button>
        )}
      </div>
      <p className="muted" style={{ margin: '0 0 10px', fontSize: 13 }}>
        {running ? 'Ukur di timbangan air, lalu isi kadar dan karat sesuai layar alat. Uji selesai saat hasil disimpan.' : 'Tekan Mulai agar tablet pelanggan menampilkan proses uji, lalu isi kadar dan karat sesuai layar alat.'}
      </p>
      <div className="air-manual">
        <div className="row" style={{ gap: 8 }}>
          <label className="grow">
            <span className="f">Kadar Au (%)</span>
            <input className="in" inputMode="decimal" placeholder="mis. 75,2" value={kadarIn} onChange={(e) => setKadarIn(e.target.value)} />
          </label>
          <label className="grow">
            <span className="f">Karat (K)</span>
            <input
              className="in"
              inputMode="decimal"
              placeholder={kadarOk ? `${karat(k!)}` : 'mis. 18'}
              value={karatIn}
              onChange={(e) => setKaratIn(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && kadarOk && karatOk && !simpan && kirim()}
            />
          </label>
        </div>
        {kadarIn.trim() !== '' && !kadarOk && <span className="bad" style={{ fontSize: 13 }}>Kadar harus di antara 0 dan 100%.</span>}
        {karatIn.trim() !== '' && !karatOk && <span className="bad" style={{ fontSize: 13 }}>Karat harus di antara 0 dan 24K.</span>}
        {beda && <span className="bad" style={{ fontSize: 13 }}>Kadar {persen(k)} biasanya {karat(k)}K. Cek lagi layar alat.</span>}
      </div>
      <button className="btn gold air-ambil" disabled={simpan || !kadarOk || !karatOk || airs.length >= 10} onClick={kirim}>
        <span className="ms" aria-hidden>lock</span> {simpan ? 'Menyimpan…' : 'Simpan hasil'}
      </button>
      {airs.map((a, i) => (
        <div key={a.id} className={`air-saved ${chosen?.sumber === 'air' && chosen.id === a.id ? 'on' : ''}`}>
          <span className="pill ok"><span className="ms" aria-hidden style={{ fontSize: 14 }}>lock</span> #{i + 1}</span> <b>{persen(a.kadar)}</b>
          {a.kadar != null && <span className="karat">{teks(karatAir(a)!)}K</span>}
          {chosen?.sumber === 'air' && chosen.id === a.id && <span className="pill live">dipakai untuk {cek ? 'hasil' : 'harga'}</span>}
          <div className="muted" style={{ fontSize: 12, width: '100%' }}>
            {a.sumber === 'manual' ? 'diisi CS' : a.sumber === 'kamera' ? 'dibaca kamera' : 'RS232'} · {fmtTime(a.at)}
          </div>
          <button className="btn ghost sm" onClick={() => confirm(`Batalkan hasil timbangan air #${i + 1}?`) && run(() => api(`/api/items/${item.id}/air`, { body: { phase, hapus: a.id } }), 'Hasil timbangan air dibatalkan')}>
            Batalkan
          </button>
        </div>
      ))}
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
  const opts: { key: string; label: string; sub: string; value: number | null; karat?: number | null; on: boolean; body: object }[] = [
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
      sub: x.sumber === 'manual' ? 'diisi CS' : x.sumber === 'kamera' ? 'kamera' : 'RS232',
      value: x.kadar,
      karat: karatAir(x),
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
              dipakai: <b>{labelAcuan(p)}</b> {persen(k)} ({teks(karatAcuan(p)!)}K)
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
              {o.value != null && <small>{teks(o.karat ?? karat(o.value)!)}K</small>}
            </b>
          </button>
        ))}
        {locked && <div className="muted" style={{ fontSize: 12 }}>Terkunci — fase ini sudah disetujui pelanggan.</div>}
      </div>
    </div>
  );
}
