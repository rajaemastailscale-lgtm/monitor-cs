// Reads the gold scale's 7-segment LCD from the "timbangan" camera, on the edge, without AI.
// A frame takes a few tens of milliseconds, so the weight reaches the console and the customer
// tablet as the display changes (the AI reading on the server took seconds per frame).
//
// Where the display is: found by the edge itself (locateLcd: digit-shaped rows in the whole picture,
// each candidate confirmed by actually reading it), or the area set in the console (scale_roi),
// which then takes precedence. Steps, on that area:
//  1. crop + grayscale + resize to a fixed height;
//  2. adaptive threshold (local mean): glare from the draft shield changes the brightness across
//     the display, a single threshold would lose half the digits. Dark digits on a light LCD and
//     light digits on a dark LED display both work (the minority class is the ink);
//  3. connected parts; parts touching the crop edge (bezel, buttons) and specks are dropped;
//  4. the camera sits at the side: the row tilt and the slant of the digits are measured and undone;
//  5. the tallest row of parts is the digit row; small text (g, icons) is too short to count;
//  6. each digit: the 7 segment areas are sampled and matched to 0-9 ("1" by its narrow width);
//     a small square blob at the bottom between digits is the decimal point; a bar in the middle
//     before the digits is a minus.
// Returns { value, text, note, confidence }. value null = not readable (note says why).
import jpeg from 'jpeg-js';

const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
// 7 also shows with segment f on many scales
const ALT = { 7: ['abcf'], 9: ['abcfg'], 6: ['cdefg'] };
const SEG_KEYS = 'abcdefg';
// Sample areas inside a digit box (x0, y0, x1, y1 as fractions of width/height).
const AREA = {
  a: [0.25, 0.0, 0.75, 0.16],
  b: [0.66, 0.1, 1.0, 0.44],
  c: [0.66, 0.56, 1.0, 0.9],
  d: [0.25, 0.84, 0.75, 1.0],
  e: [0.0, 0.56, 0.34, 0.9],
  f: [0.0, 0.1, 0.34, 0.44],
  g: [0.25, 0.42, 0.75, 0.58],
};

const H_WORK = 140; // working height of the crop in pixels
/** Narrowest digit (in camera pixels) that is still read; narrower ones were misread in the tests. */
const MIN_DIGIT_PX = 11;

/** JPEG → { w, h, gray: Uint8Array } (luma only). */
export function decodeGray(buf) {
  const img = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 256 });
  const { width: w, height: h, data } = img;
  const gray = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = (data[j] * 77 + data[j + 1] * 150 + data[j + 2] * 29) >> 8;
  return { w, h, gray };
}

/**
 * The frame turned clockwise by `rot` (0/90/180/270). A camera beside the scale often sees the
 * display on its side (digits running up the picture); the reader works on upright rows.
 */
const rotCache = new WeakMap();
export function rotateGray(src, rot) {
  if (!rot) return src;
  let byRot = rotCache.get(src);
  if (!byRot) rotCache.set(src, (byRot = new Map()));
  if (byRot.has(rot)) return byRot.get(rot);
  const { w, h, gray } = src;
  const W = rot === 180 ? w : h, H = rot === 180 ? h : w;
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      // clockwise: new (x, y) comes from old (y, h-1-x) for 90, (w-1-x, h-1-y) for 180, (w-1-y, x) for 270
      const sx = rot === 90 ? y : rot === 180 ? w - 1 - x : w - 1 - y;
      const sy = rot === 90 ? h - 1 - x : rot === 180 ? h - 1 - y : x;
      out[y * W + x] = gray[sy * w + sx];
    }
  const r = { w: W, h: H, gray: out };
  byRot.set(rot, r);
  return r;
}

/** An area in the unturned picture (fractions) as an area in the picture turned by `rot`. */
export function rotateRoi(roi, rot) {
  if (!rot) return roi;
  if (rot === 90) return { x: 1 - (roi.y + roi.h), y: roi.x, w: roi.h, h: roi.w, rot };
  if (rot === 180) return { x: 1 - (roi.x + roi.w), y: 1 - (roi.y + roi.h), w: roi.w, h: roi.h, rot };
  return { x: roi.y, y: 1 - (roi.x + roi.w), w: roi.h, h: roi.w, rot };
}

/** Crop the ROI (fractions) with a small margin and resample (bilinear) to H_WORK rows high. */
function cropResize(src, roi) {
  const m = 0.04;
  const x0 = Math.max(0, (roi.x - roi.w * m) * src.w);
  const y0 = Math.max(0, (roi.y - roi.h * m) * src.h);
  const x1 = Math.min(src.w - 1, (roi.x + roi.w * (1 + m)) * src.w);
  const y1 = Math.min(src.h - 1, (roi.y + roi.h * (1 + m)) * src.h);
  const cw = x1 - x0, ch = y1 - y0;
  if (cw < 12 || ch < 8) return null;
  const scale = H_WORK / ch;
  const w = Math.max(8, Math.min(900, Math.round(cw * scale))), h = H_WORK;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const sy = y0 + (y + 0.5) / scale - 0.5;
    const iy = Math.max(0, Math.min(src.h - 2, Math.floor(sy))), fy = Math.min(1, Math.max(0, sy - iy));
    for (let x = 0; x < w; x++) {
      const sx = x0 + (x + 0.5) / scale - 0.5;
      const ix = Math.max(0, Math.min(src.w - 2, Math.floor(sx))), fx = Math.min(1, Math.max(0, sx - ix));
      const p = iy * src.w + ix;
      const top = src.gray[p] * (1 - fx) + src.gray[p + 1] * fx;
      const bot = src.gray[p + src.w] * (1 - fx) + src.gray[p + src.w + 1] * fx;
      out[y * w + x] = top * (1 - fy) + bot * fy;
    }
  }
  return { w, h, gray: out, scale };
}

/** Integral image for fast box means. */
function integral({ w, h, gray }) {
  const I = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += gray[y * w + x];
      I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row;
    }
  }
  return I;
}

/** Ink mask by local mean (window r): dark-on-light, or light-on-dark when that gives less ink. */
function threshold(img) {
  const { w, h, gray } = img;
  const I = integral(img);
  const r = Math.round(h * 0.35);
  const mean = (x, y) => {
    const xa = Math.max(0, x - r), xb = Math.min(w, x + r + 1), ya = Math.max(0, y - r), yb = Math.min(h, y + r + 1);
    return (I[yb * (w + 1) + xb] - I[ya * (w + 1) + xb] - I[yb * (w + 1) + xa] + I[ya * (w + 1) + xa]) / ((xb - xa) * (yb - ya));
  };
  // contrast of the whole crop decides the offset: a flat crop (display off / glare) gives no ink
  let lo = 255, hi = 0;
  for (const g of gray) (g < lo && (lo = g), g > hi && (hi = g));
  const C = Math.max(6, (hi - lo) * 0.12);
  const dark = new Uint8Array(w * h), light = new Uint8Array(w * h);
  let nd = 0, nl = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x, mu = mean(x, y), g = gray[i];
      if (g < mu - C) (dark[i] = 1), nd++;
      else if (g > mu + C) (light[i] = 1), nl++;
    }
  // the class with less ink is usually the digits; both are tried (a wide area around the LCD flips it)
  return { masks: nd <= nl ? [dark, light] : [light, dark], contrast: hi - lo };
}

/** 4-connected parts → { label: Int32Array, parts: [{ n, x0, y0, x1, y1, edge }] }. */
function components(mask, w, h) {
  const label = new Int32Array(w * h).fill(-1);
  const parts = [];
  const stack = new Int32Array(w * h);
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || label[s] >= 0) continue;
    const id = parts.length;
    const p = { n: 0, x0: w, y0: h, x1: 0, y1: 0, edge: false };
    let sp = 0;
    stack[sp++] = s;
    label[s] = id;
    while (sp) {
      const i = stack[--sp], x = i % w, y = (i / w) | 0;
      p.n++;
      if (x < p.x0) p.x0 = x;
      if (x > p.x1) p.x1 = x;
      if (y < p.y0) p.y0 = y;
      if (y > p.y1) p.y1 = y;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) p.edge = true;
      if (x > 0 && mask[i - 1] && label[i - 1] < 0) (label[i - 1] = id), (stack[sp++] = i - 1);
      if (x < w - 1 && mask[i + 1] && label[i + 1] < 0) (label[i + 1] = id), (stack[sp++] = i + 1);
      if (y > 0 && mask[i - w] && label[i - w] < 0) (label[i - w] = id), (stack[sp++] = i - w);
      if (y < h - 1 && mask[i + w] && label[i + w] < 0) (label[i + w] = id), (stack[sp++] = i + w);
    }
    parts.push(p);
  }
  return { label, parts };
}

/** Best shear t for coordinate u' = u - t*v, by the sharpest histogram of u'. */
function bestShear(us, vs, v0, range, step) {
  let best = 0, bestScore = -1;
  for (let t = -range; t <= range + 1e-9; t += step) {
    const hist = new Map();
    for (let i = 0; i < us.length; i++) {
      const k = Math.round(us[i] - t * (vs[i] - v0));
      hist.set(k, (hist.get(k) ?? 0) + 1);
    }
    let score = 0;
    for (const c of hist.values()) score += c * c;
    if (score > bestScore) (bestScore = score), (best = t);
  }
  return best;
}

/** Segment pattern of one digit box on the upright ink image. */
function segmentsOf(img, box) {
  const { w, mask } = img;
  const bw = box.x1 - box.x0 + 1, bh = box.y1 - box.y0 + 1;
  const on = {};
  for (const k of SEG_KEYS) {
    const [fx0, fy0, fx1, fy1] = AREA[k];
    const xa = box.x0 + Math.floor(fx0 * bw), xb = box.x0 + Math.max(Math.floor(fx0 * bw) + 1, Math.ceil(fx1 * bw));
    const ya = box.y0 + Math.floor(fy0 * bh), yb = box.y0 + Math.max(Math.floor(fy0 * bh) + 1, Math.ceil(fy1 * bh));
    let n = 0, t = 0;
    for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) (t++, (n += mask[y * w + x]));
    on[k] = t ? n / t : 0;
  }
  return on;
}

/** Fractions per segment → best digit and how sure (margin to the second best). */
function matchDigit(on) {
  // relative to this digit's strongest segment: a digit dimmed by glare has thin, broken segments
  const top = Math.max(0.25, ...Object.values(on));
  on = Object.fromEntries(Object.entries(on).map(([k, f]) => [k, Math.min(1, f / top)]));
  const cand = [];
  for (const [d, segs] of Object.entries(SEG))
    for (const pat of [segs, ...(ALT[d] ?? [])]) {
      let cost = 0;
      for (const k of SEG_KEYS) {
        const want = pat.includes(k);
        const f = on[k];
        cost += want ? Math.max(0, 0.4 - f) : Math.max(0, f - 0.25);
      }
      cand.push({ d, cost });
    }
  cand.sort((a, b) => a.cost - b.cost);
  const best = cand[0];
  const second = cand.find((c) => c.d !== best.d);
  return { d: best.d, cost: best.cost, margin: (second?.cost ?? 9) - best.cost };
}

/**
 * Reads a frame. `roi` = LCD area (fractions, optional `rot`), `decimals` = digits the scale shows
 * after the point, or null = take them from the point seen on the display (no point seen → no value).
 * Exported pieces are used by the tests.
 */
export function readLcd(input, roi, { decimals = 3, debug = null } = {}) {
  // roi.rot = the area is in the picture turned clockwise by that much (display on its side)
  const src = rotateGray(input.gray ? input : decodeGray(input), roi?.rot ?? 0);
  const img = roi ? cropResize(src, roi) : cropResize(src, { x: 0, y: 0, w: 1, h: 1 });
  if (!img) return { value: null, note: 'Area layar timbangan terlalu kecil' };
  const { w, h } = img;
  const { masks, contrast } = threshold(img);
  if (contrast < 25) return { value: null, note: 'Layar timbangan gelap / silau' };
  let best = null;
  for (const mask of masks) {
    const d = debug ? {} : null;
    const r = readMask(mask, w, h, decimals, d, img.scale);
    const score = (r.value != null ? 2 : 0) + (r.confidence ?? 0);
    if (!best || score > best.score) best = { r, score, d };
  }
  if (debug) Object.assign(debug, { crop: img }, best.d);
  return best.r;
}

/** One polarity of the ink mask → reading. */
function readMask(mask, w, h, decimals, debug, scale) {
  if (debug) debug.mask = { w, h, mask };
  // parts: drop edge parts (bezel), specks and huge blobs (glare)
  const { label, parts } = components(mask, w, h);
  const minArea = Math.max(4, h * h * 0.0008);
  // a digit is narrower than a quarter of a 4+ digit row: longer parts are bezel lines; a part with
  // most of the ink is a shadow or a reflection
  let keep = parts.map((p) => !p.edge && p.n >= minArea && p.y1 - p.y0 < h * 0.95 && p.x1 - p.x0 < w * 0.3);
  // (a blurred digit is one part, so "bigger" is measured against all the ink, not against one segment)
  const inkTotal = parts.reduce((a, p, i) => a + (keep[i] ? p.n : 0), 0);
  keep = keep.map((k, i) => k && parts[i].n <= inkTotal * 0.4);
  const xs = [], ys = [], ids = [];
  for (let i = 0; i < w * h; i++) {
    const l = label[i];
    if (l >= 0 && keep[l]) (xs.push(i % w), ys.push((i / w) | 0), ids.push(l));
  }
  if (xs.length < h) return { value: null, note: 'Angka di layar timbangan tidak terlihat' };

  // undo the camera angle: row tilt first (y' = y - t*x), then the digit slant (x' = x - s*y')
  // measured on segment-sized parts only: long bezel lines and specks would pull the estimate
  const segLike = parts.map((p, i) => keep[i] && p.y1 - p.y0 + 1 <= h * 0.6 && p.x1 - p.x0 + 1 <= w * 0.25);
  const sx = [], sy = [];
  for (let i = 0; i < xs.length; i++) if (segLike[ids[i]]) (sx.push(xs[i]), sy.push(ys[i]));
  const est = sx.length >= h ? [sx, sy] : [xs, ys];
  const cx = w / 2, cy = h / 2;
  const t = bestShear(est[1], est[0], cx, 0.8, 0.02);
  const s = bestShear(est[0], est[1].map((y, i) => y - t * (est[0][i] - cx)), cy, 0.6, 0.02);
  const y1s = ys.map((y, i) => y - t * (xs[i] - cx));
  const x1s = xs.map((x, i) => x - s * (y1s[i] - cy));

  // upright mask
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < x1s.length; i++) {
    if (x1s[i] < minX) minX = x1s[i];
    if (x1s[i] > maxX) maxX = x1s[i];
    if (y1s[i] < minY) minY = y1s[i];
    if (y1s[i] > maxY) maxY = y1s[i];
  }
  const pad = Math.round(h * 0.4); // room around the digits for the dropped-ink check
  const W = Math.ceil(maxX - minX) + 3 + 2 * pad, Hh = Math.ceil(maxY - minY) + 3 + 2 * pad;
  const up = { w: W, h: Hh, mask: new Uint8Array(W * Hh) };
  const partBox = new Map(); // part id → box in upright coordinates
  for (let i = 0; i < x1s.length; i++) {
    const X = Math.round(x1s[i] - minX) + 1 + pad, Y = Math.round(y1s[i] - minY) + 1 + pad;
    up.mask[Y * W + X] = 1;
    const b = partBox.get(ids[i]) ?? { x0: X, y0: Y, x1: X, y1: Y, n: 0 };
    if (X < b.x0) b.x0 = X;
    if (X > b.x1) b.x1 = X;
    if (Y < b.y0) b.y0 = Y;
    if (Y > b.y1) b.y1 = Y;
    b.n++;
    partBox.set(ids[i], b);
  }
  // ink that was dropped (bezel, glare, parts touching the edge), in the same upright coordinates:
  // a digit merged into one of those must not silently disappear (see the check after the digits)
  const dropped = new Uint8Array(W * Hh);
  for (let i = 0; i < w * h; i++) {
    const l = label[i];
    if (l < 0 || keep[l]) continue;
    const x = i % w, y = (i / w) | 0;
    const yy = y - t * (x - cx), xx = x - s * (yy - cy);
    const X = Math.round(xx - minX) + 1 + pad, Y = Math.round(yy - minY) + 1 + pad;
    if (X >= 0 && X < W && Y >= 0 && Y < Hh) dropped[Y * W + X] = 1;
  }
  // close 1-px holes from rounding
  const m2 = up.mask.slice();
  for (let y = 1; y < Hh - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (!m2[i] && ((m2[i - 1] && m2[i + 1]) || (m2[i - W] && m2[i + W]))) up.mask[i] = 1;
    }

  if (debug) debug.up = up;
  // digit row: the row band with the most ink
  const rowInk = new Float64Array(Hh);
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) rowInk[y] += up.mask[y * W + x];
  const rmax = Math.max(...rowInk);
  // runs of inked rows; runs split only by a small gap are merged (a "0" has no middle bar, so its
  // upper and lower halves are separate runs), text above/below is too far or too thin to merge.
  // A narrow column of icons beside the digits (Fujitsu FSR-B: units, battery, stability) keeps
  // every row slightly inked and would join the date/time line above to the weight: a run is cut
  // where its ink drops to a valley (2+ rows under a quarter of the run's typical row).
  const raw = [];
  for (let y = 0; y < Hh; y++) {
    if (rowInk[y] < rmax * 0.04) continue;
    const r = raw.at(-1);
    if (r && y - r.y1 <= 2) r.y1 = y;
    else raw.push({ y0: y, y1: y });
  }
  const runs = [];
  for (const r of raw) {
    const vals = [];
    for (let y = r.y0; y <= r.y1; y++) vals.push(rowInk[y]);
    const typ = [...vals].sort((a, b) => a - b)[Math.floor(vals.length * 0.8)] ?? 0;
    let cur = null, low = 0;
    for (let y = r.y0; y <= r.y1; y++) {
      const v = rowInk[y];
      if (v < typ * 0.25) {
        low++;
        if (low >= 2 && cur) (runs.push(cur), (cur = null));
        continue;
      }
      low = 0;
      if (!cur) cur = { y0: y, y1: y, sum: 0 };
      cur.y1 = y;
      cur.sum += v;
    }
    if (cur) runs.push(cur);
  }
  for (let merged = true; merged; ) {
    merged = false;
    for (let i = 0; i + 1 < runs.length; i++) {
      const a = runs[i], b = runs[i + 1];
      const gap = b.y0 - a.y1 - 1;
      const ha = a.y1 - a.y0 + 1, hb = b.y1 - b.y0 + 1;
      // halves of one digit row are similar in height; a small date/time line is not
      if (gap <= 0.3 * Math.min(ha, hb) + 1 && Math.max(ha, hb) <= Math.min(ha, hb) * 2.2) {
        runs.splice(i, 2, { y0: a.y0, y1: b.y1, sum: a.sum + b.sum });
        merged = true;
        break;
      }
    }
  }
  const band = runs.reduce((m, r) => (!m || r.sum > m.sum ? r : m), null);
  const BH = band.y1 - band.y0 + 1;
  if (BH < 10) return { value: null, note: 'Angka di layar timbangan tidak terlihat' };
  // the weight fills a good part of the area; a thin row of marks in a big area is not it (a few
  // specks left after the digits merged into a reflection read as "6.96" on a real photo)
  if (BH < h * 0.22) return { value: null, note: 'Angka terlalu kecil di area layar — atur area lebih pas di angka' };

  // parts in the band, as boxes
  // (mostly inside the band: a date/time digit touching its top edge is not part of the weight)
  const inBand = [...partBox.values()].filter((b) => Math.min(b.y1, band.y1) - Math.max(b.y0, band.y0) + 1 >= (b.y1 - b.y0 + 1) * 0.6);
  // decimal point candidates: small, squarish, sitting at the bottom of the band
  const isDot = (b) => b.y1 - b.y0 + 1 <= BH * 0.2 && b.x1 - b.x0 + 1 <= BH * 0.2 && b.y0 >= band.y0 + BH * 0.7;
  const dotsC = inBand.filter(isDot);
  const segs = inBand.filter((b) => !isDot(b));
  if (!segs.length) return { value: null, note: 'Angka di layar timbangan tidak terlihat' };

  // digit columns: merge segment boxes whose x ranges overlap (segments of one digit stack vertically)
  segs.sort((a, b) => a.x0 - b.x0);
  const cols = [];
  for (const b of segs) {
    const c = cols.at(-1);
    const overlap = c ? Math.min(c.x1, b.x1) - Math.max(c.x0, b.x0) : -1;
    if (c && overlap >= -BH * 0.03) (c.x0 = Math.min(c.x0, b.x0)), (c.x1 = Math.max(c.x1, b.x1)), (c.y0 = Math.min(c.y0, b.y0)), (c.y1 = Math.max(c.y1, b.y1)), (c.n += b.n);
    else cols.push({ ...b });
  }
  // Two digits printed close together (Fujitsu FSR-B: "26" in 26.36) can touch after the threshold
  // and form one column: a column much wider than a digit is cut at the thinnest point(s) of its
  // ink profile, near where the digit borders are expected.
  // a digit fills the band and does not stick out of it (a stack of icons beside the weight does)
  const isTall = (c) => c.y1 - c.y0 + 1 >= BH * 0.7 && c.y0 >= band.y0 - BH * 0.15 && c.y1 <= band.y1 + BH * 0.15;
  const plain = cols.filter((c) => isTall(c) && c.x1 - c.x0 + 1 <= BH * 0.8).map((c) => c.x1 - c.x0 + 1).sort((a, b) => a - b);
  const refW = Math.max(BH * 0.35, plain.length ? plain[plain.length >> 1] : BH * 0.55);
  const colInk = (x) => {
    let n = 0;
    for (let y = band.y0; y <= band.y1; y++) n += up.mask[y * up.w + x];
    return n;
  };
  const boxOf = (xa, xb) => {
    let y0 = Infinity, y1 = -1, n = 0;
    for (let y = band.y0; y <= band.y1; y++)
      for (let x = xa; x <= xb; x++)
        if (up.mask[y * up.w + x]) (n++, y < y0 && (y0 = y), y > y1 && (y1 = y));
    return n ? { x0: xa, x1: xb, y0, y1, n } : null;
  };
  for (let i = 0; i < cols.length; i++) {
    const c = cols[i], cw = c.x1 - c.x0 + 1;
    if (!isTall(c) || cw < refW * 1.6) continue;
    const k = Math.max(2, Math.round(cw / refW));
    const cuts = [];
    for (let j = 1; j < k; j++) {
      const ex = Math.round(c.x0 + (j * cw) / k), r = Math.round(refW * 0.3);
      let best = ex, bestV = Infinity;
      for (let x = Math.max(c.x0 + 1, ex - r); x <= Math.min(c.x1 - 1, ex + r); x++) {
        const v = colInk(x);
        if (v < bestV) (bestV = v), (best = x);
      }
      cuts.push(best);
    }
    const pieces = [];
    let xa = c.x0;
    for (const x of [...cuts, c.x1 + 1]) {
      const b = boxOf(xa, x - 1);
      if (b) pieces.push(b);
      xa = x + 1;
    }
    // every piece must be digit-wide and full height; otherwise this is not two digits side by side
    // (a blurred digit merged with the point split into "6" + "1" read 0.002 as 61.002)
    if (pieces.length !== k || pieces.some((b) => b.x1 - b.x0 + 1 < refW * 0.6 || !isTall(b))) continue;
    cols.splice(i, 1, ...pieces);
    i += pieces.length - 1;
  }
  // digits are (nearly) as tall as the band; shorter columns are units/icons, or a minus
  const tall = cols.filter(isTall);
  if (debug) (debug.band = band), (debug.cols = tall);
  if (!tall.length) return { value: null, note: 'Angka di layar timbangan tidak terlihat' };
  const fullW = Math.max(...tall.map((c) => c.x1 - c.x0 + 1));
  // too few camera pixels per digit (steep angle, far camera, low resolution): segments blur into
  // each other and digits can be misread, so it is not read at all
  if (fullW / scale < MIN_DIGIT_PX) return { value: null, note: 'Angka terlalu kecil di kamera — dekatkan / luruskan kamera timbangan' };
  const first = tall[0], last = tall.at(-1);
  const minus = cols.some(
    (c) => c.x1 < first.x0 && first.x0 - c.x1 < fullW * 1.5 && c.y1 - c.y0 + 1 <= BH * 0.25 && c.y0 > band.y0 + BH * 0.3 && c.y1 < band.y0 + BH * 0.7 && c.x1 - c.x0 + 1 >= fullW * 0.4,
  );
  // The date ("26-12-01") and clock ("14:19:09") rows look like a weight to everything above: a dash
  // (a short bar at mid height) or a colon (two small dots stacked) between digits means it is not
  // the weight (seen on the Orange Pi: the clock row read and decimals learned from it).
  const midOf = (c) => ((c.y0 + c.y1) / 2 - band.y0) / BH;
  const dash = cols.some(
    (c) => !isTall(c) && c.x0 > first.x0 && c.x1 < last.x1 && c.y1 - c.y0 + 1 <= BH * 0.3 && midOf(c) > 0.3 && midOf(c) < 0.7 && c.x1 - c.x0 + 1 >= fullW * 0.25,
  );
  const small = inBand.filter((b) => b.y1 - b.y0 + 1 <= BH * 0.25 && b.x1 - b.x0 + 1 <= fullW * 0.35 && b.x0 > first.x0 && b.x1 < last.x1);
  const colon = small.some((a) => midOf(a) < 0.5 && small.some((b) => b !== a && midOf(b) >= 0.5 && midOf(b) < 0.85 && Math.min(a.x1, b.x1) >= Math.max(a.x0, b.x0) - 2));
  if (dash || colon) return { value: null, note: 'Yang terbaca tanggal/jam, bukan angka berat', text: '?' };

  // safety: a digit lost in the threshold must not turn 12.304 into 1.304. The right edges of the
  // digits (where "1" also sits) are evenly spaced; a gap of two pitches = a missing digit. Ink that
  // is neither a digit, the point nor the minus, inside or just before the row = a broken digit.
  const avgN = tall.reduce((a, c) => a + c.n, 0) / tall.length;
  if (tall.length >= 3) {
    const steps = tall.slice(1).map((c, i) => c.x1 - tall[i].x1).sort((a, b) => a - b);
    const pitch = steps[steps.length >> 1];
    if (steps.at(-1) > pitch * 1.6) return { value: null, note: 'Layar timbangan tidak terbaca', text: '?' };
  }
  const stray = cols.some(
    (c) => !tall.includes(c) && c.n > avgN * 0.25 && c.x1 > first.x0 - fullW && c.x0 < last.x1 && c.y1 - c.y0 + 1 > BH * 0.3,
  );
  if (stray) return { value: null, note: 'Layar timbangan tidak terbaca', text: '?' };

  // decimal point: a dot between two digits (not inside a digit column, not after the last one)
  // a point is isolated: nothing else inked right around it (a short bottom bar piece of a digit
  // always touches the digit's side bars within a segment gap); it may sit under the empty
  // lower-left of a "7", so it is not required to fall between the digit columns
  const gap = Math.max(2, Math.round(BH * 0.05));
  const dots = dotsC.filter((b) => {
    const mx = (b.x0 + b.x1) / 2;
    if (!(mx > first.x0 + fullW * 0.3 && mx < last.x0 + 1)) return false;
    let n = 0;
    for (let y = Math.max(0, b.y0 - Math.max(3, Math.round(BH * 0.15))); y <= Math.min(up.h - 1, b.y1 + gap); y++)
      for (let x = Math.max(0, b.x0 - gap); x <= Math.min(up.w - 1, b.x1 + gap); x++)
        if (up.mask[y * up.w + x] && !(x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1)) n++;
    return n <= b.n * 0.15;
  });
  // looser "is there a point at all" for finding the display (locateLcd): a small blob at the bottom
  // of the row lying in a gap between two digits, isolated or not. A printed number or a row of
  // knobs has none.
  let dotHint =
    dots.length > 0 ||
    dotsC.some((b) => {
      const mx = (b.x0 + b.x1) / 2;
      return tall.some((c, i) => i + 1 < tall.length && mx > c.x1 - fullW * 0.15 && mx < tall[i + 1].x0 + fullW * 0.15);
    });
  // no isolated point, but exactly one point-sized blob sitting in a gap between two digits: that is
  // the point (it can sit close to a digit at an angle, which fails the isolation test)
  if (!dots.length) {
    const inGap = dotsC.filter((b) => {
      const mx = (b.x0 + b.x1) / 2;
      return tall.some((c, i) => i + 1 < tall.length && mx > c.x1 - fullW * 0.08 && mx < tall[i + 1].x0 + fullW * 0.08);
    });
    if (inGap.length === 1) dots.push(inGap[0]);
  }
  // A point printed right against a digit (Fujitsu FSR-B: "26.36", the point touches the 6) is part
  // of that digit's ink: a small lump in the bottom rows sticking out beyond the digit's body (its
  // extent over the upper 72% of the row, top bar included), toward the next digit.
  if (!dots.length && tall.length >= 2) {
    const yMidB = band.y0 + Math.round(BH * 0.72), yBot0 = band.y0 + Math.round(BH * 0.78), yBot1 = Math.min(up.h - 1, band.y1 + Math.round(BH * 0.08));
    const extent = (xa, xb, ya, yb) => {
      let lo = Infinity, hi = -1;
      for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) if (up.mask[y * up.w + x]) (x < lo && (lo = x), x > hi && (hi = x));
      return [lo, hi];
    };
    const lump = (xa, xb) => {
      let n = 0, x0 = Infinity, x1 = -1, y0 = Infinity, y1 = -1;
      for (let y = yBot0; y <= yBot1; y++)
        for (let x = Math.max(0, xa); x <= Math.min(up.w - 1, xb); x++)
          if (up.mask[y * up.w + x]) (n++, x < x0 && (x0 = x), x > x1 && (x1 = x), y < y0 && (y0 = y), y > y1 && (y1 = y));
      if (!n) return null;
      const okSize = x1 - x0 + 1 <= fullW * 0.35 && y1 - y0 + 1 <= BH * 0.3 && n >= Math.max(4, (BH * 0.05) ** 2);
      return okSize ? { x0, x1, y0, y1, n } : null;
    };
    const fused = [];
    for (let i = 0; i + 1 < tall.length; i++) {
      const A = tall[i], B = tall[i + 1];
      const [, aR] = extent(A.x0, A.x1, band.y0, yMidB);
      const [bL] = extent(B.x0, B.x1, band.y0, yMidB);
      const l = aR >= 0 && bL < Infinity ? lump(aR + 2, bL - 2) : null;
      if (l) fused.push({ ...l, after: i });
    }
    if (fused.length === 1) (dots.push(fused[0]), (dotHint = true));
  }
  // the point sits close to the next digit's bottom bar: take it out before sampling segments
  for (const b of dots) for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) up.mask[y * up.w + x] = 0;
  // dropped ink where the digit before the first or after the last one would be = a lost digit.
  // Counted per column: a column inked over most of the digit row but not above/below it is part of
  // a digit; a bezel line runs on past the row and is ignored
  const cover = (x, ya, yb) => {
    let n = 0, t2 = 0;
    for (let y = Math.max(0, Math.round(ya)); y <= Math.min(Hh - 1, Math.round(yb)); y++) (t2++, (n += dropped[y * W + x]));
    return t2 ? n / t2 : 0;
  };
  const lostAt = (xa, xb) => {
    let cols2 = 0;
    for (let x = Math.max(0, Math.round(xa)); x <= Math.min(W - 1, Math.round(xb)); x++) {
      if (cover(x, band.y0 + BH * 0.1, band.y1 - BH * 0.1) < 0.3) continue;
      const out = Math.max(cover(x, band.y0 - BH * 0.3, band.y0 - BH * 0.08), cover(x, band.y1 + BH * 0.08, band.y1 + BH * 0.3));
      if (out < 0.5) cols2++;
    }
    return cols2;
  };
  const minCols = Math.max(2, Math.round(fullW * 0.12));
  if (lostAt(first.x0 - fullW * 1.1, first.x0 - 1) >= minCols || lostAt(last.x1 + 1, last.x1 + fullW * 1.1) >= minCols)
    return { value: null, note: 'Layar timbangan tidak terbaca — pastikan seluruh angka di dalam area layar', text: '?' };
  let text = '';
  let worst = 9;
  for (const [ci, c] of tall.entries()) {
    const cw = c.x1 - c.x0 + 1;
    let d;
    if (cw < fullW * 0.5) {
      // a "1" is the right half of a digit cell: it never sits right against the digit before it.
      // A narrow bar touching its neighbour is a piece of that digit (blurred "0" read as "6" + "1").
      if (ci > 0 && c.x0 - tall[ci - 1].x1 < fullW * 0.3) return { value: null, note: 'Layar timbangan tidak terbaca', text: text + '?' };
      d = '1';
    } else {
      const box = { x0: c.x0, x1: c.x1, y0: band.y0, y1: band.y1 };
      const mt = matchDigit(segmentsOf(up, box));
      if (mt.cost > 0.9) return { value: null, note: 'Layar timbangan tidak terbaca', text: text + '?' };
      worst = Math.min(worst, mt.margin);
      d = mt.d;
    }
    text += d;
  }
  if (dots.length > 1) return { value: null, note: 'Layar timbangan tidak terbaca', text };
  if (dots.length === 1) {
    const mx = (dots[0].x0 + dots[0].x1) / 2;
    const k = dots[0].after != null ? dots[0].after + 1 : tall.filter((c) => c.x1 < mx).length;
    text = text.slice(0, k) + '.' + text.slice(k);
  } else if (decimals == null) {
    return { value: null, note: 'Titik desimal di layar timbangan tidak terlihat', text, dotHint };
  } else if (decimals > 0 && text.length > decimals) {
    // dot not seen (glare/too small): the scale always shows `decimals` digits after it
    text = text.slice(0, -decimals) + '.' + text.slice(-decimals);
  }
  const dec = text.includes('.') ? text.split('.')[1].length : 0;
  if (decimals != null && decimals > 0 && dec !== decimals) return { value: null, note: 'Layar timbangan tidak terbaca', text };
  if (decimals == null && !(dec >= 1 && dec <= 4)) return { value: null, note: 'Layar timbangan tidak terbaca', text };
  if (minus) return { value: null, note: 'Timbangan menunjukkan angka minus — tekan TARE/ZERO', text: '-' + text };
  const value = Number(text);
  if (!Number.isFinite(value) || value >= 100_000) return { value: null, note: 'Layar timbangan tidak terbaca', text };
  // confidence: how far the least clear digit is from its nearest other digit (0..1)
  const confidence = Math.max(0, Math.min(1, worst === 9 ? 1 : worst / 0.6));
  if (confidence < 0.08) return { value: null, note: 'Layar timbangan tidak terbaca', text };
  return { value: Math.round(value * 1000) / 1000, text, confidence, dot: dots.length === 1, dotHint, decimals: dec, digits: tall.length, aspect: BH / fullW, rowPx: BH / scale, shear: { row: t, slant: s } };
}

// ---------------------------------------------------------------------------------------------
// Finding the display without a console area: the whole picture is searched for rows of
// digit-shaped ink, and every candidate row is confirmed by reading it with readLcd. Only a
// reading with a visible decimal point counts (a scale always shows one; a printed model number
// such as "1200" on the case never has one), so a label or a sticker is not taken for the display.

/** Box-average downscale of the gray frame to at most `maxW` wide. */
function downscale(src, maxW) {
  const f = Math.max(1, Math.ceil(src.w / maxW));
  const w = Math.floor(src.w / f), h = Math.floor(src.h / f);
  const gray = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let dy = 0; dy < f; dy++) {
        const row = (y * f + dy) * src.w + x * f;
        for (let dx = 0; dx < f; dx++) sum += src.gray[row + dx];
      }
      gray[y * w + x] = sum / (f * f);
    }
  return { w, h, gray, f };
}

/** Ink masks (dark and light) by local mean with window r. */
function localMasks(img, r) {
  const { w, h, gray } = img;
  const I = integral(img);
  const dark = new Uint8Array(w * h), light = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const ya = Math.max(0, y - r), yb = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const xa = Math.max(0, x - r), xb = Math.min(w, x + r + 1);
      const sum = I[yb * (w + 1) + xb] - I[ya * (w + 1) + xb] - I[yb * (w + 1) + xa] + I[ya * (w + 1) + xa];
      const mu = sum / ((xb - xa) * (yb - ya));
      const g = gray[y * w + x];
      if (g < mu - 14) dark[y * w + x] = 1;
      else if (g > mu + 14) light[y * w + x] = 1;
    }
  }
  return [dark, light];
}

/** 3×3 dilation: joins the segments of one 7-segment digit into one part. */
function dilate(mask, w, h) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Y = y + dy;
          if (X >= 0 && Y >= 0 && X < w && Y < h) out[Y * w + X] = 1;
        }
    }
  return out;
}

/** Candidate display rows (boxes in small-image pixels), most promising first. */
function candidateRows(small) {
  const { w, h } = small;
  const out = [];
  for (const r of [Math.max(4, Math.round(Math.min(w, h) * 0.04)), Math.max(6, Math.round(Math.min(w, h) * 0.09))])
    for (const raw of localMasks(small, r)) {
      const mask = dilate(raw, w, h);
      const { parts } = components(mask, w, h);
      // digit-sized parts: 3–45 % of the picture height, not a long line, not touching the border
      const digits = parts
        .map((p) => ({ ...p, pw: p.x1 - p.x0 + 1, ph: p.y1 - p.y0 + 1 }))
        .filter((p) => !p.edge && p.ph >= Math.max(6, h * 0.03) && p.ph <= h * 0.45 && p.pw <= w * 0.6 && p.pw >= 2 && p.n >= p.pw * p.ph * 0.12);
      // rows: neighbours of similar height, side by side (union-find on close pairs)
      const parent = digits.map((_, i) => i);
      const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
      digits.sort((a, b) => a.x0 - b.x0);
      for (let i = 0; i < digits.length; i++)
        for (let j = i + 1; j < digits.length; j++) {
          const a = digits[i], b = digits[j];
          const H = Math.max(a.ph, b.ph);
          if (b.x0 - a.x1 > H * 1.6) break;
          const ratio = Math.min(a.ph, b.ph) / H;
          const dy = Math.abs((a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2);
          if (ratio >= 0.55 && dy <= H * 0.45) parent[find(j)] = find(i);
        }
      const groups = new Map();
      digits.forEach((d, i) => {
        const k = find(i);
        const g = groups.get(k) ?? { x0: w, y0: h, x1: 0, y1: 0, n: 0, hs: [] };
        g.x0 = Math.min(g.x0, d.x0);
        g.y0 = Math.min(g.y0, d.y0);
        g.x1 = Math.max(g.x1, d.x1);
        g.y1 = Math.max(g.y1, d.y1);
        g.n++;
        g.hs.push(d.ph);
        groups.set(k, g);
      });
      for (const g of groups.values()) {
        const gh = Math.max(...g.hs), gw = g.x1 - g.x0 + 1;
        // a display row: 3+ digit parts, or one wide part (digits merged by the dilation)
        if (g.n < 3 && gw < gh * 1.8) continue;
        if (gw > w * 0.9) continue;
        out.push({ ...g, rowH: gh, score: Math.min(g.n, 6) * 10 + gh });
      }
    }
  // drop near-duplicates (same row from several masks), best first
  out.sort((a, b) => b.score - a.score);
  const uniq = [];
  for (const c of out) {
    const dup = uniq.some((u) => {
      const ix = Math.max(0, Math.min(u.x1, c.x1) - Math.max(u.x0, c.x0)), iy = Math.max(0, Math.min(u.y1, c.y1) - Math.max(u.y0, c.y0));
      const inter = ix * iy, area = (c.x1 - c.x0) * (c.y1 - c.y0) || 1;
      return inter / area > 0.7;
    });
    if (!dup) uniq.push(c);
  }
  return uniq;
}

/**
 * Finds the scale display in a whole camera picture. Returns { roi (fractions), reading } for the
 * best confirmed candidate, or null. A few hundred ms on an Orange Pi; run it now and then, not on
 * every frame.
 */
export function locateLcd(input, { decimals = 3, maxCandidates = 8, rotations = [0, 90, 270, 180] } = {}) {
  const src0 = input.gray ? input : decodeGray(input);
  let best = null;
  for (const rot of rotations) {
    const r = locateIn(rotateGray(src0, rot), rot, decimals, maxCandidates);
    if (r && (!best || r.score > best.score)) best = r;
  }
  return best && { roi: best.roi, reading: best.reading };
}

/** Exact crop of a gray picture (box in pixels of `src`), no scaling. */
function cropGray(src, x0, y0, x1, y1) {
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
  x1 = Math.min(src.w, Math.ceil(x1)); y1 = Math.min(src.h, Math.ceil(y1));
  const w = x1 - x0, h = y1 - y0;
  const gray = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) gray.set(src.gray.subarray((y0 + y) * src.w + x0, (y0 + y) * src.w + x0 + w), y * w);
  return { w, h, gray };
}

function locateIn(src, rot, decimals, maxCandidates, depth = 0) {
  const small = downscale(src, 480);
  const cands = candidateRows(small).slice(0, maxCandidates);
  let best = null;
  // A box much larger than its digits (a whole device panel: display + keys + labels, or a camera
  // further away) is searched again inside, at a higher resolution. Seen on the Alfa Mirage GKS-300:
  // its small slanted digits merge with the "Gold" text and the keys into one block.
  const inside = (c) => {
    if (depth > 0) return null;
    const f = src.w / small.w;
    const x0 = c.x0 * f, y0 = c.y0 * f, x1 = (c.x1 + 1) * f, y1 = (c.y1 + 1) * f;
    const padX = (x1 - x0) * 0.06, padY = (y1 - y0) * 0.12;
    const sub = cropGray(src, x0 - padX, y0 - padY, x1 + padX, y1 + padY);
    if (sub.w < 40 || sub.h < 16 || sub.w * sub.h > src.w * src.h * 0.8) return null;
    const r = locateIn(sub, rot, decimals, maxCandidates, depth + 1);
    if (!r) return null;
    const ox = Math.max(0, Math.floor(x0 - padX)), oy = Math.max(0, Math.floor(y0 - padY));
    const found = { x: (ox + r.roi.x * sub.w) / src.w, y: (oy + r.roi.y * sub.h) / src.h, w: (r.roi.w * sub.w) / src.w, h: (r.roi.h * sub.h) / src.h };
    // The box found in the crop is read again in the whole picture, as the per-frame reader will.
    // Small displays carry text or a unit letter right above/below the digits ("Gold", the "g"
    // descender): try the box a little tighter and keep the first that reads with a point and
    // 2–3 decimals (a gold scale's weight).
    let best2 = null;
    for (const [top, bottom, side] of [[0, 0, 0], [0.1, 0.25, 0], [0.12, 0.35, 0.05], [0.2, 0.2, 0], [0.05, 0.4, 0.08], [0.25, 0.3, 0.05]]) {
      const roi = { x: found.x + found.w * side, y: found.y + found.h * top, w: found.w * (1 - 2 * side), h: found.h * (1 - top - bottom), ...(rot ? { rot } : {}) };
      let rr;
      try {
        rr = readLcd(src, { ...roi, rot: 0 }, { decimals });
      } catch {
        continue;
      }
      if (rr.value == null || !rr.dotHint || !(rr.decimals >= 2 && rr.decimals <= 3)) continue;
      // score in the whole picture: digit height relative to the full frame
      const score = (rr.rowPx / src.h) * 10 + (rr.confidence ?? 0) + Math.min(rr.digits ?? 0, 6) * 0.05;
      best2 = { roi, reading: rr, score };
      break;
    }
    return best2;
  };
  for (const c of cands) {
    // room around the digits: a little above/below, a digit's width left/right (camera at the side)
    const padX = c.rowH * 0.7, padY = c.rowH * 0.35;
    const x0 = Math.max(0, c.x0 - padX), y0 = Math.max(0, c.y0 - padY);
    const x1 = Math.min(small.w, c.x1 + 1 + padX), y1 = Math.min(small.h, c.y1 + 1 + padY);
    const roi = { x: x0 / small.w, y: y0 / small.h, w: (x1 - x0) / small.w, h: (y1 - y0) / small.h, ...(rot ? { rot } : {}) };
    let r;
    try {
      r = readLcd(src, { ...roi, rot: 0 }, { decimals });
    } catch {
      continue;
    }
    if (r.value == null && /terlalu kecil|tidak terlihat/.test(r.note ?? '')) {
      const deeper = inside(c);
      if (deeper && (!best || deeper.score > best.score)) best = deeper;
      continue;
    }
    // a display reading: a point seen, and digit-shaped columns (a 7-segment digit is ~1.4–2.6× as
    // tall as wide; round knobs are ~1×)
    if (r.value == null || !r.dotHint || !(r.aspect >= 1.3 && r.aspect <= 3)) continue;
    // a gold scale shows at least 2 decimals (0.01 g); "17.6" found in the clutter is not the weight
    if ((r.decimals ?? 0) < 2) continue;
    // the digit row fills a good part of the box (a box as wide as the picture around a few marks is not a display)
    if (r.rowPx < roi.h * src.h * 0.3) continue;
    // a box that cut a digit off ("105.72" read as "5.72") must not win: read again with more room on
    // both sides. More digits there → that box is the display; unreadable there → not trusted.
    const wide = (k) => {
      const ex = c.rowH * k;
      const xa = Math.max(0, x0 - ex), xb = Math.min(small.w, x1 + ex);
      return { x: xa / small.w, y: roi.y, w: (xb - xa) / small.w, h: roi.h };
    };
    let grew = false;
    for (const k of [1.3, 2.6]) {
      const wr = wide(k);
      let r2;
      try {
        r2 = readLcd(src, { ...wr, rot: 0 }, { decimals: r.decimals ?? decimals });
      } catch {
        r2 = { value: null };
      }
      if (r2.value != null && r2.digits > r.digits && r2.text.endsWith(r.text.replace(/^0+(?=\d)/, ''))) {
        r = r2;
        Object.assign(roi, wr);
        grew = true;
      } else if (r2.value == null && !grew) {
        r = null;
        break;
      } else break;
    }
    if (!r) continue;
    // the weight is the biggest number on the display (date, clock and reflections are smaller)
    const score = (r.rowPx / src.h) * 10 + (r.confidence ?? 0) + Math.min(r.digits ?? 0, 6) * 0.05;
    if (!best || score > best.score) best = { roi, reading: r, score };
  }
  return best;
}

/**
 * Per-frame reader with stability: the same value (±0.002 g) on 3 frames in a row = stable.
 * onReading({ value, stable, note, source: 'kamera', text, confidence }) for every frame read.
 */
export class LcdReader {
  /** decimals: digits after the point, or null = learn them from the point on the display. */
  /** cv: CvHelper (OpenCV) or null — used when the console set the display's 4 corners. */
  constructor({ decimals = null, log = console, onReading, cv = null }) {
    Object.assign(this, { decimals, log, onReading, cv });
    this.quad = null; // 4 corners of the digits set in the console (fractions), for the OpenCV warp
    this.via = null; // 'opencv' | 'js': how the last frame was read
    this.learnedDecimals = null;
    this.manualRot = null; // turn that makes the console area readable (display on its side)
    this.manualRoi = null; // area set in the console — wins over the edge's own search
    this.autoRoi = null; // area the edge found itself
    this.autoFails = 0;
    this.lastLocate = 0;
    this.recent = [];
    this.busy = false;
    this.last = null; // last result, for the edge app status
    this.ms = 0;
  }

  /** Area in use (console area first), or null while still searching. */
  get roi() {
    return this.manualRoi ?? this.autoRoi;
  }

  /** How the area was set: 'console', 'otomatis' or null (searching). */
  get roiSource() {
    return this.manualRoi ? 'console' : this.autoRoi ? 'otomatis' : null;
  }

  setRoi(roi) {
    const ok = roi && [roi.x, roi.y, roi.w, roi.h].every((n) => Number.isFinite(n)) && roi.w > 0.01 && roi.h > 0.01;
    this.manualRoi = ok ? { x: +roi.x, y: +roi.y, w: +roi.w, h: +roi.h } : null;
    const q = ok && Array.isArray(roi.quad) && roi.quad.length === 4 ? roi.quad.map((p) => [+p[0], +p[1]]) : null;
    this.quad = q && q.every((p) => p.every((n) => Number.isFinite(n) && n >= 0 && n <= 1)) ? q : null;
    this.manualRot = null;
    this.recent = [];
  }

  /** Digits after the point in use: configured, else learned from a point seen on the display. */
  get dec() {
    return this.decimals ?? this.learnedDecimals;
  }

  read(src, roi) {
    const r = readLcd(src, roi, { decimals: this.dec });
    // a gold scale shows 2 or 3 decimals: fewer is a misread, never learned or sent
    if (r.value != null && this.dec == null && (r.decimals ?? 0) < 2) return { value: null, note: 'Layar timbangan tidak terbaca' };
    if (r.value != null && (r.decimals ?? 0) > 3) return { value: null, note: 'Layar timbangan tidak terbaca' };
    this.noteDecimals(r);
    return r;
  }

  /**
   * Learns the digits after the point from readings whose point is seen — only when 5 of the last 6
   * such readings agree (one stray read of a clock/date row or an icon taken as the point once set
   * the edge to 1 decimal for good). A configured value (scaleDecimals) always wins.
   */
  noteDecimals(r) {
    if (this.decimals != null || r.value == null || !r.dot || !(r.decimals >= 2 && r.decimals <= 3)) return;
    this.decVotes = [...(this.decVotes ?? []), r.decimals].slice(-6);
    const d = r.decimals;
    if (d !== this.learnedDecimals && this.decVotes.filter((v) => v === d).length >= 5) {
      this.learnedDecimals = d;
      this.log.info(`[lcd] timbangan menampilkan ${d} angka di belakang koma`);
    }
  }

  /** The console area, trying it upright first, then turned (display on its side). */
  readManual(src) {
    const rots = this.manualRot != null ? [this.manualRot] : [0, 90, 270, 180];
    let first = null;
    for (const rot of rots) {
      const r = this.read(src, rotateRoi(this.manualRoi, rot));
      // which way up the display is, is only decided on a reading whose decimal point is seen at
      // the bottom: 7-segment "26.36" upside down reads "96.92", with the point at the top
      if (r.value != null && (this.manualRot != null || r.dot)) {
        if (this.manualRot !== rot) this.manualRot = rot;
        return r;
      }
      first ??= r;
    }
    return first;
  }

  emit(r) {
    this.recent.push(r.value);
    if (this.recent.length > 3) this.recent.shift();
    const vals = this.recent.filter((v) => v != null);
    const stable = r.value != null && r.value > 0 && vals.length === 3 && Math.max(...vals) - Math.min(...vals) <= 0.002 + 1e-9;
    this.last = { ...r, stable, at: Date.now(), ms: this.ms };
    this.onReading?.({ value: r.value, stable, note: r.value == null ? (r.note ?? null) : null, source: 'kamera', text: r.text ?? null, confidence: r.confidence ?? null });
  }

  frame(buf) {
    if (this.busy) return;
    if (this.quad && this.cv?.ready) return this.frameCv(buf);
    this.frameJs(buf);
  }

  /**
   * OpenCV path: the 4 corners straighten the display (perspective warp) and CLAHE evens out glare,
   * then the same 7-segment reading and safety checks run on the upright picture. Any OpenCV
   * problem → this frame is read the JavaScript way.
   */
  frameCv(buf) {
    this.busy = true;
    const t0 = performance.now();
    this.cv
      .straighten(buf, this.quad)
      .then((rect) => ({ r: this.read(rect, rect.roi), via: 'opencv' }))
      .catch((e) => {
        this.log.warn(`[lcd] OpenCV: ${e.message} — dibaca tanpa OpenCV`);
        return null;
      })
      .then((res) => {
        this.busy = false;
        if (!res) return this.frameJs(buf);
        this.ms = Math.round(performance.now() - t0);
        this.via = res.via;
        this.emit(res.r);
      });
  }

  frameJs(buf) {
    if (this.busy) return;
    this.via = 'js';
    this.busy = true;
    const t0 = performance.now();
    let r;
    try {
      const src = decodeGray(buf);
      if (!this.roi) {
        // no area yet: search the whole picture, at most every 1.5 s (the search is the slow part)
        if (Date.now() - this.lastLocate < 2500) return;
        this.lastLocate = Date.now();
        const found = locateLcd(src, { decimals: this.dec });
        if (found) {
          this.autoRoi = found.roi;
          this.autoFails = 0;
          this.recent = [];
          this.log.info(`[lcd] layar timbangan ditemukan otomatis (${found.reading.text})`);
          this.autoRowPx = found.reading.rowPx;
          this.noteDecimals(found.reading);
          r = found.reading;
        } else r = { value: null, note: 'Mencari angka timbangan di gambar kamera…' };
      } else if (!this.manualRoi && Date.now() - this.lastLocate > 30_000) {
        // the area found by the edge is checked again every 30 s: a bigger readable row elsewhere
        // (the weight, after the clock row was locked while the weight was hard to read) takes over
        this.lastLocate = Date.now();
        const found = locateLcd(src, { decimals: this.dec });
        const same = found && Math.abs(found.roi.x - this.autoRoi.x) < 0.02 && Math.abs(found.roi.y - this.autoRoi.y) < 0.02 && (found.roi.rot ?? 0) === (this.autoRoi.rot ?? 0);
        if (found && !same && found.reading.rowPx > (this.autoRowPx ?? 0) * 1.15) {
          this.log.info(`[lcd] angka lebih besar ditemukan (${found.reading.text}) — area otomatis dipindah`);
          this.autoRoi = found.roi;
          this.autoRowPx = found.reading.rowPx;
          this.autoFails = 0;
          this.recent = [];
          this.noteDecimals(found.reading);
          r = found.reading;
        } else r = this.read(src, this.autoRoi);
      } else {
        r = this.manualRoi ? this.readManual(src) : this.read(src, this.autoRoi);
        if (!this.manualRoi) {
          // found area stops working (camera moved, another thing in view): search again
          this.autoFails = r.value == null ? this.autoFails + 1 : 0;
          if (this.autoFails >= 12) {
            this.log.info('[lcd] layar timbangan tidak terbaca lagi di area otomatis — mencari ulang');
            this.autoRoi = null;
            this.autoFails = 0;
          }
        }
      }
    } catch (e) {
      r = { value: null, note: 'Layar timbangan tidak terbaca' };
      this.log.warn(`[lcd] ${e.message}`);
    } finally {
      this.busy = false;
    }
    if (!r) return;
    this.ms = Math.round(performance.now() - t0);
    this.emit(r);
  }
}

/** Debug: every candidate area with what readLcd made of it. */
export function candidates(input, { decimals = 3, rot = 0 } = {}) {
  const src = rotateGray(input.gray ? input : decodeGray(input), rot);
  const small = downscale(src, 480);
  return candidateRows(small).slice(0, 12).map((c) => {
    const padX = c.rowH * 0.7, padY = c.rowH * 0.35;
    const x0 = Math.max(0, c.x0 - padX), y0 = Math.max(0, c.y0 - padY);
    const x1 = Math.min(small.w, c.x1 + 1 + padX), y1 = Math.min(small.h, c.y1 + 1 + padY);
    const roi = { x: +(x0 / small.w).toFixed(3), y: +(y0 / small.h).toFixed(3), w: +((x1 - x0) / small.w).toFixed(3), h: +((y1 - y0) / small.h).toFixed(3) };
    return { roi, n: c.n, reading: readLcd(src, roi, { decimals }) };
  });
}
