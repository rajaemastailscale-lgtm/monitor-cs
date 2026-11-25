import Anthropic from '@anthropic-ai/sdk';
import { env } from './env.ts';
import { broadcast, room, setScale } from './realtime.ts';

/**
 * Reads the scale's LCD from the "timbangan" camera frame.
 * The scale has no data port, so the camera is the only automatic source.
 * The reading is a *proposal*: CS still presses "Tetapkan berat", and the
 * frame at that moment is saved as proof for the customer.
 */

const client = env.aiEnabled ? new Anthropic({ apiKey: env.aiApiKey, baseURL: env.aiBaseUrl }) : null;

const PROMPT = `Foto ini adalah layar timbangan digital emas (satuan gram).
Baca angka berat yang tampil di layar.
Balas HANYA dengan angkanya memakai titik sebagai pemisah desimal, contoh: 1.32
Jika layar tidak terbaca, tertutup, atau kamera tidak mengarah ke layar, balas: NONE`;

export async function readScaleFrame(jpeg: Buffer): Promise<number | null> {
  if (!client) return null;
  try {
    const res = await client.beta.messages.create({
      model: env.aiModel,
      max_tokens: 2000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') } },
            { type: 'text', text: PROMPT },
          ],
        },
      ],
    });
    if (res.stop_reason === 'refusal') return null;
    const text = res.content
      .map((b) => (b.type === 'text' ? b.text : ''))
      .join('')
      .trim();
    const m = text.replace(',', '.').match(/-?\d+(\.\d+)?/);
    if (!m || /NONE/i.test(text)) return null;
    const v = Number(m[0]);
    return Number.isFinite(v) && v >= 0 && v < 5000 ? Math.round(v * 100) / 100 : null;
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) console.warn('[scale] rate limited');
    else if (err instanceof Anthropic.APIError) console.warn(`[scale] API error ${err.status}: ${err.message}`);
    else console.warn('[scale] error', err);
    return null;
  }
}

const loops = new Map<string, NodeJS.Timeout>();

export function startWeighing(counterId: string) {
  stopWeighing(counterId);
  const r = room(counterId);
  r.weighing = true;
  setScale(counterId, { value: null, stable: false, at: new Date().toISOString() });
  if (!client) return; // manual mode: UI shows live camera + input box

  const recent: (number | null)[] = [];
  let lastFrameAt = 0;
  let busy = false;
  const startedAt = Date.now();

  const tick = async () => {
    if (busy) return;
    if (Date.now() - startedAt > 5 * 60_000) return stopWeighing(counterId);
    const f = r.frames.get('timbangan');
    if (!f || f.at === lastFrameAt) return;
    busy = true;
    lastFrameAt = f.at;
    const value = await readScaleFrame(f.buf);
    busy = false;
    if (!r.weighing) return;
    recent.push(value);
    if (recent.length > 3) recent.shift();
    const stable = recent.length === 3 && value != null && value > 0 && recent.every((v) => v === value);
    setScale(counterId, { value, stable, at: new Date().toISOString() });
  };
  loops.set(counterId, setInterval(tick, 1200));
}

export function stopWeighing(counterId: string) {
  const t = loops.get(counterId);
  if (t) clearInterval(t);
  loops.delete(counterId);
  const r = room(counterId);
  if (r.weighing) {
    r.weighing = false;
    broadcast(counterId, { type: 'scale', reading: r.scale, weighing: false });
  }
}
