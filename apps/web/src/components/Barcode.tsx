// Code 128 (set B) barcode as SVG — for the item code on the 58 mm checker label, readable by any
// 1D scanner (QR needs a 2D scanner). No library: the 107 standard bar/space patterns below.

// Each pattern: widths of bar, space, bar, space, bar, space (in modules); the stop pattern has 7.
const PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];
const START_B = 104;
const STOP = 106;

/** Module string ("1" = bar, "0" = space) for `text` in Code 128 set B (ASCII 32–126). */
export function code128(text: string): string {
  const values = [...text].map((ch) => {
    const c = ch.charCodeAt(0);
    if (c < 32 || c > 126) throw new Error(`Karakter tidak bisa dibuat barcode: ${ch}`);
    return c - 32;
  });
  const check = (START_B + values.reduce((sum, v, i) => sum + v * (i + 1), 0)) % 103;
  return [START_B, ...values, check, STOP]
    .map((v) =>
      [...PATTERNS[v]].map((w, i) => (i % 2 === 0 ? '1' : '0').repeat(Number(w))).join(''),
    )
    .join('');
}

/** Barcode with quiet zones; `module` = px per narrowest bar (thermal printers: 1.5–2 px at 58 mm). */
export function Barcode({ value, height = 40, module = 1.6 }: { value: string; height?: number; module?: number }) {
  const bits = code128(value);
  const quiet = 10;
  const w = (bits.length + quiet * 2) * module;
  const bars: { x: number; w: number }[] = [];
  for (let i = 0; i < bits.length; ) {
    if (bits[i] !== '1') {
      i++;
      continue;
    }
    let j = i;
    while (bits[j] === '1') j++;
    bars.push({ x: (quiet + i) * module, w: (j - i) * module });
    i = j;
  }
  return (
    <svg className="barcode" width={w} height={height} viewBox={`0 0 ${w} ${height}`} role="img" aria-label={`Barcode ${value}`} shapeRendering="crispEdges">
      <rect width={w} height={height} fill="#fff" />
      {bars.map((b, i) => (
        <rect key={i} x={b.x} y={0} width={b.w} height={height} fill="#000" />
      ))}
    </svg>
  );
}
