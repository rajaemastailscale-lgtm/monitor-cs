// Timbangan air / density meter over RS232 (second USB-serial adapter) → server.
// Built for the Alfa Mirage gold tester and the Matsuhaku TWS-153. Their output formats are not
// published, so — like the normal scale — the parser reads the usual fields instead of one fixed
// format, from one line or a block of lines sent together:
//   density / specific gravity   "SG 15.62"  "D=15.620"  "Density: 15.62 g/cm3"  "15.62 g/cm3"
//   gold content                  "Au 75.20%"  "Purity: 75.2 %"  "75.20%"
//   karat                         "18.0K"  "18 KT"
//   weights                       "In Air 5.123 g"  "In Water 4.795 g"  "W1 5.123"  "W2 4.795"
// Whatever the device sends, the server keeps the raw lines for "Uji timbangan air" so the format
// can be checked on the real device.
import { ScaleReader, DEFAULT_SCALE } from './scale.js';

export const DEFAULT_AIR_SCALE = { ...DEFAULT_SCALE, alat: 'auto' };
export const AIR_DEVICES = { auto: 'Deteksi otomatis', 'alfa-mirage': 'Alfa Mirage', 'tws-153': 'Matsuhaku TWS-153' };

const n = (s) => Number(String(s).replace(',', '.'));
const between = (v, a, b) => (v != null && Number.isFinite(v) && v >= a && v <= b ? v : null);

/** Text from the device (one line or a block) → the fields found in it, or null when there are none. */
export function parseAirText(raw) {
  const t = String(raw).replace(/[^\x20-\x7e\n]/g, ' ').toUpperCase();
  const pick = (re) => {
    const m = re.exec(t);
    return m ? n(m[1]) : null;
  };
  const out = {
    densitas: between(
      pick(/(?:S\.?\s?G\.?|SPEC(?:IFIC)?\.?\s*GRAV(?:ITY)?|DENS(?:ITY)?|DEN|RHO|\bD)\s*[:=]?\s*(\d{1,2}[.,]\d{1,4})/) ?? pick(/(\d{1,2}[.,]\d{1,4})\s*G\s*\/\s*CM/),
      1,
      22,
    ),
    kadar: between(pick(/(?:AU|PURITY|GOLD|FINENESS|KADAR)\s*%?\s*[:=]?\s*(\d{1,3}(?:[.,]\d{1,3})?)\s*%?/) ?? pick(/(\d{1,3}[.,]\d{1,3})\s*%/), 0, 100),
    karat: between(pick(/(\d{1,2}(?:[.,]\d{1,2})?)\s*(?:K|KT|KARAT)\b/), 1, 24),
    beratUdara: between(pick(/(?:IN\s*AIR|AIR\s*W(?:EIGH)?T?|DRY|W1|WA)\s*[:=]?\s*(\d+[.,]\d+)/), 0.001, 5000),
    beratAir: between(pick(/(?:IN\s*WATER|WATER|WET|W2|WW)\s*[:=]?\s*(\d+[.,]\d+)/), 0.001, 5000),
  };
  return Object.values(out).some((v) => v != null) ? out : null;
}

/**
 * Same serial handling as the normal scale; lines that arrive within 0.8 s of each other form one
 * measurement. Calls onReading({densitas, kadar, karat, beratUdara, beratAir, alat, raw, at}).
 */
export class AirScaleReader extends ScaleReader {
  constructor(cfg, opts) {
    super({ ...DEFAULT_AIR_SCALE, ...(cfg ?? {}) }, { ...opts, autoIndex: 1 });
    this.block = [];
    this.blockTimer = null;
  }

  onLine(raw) {
    const text = raw.replace(/[^\x20-\x7e]/g, '').trim();
    if (!text) return;
    this.status.lines = [...this.status.lines, text].slice(-8);
    this.block.push(text);
    clearTimeout(this.blockTimer);
    this.blockTimer = setTimeout(() => this.flush(), 800);
  }

  flush() {
    const raw = this.block.join('\n');
    this.block = [];
    const r = parseAirText(raw);
    if (!r) return;
    const reading = { ...r, alat: this.cfg.alat ?? 'auto', raw: raw.slice(0, 400), at: new Date().toISOString() };
    this.set({ ok: true, state: 'Terhubung', value: r.kadar ?? r.densitas, note: null, at: reading.at, last: reading });
    this.onReading?.(reading);
  }
}
