import Anthropic from '@anthropic-ai/sdk';
import { env } from './env.ts';

/**
 * Reads NIK, name and date of birth from a KTP photo so CS does not have to type them.
 *  1. api.co.id KTP OCR (POST {base}/ocr/ktp-extract, multipart "file", Rp 150 per successful scan)
 *  2. fallback: Claude vision (when OCR is not configured or could not read the card)
 * Only a suggestion: CS checks the values against the card before starting the transaction.
 */

export interface KtpData {
  nik: string | null;
  nama: string | null;
  tglLahir: string | null; // DD-MM-YYYY
  source: 'api.co.id' | 'ai' | null;
  note?: string;
}

const EMPTY: KtpData = { nik: null, nama: null, tglLahir: null, source: null };

const cleanNik = (v: unknown) => {
  const d = String(v ?? '').replace(/\D/g, '');
  return d.length === 16 ? d : null;
};
const cleanName = (v: unknown) => (v ? String(v).trim().toUpperCase() || null : null);
/** "01-01-1990", "01/01/1990", "1990-01-01" → "01-01-1990" */
export function cleanDob(v: unknown): string | null {
  const s = String(v ?? '').trim();
  let m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  if (m) return `${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}-${m[3]}`;
  m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) return `${m[3].padStart(2, '0')}-${m[2].padStart(2, '0')}-${m[1]}`;
  return null;
}

async function ocrApiCoId(image: Buffer, mime: string): Promise<KtpData | { error: string }> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(image)], { type: mime }), mime === 'image/png' ? 'ktp.png' : 'ktp.jpg');
  try {
    const res = await fetch(`${env.idvBaseUrl}/ocr/ktp-extract`, {
      method: 'POST',
      headers: { 'x-api-co-id': env.idvApiKey },
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
    const body = (await res.json().catch(() => ({}))) as any;
    if (!res.ok || body?.is_success === false) {
      const raw = String(body?.message ?? '');
      const msg = /card pattern/i.test(raw)
        ? 'KTP tidak terdeteksi di foto — pastikan seluruh kartu terlihat jelas'
        : res.status === 422
          ? 'KTP kurang jelas, ambil ulang foto dengan cahaya lebih baik'
          : res.status === 402
            ? 'saldo points api.co.id habis'
            : raw || `HTTP ${res.status}`;
      return { error: msg };
    }
    const d = body?.data ?? {};
    return { nik: cleanNik(d.nik), nama: cleanName(d.nama), tglLahir: cleanDob(d.tanggal_lahir), source: 'api.co.id' };
  } catch (e: any) {
    return { error: `layanan OCR tidak terjangkau (${e.message})` };
  }
}

const ai = env.aiEnabled ? new Anthropic({ apiKey: env.aiApiKey, baseURL: env.aiBaseUrl }) : null;

const PROMPT = `Foto ini seharusnya KTP (Kartu Tanda Penduduk) Indonesia.
Baca NIK (16 digit), nama, dan tanggal lahir sesuai KTP.
Balas HANYA JSON: {"nik":"3201010101010001","nama":"NAMA LENGKAP","tanggal_lahir":"DD-MM-YYYY"}
Jika bukan KTP atau tidak terbaca, isi nilainya null.`;

async function readWithAi(image: Buffer, mime: string): Promise<KtpData | null> {
  if (!ai) return null;
  try {
    const res = await ai.beta.messages.create({
      model: env.aiModelKtp,
      max_tokens: 2000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mime as 'image/jpeg' | 'image/png', data: image.toString('base64') } },
            { type: 'text', text: PROMPT },
          ],
        },
      ],
    });
    if (res.stop_reason === 'refusal') return null;
    const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    const p = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) as Record<string, unknown>;
    return { nik: cleanNik(p.nik), nama: cleanName(p.nama), tglLahir: cleanDob(p.tanggal_lahir), source: 'ai' };
  } catch (err) {
    if (err instanceof Anthropic.APIError) console.warn(`[ktp] AI error ${err.status}: ${err.message}`);
    else console.warn('[ktp] gagal membaca KTP dengan AI', err);
    return null;
  }
}

export async function readKtp(image: Buffer, mime: string): Promise<KtpData> {
  let note: string | undefined;
  if (env.idvApiKey) {
    const r = await ocrApiCoId(image, mime);
    if (!('error' in r) && r.nik) return r;
    note = 'error' in r ? `OCR KTP: ${r.error}` : 'OCR KTP tidak menemukan NIK';
  }
  const viaAi = await readWithAi(image, mime);
  if (viaAi && (viaAi.nik || viaAi.nama)) return { ...viaAi, note };
  return { ...EMPTY, note };
}
