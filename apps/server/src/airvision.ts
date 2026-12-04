import Anthropic from '@anthropic-ai/sdk';
import type { ScaleRoi } from '@rajaemas/shared';
import { env } from './env.ts';
import { prepareFrame } from './scale.ts';

/**
 * Reads the water scale's display (Alfa Mirage GKS-300 / GKS-3000, Matsuhaku TWS-153) from the "air" camera with
 * AI. The same display shows a weight in grams while weighing and the gold content (karat / %) or the
 * density afterwards, so the model reports the number together with the unit it sees and the server
 * decides what the number is. The console asks whenever the display changed (airAuto.ts); CS checks the numbers next to
 * the picture they were read from before recording them.
 */
const client = env.aiEnabled ? new Anthropic({ apiKey: env.aiApiKey, baseURL: env.aiBaseUrl, timeout: 20_000, maxRetries: 1 }) : null;

const PROMPT = `Foto ini adalah layar alat uji emas berbasis massa jenis (timbangan air), mis. Alfa Mirage GKS-300. Layarnya bisa terlihat miring atau terputar.
Layar yang sama menampilkan BERAT dalam gram saat menimbang, lalu HASIL setelah pengukuran selesai: karat (K), kadar (%), atau massa jenis (g/cm³, SG).

Salin semua angka pengukuran yang tampil di layar, beserta satuan yang benar-benar terlihat di dekatnya.
Alfa Mirage punya dua macam layar:
1. Layar BERAT: "Gold" kecil di kiri atas (hanya mode), angka besar dengan 3 desimal, lalu "g". Contoh "1.335 g". Titik desimalnya kecil dan bisa menempel pada angka di sebelahnya. Lingkaran kecil "o" yang menyala di kiri, sejajar tulisan STABLE, berarti berat sudah stabil.
2. Layar HASIL: "Gold" BESAR diikuti angka besar di baris yang sama, dan kadar % kecil di kiri atas. Angka setelah "Gold" besar itu SELALU karat walaupun huruf K tidak tampil: isi unit "K". Contoh "64.7%" kecil dan "Gold 16" besar = 64.7 % dan 16 K. Layar ini tidak memakai tanda "o".
   "Gold Hi" / "Gold Lo" besar berarti hasil di luar rentang alat, tidak ada karat.
Tulisan kecil seperti "1CA" di kanan = pilihan paduan, BUKAN hasil dan bukan bagian dari angka karat.
Baca HANYA yang menyala di layar. Abaikan merek dan semua yang tercetak di badan alat (mis. "PLATINUM TESTER", "PURITY %", "Resolution 0.001", daftar FUNCTION), jam dan tanggal. Jangan menghitung atau menebak: bila ada angka, titik desimal, atau satuan yang tidak yakin terbaca, isi readable false atau unit null.
Hati-hati dengan angka 7-segmen yang mirip (1/7, 3/8, 5/6, 6/8, 0/8, 9/8) dan titik desimal yang kecil.

Balas HANYA satu baris JSON tanpa penjelasan, contoh:
{"readable":true,"metal":"emas","range":null,"stable":true,"readings":[{"value":"5.180","unit":"g","main":true,"place":null}]}

- value: angka persis seperti di layar sebagai teks, termasuk nol di belakang dan tanda minus.
- unit: "g", "K", "%", "permil", "g/cm3", atau satuan lain persis seperti terlihat; null bila tidak terlihat.
- main: true hanya untuk angka besar di tengah layar; false untuk angka kecil.
- place: "udara" atau "air" hanya bila layar menandai berat itu ditimbang di udara / di dalam air; selain itu null.
- metal: "emas", "platina", atau "perak" hanya bila layar menunjukkannya; selain itu null.
- range: "hi" atau "lo" bila layar menampilkan Hi / Lo; selain itu null. Angka % yang tampil bersamanya tetap disalin.
- stable: hanya untuk layar berat Alfa Mirage: true bila tanda "o" menyala, false bila tidak menyala; null untuk layar hasil, alat lain, atau bila bagian itu tertutup / silau.
- readable: false bila layar mati, tertutup, silau, buram, atau angkanya sedang berganti.`;

export interface AirRead {
  /** Weight on the display (g), and whether the display marks it as in air / in water. */
  berat: number | null;
  tempat: 'udara' | 'air' | null;
  densitas: number | null;
  /** Au %: as shown, or converted from the karat shown. */
  kadar: number | null;
  karat: number | null;
  /** The unit next to the big number was not readable: taken as karat (see parseAirAnswer). */
  karatDugaan: boolean;
  /** The % was not read: kadar comes from the karat, which the GKS-300 rounds to a whole number (64.7 % shows as 16). */
  kadarDariKarat: boolean;
  note: string | null;
}
const none = (note: string): AirRead => ({ berat: null, tempat: null, densitas: null, kadar: null, karat: null, karatDugaan: false, kadarDariKarat: false, note });

/**
 * Parses the model's answer. Exported for tests. The big number is either a weight in g or karat, so without
 * a readable unit it is karat — except with 3 decimals: that is how the GKS-300 shows weights (1.335 g), and
 * a weight whose "g" was missed must not become a purity. Other numbers without a unit are never used.
 */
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
    return none(`Kadar tidak terbaca: alat menilai terlalu ${o.range === 'lo' ? 'rendah (Lo' : 'tinggi (Hi'}${persenLayar != null ? ` ${String(persenLayar).slice(0, 8)}%` : ''}), di luar rentang alat — ukur ulang`);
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
      // every supported device shows decimals: without them the point was missed (1.335 g read as 1335)
      if (!raw.includes('.')) return none('Titik desimal berat tidak terbaca — baca ulang');
      if (o.stable === false) return none('Berat belum stabil — tunggu tanda "o" di samping STABLE menyala, lalu baca ulang');
      ok = set('berat', v, 0, 5000);
      out.tempat = r.place === 'udara' || r.place === 'air' ? r.place : null;
    } else if (/^(k|kt|karat|carat)$/.test(unit)) ok = !/\.\d{3,}$/.test(raw) && set('karat', v, 1, 24);
    else if (unit === '%') ok = set('kadar', v, 0, 100);
    else if (unit === 'permil' || unit === '‰') ok = set('kadar', Math.round(v * 10) / 100, 0, 100);
    else if (/^(g\/cm3|g\/cc|sg)$/.test(unit)) ok = set('densitas', v, 1, 22);
    else if (!unit && r.main === true && !/\.\d{3,}$/.test(raw)) {
      ok = set('karat', v, 1, 24);
      out.karatDugaan = true;
    } else if (!unit) return none('Angka terbaca, tapi satuannya tidak terlihat — pastikan seluruh layar masuk gambar');
    else return none(`Satuan di layar "${String(r.unit).slice(0, 12)}" tidak dikenali`);
    if (!ok) return none('Angka di layar di luar rentang wajar — baca ulang');
  }
  if (out.berat === 0 && out.karat == null && out.kadar == null && out.densitas == null) return none('Layar menunjukkan 0 g — letakkan emas di alat dulu');
  if ((out.karat != null || out.kadar != null) && (o.metal === 'platina' || o.metal === 'perak')) return none(`Alat sedang di mode ${o.metal}, bukan emas`);
  // The two numbers are the same result: more than 1 K apart means one of them was misread.
  if (out.kadar != null && out.karat != null && Math.abs((out.kadar / 100) * 24 - out.karat) > 1) return none(`Karat (${out.karat}K) dan kadar (${out.kadar}%) di layar tidak cocok — baca ulang`);
  if (out.kadar == null && out.karat != null) {
    out.kadar = Math.round((out.karat / 24) * 10000) / 100;
    out.kadarDariKarat = true;
  }
  return out;
}

/** The model saw numbers, but they cannot be right (point missed, karat and % disagree) or their unit was not seen. */
function ragu(jawaban: string): boolean {
  const r = parseAirAnswer(jawaban);
  return r.berat == null && r.kadar == null && r.densitas == null && !/"readable"\s*:\s*false/.test(jawaban);
}

/** Asks the models in order (env.aiModelAir, usually just one). The next one is asked when
 *  a model is used up, busy, down, gives no answer, or its numbers are doubtful. A display that is off or
 *  covered is final: that is most pictures, and asking again would only cost money. Exported for tests. */
export async function tanyaBerurutan(models: string[], tanya: (model: string) => Promise<string>): Promise<string | null> {
  let terakhir: string | null = null;
  for (const model of models) {
    try {
      const jawaban = await tanya(model);
      if (!jawaban.trim()) {
        console.warn(`[air] ${model}: jawaban kosong`);
        continue;
      }
      if (!ragu(jawaban)) return jawaban;
      terakhir = jawaban;
    } catch (err) {
      console.warn(`[air] ${model} gagal:`, err instanceof Anthropic.APIError ? `${err.status} ${err.message}` : err);
    }
  }
  return terakhir;
}

/** jawaban = the AI's raw answer, null when there was none (every model down or used up, refused). */
export async function readAirFrame(jpeg: Buffer, roi: ScaleRoi | null): Promise<{ read: AirRead; jawaban: string | null }> {
  if (!client) return { read: none('AI belum diatur di server (AI_API_KEY)'), jawaban: null };
  const crop = roi ? await prepareFrame(jpeg, roi).catch(() => jpeg) : jpeg;
  const image = (b: Buffer) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data: b.toString('base64') } });
  const jawaban = await tanyaBerurutan(env.aiModelAir, async (model) => {
    const res = await client.messages.create({
      model,
      max_tokens: 2500, // some models think first, and that counts too
      ...(/^claude-(opus|sonnet|haiku)-5/.test(model) ? { output_config: { effort: 'low' as const } } : {}),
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
    // cut off halfway = no answer
    return res.stop_reason === 'max_tokens' || res.stop_reason === 'refusal' ? '' : res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
  });
  if (jawaban == null) return { read: none('Layanan AI sedang tidak bisa dihubungi — coba lagi atau isi manual'), jawaban: null };
  return { read: parseAirAnswer(jawaban), jawaban };
}

/** Latest AI readings per counter with their pictures: the proof photo when CS records the numbers. Several, because
 *  the display is read again (gold taken off) before CS has recorded the result. */
const SIMPAN = 8;
const lastReads = new Map<string, { id: string; at: number; frame: Buffer; read: AirRead }[]>();
export function keepAirRead(counterId: string, frame: Buffer, read: AirRead): string {
  const id = crypto.randomUUID();
  lastReads.set(counterId, [{ id, at: Date.now(), frame, read }, ...(lastReads.get(counterId) ?? [])].slice(0, SIMPAN));
  return id;
}
export function airReadById(counterId: string, id: unknown) {
  const r = lastReads.get(counterId)?.find((x) => x.id === id);
  return r && Date.now() - r.at < 10 * 60_000 ? r : null;
}
