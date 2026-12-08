// Google review link of each branch: the branch is looked up on Google Places (Find Place, by name and address)
// and its place id becomes https://search.google.com/local/writereview?placeid=… (the "write a review" page).
// Needs GOOGLE_PLACES_API_KEY with the Places API enabled. Only a place named "Raja Emas …" is accepted.
import { env } from './env.ts';

export const placesEnabled = () => !!env.googlePlacesKey;
export const reviewUrl = (placeId: string) => `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`;
/** "RAJA EMAS - PETOJO - JAKARTA PUSAT" → "PETOJO - JAKARTA PUSAT" */
const tanpaMerek = (nama: string) => nama.replace(/^\s*raja\s*emas(\s*indonesia)?\s*[-–:]?\s*/i, '').trim();
export const namaRajaEmas = (nama: string) => /raja\s*emas/i.test(nama);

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
    const c = (j.candidates ?? []).find((x) => namaRajaEmas(x.name));
    if (!c) return { error: `yang ditemukan bukan toko Raja Emas (${j.candidates?.[0]?.name ?? '–'})` };
    return { placeId: c.place_id, nama: c.name, alamat: c.formatted_address ?? '' };
  } catch (e: any) {
    return { error: `Google Places tidak terjangkau (${e.message})` };
  }
}
