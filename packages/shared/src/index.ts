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
/** Jenis transaksi dari sisi pelanggan. Alur counter = jual; beli & tukar hanya label (dicatat di kasir lain). */
export type TxJenis = 'jual' | 'beli' | 'tukar';
export const JENIS_TX_LABEL: Record<TxJenis, string> = { jual: 'Jual (buyback)', beli: 'Beli', tukar: 'Tukar tambah' };
/** Ulasan Google Maps: belum diminta → link diminta/dikirim → sudah mengulas (dikonfirmasi petugas). */
export type GoogleReview = 'belum' | 'diminta' | 'sudah';
export const GOOGLE_REVIEW_LABEL: Record<GoogleReview, string> = { belum: 'Belum diminta', diminta: 'Sudah diminta', sudah: 'Sudah mengulas' };
export const ASAL_EMAS_OPTIONS = ['Beli di toko emas', 'Warisan', 'Hadiah / pemberian', 'Mas kawin', 'Lainnya'];
export const HUBUNGAN_OPTIONS = ['Suami / istri', 'Orang tua', 'Anak', 'Saudara kandung', 'Lainnya'];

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
  /** kamera = dibaca dari layar timbangan (AI); rs232 = dari kabel data timbangan; manual = diketik CS */
  beratSumber: 'kamera' | 'rs232' | 'manual' | null;
  beratFoto: string | null;      // photo of scale at the moment weight was fixed
  nonEmas: number;               // stones / non-gold parts (g)
  foto: string | null;           // tray photo
  xrf: XrfPoint[];
}

export interface Item {
  id: string;
  no: number;
  jenis: string;
  /** Logam mulia only: product from the "Harga Kami Beli" table (e.g. LM ANTAM BARU). */
  produkLm?: string | null;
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

/**
 * Raja Emas official buy prices for one branch, from api-harga.rajaemasindonesia.co.id:
 * "Harga per Karat" (jewellery, by karat class) and "Harga Kami Beli" (logam mulia products).
 * Frozen into each transaction when it starts, so a price change later never changes it.
 */
export interface PriceTable {
  sumber: string; // e.g. "api-harga"
  diperbarui: string; // when the API took the data from the sheet (ISO)
  diambil: string; // when this server fetched it (ISO)
  wilayahKarat: { id: string; nama: string };
  karat: Record<string, number>; // "K24*", "K24 (99.5%)", "K23" … "K5" → Rp/gram
  wilayahBeli: { id: string; nama: string };
  lm: Record<string, number>; // "LM ANTAM BARU" … → Rp/gram
}
export const LM_JENIS = 'Logam mulia';

/** Ownership statement the customer fills on the tablet before agreeing to sell. */
export interface Ownership {
  status: 'Milik sendiri' | 'Milik keluarga';
  pemilik?: string; // owner's name when Milik keluarga
  hubungan?: string; // relationship to the seller
  asal: string; // how the gold was obtained
}
export type DocKind = 'kepemilikan' | 'persetujuan';
export const DOC_TITLE: Record<DocKind, string> = {
  kepemilikan: 'Surat Keterangan Kepemilikan Emas',
  persetujuan: 'Surat Persetujuan Transaksi Jual Beli Emas',
};
export interface DocRef {
  kind: DocKind;
  no: string;
  url: string; // public, unguessable page (/dokumen/<slug>)
  signedAt: string;
}

export interface Transaction {
  id: string;
  no: string;
  step: StepKey;
  status: TxStatus;
  branch: { id: string; nama: string; alamat: string; googleReviewUrl?: string | null };
  counter: { id: string; nama: string };
  staff: { id: string; nama: string };
  customer: { nama: string; nik: string; hp: string; tglLahir?: string };
  /** Identity check against population data (api.co.id), or a reasoned override when the service was down. */
  idv: { result: 'verified' | 'override'; referenceNumber?: string; checkedAt?: string; alasan?: string; by?: string; source?: 'pelanggan_terdaftar' } | null;
  survey: { sumber?: string; kepemilikan?: string; jumlah?: number } | null;
  hargaMurni: number;            // Rp per gram of 100% Au (K24*); legacy linear pricing when hargaTabel is null
  /** Official price list (api-harga) frozen when the transaction started. Null = legacy: kadar × hargaMurni. */
  hargaTabel: PriceTable | null;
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
  jenis: TxJenis;
  googleReview: { status: GoogleReview; requestedAt: string | null; reviewedAt: string | null };
  documents: DocRef[];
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
  /** Why there is no usable value (unit is not gram, negative, display not readable). */
  note?: string | null;
  /** Where the value comes from: the scale's RS232 data cable, or the camera reading its display. */
  source?: 'rs232' | 'kamera';
}
/** Area of the scale's LCD inside the scale-camera frame, as fractions 0..1 of width/height. */
export interface ScaleRoi {
  x: number;
  y: number;
  w: number;
  h: number;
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
  return Math.max(0, Math.round((p.berat - (p.nonEmas || 0)) * 1000) / 1000);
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

/**
 * Price class of a kadar in the "Harga per Karat" table:
 * ≥ 99.90% → K24*, 99.50–99.89% → K24 (99.5%), below that the karat band rounded DOWN
 * (n/24: K18 from 75.00%), never above K23. Below K5 the table has no price → null.
 */
export function kelasKarat(kadarPct: number | null): string | null {
  if (kadarPct == null) return null;
  if (kadarPct >= 99.9) return 'K24*';
  if (kadarPct >= 99.5) return 'K24 (99.5%)';
  const n = Math.min(23, Math.floor((kadarPct * 24) / 100 + 1e-9));
  return n >= 5 ? `K${n}` : null;
}

/** Below this kadar a "logam mulia" item is not priced as a bar but by its karat class. */
export const LM_KADAR_MIN = 99.5;

type Priced = Pick<Transaction, 'hargaMurni' | 'hargaTabel'>;

/** How an item is priced: the table row used, and its Rp/gram. */
export function hargaItem(tx: Priced, it: Pick<Item, 'jenis' | 'produkLm'>, p: PhaseData): { kelas: string | null; perGram: number | null } {
  const k = kadar(p);
  if (k == null) return { kelas: null, perGram: null };
  const t = tx.hargaTabel;
  if (!t) return { kelas: `${karat(k)}K`, perGram: Math.round((k / 100) * tx.hargaMurni) }; // legacy transactions
  // A real bar (kadar ≥ 99.5%) is priced by its product; until CS picks the product there is no
  // price, so a bar never silently gets the top K24* price. A "bar" below 99.5% is priced as jewellery.
  if (it.jenis === LM_JENIS && k >= LM_KADAR_MIN)
    return it.produkLm && t.lm[it.produkLm] != null ? { kelas: it.produkLm, perGram: t.lm[it.produkLm] } : { kelas: 'Pilih produk LM', perGram: null };
  const kelas = kelasKarat(k);
  return { kelas, perGram: kelas && t.karat[kelas] != null ? t.karat[kelas] : null };
}

/** Rp/gram for this item in this phase. */
export function hargaPerGram(tx: Priced, it: Pick<Item, 'jenis' | 'produkLm'>, p: PhaseData): number | null {
  return hargaItem(tx, it, p).perGram;
}

/** Value of one item in one phase: berat bersih × Rp/gram of its price class. */
export function nilaiPhase(tx: Priced, it: Pick<Item, 'jenis' | 'produkLm'>, p: PhaseData): number | null {
  const b = beratBersih(p);
  const g = hargaPerGram(tx, it, p);
  if (b == null || g == null) return null;
  return Math.round(b * g);
}

export function totalTx(tx: Transaction, phase: Phase | 'final'): number {
  return tx.items.reduce((sum, it) => {
    const p = phase === 'final' ? finalPhase(it) : it[phase];
    return sum + (nilaiPhase(tx, it, p) ?? 0);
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
/** Weights: 3 decimals — the gold scale reads to 0.001 g. */
export const gram = (n: number | null | undefined, d = 3) =>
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

// ---- Signed documents: the statements the customer signs (same text on tablet, server, and document page) ----

export function pernyataanKepemilikan(o: Ownership): string[] {
  const milik =
    o.status === 'Milik keluarga'
      ? `adalah milik ${o.pemilik || '(nama pemilik)'}${o.hubungan ? ` (${o.hubungan.toLowerCase()} saya)` : ''}, diperoleh dari ${o.asal.toLowerCase()}, dan saya telah mendapat izin dari pemiliknya untuk menjualnya`
      : `adalah milik saya sendiri yang sah, diperoleh dari ${o.asal.toLowerCase()}`;
  return [
    `Emas yang saya serahkan kepada Raja Emas sebagaimana tercantum dalam surat ini ${milik}.`,
    'Emas tersebut bukan hasil tindak pidana, tidak sedang dalam sengketa, dan tidak sedang dijaminkan atau digadaikan kepada pihak mana pun.',
    'Saya berhak menjual emas tersebut dan bertanggung jawab penuh secara hukum bila pernyataan ini tidak benar, serta membebaskan Raja Emas dari tuntutan pihak lain atas emas tersebut.',
    'Surat ini saya tandatangani secara elektronik atas kehendak sendiri, dalam keadaan sadar dan tanpa paksaan.',
  ];
}

export function pernyataanPersetujuan(kepemilikanNo: string | null): string[] {
  return [
    'Saya telah menyaksikan sendiri penimbangan dan uji kadar emas, serta menyetujui hasil dan harganya sebagaimana tercantum dalam surat ini.',
    'Saya menjual dan menyerahkan emas tersebut kepada Raja Emas dengan harga total di atas, yang dibayarkan melalui transfer ke rekening atas nama saya sendiri.',
    kepemilikanNo
      ? `Emas yang dijual sesuai dengan Surat Keterangan Kepemilikan Emas No. ${kepemilikanNo} yang telah saya tandatangani.`
      : 'Emas yang dijual adalah milik sah saya, bukan hasil kejahatan, dan tidak dalam sengketa atau jaminan.',
    'Saya menyetujui data identitas, foto, dan rekaman transaksi disimpan Raja Emas untuk keperluan administrasi dan hukum.',
    'Surat ini saya tandatangani secara elektronik atas kehendak sendiri, dalam keadaan sadar dan tanpa paksaan.',
  ];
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
