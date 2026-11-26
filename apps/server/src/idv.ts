import { env } from './env.ts';

/**
 * Identity verification against official population data (Dukcapil) through
 * api.co.id ID Verification: POST {IDV_BASE_URL}/id-verification/verify
 * header x-api-co-id, multipart: nik, name, date_of_birth (DD-MM-YYYY), identity (KTP photo).
 * Costs Rp 4.000 per processed request, also when the result is "rejected".
 */
export const idvEnabled = () => !!env.idvApiKey;

export interface IdvResult {
  result: 'verified' | 'rejected';
  referenceNumber: string | null;
  message: string | null;
  rejectCode: string | null;
  rejectReason: string | null;
  raw: unknown;
}

/** providerDown = the request did not reach a verdict (provider error/timeout), no points charged. */
export class IdvError extends Error {
  constructor(message: string, public status: number, public providerDown: boolean) {
    super(message);
  }
}

const MESSAGES: Record<number, string> = {
  401: 'API key verifikasi KTP tidak valid',
  402: 'Saldo points api.co.id habis — isi ulang di dashboard api.co.id',
  403: 'Akun api.co.id belum lolos eKYC — selesaikan verifikasi akun di dashboard api.co.id',
};

export async function verifyIdentity(input: { nik: string; name: string; dob: string; image: Buffer; mime: string }): Promise<IdvResult> {
  if (!env.idvApiKey) throw new IdvError('Verifikasi KTP belum diaktifkan', 400, false);
  const form = new FormData();
  form.append('nik', input.nik);
  form.append('name', input.name);
  form.append('date_of_birth', input.dob);
  const ext = input.mime === 'image/png' ? 'png' : 'jpg';
  form.append('identity', new Blob([new Uint8Array(input.image)], { type: input.mime }), `ktp.${ext}`);

  let res: Response;
  try {
    res = await fetch(`${env.idvBaseUrl}/id-verification/verify`, {
      method: 'POST',
      headers: { 'x-api-co-id': env.idvApiKey },
      body: form,
      signal: AbortSignal.timeout(60_000),
    });
  } catch (e: any) {
    throw new IdvError(`Layanan verifikasi KTP tidak terjangkau (${e.name === 'TimeoutError' ? 'timeout' : e.message})`, 504, true);
  }

  const body = (await res.json().catch(() => ({}))) as any;
  if (!res.ok || body?.is_success === false) {
    const status = res.ok ? 400 : res.status;
    const providerDown = status >= 500;
    const msg = MESSAGES[status] ?? body?.message ?? `HTTP ${status}`;
    throw new IdvError(providerDown ? `Layanan verifikasi sedang gangguan: ${msg}` : `Verifikasi KTP gagal: ${msg}`, status, providerDown);
  }
  const d = body?.data ?? {};
  if (d.result !== 'verified' && d.result !== 'rejected') {
    throw new IdvError(`Jawaban layanan verifikasi tidak dikenal: ${JSON.stringify(d).slice(0, 120)}`, 502, true);
  }
  return {
    result: d.result,
    referenceNumber: d.reference_number ?? null,
    message: d.message ?? null,
    rejectCode: d.reject_reason?.code ?? null,
    rejectReason: d.reject_reason?.reason ?? null,
    raw: body,
  };
}
