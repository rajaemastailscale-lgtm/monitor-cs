// Google review link of each branch: the branch is looked up on Google Places (Find Place, by name and address)
// and its place id becomes https://search.google.com/local/writereview?placeid=… (the "write a review" page).
// Needs GOOGLE_PLACES_API_KEY with the Places API enabled. Only a place named "Raja Emas …" whose name or address
// names the branch's own area (Cengkareng, Petojo, …) is accepted.
import { env } from './env.ts';

export const placesEnabled = () => !!env.googlePlacesKey;
export const reviewUrl = (placeId: string) => `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`;
/** "RAJA EMAS - PETOJO - JAKARTA PUSAT" → "PETOJO - JAKARTA PUSAT" */
const tanpaMerek = (nama: string) => nama.replace(/^\s*raja\s*emas(\s*indonesia)?\s*[-–:]?\s*/i, '').trim();
export const namaRajaEmas = (nama: string) => /raja\s*emas/i.test(nama);

const rata = (t: string) => t.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();
/** Region words that many branches share: they never prove which branch a place is. */
const UMUM = /^(dki |daerah khusus ibukota )?(jakarta|kota|kab|kabupaten|prov|provinsi|jawa|banten|indonesia)\b/;
/**
 * Area names of a branch that tell it apart from the others: "RAJA EMAS - JAKARTA BARAT - CENGKARENG" → ["cengkareng"].
 * Only shared region words (Jakarta Barat, Kota …) → those are used.
 */
export function wilayahCabang(nama: string): string[] {
  const bagian = tanpaMerek(nama).split(/\s*[-–,/]\s*/).map(rata).filter(Boolean);
  const khas = bagian.filter((b) => !UMUM.test(b));
  return khas.length ? khas : bagian;
}
/** The Google place belongs to this branch: its name or address names the branch's own area (e.g. Cengkareng). */
export function cocokCabang(namaCabang: string, tempat: { nama: string; alamat?: string | null }): boolean {
  const w = wilayahCabang(namaCabang);
  if (!w.length) return true;
  const teks = ` ${rata(`${tempat.nama} ${tempat.alamat ?? ''}`)} `;
  return w.some((x) => teks.includes(` ${x} `));
}

export interface TempatGoogle {
  placeId: string;
  nama: string;
  alamat: string;
}

export async function cariTempat(nama: string, alamat: string | null): Promise<TempatGoogle | { error: string }> {
  const input = `Raja Emas Indonesia ${tanpaMerek(nama)} ${alamat ?? ''}`.replace(/\s+/g, ' ').trim().slice(0, 250);
  const u = new URL('https://maps.googleapis.com/maps/api/place/findplacefromtext/json');
  u.search = new URLSearchParams({ input, inputtype: 'textquery', fields: 'place_id,name,formatted_address', language: 'id', key: env.googlePlacesKey }).toString();
  try {
    const r = await fetch(u, { signal: AbortSignal.timeout(15_000) });
    const j = (await r.json().catch(() => ({}))) as { status?: string; error_message?: string; candidates?: { place_id: string; name: string; formatted_address?: string }[] };
    if (j.status === 'ZERO_RESULTS') return { error: 'tidak ditemukan di Google Maps' };
    if (j.status !== 'OK') return { error: `Google Places: ${j.error_message || j.status || `HTTP ${r.status}`}` };
    const raja = (j.candidates ?? []).filter((x) => namaRajaEmas(x.name));
    if (!raja.length) return { error: `yang ditemukan bukan toko Raja Emas (${j.candidates?.[0]?.name ?? '–'})` };
    // a Raja Emas store of another area is not this branch: never saved, admin pusat fills it in by hand
    const c = raja.find((x) => cocokCabang(nama, { nama: x.name, alamat: x.formatted_address }));
    if (!c) return { error: `yang ditemukan ${raja[0].name} (${raja[0].formatted_address ?? '–'}), bukan cabang ${wilayahCabang(nama).join(' / ')}` };
    return { placeId: c.place_id, nama: c.name, alamat: c.formatted_address ?? '' };
  } catch (e: any) {
    return { error: `Google Places tidak terjangkau (${e.message})` };
  }
}
