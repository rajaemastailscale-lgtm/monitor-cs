import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from './env.ts';

/**
 * Saves a file under STORAGE_DIR and returns its relative path.
 * Swap for S3/R2 in production — callers only see the relative path + url().
 */
export async function saveFile(folder: string, buf: Buffer, ext = 'jpg'): Promise<string> {
  const day = new Date().toISOString().slice(0, 10);
  const rel = path.posix.join(folder, day, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`);
  const abs = path.join(env.storageDir, rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, buf);
  return rel;
}

export const fileUrl = (rel: string | null | undefined) => (rel ? `/files/${rel}` : null);
