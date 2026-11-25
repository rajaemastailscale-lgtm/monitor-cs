import { useEffect, useRef, useState } from 'react';
import { XRF_POINTS, kadar, karat, persen, type Item, type Phase, type TimelineEntry } from '@rajaemas/shared';
import { fmtTime } from '../api';

export const ELEMENT_NAMES: Record<string, string> = { Au: 'Emas', Ag: 'Perak', Cu: 'Tembaga', Zn: 'Seng', Ni: 'Nikel', Pd: 'Paladium', Pt: 'Platina', Cd: 'Kadmium', Fe: 'Besi' };
const ELEMENT_COLORS: Record<string, string> = { Au: '#c9a24a', Ag: '#a9b1bb', Cu: '#c46a3a', Zn: '#7f8fa6' };

/**
 * Customer view of the XRF test. The staff uploads the machine's PDF; the
 * customer only sees the machine analysing and each test point appearing.
 */
export function XrfReveal({ item, phase, processing }: { item: Item | null; phase: Phase; processing: boolean }) {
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
      {analysing && (
        <div className="analysing">
          <span className="dot" /> Mesin XRF sedang menganalisis kandungan logam…
        </div>
      )}
      {!analysing && !visible.length && <div className="muted-dark">Menunggu uji kadar dimulai. Petugas akan menembakkan XRF di beberapa titik.</div>}
      {visible.map((x) => (
        <div key={x.id} className="xrf-point">
          <div className="xrf-head">
            <span>
              Titik {x.pointNo} <small>{fmtTime(x.measuredAt)}</small>
            </span>
            <b>Emas {persen(x.au)}</b>
          </div>
          <div className="stack">
            {Object.entries(x.elements)
              .sort((a, b) => b[1] - a[1])
              .map(([el, v]) => (
                <span key={el} title={`${ELEMENT_NAMES[el] ?? el} ${v}%`} style={{ width: `${v}%`, background: ELEMENT_COLORS[el] ?? '#6f6175' }} />
              ))}
          </div>
          <div className="legend">
            {Object.entries(x.elements)
              .sort((a, b) => b[1] - a[1])
              .slice(0, 4)
              .map(([el, v]) => (
                <span key={el}>
                  <i style={{ background: ELEMENT_COLORS[el] ?? '#6f6175' }} />
                  {ELEMENT_NAMES[el] ?? el} {persen(v)}
                </span>
              ))}
          </div>
        </div>
      ))}
      {k != null && (
        <div className="xrf-result">
          Rata-rata {visible.length} titik: <b>{persen(k)}</b> <span className="karat">{karat(k)}K</span>
        </div>
      )}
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
