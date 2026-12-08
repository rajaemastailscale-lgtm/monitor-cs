// Water scale, CS console only (after CS pressed Mulai): when should the AI look at the display? One call costs money and takes seconds, the camera sends
// up to 20 pictures a second: so only when the picture changed since the last reading and is standing still.
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { ScaleRoi } from '@rajaemas/shared';
import type { FrameFeed } from '../../api';

const W = 320;
const H = 180;
const KOTAK = 8; // px per tile: about one digit segment when the display fills a third of the picture
const BERUBAH = 8; // grey levels (0–255) the most changed tile must differ; camera noise stays around 1–2
const CEK_MS = 700;
const JEDA_MS = 3000; // between two readings
const ULANG_MS = 5000; // an unreadable or not yet stable display is tried again, at most MAKS_ULANG times
const MAKS_ULANG = 2;
const PAKSA_MS = 10_000; // a picture that never stands still (shaking camera, flicker) is read anyway

type Sidik = Float32Array;

/** Grey value of every tile of the display area (or the whole picture when no area is set). */
async function sidik(src: string, roi: ScaleRoi | null): Promise<Sidik | null> {
  const img = new Image();
  img.src = src;
  try {
    await img.decode();
  } catch {
    return null;
  }
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  const r = roi ?? { x: 0, y: 0, w: 1, h: 1 };
  g.drawImage(img, r.x * img.width, r.y * img.height, r.w * img.width, r.h * img.height, 0, 0, W, H);
  const px = g.getImageData(0, 0, W, H).data;
  const kol = W / KOTAK;
  const out = new Float32Array(kol * Math.floor(H / KOTAK));
  for (let i = 0; i < out.length; i++) {
    const x0 = (i % kol) * KOTAK;
    const y0 = Math.floor(i / kol) * KOTAK;
    let s = 0;
    for (let y = y0; y < y0 + KOTAK; y++) for (let x = x0; x < x0 + KOTAK; x++) s += px[(y * W + x) * 4] * 0.3 + px[(y * W + x) * 4 + 1] * 0.59 + px[(y * W + x) * 4 + 2] * 0.11;
    out[i] = s / (KOTAK * KOTAK);
  }
  return out;
}

/** Largest difference of one tile, after taking out a change of the light over the whole picture. */
function beda(a: Sidik, b: Sidik) {
  let rata = 0;
  for (let i = 0; i < a.length; i++) rata += a[i] - b[i];
  rata /= a.length;
  let max = 0;
  for (let i = 0; i < a.length; i++) max = Math.max(max, Math.abs(a[i] - b[i] - rata));
  return max;
}

/** Last display read per counter. Outside React: the panel unmounts between steps, the display does not change. */
interface Terakhir {
  sidik: Sidik;
  itemKey: string;
  dicatat: boolean;
  ok: boolean;
}
const terakhir = new Map<string, Terakhir>();
/** CS recorded the numbers: the same display must not fill the form again. */
export const tandaiDicatat = (counterId: string) => {
  const t = terakhir.get(counterId);
  if (t) t.dicatat = true;
};

export function useBacaOtomatis(o: {
  aktif: boolean;
  counterId: string;
  feed: FrameFeed;
  roi: ScaleRoi | null;
  itemKey: string;
  /** The form already holds a reading of this item. */
  terisi: boolean;
  /** Only while this card is on screen. */
  kartu: RefObject<HTMLElement | null>;
  /** Reads and fills the form; false = the display could not be read. */
  baca: () => Promise<boolean>;
}) {
  const [membaca, setMembaca] = useState(false);
  /** The display still shows what was read for another item and never recorded. */
  const [itemLain, setItemLain] = useState(false);
  const ref = useRef(o);
  ref.current = o;

  useEffect(() => {
    if (!o.aktif) return;
    let berhenti = false;
    let sibuk = false;
    let tampak = false;
    let srcLalu = '';
    let lalu: Sidik | null = null;
    let diam = 0;
    let sejak = 0;
    let boleh = 0;
    let ulang = 0;
    const io = new IntersectionObserver((e) => (tampak = e[e.length - 1].isIntersecting), { rootMargin: '-10px' });
    if (o.kartu.current) io.observe(o.kartu.current);

    const cek = async () => {
      const { feed, roi, itemKey, counterId, terisi } = ref.current;
      const src = feed.latest.air;
      if (sibuk || !tampak || document.hidden || !src) return;
      sibuk = true;
      try {
        // the edge skips repeated pictures: the same one again = standing still
        const s = src === srcLalu && lalu ? lalu : await sidik(src, roi);
        srcLalu = src;
        if (!s || berhenti) return;
        diam = lalu && beda(lalu, s) <= BERUBAH ? diam + 1 : 0;
        lalu = s;
        const t = terakhir.get(counterId);
        const baru = !t || beda(t.sidik, s) > BERUBAH;
        if (baru) {
          sejak ||= Date.now();
          ulang = 0;
          setItemLain(false);
        } else {
          sejak = 0;
          setItemLain(t.itemKey !== itemKey && !t.dicatat && t.ok);
          if (t.dicatat || (t.ok ? t.itemKey !== itemKey || terisi : ulang >= MAKS_ULANG)) return;
        }
        if (Date.now() < boleh || (diam < 2 && !(sejak && Date.now() - sejak > PAKSA_MS))) return;
        if (!baru) ulang++;
        const ini: Terakhir = { sidik: s, itemKey, dicatat: false, ok: true };
        terakhir.set(counterId, ini);
        sejak = 0;
        setMembaca(true);
        ini.ok = await ref.current.baca();
        boleh = Date.now() + (ini.ok ? JEDA_MS : ULANG_MS);
      } finally {
        sibuk = false;
        if (!berhenti) setMembaca(false);
      }
    };
    const timer = setInterval(() => void cek(), CEK_MS);
    return () => {
      berhenti = true;
      clearInterval(timer);
      io.disconnect();
      setMembaca(false);
    };
  }, [o.aktif, o.counterId, o.feed]);

  return {
    membaca,
    itemLain,
    /** Use the display that was read for another item for this one after all. */
    bacaUntukItemIni: () => {
      terakhir.delete(o.counterId);
      setItemLain(false);
    },
  };
}
