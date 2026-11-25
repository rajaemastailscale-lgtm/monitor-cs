import fs from 'node:fs';
import path from 'node:path';

if (fs.existsSync('.env')) process.loadEnvFile('.env');

export const env = {
  port: Number(process.env.PORT ?? 8787),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://rajaemas:rajaemas@localhost:5433/rajaemas',
  secret: process.env.APP_SECRET ?? 'dev-secret-change-me',
  publicWebUrl: process.env.PUBLIC_WEB_URL ?? 'http://localhost:5173',
  storageDir: path.resolve(process.env.STORAGE_DIR ?? './storage'),
  aiEnabled: !!process.env.ANTHROPIC_API_KEY,
  aiModel: process.env.AI_MODEL || 'claude-opus-5-5',
};

if (env.secret === 'dev-secret-change-me') {
  console.warn('[env] APP_SECRET belum diatur — hanya untuk development.');
}
