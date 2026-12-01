import { env } from './env.ts';

/**
 * Payout account check through api.co.id Bank Validation:
 *   GET {base}/validation/bank?bank_code&account_number&account_name  (header x-api-co-id)
 *   → data { is_valid, score 0–10 (name match, valid ≥ 7), name (masked holder), message, note }
 *   GET {base}/validation/bank/available → data.banks[{ bank_name, bank_code }]
 * Billed per subscription quota (hits), failed checks are not counted.
 */
export const bankValEnabled = () => !!env.bankApiCoIdKey;

export interface BankCheck {
  valid: boolean;
  score: number | null;
  name: string | null;
  message: string | null;
}

/** providerDown = no verdict (service error, quota, timeout): the account may be accepted unchecked. */
export class BankValError extends Error {
  constructor(message: string, public status: number, public providerDown: boolean) {
    super(message);
  }
}

const MESSAGES: Record<number, string> = {
  400: 'data rekening tidak lengkap',
  401: 'API key cek rekening tidak valid',
  402: 'langganan cek rekening api.co.id habis — perpanjang di dashboard api.co.id',
  403: 'akses cek rekening ditolak oleh api.co.id',
  429: 'kuota cek rekening api.co.id habis untuk saat ini',
};

async function call(pathAndQuery: string) {
  let res: Response;
  try {
    res = await fetch(`${env.idvBaseUrl}${pathAndQuery}`, {
      headers: { 'x-api-co-id': env.bankApiCoIdKey },
      signal: AbortSignal.timeout(25_000), // the provider never answers for some non-existent accounts
    });
  } catch (e: any) {
    throw new BankValError(`Layanan cek rekening tidak terjangkau (${e.name === 'TimeoutError' ? 'timeout' : e.message})`, 504, true);
  }
  const body = (await res.json().catch(() => ({}))) as any;
  if (!res.ok || body?.is_success === false) {
    const status = res.ok ? 400 : res.status;
    const msg = MESSAGES[status] ?? body?.message ?? `HTTP ${status}`;
    // anything but a bad request from us means the service could not give a verdict
    throw new BankValError(`Cek rekening gagal: ${msg}`, status, status !== 400);
  }
  return body?.data ?? {};
}

export async function checkAccount(input: { bankCode: string; norek: string; name: string }): Promise<BankCheck> {
  if (!env.bankApiCoIdKey) throw new BankValError('Cek rekening belum diaktifkan', 400, true);
  const qs = new URLSearchParams({ bank_code: input.bankCode, account_number: input.norek, account_name: input.name });
  const d = await call(`/validation/bank?${qs}`);
  if (typeof d.is_valid !== 'boolean') throw new BankValError(`Jawaban layanan cek rekening tidak dikenal: ${JSON.stringify(d).slice(0, 120)}`, 502, true);
  return {
    valid: d.is_valid,
    score: typeof d.score === 'number' ? d.score : null,
    name: d.name ?? null,
    message: d.message ?? d.note ?? null,
  };
}

let banksCache: { at: number; list: { name: string; code: string }[] } | null = null;

/** Every bank the service can check (≈140), cached for a day. */
export async function listBanks(): Promise<{ name: string; code: string }[]> {
  if (banksCache && Date.now() - banksCache.at < 24 * 3600_000) return banksCache.list;
  const d = await call('/validation/bank/available');
  const list = (Array.isArray(d.banks) ? d.banks : [])
    .filter((b: any) => b?.bank_code && b?.bank_name)
    .map((b: any) => ({ name: String(b.bank_name).replace(/\b\w/g, (c) => c.toUpperCase()), code: String(b.bank_code) }))
    .sort((a: any, b: any) => a.name.localeCompare(b.name, 'id'));
  banksCache = { at: Date.now(), list };
  return list;
}
