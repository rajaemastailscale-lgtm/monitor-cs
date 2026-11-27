import { env } from './env.ts';

/**
 * WhatsApp to the customer after the transaction (nota + laporan XRF links).
 *
 * 1. api.co.id Chat Gateway (WA_API_CO_ID_KEY) — official WhatsApp Business API:
 *    POST {WA_API_CO_ID_BASE_URL}/api/v1/public/messages/send, Bearer key.
 *    WhatsApp only lets a business start a chat with an APPROVED template. Free text is only
 *    delivered within 24 h after the customer last messaged the business number.
 *    So set WA_TEMPLATE (a template whose body has 4 variables:
 *    {{1}} nama, {{2}} no. transaksi, {{3}} total, {{4}} link nota). It is used once Meta approved it; until then, and
 *    without WA_TEMPLATE, plain text is sent.
 * 2. Generic webhook (WA_WEBHOOK_URL): POST {"to","message"} with Bearer WA_WEBHOOK_TOKEN.
 * Without either, CS uses the "Kirim via WhatsApp" button (wa.me link) in the console.
 */
export const waEnabled = () => !!(env.waApiCoIdKey || env.waWebhookUrl);

export interface WaContent {
  text: string; // full message (text mode / webhook)
  params: string[]; // template body variables
}

let phoneIdCache: string | null = null;

/** The connected business number: WA_PHONE_NUMBER_ID, else the account's primary number. */
async function phoneNumberId(): Promise<string> {
  if (env.waPhoneNumberId) return env.waPhoneNumberId;
  if (phoneIdCache) return phoneIdCache;
  const res = await fetch(`${env.waApiCoIdBaseUrl}/api/v1/public/phone-numbers`, {
    headers: { authorization: `Bearer ${env.waApiCoIdKey}` },
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json().catch(() => ({}))) as any;
  const list: any[] = body?.data ?? [];
  const n = list.find((p) => p.is_primary && p.connection_status === 'connected') ?? list.find((p) => p.connection_status === 'connected');
  if (!n) throw new Error('belum ada nomor WhatsApp yang tersambung di api.co.id');
  phoneIdCache = String(n.phone_number_id);
  return phoneIdCache;
}

let tplCache: { approved: boolean; at: number } | null = null;

/** Template status at api.co.id (cached 5 min). Until Meta approves it, plain text is sent instead. */
async function templateApproved(): Promise<boolean> {
  if (!env.waTemplate) return false;
  if (tplCache && Date.now() - tplCache.at < 5 * 60_000) return tplCache.approved;
  try {
    const res = await fetch(`${env.waApiCoIdBaseUrl}/api/v1/public/templates?status=APPROVED&limit=100`, {
      headers: { authorization: `Bearer ${env.waApiCoIdKey}` },
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) return tplCache?.approved ?? true; // status unknown: try the template
    const approved = (body?.data ?? []).some((t: any) => t.template_name === env.waTemplate && t.status === 'APPROVED');
    tplCache = { approved, at: Date.now() };
    return approved;
  } catch {
    return tplCache?.approved ?? true;
  }
}

async function sendApiCoId(to: string, c: WaContent): Promise<{ ok: boolean; error?: string }> {
  try {
    const base = { phone_number: to, channel: 'whatsapp', whatsapp_phone_number_id: await phoneNumberId() };
    const useTemplate = await templateApproved();
    const payload = useTemplate
      ? {
          ...base,
          message_type: 'template',
          template: {
            name: env.waTemplate,
            language: { code: env.waTemplateLang },
            components: [{ type: 'body', parameters: c.params.map((text) => ({ type: 'text', text })) }],
          },
        }
      : { ...base, message_type: 'text', content: c.text };
    const res = await fetch(`${env.waApiCoIdBaseUrl}/api/v1/public/messages/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${env.waApiCoIdKey}` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
    const body = (await res.json().catch(() => ({}))) as any;
    if (!res.ok || body?.success === false) {
      const raw = String(body?.error?.message ?? body?.error ?? body?.message ?? `HTTP ${res.status}`);
      const hint = !useTemplate && /24|window|template|re-?engage|customer not found/i.test(raw)
        ? env.waTemplate
          ? ` — template ${env.waTemplate} belum disetujui Meta dan pelanggan belum chat ke nomor bisnis`
          : ' — pelanggan belum chat ke nomor bisnis; atur WA_TEMPLATE'
        : '';
      return { ok: false, error: `WhatsApp api.co.id: ${raw}${hint}` };
    }
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: `WhatsApp api.co.id tidak terjangkau: ${e.message}` };
  }
}

async function sendWebhook(to: string, message: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(env.waWebhookUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(env.waWebhookToken ? { authorization: `Bearer ${env.waWebhookToken}` } : {}),
      },
      body: JSON.stringify({ to, message }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return { ok: false, error: `Gateway WhatsApp menjawab HTTP ${res.status}` };
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: `Gateway WhatsApp tidak terjangkau: ${e.message}` };
  }
}

export async function sendWhatsApp(to: string, c: WaContent): Promise<{ ok: boolean; error?: string }> {
  if (env.waApiCoIdKey) return sendApiCoId(to, c);
  if (env.waWebhookUrl) return sendWebhook(to, c.text);
  return { ok: false, error: 'WhatsApp gateway belum diatur' };
}
