import Anthropic from '@anthropic-ai/sdk';
import type { ScaleRoi } from '@rajaemas/shared';
import { env } from './env.ts';
import { prepareFrame } from './scale.ts';

/**
 * Reads the water scale's display (Alfa Mirage GKS-300 / GKS-3000, Matsuhaku TWS-153) from the "air" camera with
 * AI. The same display shows a weight in grams while weighing and the gold content (karat / %) or the
 * density afterwards, so the model reports the number together with the unit it sees and the server
 * decides what the number is. Only on request (one press = one reading); CS checks the numbers next to
 * the picture they were read from before recording them.
 */
const client = env.aiEnabled ? new Anthropic({ apiKey: env.aiApiKey, baseURL: env.aiBaseUrl, timeout: 45_000, maxRetries: 1 }) : null;

const PROMPT = `Foto ini adalah layar alat uji emas berbasis massa jenis (timbangan air), mis. Alfa Mirage GKS-300. Layarnya bisa terlihat miring atau terputar.
Layar yang sama menampilkan BERAT dalam gram saat menimbang, lalu HASIL setelah pengukuran selesai: karat (K), kadar (%), atau massa jenis (g/cm³, SG).

Salin semua angka pengukuran yang tampil di layar, beserta satuan yang benar-benar terlihat di dekatnya.
Pada Alfa Mirage: angka besar di tengah = berat atau karat; angka kecil di pojok kiri atas = kadar %; "Gold" = mode emas; tulisan kecil seperti "1CA" di kanan = pilihan paduan, BUKAN hasil. "Gold Hi" / "Gold Lo" berarti hasil di luar rentang alat.
Baca HANYA yang menyala di layar. Abaikan merek dan semua yang tercetak di badan alat (mis. "PLATINUM TESTER", "PURITY %", "Resolution 0.001", daftar FUNCTION), jam dan tanggal. Jangan menghitung atau menebak: bila ada angka, titik desimal, atau satuan yang tidak yakin terbaca, isi readable false atau unit null.
Hati-hati dengan angka 7-segmen yang mirip (1/7, 3/8, 5/6, 6/8, 0/8, 9/8) dan titik desimal yang kecil.

Balas HANYA satu baris JSON tanpa penjelasan, contoh:
{"readable":true,"metal":"emas","range":null,"readings":[{"value":"5.18","unit":"g","place":null}]}

- value: angka persis seperti di layar sebagai teks, termasuk nol di belakang dan tanda minus.
- unit: "g", "K", "%", "permil", "g/cm3", atau satuan lain persis seperti terlihat; null bila tidak terlihat.
- place: "udara" atau "air" hanya bila layar menandai berat itu ditimbang di udara / di dalam air; selain itu null.
- metal: "emas", "platina", atau "perak" hanya bila layar menunjukkannya; selain itu null.
- range: "hi" atau "lo" bila layar menampilkan Hi / Lo; selain itu null. Angka % yang tampil bersamanya tetap disalin.
- readable: false bila layar mati, tertutup, silau, buram, atau angkanya sedang berganti.`;

export interface AirRead {
  /** Weight on the display (g), and whether the display marks it as in air / in water. */
  berat: number | null;
  tempat: 'udara' | 'air' | null;
  densitas: number | null;
  /** Au %: as shown, or converted from the karat shown. */
  kadar: number | null;
  karat: number | null;
  note: string | null;
}
const none = (note: string): AirRead => ({ berat: null, tempat: null, densitas: null, kadar: null, karat: null, note });

/** Parses the model's answer. A number without a recognised unit is never used. Exported for tests. */
export function parseAirAnswer(text: string): AirRead {
  let o: any;
  try {
    o = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] ?? '');
  } catch {
    return none('Layar timbangan air tidak terbaca');
  }
  // "Gold Hi 105%" / "Gold Lo": the device says the result is outside its range, so it is no purity at all.
  const persenLayar = Array.isArray(o.readings) ? o.readings.find((r: any) => r?.unit === '%')?.value : null;
  if (o.range === 'hi' || o.range === 'lo' || Number(String(persenLayar).replace(',', '.')) > 100)
    return none(`Alat menunjukkan hasil di luar rentang (${o.range === 'lo' ? 'Lo' : 'Hi'}${persenLayar != null ? ` ${String(persenLayar).slice(0, 8)}%` : ''}), bukan kadar yang sah — ukur ulang`);
  if (o.readable !== true || !Array.isArray(o.readings) || !o.readings.length) return none('Layar timbangan air tidak terbaca');
  const out = none('');
  out.note = null;
  for (const r of o.readings) {
    const raw = String(r?.value ?? '').trim().replace(',', '.');
    const unit = String(r?.unit ?? '').toLowerCase().replace(/\s/g, '').replace('³', '3');
    if (raw.startsWith('-')) return none('Layar menunjukkan angka minus — nolkan alat dulu');
    if (!/^\d+(\.\d+)?$/.test(raw)) return none('Layar timbangan air tidak terbaca');
    const v = Number(raw);
    const set = (k: 'berat' | 'densitas' | 'kadar' | 'karat', val: number, a: number, z: number) => {
      // two different numbers for the same thing = not sure which one counts
      if (val < a || val > z || (out[k] != null && out[k] !== val)) return false;
      out[k] = val;
      return true;
    };
    let ok = true;
    if (/^(g|gr|gram)$/.test(unit)) {
      ok = set('berat', v, 0, 5000);
      out.tempat = r.place === 'udara' || r.place === 'air' ? r.place : null;
    } else if (/^(k|kt|karat|carat)$/.test(unit)) ok = set('karat', v, 1, 24);
    else if (unit === '%') ok = set('kadar', v, 0, 100);
    else if (unit === 'permil' || unit === '‰') ok = set('kadar', Math.round(v * 10) / 100, 0, 100);
    else if (/^(g\/cm3|g\/cc|sg)$/.test(unit)) ok = set('densitas', v, 1, 22);
    else if (!unit) return none('Angka terbaca, tapi satuannya tidak terlihat — pastikan seluruh layar masuk gambar');
    else return none(`Satuan di layar "${String(r.unit).slice(0, 12)}" tidak dikenali`);
    if (!ok) return none('Angka di layar di luar rentang wajar — baca ulang');
  }
  if (out.berat === 0 && out.karat == null && out.kadar == null && out.densitas == null) return none('Layar menunjukkan 0 g — letakkan emas di alat dulu');
  if ((out.karat != null || out.kadar != null) && (o.metal === 'platina' || o.metal === 'perak')) return none(`Alat sedang di mode ${o.metal}, bukan emas`);
  if (out.kadar == null && out.karat != null) out.kadar = Math.round((out.karat / 24) * 10000) / 100;
  return out;
}

export async function readAirFrame(jpeg: Buffer, roi: ScaleRoi | null): Promise<AirRead> {
  if (!client) return none('AI belum diatur di server (AI_API_KEY)');
  try {
    const crop = roi ? await prepareFrame(jpeg, roi) : jpeg;
    const image = (b: Buffer) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data: b.toString('base64') } });
    const res = await client.beta.messages.create({
      model: env.aiModelAir,
      max_tokens: 2000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low' },
      messages: [
        {
          role: 'user',
          content: [
            image(jpeg),
            ...(crop !== jpeg ? [{ type: 'text' as const, text: 'Gambar kedua: potongan layar dari foto yang sama, diperbesar.' }, image(crop)] : []),
            { type: 'text', text: PROMPT },
          ],
        },
      ],
    });
    if (res.stop_reason === 'refusal') return none('Layar timbangan air tidak terbaca');
    return parseAirAnswer(res.content.map((b) => (b.type === 'text' ? b.text : '')).join(''));
  } catch (err) {
    console.warn('[air] AI gagal:', err instanceof Anthropic.APIError ? `${err.status} ${err.message}` : err);
    return none('Layanan AI sedang tidak bisa dihubungi — coba lagi atau isi manual');
  }
}

/** Last AI reading per counter with its picture: the proof photo when CS records the numbers. */
const lastRead = new Map<string, { id: string; at: number; frame: Buffer; read: AirRead }>();
export function keepAirRead(counterId: string, frame: Buffer, read: AirRead): string {
  const id = crypto.randomUUID();
  lastRead.set(counterId, { id, at: Date.now(), frame, read });
  return id;
}
export function airReadById(counterId: string, id: unknown) {
  const r = lastRead.get(counterId);
  return r && r.id === id && Date.now() - r.at < 10 * 60_000 ? r : null;
}
