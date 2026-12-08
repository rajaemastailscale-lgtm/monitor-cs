import crypto from 'node:crypto';
import { env } from './env.ts';

const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64url');

export function sign(value: string): string {
  return crypto.createHmac('sha256', env.secret).update(value).digest('base64url').slice(0, 22);
}

export function verify(value: string, sig: string): boolean {
  const expected = sign(value);
  return expected.length === sig.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig));
}

export interface StaffSession {
  sid: string;
  branchId: string;
  nama: string;
  role: string;
  exp: number;
}

export function issueStaffToken(s: Omit<StaffSession, 'exp'>, hours = 12): string {
  const payload = b64(JSON.stringify({ ...s, exp: Date.now() + hours * 3600_000 }));
  return payload + '.' + sign(payload);
}

export function readStaffToken(token: string | undefined): StaffSession | null {
  if (!token) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig || !verify(payload, sig)) return null;
  const s = JSON.parse(Buffer.from(payload, 'base64url').toString()) as StaffSession;
  return s.exp > Date.now() ? s : null;
}

export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pin, salt, 32);
  return salt.toString('hex') + ':' + hash.toString('hex');
}

export function checkPin(pin: string, stored: string): boolean {
  const [saltHex, hashHex] = stored.split(':');
  const hash = crypto.scryptSync(pin, Buffer.from(saltHex, 'hex'), 32);
  return crypto.timingSafeEqual(hash, Buffer.from(hashHex, 'hex'));
}

export const randomToken = (bytes = 24) => crypto.randomBytes(bytes).toString('base64url');

/** Public, unguessable link for an item's XRF report. */
export const reportSlug = (itemId: string) => itemId + '.' + sign('laporan:' + itemId);
export function parseReportSlug(slug: string): string | null {
  const i = slug.lastIndexOf('.');
  if (i < 0) return null;
  const id = slug.slice(0, i);
  return verify('laporan:' + id, slug.slice(i + 1)) ? id : null;
}

/** Public link for the nota (receipt). */
export const notaSlug = (txId: string) => txId + '.' + sign('nota:' + txId);
export function parseNotaSlug(slug: string): string | null {
  const i = slug.lastIndexOf('.');
  if (i < 0) return null;
  const id = slug.slice(0, i);
  return verify('nota:' + id, slug.slice(i + 1)) ? id : null;
}

// ---------- Login brute-force guard ----------
// A 6-digit PIN has a million values: without a limit it can be guessed. Per account (the server sits
// behind the Dokploy proxy, so the client IP is not reliable): LOGIN_MAX wrong PINs within LOGIN_WINDOW_MS
// lock that username for LOGIN_LOCK_MS, from any device and through any door (staff login, edge login, the
// Antrian API's PIN check). Unknown usernames count the same, so the answer never tells which accounts
// exist. In memory: a restart clears it.
const LOGIN_MAX = 8;
const LOGIN_WINDOW_MS = 15 * 60_000;
const LOGIN_LOCK_MS = 5 * 60_000;
const loginFails = new Map<string, { n: number; first: number; lockedUntil: number }>();

/** Minutes this login is still locked for; 0 = not locked. */
export function loginLockedMin(login: string): number {
  const f = loginFails.get(login);
  return f && f.lockedUntil > Date.now() ? Math.ceil((f.lockedUntil - Date.now()) / 60_000) : 0;
}
export function loginFailed(login: string) {
  const now = Date.now();
  let f = loginFails.get(login);
  if (!f || now - f.first > LOGIN_WINDOW_MS) f = { n: 0, first: now, lockedUntil: 0 };
  f.n++;
  if (f.n >= LOGIN_MAX) (f.lockedUntil = now + LOGIN_LOCK_MS), (f.n = 0), (f.first = now);
  loginFails.set(login, f);
  if (loginFails.size > 10_000) for (const [k, v] of loginFails) if (now - v.first > LOGIN_WINDOW_MS && v.lockedUntil < now) loginFails.delete(k);
}
export const loginOk = (login: string) => void loginFails.delete(login);
