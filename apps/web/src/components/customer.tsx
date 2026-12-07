import { useEffect, useRef, useState } from 'react';
import { XRF_POINTS, kadar, kadarAcuan, karat, karatAcuan, persen, type Item, type Phase, type TimelineEntry } from '@rajaemas/shared';
import { fmtTime, type FrameFeed } from '../api';
import { AirProses, SedangDiperiksa } from './ui';

export const ELEMENT_NAMES: Record<string, string> = { Au: 'Emas', Ag: 'Perak', Cu: 'Tembaga', Zn: 'Seng', Ni: 'Nikel', Pd: 'Paladium', Pt: 'Platina', Cd: 'Kadmium', Fe: 'Besi' };
const ELEMENT_COLORS: Record<string, string> = { Au: '#D4AF37', Ag: '#a9b1bb', Cu: '#c46a3a', Zn: '#7f8fa6' };

/**
 * Customer view of the XRF test. The staff uploads the machine's PDF; the
 * customer only sees the machine analysing and each test point appearing.
 */
export function XrfReveal({ item, phase, processing, cek }: { item: Item | null; phase: Phase; processing: boolean; cek?: boolean }) {
  const points = item?.[phase].xrf ?? [];
  const need = XRF_POINTS[phase];
  // Reveal new points one by one so the result feels like it comes off the machine.
  const [shown, setShown] = useState(points.length);
  const itemRef = useRef(item?.id);
  useEffect(() => {
    if (itemRef.current !== item?.id) {
      itemRef.current = item?.id;
      setShown(points.length);
      return;
    }
    if (shown > points.length) setShown(points.length);
    if (shown < points.length) {
      const t = setTimeout(() => setShown((n) => n + 1), 900);
      return () => clearTimeout(t);
    }
  }, [points.length, shown, item?.id]);

  const visible = points.slice(0, shown);
  const done = visible.length >= need && visible.length === points.length;
  const k = done && item ? kadar(item[phase]) : null;
  const analysing = processing || shown < points.length;
  const acuan = item?.[phase].acuan;
  // Kadar typed by CS = the water scale (the only manual kadar): the customer sees that kadar only, no XRF detail.
  if (item && acuan?.sumber === 'air') {
    const ka = kadarAcuan(item[phase]);
    return (
      <div className="xrf-reveal">
        <div className="xrf-result">
          Kadar dari timbangan air: <b>{ka != null ? persen(ka) : '–'}</b> {ka != null && <span className="karat">{karatAcuan(item[phase])?.toLocaleString('id-ID')}K</span>}
        </div>
      </div>
    );
  }

  const chosenXrf = acuan?.sumber === 'xrf' ? acuan.id : null;

  return (
    <div className="xrf-reveal">
      <div className="points" style={{ marginBottom: 14 }}>
        {Array.from({ length: Math.max(need, points.length) }).map((_, i) => (
          <span key={i} style={{ display: 'contents' }}>
            {i > 0 && <span className="bar" />}
            <span className={`pt ${i < visible.length ? 'done' : ''} ${analysing && i === visible.length ? 'pulse' : ''}`}>{i + 1}</span>
          </span>
        ))}
      </div>
      {processing ? (
        <XrfScan point={points.length + 1} />
      ) : (
        analysing && (
          <div className="analysing">
            <span className="dot" /> Mesin XRF sedang menganalisis kandungan logam…
          </div>
        )
      )}
      {!analysing && !visible.length && <div className="muted-dark">Menunggu uji kadar dimulai. Petugas akan menembakkan XRF di beberapa titik.</div>}
      {visible.map((x) => (
        <div key={x.id} className={`xrf-point ${chosenXrf === x.id ? 'chosen' : ''}`}>
          <div className="xrf-head">
            <span>
              Titik {x.pointNo} <small>{fmtTime(x.measuredAt)}</small>
            </span>
            <b>Emas {persen(x.au)}</b>
          </div>
          {chosenXrf === x.id && <div className="air-chosen">✓ dipakai untuk {cek ? 'hasil' : 'harga'}</div>}
          <div className="stack">
            {Object.entries(x.elements)
              .sort((a, b) => b[1] - a[1])
              .map(([el, v]) => (
                <span key={el} title={`${ELEMENT_NAMES[el] ?? el} ${v}%`} style={{ width: `${v}%`, background: ELEMENT_COLORS[el] ?? '#737373' }} />
              ))}
          </div>
          <div className="legend">
            {Object.entries(x.elements)
              .sort((a, b) => b[1] - a[1])
              .slice(0, 4)
              .map(([el, v]) => (
                <span key={el}>
                  <i style={{ background: ELEMENT_COLORS[el] ?? '#737373' }} />
                  {ELEMENT_NAMES[el] ?? el} {persen(v)}
                </span>
              ))}
          </div>
        </div>
      ))}
      {k != null && !chosenXrf && (
        <div className="xrf-result">
          <div className="xrf-rumus">
            Rata-rata {visible.length} titik = ({visible.map((x) => persen(x.au)).join(' + ')}) ÷ {visible.length}
          </div>
          Kadar <b>{persen(k)}</b> <span className="karat">{karat(k)}K</span>{' '}
          <small>dipakai untuk {cek ? 'hasil' : 'harga'}</small>
        </div>
      )}
    </div>
  );
}

const SCAN_ELS = ['Au', 'Ag', 'Cu', 'Zn'];
const SPECTRUM = 28;

/**
 * "Pengecekan XRF" animation while the officer tests the gold: an X-ray reticle with expanding rings
 * and a sweep, a flickering energy spectrum, and the elements being looked for, until the real result
 * arrives (then XrfReveal shows the point). Purely visual: no numbers, so nothing can be mistaken for a result.
 */
export function XrfScan({ point }: { point: number }) {
  const [t, setT] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setT((n) => n + 1), 140);
    return () => clearInterval(id);
  }, []);
  // deterministic pseudo-random per tick so all bars move together without Math.random churn
  const rnd = (i: number) => {
    const x = Math.sin((t + 1) * 12.9898 + i * 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  return (
    <div className="xrf-scan" aria-live="polite">
      <div className="xrf-scan-reticle" aria-hidden>
        <span className="ring r1" />
        <span className="ring r2" />
        <span className="ring r3" />
        <span className="sweep" />
        <span className="cross" />
        <span className="core" />
      </div>
      <div className="xrf-scan-side">
        <div className="xrf-scan-title">
          <span className="dot" /> Sinar-X menganalisis titik {point}…
        </div>
        <div className="xrf-scan-spectrum" aria-hidden>
          {Array.from({ length: SPECTRUM }).map((_, i) => {
            // a travelling wave plus noise — decorative, it does not suggest any element
            const h = Math.min(1, 0.12 + Math.abs(Math.sin(i * 0.45 - t * 0.35)) * 0.55 + rnd(i) * 0.25);
            return <span key={i} style={{ height: `${Math.round(h * 100)}%` }} />;
          })}
        </div>
        <div className="xrf-scan-els">
          {SCAN_ELS.map((el, i) => (
            <span key={el} className={Math.floor(t / 4) % SCAN_ELS.length === i ? 'on' : ''}>
              <i style={{ background: ELEMENT_COLORS[el] ?? '#737373' }} />
              {ELEMENT_NAMES[el]}
            </span>
          ))}
        </div>
        <div className="xrf-scan-note">Hasil tampil di sini begitu alat selesai mengukur.</div>
      </div>
    </div>
  );
}

const ICON: Record<TimelineEntry['kind'], string> = { info: '•', timbang: '⚖', xrf: '◎', koreksi: '!', pelanggan: '✓' };

/** "Yang terjadi pada emas Anda" — every staff action, including corrections. */
export function Timeline({ entries, limit = 8 }: { entries: TimelineEntry[]; limit?: number }) {
  const list = [...entries].reverse().slice(0, limit);
  if (!list.length) return null;
  return (
    <div className="card">
      <header>
        Yang terjadi pada emas Anda <small>tercatat otomatis</small>
      </header>
      <ul className="timeline">
        {list.map((e, i) => (
          <li key={i} className={e.kind}>
            <span className="ic">{ICON[e.kind]}</span>
            <span className="t">{fmtTime(e.at).slice(0, 5)}</span>
            <span className="grow">
              {e.text}
              {e.foto && (
                <>
                  {' '}
                  <a href={e.foto} target="_blank">
                    lihat foto
                  </a>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Customer view of the water-scale test: an animation while it is being measured, then only the photo
 * captured with the result (no weights, density or list of measurements).
 * feed: set while the water-scale camera (edge camera "air") sends pictures.
 */
export function AirReveal({ item, phase, live, feed, running }: { item: Item | null; phase: Phase; live: AirLive | null; feed?: FrameFeed; cek?: boolean; /** CS started the water-scale test of this item */ running?: boolean }) {
  const p = item?.[phase];
  const airs = p?.airs ?? [];
  const chosen = p?.acuan?.sumber === 'air' ? p.acuan.id : null;
  // a device result from the last 2 minutes that is not recorded yet = still being measured
  const fresh = !!live && Date.now() - new Date(live.at).getTime() < 120_000 && !airs.some((a) => a.deviceAt === live.at);
  const shown = airs.find((a) => a.id === chosen) ?? airs.at(-1) ?? null;
  const measuring = fresh || (!shown && !!feed);
  if (running) return <AirProses />;
  return (
    <div className="xrf-reveal air-reveal">
      <div className="panel air-display has-overlay">
        {!measuring && shown?.foto ? (
          <img src={shown.foto} alt="Hasil timbangan air" />
        ) : (
          <div className="empty">{measuring ? 'Emas sedang ditimbang di dalam air' : shown ? 'Pengukuran selesai' : 'Menunggu pengukuran timbangan air.'}</div>
        )}
        <div className="overlay">
          {measuring ? (
            <SedangDiperiksa />
          ) : (
            shown && (
              <div className="badge">
                <small>TIMBANGAN AIR</small>
                <b>✓ Selesai</b>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}

export type AirLive = { densitas: number | null; kadar: number | null; karat: number | null; at: string };
