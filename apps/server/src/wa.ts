import { WA_TEMPLATES, type WaKind, type WaPesan } from '@rajaemas/shared';
import { env } from './env.ts';

/**
 * WhatsApp to the customer: dana diproses (Head Store validated), dana terkirim / beli selesai (nota +
 * laporan), and the Google review request — one approved template each (see WA_TEMPLATES).
 *
 * 1. api.co.id Chat Gateway (WA_API_CO_ID_KEY) — official WhatsApp Business API:
 *    POST {WA_API_CO_ID_BASE_URL}/api/v1/public/messages/send, Bearer key.
 *    WhatsApp only lets a business start a chat with an APPROVED template. Free text is only
 *    delivered within 24 h after the customer last messaged the business number.
 *    Each message uses its own template (re_dana_diproses, re_dana_terkirim, re_beli_selesai,
 *    re_minta_ulasan; rename with WA_TEMPLATE_<KEY>) once Meta approved it. Final messages fall back to the
 *    older WA_TEMPLATE (4 variables: nama, no. transaksi, total, link nota); otherwise plain text is sent.
 * 2. Generic webhook (WA_WEBHOOK_URL): POST {"to","message"} with Bearer WA_WEBHOOK_TOKEN.
 * Without either, CS uses the "Kirim via WhatsApp" button (wa.me link) in the console.
 */
export const waEnabled = () => !!(env.waApiCoIdKey || env.waWebhookUrl);


/** Template name per message (WA_TEMPLATE_<KEY> overrides the default from WA_TEMPLATES). */
const templateName = (kind: WaKind) => process.env[`WA_TEMPLATE_${kind.toUpperCase()}`]?.trim() || WA_TEMPLATES[kind].name;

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

let tplCache: { names: Set<string> | null; at: number } | null = null;

/** Approved template names at api.co.id (cached 5 min); null = status unknown (then templates are tried). */
async function approvedTemplates(): Promise<Set<string> | null> {
  if (tplCache && Date.now() - tplCache.at < 5 * 60_000) return tplCache.names;
  try {
    const res = await fetch(`${env.waApiCoIdBaseUrl}/api/v1/public/templates?status=APPROVED&limit=100`, {
      headers: { authorization: `Bearer ${env.waApiCoIdKey}` },
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) return tplCache?.names ?? null;
    const names = new Set<string>((body?.data ?? []).filter((t: any) => t.status === 'APPROVED').map((t: any) => String(t.template_name)));
    tplCache = { names, at: Date.now() };
    return names;
  } catch {
    return tplCache?.names ?? null;
  }
}

/** Template to use: this message's own template, else (final messages) the older WA_TEMPLATE; null = plain text. */
async function pickTemplate(c: WaPesan): Promise<{ name: string; params: string[] } | null> {
  const approved = await approvedTemplates();
  const own = { name: templateName(c.kind), params: c.params };
  const legacy = env.waTemplate && c.legacy ? { name: env.waTemplate, params: c.legacy } : null;
  if (!approved) return legacy ?? own; // status unknown: try a template rather than text
  if (approved.has(own.name)) return own;
  if (legacy && approved.has(legacy.name)) return legacy;
  return null;
}

async function sendApiCoId(to: string, c: WaPesan): Promise<{ ok: boolean; error?: string }> {
  try {
    const base = { phone_number: to, channel: 'whatsapp', whatsapp_phone_number_id: await phoneNumberId() };
    const tpl = await pickTemplate(c);
    const useTemplate = !!tpl;
    const payload = tpl
      ? {
          ...base,
          message_type: 'template',
          template: {
            name: tpl.name,
            language: { code: env.waTemplateLang },
            components: [{ type: 'body', parameters: tpl.params.map((text) => ({ type: 'text', text })) }],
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
        ? ` — template ${templateName(c.kind)} belum disetujui Meta dan pelanggan belum chat ke nomor bisnis`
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

export async function sendWhatsApp(to: string, c: WaPesan): Promise<{ ok: boolean; error?: string }> {
  if (env.waApiCoIdKey) return sendApiCoId(to, c);
  if (env.waWebhookUrl) return sendWebhook(to, c.text);
  return { ok: false, error: 'WhatsApp gateway belum diatur' };
}
