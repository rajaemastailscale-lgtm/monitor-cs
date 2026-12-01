// Reads the gold scale's 7-segment LCD from the "timbangan" camera, on the edge, without AI.
// A frame takes a few tens of milliseconds, so the weight reaches the console and the customer
// tablet as the display changes (the AI reading on the server took seconds per frame).
//
// Steps, on the LCD area set in the console (counter scale_roi, sent by the server):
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
 * Reads a frame. `roi` = LCD area (fractions), `decimals` = digits the scale shows after the point.
 * Exported pieces are used by the tests.
 */
export function readLcd(input, roi, { decimals = 3, debug = null } = {}) {
  const src = input.gray ? input : decodeGray(input);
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
  // upper and lower halves are separate runs), text above/below is too far or too thin to merge
  const runs = [];
  for (let y = 0; y < Hh; y++) {
    if (rowInk[y] < rmax * 0.04) continue;
    const r = runs.at(-1);
    if (r && y - r.y1 <= 2) (r.y1 = y), (r.sum += rowInk[y]);
    else runs.push({ y0: y, y1: y, sum: rowInk[y] });
  }
  for (let merged = true; merged; ) {
    merged = false;
    for (let i = 0; i + 1 < runs.length; i++) {
      const a = runs[i], b = runs[i + 1];
      const gap = b.y0 - a.y1 - 1;
      if (gap <= 0.3 * Math.min(a.y1 - a.y0 + 1, b.y1 - b.y0 + 1) + 1) {
        runs.splice(i, 2, { y0: a.y0, y1: b.y1, sum: a.sum + b.sum });
        merged = true;
        break;
      }
    }
  }
  const band = runs.reduce((m, r) => (!m || r.sum > m.sum ? r : m), null);
  const BH = band.y1 - band.y0 + 1;
  if (BH < 10) return { value: null, note: 'Angka di layar timbangan tidak terlihat' };

  // parts in the band, as boxes
  const inBand = [...partBox.values()].filter((b) => b.y1 >= band.y0 && b.y0 <= band.y1);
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
  // digits are (nearly) as tall as the band; shorter columns are units/icons, or a minus
  const tall = cols.filter((c) => c.y1 - c.y0 + 1 >= BH * 0.7);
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
  for (const c of tall) {
    const cw = c.x1 - c.x0 + 1;
    let d;
    if (cw < fullW * 0.5) {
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
    const k = tall.filter((c) => c.x1 < mx).length;
    text = text.slice(0, k) + '.' + text.slice(k);
  } else if (decimals > 0 && text.length > decimals) {
    // dot not seen (glare/too small): the scale always shows `decimals` digits after it
    text = text.slice(0, -decimals) + '.' + text.slice(-decimals);
  }
  const dec = text.includes('.') ? text.split('.')[1].length : 0;
  if (decimals > 0 && dec !== decimals) return { value: null, note: 'Layar timbangan tidak terbaca', text };
  if (minus) return { value: null, note: 'Timbangan menunjukkan angka minus — tekan TARE/ZERO', text: '-' + text };
  const value = Number(text);
  if (!Number.isFinite(value) || value >= 100_000) return { value: null, note: 'Layar timbangan tidak terbaca', text };
  // confidence: how far the least clear digit is from its nearest other digit (0..1)
  const confidence = Math.max(0, Math.min(1, worst === 9 ? 1 : worst / 0.6));
  if (confidence < 0.08) return { value: null, note: 'Layar timbangan tidak terbaca', text };
  return { value: Math.round(value * 1000) / 1000, text, confidence, shear: { row: t, slant: s } };
}

/**
 * Per-frame reader with stability: the same value (±0.002 g) on 3 frames in a row = stable.
 * onReading({ value, stable, note, source: 'kamera', text, confidence }) for every frame read.
 */
export class LcdReader {
  constructor({ decimals = 3, log = console, onReading }) {
    Object.assign(this, { decimals, log, onReading });
    this.roi = null;
    this.recent = [];
    this.busy = false;
    this.last = null; // last result, for the edge app status
    this.ms = 0;
  }

  setRoi(roi) {
    const ok = roi && [roi.x, roi.y, roi.w, roi.h].every((n) => Number.isFinite(n)) && roi.w > 0.01 && roi.h > 0.01;
    this.roi = ok ? { x: +roi.x, y: +roi.y, w: +roi.w, h: +roi.h } : null;
    this.recent = [];
  }

  frame(buf) {
    if (!this.roi || this.busy) return; // no LCD area set yet → the server's reading (AI) stays in charge
    this.busy = true;
    const t0 = performance.now();
    let r;
    try {
      r = readLcd(buf, this.roi, { decimals: this.decimals });
    } catch (e) {
      r = { value: null, note: 'Layar timbangan tidak terbaca' };
      this.log.warn(`[lcd] ${e.message}`);
    } finally {
      this.busy = false;
    }
    this.ms = Math.round(performance.now() - t0);
    this.recent.push(r.value);
    if (this.recent.length > 3) this.recent.shift();
    const vals = this.recent.filter((v) => v != null);
    const stable = r.value != null && r.value > 0 && vals.length === 3 && Math.max(...vals) - Math.min(...vals) <= 0.002 + 1e-9;
    this.last = { ...r, stable, at: Date.now(), ms: this.ms };
    this.onReading?.({ value: r.value, stable, note: r.value == null ? (r.note ?? null) : null, source: 'kamera', text: r.text ?? null, confidence: r.confidence ?? null });
  }
}
