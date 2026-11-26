import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (fs.existsSync('.env')) process.loadEnvFile('.env');

export const env = {
  port: Number(process.env.PORT ?? 8787),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://rajaemas:rajaemas@localhost:5433/rajaemas',
  secret: process.env.APP_SECRET ?? 'dev-secret-change-me',
  publicWebUrl: (process.env.PUBLIC_WEB_URL ?? 'http://localhost:5173').replace(/\/$/, ''),
  webDist: path.resolve(process.env.WEB_DIST ?? fileURLToPath(new URL('../../web/dist', import.meta.url))),
  storageDir: path.resolve(process.env.STORAGE_DIR ?? './storage'),
  // Own names (not ANTHROPIC_*) so a machine-wide Anthropic config never overrides them.
  aiApiKey: process.env.AI_API_KEY ?? '',
  aiBaseUrl: process.env.AI_BASE_URL || undefined, // e.g. https://router.classai.id
  aiEnabled: !!process.env.AI_API_KEY,
  // api.co.id: KTP OCR + ID Verification (same key)
  idvApiKey: process.env.API_CO_ID_KEY || process.env.IDV_API_KEY || '',
  idvBaseUrl: (process.env.API_CO_ID_BASE_URL || process.env.IDV_BASE_URL || 'https://use.api.co.id').replace(/\/$/, ''),
  waWebhookUrl: process.env.WA_WEBHOOK_URL || '',
  waWebhookToken: process.env.WA_WEBHOOK_TOKEN || '',
  aiModel: process.env.AI_MODEL || 'claude-opus-5-5',
};

if (env.secret === 'dev-secret-change-me') {
  console.warn('[env] APP_SECRET belum diatur — hanya untuk development.');
}
