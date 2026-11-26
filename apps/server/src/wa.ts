import { env } from './env.ts';

/**
 * Sends a WhatsApp text through a gateway webhook (WhatsApp Business API provider,
 * Fonnte/Wablas relay, or your own service). The gateway receives:
 *   POST WA_WEBHOOK_URL   Authorization: Bearer WA_WEBHOOK_TOKEN
 *   {"to":"628123456789","message":"…"}
 * and must answer 2xx when the message is accepted.
 * Without WA_WEBHOOK_URL nothing is sent automatically; CS can still use the
 * "Kirim via WhatsApp" button (wa.me link) in the console.
 */
export const waEnabled = () => !!env.waWebhookUrl;

export async function sendWhatsApp(to: string, message: string): Promise<{ ok: boolean; error?: string }> {
  if (!env.waWebhookUrl) return { ok: false, error: 'WA_WEBHOOK_URL belum diatur' };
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
