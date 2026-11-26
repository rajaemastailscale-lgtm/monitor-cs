// Shared types + business rules for server and web.

export const STEPS = [
  { key: 'welcome', label: 'Selamat datang' },
  { key: 'cek', label: 'Cek emas' },
  { key: 'persetujuan', label: 'Persetujuan' },
  { key: 'validasi', label: 'Validasi emas' },
  { key: 'tinjau', label: 'Tinjau' },
  { key: 'pembayaran', label: 'Pembayaran' },
  { key: 'tanda_terima', label: 'Tanda terima' },
  { key: 'selesai', label: 'Selesai' },
] as const;

export type StepKey = (typeof STEPS)[number]['key'];
export type Phase = 'awal' | 'validasi';
/**
 * aktif → (BAST ditandatangani) menunggu_pembayaran → (bukti transfer) dibayar
 *       → (TTD tanda terima, tahap akhir) lunas.   Atau: batal.
 */
export type TxStatus = 'aktif' | 'batal' | 'menunggu_pembayaran' | 'dibayar' | 'lunas';
export const STATUS_LABEL: Record<TxStatus, string> = {
  aktif: 'Aktif',
  batal: 'Batal',
  menunggu_pembayaran: 'Menunggu pembayaran',
  dibayar: 'Menunggu tanda terima',
  lunas: 'Selesai',
};
/** Transactions that already have a nota (BAST signed). */
export const hasNota = (s: TxStatus) => s === 'menunggu_pembayaran' || s === 'dibayar' || s === 'lunas';

export const XRF_POINTS: Record<Phase, number> = { awal: 3, validasi: 2 };

export const SUMBER_OPTIONS = ['Kebetulan lewat', 'Dari keluarga/teman', 'Instagram', 'TikTok', 'Google Maps', 'Lainnya'];
export const KEPEMILIKAN_OPTIONS = ['Milik sendiri', 'Milik keluarga'];
export const JENIS_OPTIONS = ['Perhiasan', 'Logam mulia', 'Koin', 'Lainnya'];
export const BANK_OPTIONS = ['BCA', 'BRI', 'BNI', 'Mandiri', 'BSI', 'CIMB Niaga', 'Permata', 'Danamon', 'BTN', 'Jago', 'SeaBank', 'Lainnya'];

export interface XrfPoint {
  id: string;
  pointNo: number;
  au: number;
  elements: Record<string, number>;
  method: string | null;
  measuredAt: string;
  pdfUrl: string | null;           // original PEDX PDF
}

export interface PhaseData {
  berat: number | null;          // gross weight (g) from scale
  beratSumber: 'kamera' | 'manual' | null;
  beratFoto: string | null;      // photo of scale at the moment weight was fixed
  nonEmas: number;               // stones / non-gold parts (g)
  foto: string | null;           // tray photo
  xrf: XrfPoint[];
}

export interface Item {
  id: string;
  no: number;
  jenis: string;
  nama: string;
  kondisi: string;
  awal: PhaseData;
  validasi: PhaseData;
  reportCode: string;
  reportUrl: string | null;
}

/** One line of the customer-visible "what happened to your gold" log. */
export interface TimelineEntry {
  at: string;
  kind: 'info' | 'timbang' | 'xrf' | 'koreksi' | 'pelanggan';
  text: string;
  foto?: string | null;
}

export interface Transaction {
  id: string;
  no: string;
  step: StepKey;
  status: TxStatus;
  branch: { id: string; nama: string; alamat: string };
  counter: { id: string; nama: string };
  staff: { id: string; nama: string };
  customer: { nama: string; nik: string; hp: string; tglLahir?: string };
  /** Identity check against population data (api.co.id), or a reasoned override when the service was down. */
  idv: { result: 'verified' | 'override'; referenceNumber?: string; checkedAt?: string; alasan?: string; by?: string; source?: 'pelanggan_terdaftar' } | null;
  survey: { sumber?: string; kepemilikan?: string; jumlah?: number } | null;
  hargaMurni: number;            // Rp per gram of 100% Au
  approvedAt: string | null;
  bank: { bank: string; norek: string; atasNama: string } | null;
  signatureUrl: string | null;          // TTD BAST
  notaUrl: string | null;
  hasKtp: boolean;                      // KTP photo itself is staff-only (GET /api/tx/:id/ktp)
  rating: number | null;
  ratingComment: string | null;
  paidProofUrl: string | null;          // bukti transfer
  receiptSignatureUrl: string | null;   // TTD tanda terima dana (tahap akhir)
  receivedAt: string | null;
  waSentAt: string | null;
  items: Item[];
  timeline: TimelineEntry[];
  createdAt: string;
  completedAt: string | null;
  paidAt: string | null;
}

export interface ScaleReading {
  value: number | null;
  stable: boolean;
  at: string;
}

// ---- Rules -------------------------------------------------------------

export function avg(nums: number[]): number | null {
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

/** Au average of the XRF points for one phase, rounded to 2 decimals. */
export function kadar(p: PhaseData): number | null {
  const v = avg(p.xrf.map((x) => x.au));
  return v == null ? null : Math.round(v * 100) / 100;
}

export function beratBersih(p: PhaseData): number | null {
  if (p.berat == null) return null;
  return Math.max(0, Math.round((p.berat - (p.nonEmas || 0)) * 100) / 100);
}

/**
 * Karat class from Au %. Band n = [n/24, (n+1)/24), e.g. 18K = 75,00%–79,16%.
 * TODO: verify every band against the SNI 8880:2025 text before go-live.
 */
export function karat(kadarPct: number | null): number | null {
  if (kadarPct == null) return null;
  if (kadarPct >= 99) return 24;
  return Math.max(0, Math.min(23, Math.floor((kadarPct * 24) / 100 + 1e-9)));
}

export function karatRange(k: number): [number, number] {
  if (k >= 24) return [99, 100];
  return [Math.round((k / 24) * 10000) / 100, Math.floor(((k + 1) / 24) * 10000) / 100];
}

/** Which phase is authoritative: validasi once it has weight + XRF, else awal. */
export function finalPhase(item: Item): PhaseData {
  const v = item.validasi;
  return v.berat != null && v.xrf.length > 0 ? v : item.awal;
}

export function nilaiPhase(p: PhaseData, hargaMurni: number): number | null {
  const b = beratBersih(p);
  const k = kadar(p);
  if (b == null || k == null) return null;
  return Math.round(b * (k / 100) * hargaMurni);
}

export function hargaPerGram(p: PhaseData, hargaMurni: number): number | null {
  const k = kadar(p);
  return k == null ? null : Math.round((k / 100) * hargaMurni);
}

export function totalTx(tx: Transaction, phase: Phase | 'final'): number {
  return tx.items.reduce((sum, it) => {
    const p = phase === 'final' ? finalPhase(it) : it[phase];
    return sum + (nilaiPhase(p, tx.hargaMurni) ?? 0);
  }, 0);
}

export function totalBersih(tx: Transaction, phase: Phase | 'final'): number {
  return tx.items.reduce((sum, it) => {
    const p = phase === 'final' ? finalPhase(it) : it[phase];
    return sum + (beratBersih(p) ?? 0);
  }, 0);
}

// ---- Formatting --------------------------------------------------------

export const rupiah = (n: number | null | undefined) =>
  n == null ? '–' : 'Rp ' + Math.round(n).toLocaleString('id-ID');
export const gram = (n: number | null | undefined, d = 2) =>
  n == null ? '–' : n.toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d }) + ' g';
export const persen = (n: number | null | undefined) =>
  n == null ? '–' : n.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';

const SATUAN = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
export function terbilang(n: number): string {
  n = Math.floor(Math.abs(n));
  if (n < 12) return SATUAN[n];
  if (n < 20) return terbilang(n - 10) + ' belas';
  if (n < 100) return (terbilang(Math.floor(n / 10)) + ' puluh ' + terbilang(n % 10)).trim();
  if (n < 200) return ('seratus ' + terbilang(n - 100)).trim();
  if (n < 1000) return (terbilang(Math.floor(n / 100)) + ' ratus ' + terbilang(n % 100)).trim();
  if (n < 2000) return ('seribu ' + terbilang(n - 1000)).trim();
  if (n < 1e6) return (terbilang(Math.floor(n / 1000)) + ' ribu ' + terbilang(n % 1000)).trim();
  if (n < 1e9) return (terbilang(Math.floor(n / 1e6)) + ' juta ' + terbilang(n % 1e6)).trim();
  if (n < 1e12) return (terbilang(Math.floor(n / 1e9)) + ' miliar ' + terbilang(n % 1e9)).trim();
  return (terbilang(Math.floor(n / 1e12)) + ' triliun ' + terbilang(n % 1e12)).trim();
}

export const maskNik = (nik: string) => (nik.length > 8 ? nik.slice(0, 4) + '••••••••' + nik.slice(-4) : nik);
/** 08xx / +628xx / 628xx → 628xx (for WhatsApp). */
export function waNumber(hp: string): string | null {
  const d = hp.replace(/\D/g, '');
  if (d.startsWith('62')) return d.length >= 10 ? d : null;
  if (d.startsWith('0')) return d.length >= 10 ? '62' + d.slice(1) : null;
  if (d.startsWith('8')) return d.length >= 9 ? '62' + d : null;
  return null;
}

/** WhatsApp message with the customer's documents. `origin` = public web URL. */
export function waMessage(tx: Transaction, origin: string): string {
  const lines = [
    `Halo ${tx.customer.nama}, terima kasih telah bertransaksi di Raja Emas Indonesia (${tx.branch.nama}).`,
    '',
    `No. transaksi: ${tx.no}`,
    `Total dibayarkan: ${rupiah(totalTx(tx, 'final'))}`,
  ];
  if (tx.notaUrl) lines.push('', `Nota pembelian: ${origin}${tx.notaUrl}`);
  for (const it of tx.items) if (it.reportUrl) lines.push(`Laporan uji XRF item ${it.no} (${it.nama}): ${origin}${it.reportUrl}`);
  lines.push('', 'Simpan pesan ini sebagai bukti transaksi.');
  return lines.join('\n');
}

/** Body variables for the WhatsApp template: {{1}} nama, {{2}} no. transaksi, {{3}} total, {{4}} link nota. */
export function waTemplateParams(tx: Transaction, origin: string): string[] {
  return [tx.customer.nama, tx.no, rupiah(totalTx(tx, 'final')), tx.notaUrl ? `${origin}${tx.notaUrl}` : origin];
}

export const maskNorek = (n: string) => (n.length > 4 ? '•'.repeat(n.length - 4) + n.slice(-4) : n);
