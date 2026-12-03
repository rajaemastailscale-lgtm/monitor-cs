import crypto from 'node:crypto';
import { WA_TEMPLATES, type WaKind, type WaPesan } from '@rajaemas/shared';
import { one, q } from './db.ts';
import { env } from './env.ts';

/**
 * WhatsApp to the customer: dana diproses (Head Store validated), dana terkirim / beli selesai (nota +
 * laporan), hasil Cek Emas, and the Google review request — one approved template each (see WA_TEMPLATES).
 *
 * 1. Dial by ACS, "WhatsApp Business API" v1.6: POST {base_url}/waba/v2/message. WhatsApp only lets a
 *    business start a chat with an APPROVED template, so every message is sent as its template (rename:
 *    WA_TEMPLATE_<KEY>). Authorization = SHA-256 (hex) of refId + key + password (the document does not name
 *    the algorithm; checked against devapi.dial.id, WA_DIAL_HASH changes it).
 *    "rc":"1" only means Dial accepted the message; a failed delivery is reported later (dialStatus).
 * 2. Generic webhook (WA_WEBHOOK_URL): POST {"to","message"} with Bearer WA_WEBHOOK_TOKEN.
 * Without either, CS uses the "Buka di WhatsApp" button (wa.me link) in the console.
 */
const HASHES = ['md5', 'sha1', 'sha256', 'sha512'];
const dialEnabled = () => !!(env.waDialUrl && env.waDialClientSid && env.waDialKey && env.waDialPassword && HASHES.includes(env.waDialHash));
if (env.waDialUrl && !dialEnabled())
  console.warn(`[wa] Dial by ACS belum aktif: isi WA_DIAL_CLIENT_SID, WA_DIAL_KEY, dan WA_DIAL_PASSWORD (WA_DIAL_HASH: ${HASHES.join(' / ')})`);
export const waEnabled = () => dialEnabled() || !!env.waWebhookUrl;

/** Template name per message (WA_TEMPLATE_<KEY> overrides the default from WA_TEMPLATES). */
const templateName = (kind: WaKind) => process.env[`WA_TEMPLATE_${kind.toUpperCase()}`]?.trim() || WA_TEMPLATES[kind].name;

/**
 * Value of a template variable. WhatsApp refuses a message whose variable is empty or holds a line break,
 * a tab, or more than four spaces in a row (a name or branch typed by staff can).
 */
const isiVariabel = (s: string) => s.replace(/\s+/g, ' ').trim() || '-';

/** Exported for tests. */
export function dialRequest(to: string, c: WaPesan, refId: string) {
  return {
    url: /\/waba\/v2\/message$/.test(env.waDialUrl) ? env.waDialUrl : `${env.waDialUrl}/waba/v2/message`,
    authorization: crypto.createHash(env.waDialHash).update(refId + env.waDialKey + env.waDialPassword).digest('hex'),
    body: {
      clientSid: env.waDialClientSid,
      refId,
      key: env.waDialKey,
      to,
      template: {
        name: templateName(c.kind),
        language: env.waTemplateLang,
        body: Object.fromEntries(c.params.map((text, i) => [`{{${i + 1}}}`, isiVariabel(text)])),
      },
    },
  };
}

const RC: Record<string, string> = { 2: 'gangguan di layanan Dial', 3: 'permintaan ganda', 4: 'permintaan ditolak', 5: 'gangguan sambungan Dial ke WhatsApp' };

export interface WaHasil {
  ok: boolean;
  error?: string;
  /** Dial reference of the message, kept in the audit log so a later delivery failure can be matched. */
  refId?: string;
}

async function sendDial(to: string, c: WaPesan): Promise<WaHasil> {
  const refId = `RE${crypto.randomBytes(13).toString('hex')}`; // unique, alphanumeric, max 30
  try {
    const r = dialRequest(to, c, refId);
    const res = await fetch(r.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: r.authorization },
      body: JSON.stringify(r.body),
      signal: AbortSignal.timeout(20_000),
    });
    const a: any = await res.json().catch(() => null);
    if (res.ok && String(a?.rc) === '1') return { ok: true, refId };
    const why = [RC[a?.rc], typeof a?.rm === 'string' ? a.rm : null].filter(Boolean).join(': ') || `HTTP ${res.status}`;
    return { ok: false, error: `WhatsApp Dial by ACS: ${why} (template ${templateName(c.kind)})` };
  } catch (e: any) {
    return { ok: false, error: `WhatsApp Dial by ACS tidak terjangkau: ${e.message}` };
  }
}

/** Dial's delivery status has no signature: the address given to ACS carries a secret instead. */
export function dialStatusSah(token: unknown): boolean {
  if (!env.waDialStatusToken || typeof token !== 'string') return false;
  const h = (s: string) => crypto.createHash('sha256').update(s).digest();
  return crypto.timingSafeEqual(h(token), h(env.waDialStatusToken));
}

/**
 * Delivery status from Dial (1 sent, 2 delivered, 3 read, 4 deleted, 5 failed, 6 unknown). Only "failed"
 * changes something: it is logged and the transaction no longer counts as sent, unless a later message of
 * the same kind went out. Returns the counter to refresh, or null.
 */
export async function dialStatus(b: any): Promise<string | null> {
  const refId = typeof b?.refId === 'string' ? b.refId.trim() : '';
  if (String(b?.status) !== '5' || !/^RE[0-9a-f]{26}$/.test(refId)) return null;
  const m = await one<any>(`SELECT id, tx_id, data FROM audit_log WHERE action = 'tx.whatsapp' AND data->>'refId' = $1`, [refId]);
  if (!m?.tx_id) return null;
  const baru = await q(
    `INSERT INTO audit_log (tx_id, actor, action, data)
     SELECT $1, 'sistem', 'tx.whatsapp_gagal', $2::jsonb
      WHERE NOT EXISTS (SELECT 1 FROM audit_log WHERE tx_id = $1 AND action = 'tx.whatsapp_gagal' AND data->>'refId' = $3) RETURNING id`,
    [m.tx_id, JSON.stringify({ to: m.data.to, kind: m.data.kind, refId, error: 'WhatsApp melaporkan pesan gagal terkirim' }), refId],
  );
  if (!baru.length) return null;
  if (['dana_terkirim', 'beli_selesai', 'hasil_cek'].includes(m.data.kind))
    await q(
      `UPDATE transactions SET wa_sent_at = NULL WHERE id = $1
        AND NOT EXISTS (SELECT 1 FROM audit_log WHERE tx_id = $1 AND action = 'tx.whatsapp' AND data->>'kind' = $2 AND id > $3)`,
      [m.tx_id, m.data.kind, m.id],
    );
  return (await one<any>('SELECT counter_id FROM transactions WHERE id = $1', [m.tx_id]))?.counter_id ?? null;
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

export async function sendWhatsApp(to: string, c: WaPesan): Promise<WaHasil> {
  if (dialEnabled()) return sendDial(to, c);
  if (env.waWebhookUrl) return sendWebhook(to, c.text);
  return { ok: false, error: 'WhatsApp gateway belum diatur' };
}
