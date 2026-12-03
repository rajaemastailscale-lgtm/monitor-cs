import { WA_TEMPLATES, type WaKind, type WaPesan } from '@rajaemas/shared';
import { env } from './env.ts';

/**
 * WhatsApp to the customer: dana diproses (Head Store validated), dana terkirim / beli selesai (nota +
 * laporan), hasil Cek Emas, and the Google review request — one approved template each (see WA_TEMPLATES).
 *
 * 1. Dial by ACS (WA_DIAL_URL + WA_DIAL_TOKEN): POST to WA_DIAL_URL. WhatsApp only lets a business start a
 *    chat with an APPROVED template, so every message is sent as its template (rename: WA_TEMPLATE_<KEY>).
 *    The body is the WhatsApp Cloud API template message. NOT yet checked against the Dial documentation:
 *    everything Dial-specific is in dialRequest() and dialError(), adjust it there.
 * 2. Generic webhook (WA_WEBHOOK_URL): POST {"to","message"} with Bearer WA_WEBHOOK_TOKEN.
 * Without either, CS uses the "Buka di WhatsApp" button (wa.me link) in the console.
 */
const dialEnabled = () => !!(env.waDialUrl && env.waDialToken);
export const waEnabled = () => dialEnabled() || !!env.waWebhookUrl;

/** Template name per message (WA_TEMPLATE_<KEY> overrides the default from WA_TEMPLATES). */
const templateName = (kind: WaKind) => process.env[`WA_TEMPLATE_${kind.toUpperCase()}`]?.trim() || WA_TEMPLATES[kind].name;

function dialRequest(to: string, c: WaPesan): { headers: Record<string, string>; body: unknown } {
  const bearer = env.waDialAuthHeader.toLowerCase() === 'authorization';
  return {
    headers: { [env.waDialAuthHeader]: bearer ? `Bearer ${env.waDialToken}` : env.waDialToken },
    body: {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'template',
      template: {
        name: templateName(c.kind),
        language: { code: env.waTemplateLang },
        components: [{ type: 'body', parameters: c.params.map((text) => ({ type: 'text', text })) }],
      },
    },
  };
}

/** Error text of a Dial answer, null = accepted. Some gateways answer HTTP 200 with success/status false. */
function dialError(res: Response, body: any): string | null {
  if (res.ok && !body?.error && body?.success !== false && body?.status !== false) return null;
  const raw = body?.error?.message ?? body?.error ?? body?.message;
  return typeof raw === 'string' && raw ? raw : `HTTP ${res.status}`;
}

async function sendDial(to: string, c: WaPesan): Promise<{ ok: boolean; error?: string }> {
  try {
    const r = dialRequest(to, c);
    const res = await fetch(env.waDialUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...r.headers },
      body: JSON.stringify(r.body),
      signal: AbortSignal.timeout(20_000),
    });
    const err = dialError(res, await res.json().catch(() => null));
    return err ? { ok: false, error: `WhatsApp Dial by ACS: ${err} (template ${templateName(c.kind)})` } : { ok: true };
  } catch (e: any) {
    return { ok: false, error: `WhatsApp Dial by ACS tidak terjangkau: ${e.message}` };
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
  if (dialEnabled()) return sendDial(to, c);
  if (env.waWebhookUrl) return sendWebhook(to, c.text);
  return { ok: false, error: 'WhatsApp gateway belum diatur' };
}
