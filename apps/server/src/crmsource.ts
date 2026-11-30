// Data CS (customer service) dari RajaEmas CRM — API v1, read-only, header X-API-Key.
//   GET /outlets            → daftar outlet (dipilih admin untuk ditautkan ke cabang)
//   GET /customer-services  → CS beserta outlet-nya
// Cabang yang sudah ditautkan ke outlet mendapat CS outlet itu sebagai petugas (role cs).
// CS yang tidak ada lagi di CRM, atau pindah ke outlet yang tidak ditautkan, dinonaktifkan
// (tidak bisa login); riwayat transaksinya tetap utuh. PIN tetap diatur admin di aplikasi ini.
// Bukan crm.ts: itu API keluar untuk tim CRM; modul ini menarik data DARI CRM.
import { one, pool, q, audit } from './db.ts';

const base = (process.env.CRM_API_URL ?? '').trim().replace(/\/+$/, '');
export const CRM_API_URL = !base ? '' : /\/api\/v\d+$/.test(base) ? base : base + '/api/v1';
const CRM_API_KEY = (process.env.CRM_API_KEY ?? '').trim();
export const crmSourceEnabled = () => !!(CRM_API_URL && CRM_API_KEY);

const SYNC_EVERY_MS = 30 * 60_000;

interface CrmOutlet {
  id: number;
  name: string;
  city?: { id: number; name: string } | null;
  province?: string | null;
}
interface CrmCs {
  id: number;
  name: string;
  email: string | null;
  outlet: { id: number; name: string } | null;
}

let status: { at: string | null; ok: boolean; error: string | null; outlets: number; cs: number; changes: SyncChanges | null } = {
  at: null,
  ok: false,
  error: null,
  outlets: 0,
  cs: 0,
  changes: null,
};
let running: Promise<SyncResult> | null = null;

async function get<T>(path: string): Promise<{ data: T; meta?: { current_page: number; last_page: number } }> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(CRM_API_URL + path, {
      headers: { 'X-API-Key': CRM_API_KEY, accept: 'application/json', 'user-agent': 'RajaEmas-CSMonitor/1.0' },
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 429 && attempt < 4) {
      const wait = Number(res.headers.get('retry-after')) || 5 * attempt;
      await new Promise((r) => setTimeout(r, Math.min(wait, 30) * 1000));
      continue;
    }
    const body: any = await res.json().catch(() => null);
    if (!res.ok || !body?.success) {
      const msg = body?.message ?? res.statusText;
      throw new Error(res.status === 401 ? `kunci API CRM ditolak (401: ${msg})` : `HTTP ${res.status}: ${msg}`);
    }
    return body;
  }
}

/** All pages of a list endpoint (per_page = the endpoint's max). */
async function all<T>(path: string, perPage: number): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page <= 500; page++) {
    const r = await get<T[]>(`${path}${path.includes('?') ? '&' : '?'}per_page=${perPage}&page=${page}`);
    if (!Array.isArray(r.data)) throw new Error(`format ${path} tidak dikenal`);
    out.push(...r.data);
    if (!r.meta || page >= r.meta.last_page || !r.data.length) return out;
  }
  return out;
}

/** CRM email → login username: local part, lowercase, [a-z0-9._-], 3–30 chars. */
function usernameFrom(cs: CrmCs) {
  const local = (cs.email ?? '').split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '');
  const fromName = cs.name.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '');
  const u = (local || fromName || 'cs').slice(0, 24);
  return u.length >= 3 ? u : `cs.${cs.id}`;
}

interface SyncChanges {
  added: string[];
  updated: string[];
  deactivated: string[];
}
type SyncResult = { ok: true; outlets: number; cs: number; changes: SyncChanges } | { ok: false; error: string };

async function doSync(actor: string): Promise<SyncResult> {
  try {
    const [outlets, css] = await Promise.all([all<CrmOutlet>('/outlets', 200), all<CrmCs>('/customer-services', 200)]);
    const changes: SyncChanges = { added: [], updated: [], deactivated: [] };
    // An empty answer is far more likely a CRM fault than "every CS left": never deactivate everyone on it.
    if (!css.length && (await one('SELECT 1 FROM staff WHERE crm_cs_id IS NOT NULL AND active LIMIT 1')))
      throw new Error('CRM mengembalikan 0 CS — sinkron dibatalkan, data petugas tidak diubah');
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      for (const o of outlets)
        await c.query(
          `INSERT INTO crm_outlets (id, name, city, province, synced_at) VALUES ($1,$2,$3,$4, now())
           ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, city = EXCLUDED.city, province = EXCLUDED.province, synced_at = now()`,
          [o.id, o.name, o.city?.name ?? null, o.province ?? null],
        );
      // Outlets gone from the CRM: drop from the list (a branch keeps its link until the admin changes it).
      await c.query('DELETE FROM crm_outlets WHERE NOT (id = ANY($1::int[]))', [outlets.map((o) => o.id)]);

      const branchOf = new Map<number, string>(
        (await c.query('SELECT id, crm_outlet_id FROM branches WHERE crm_outlet_id IS NOT NULL')).rows.map((b) => [b.crm_outlet_id, b.id]),
      );
      const kept: number[] = [];
      for (const cs of css) {
        const branchId = cs.outlet ? branchOf.get(cs.outlet.id) : undefined;
        if (!branchId || !cs.name?.trim()) continue;
        kept.push(cs.id);
        const nama = cs.name.trim().toUpperCase();
        const email = cs.email?.trim().toLowerCase() || null;
        const cur = (await c.query('SELECT id, nama, email, branch_id, active FROM staff WHERE crm_cs_id = $1', [cs.id])).rows[0];
        if (cur) {
          if (cur.nama !== nama || cur.email !== email || cur.branch_id !== branchId || !cur.active) changes.updated.push(nama);
          await c.query('UPDATE staff SET nama = $2, email = $3, branch_id = $4, active = true, crm_synced_at = now() WHERE id = $1', [
            cur.id,
            nama,
            email,
            branchId,
          ]);
          continue;
        }
        // A staff member added by hand earlier with the same email becomes this CRM CS (keeps PIN & history).
        const manual = email
          ? (await c.query('SELECT id FROM staff WHERE crm_cs_id IS NULL AND lower(email) = $1 LIMIT 1', [email])).rows[0]
          : null;
        if (manual) {
          await c.query('UPDATE staff SET crm_cs_id = $2, nama = $3, branch_id = $4, active = true, crm_synced_at = now() WHERE id = $1', [
            manual.id,
            cs.id,
            nama,
            branchId,
          ]);
          changes.updated.push(nama);
          continue;
        }
        let username = usernameFrom(cs);
        if ((await c.query('SELECT 1 FROM staff WHERE username = $1', [username])).rowCount) username = `${username.slice(0, 22)}.${cs.id}`;
        // No PIN yet (empty hash): the admin sets one before this CS can log in.
        await c.query(
          `INSERT INTO staff (branch_id, nama, username, pin_hash, role, crm_cs_id, email, active, crm_synced_at)
           VALUES ($1,$2,$3,'','cs',$4,$5,true, now())`,
          [branchId, nama, username, cs.id, email],
        );
        changes.added.push(nama);
      }
      const gone = await c.query(
        `UPDATE staff SET active = false WHERE crm_cs_id IS NOT NULL AND active AND NOT (crm_cs_id = ANY($1::int[])) RETURNING nama`,
        [kept],
      );
      changes.deactivated.push(...gone.rows.map((r) => r.nama));
      await c.query('COMMIT');
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      c.release();
    }
    status = { at: new Date().toISOString(), ok: true, error: null, outlets: outlets.length, cs: css.length, changes };
    if (changes.added.length || changes.updated.length || changes.deactivated.length) {
      await audit(null, actor, 'staff.crm_sync', changes);
      console.log(`[crm-cs] +${changes.added.length} diubah ${changes.updated.length} nonaktif ${changes.deactivated.length}`);
    }
    return { ok: true, outlets: outlets.length, cs: css.length, changes };
  } catch (e) {
    const error = (e as Error).message;
    if (error !== status.error) console.warn(`[crm-cs] sinkron CS dari ${CRM_API_URL} gagal: ${error}`);
    status = { ...status, at: new Date().toISOString(), ok: false, error };
    return { ok: false, error };
  }
}

/** One sync at a time; a second caller waits for the running one. */
export function syncCrmStaff(actor = 'sistem'): Promise<SyncResult> {
  if (!crmSourceEnabled()) return Promise.resolve({ ok: false, error: 'CRM_API_URL / CRM_API_KEY belum diisi' });
  running ??= doSync(actor).finally(() => (running = null));
  return running;
}

export async function startCrmStaffSync() {
  if (!crmSourceEnabled()) {
    console.log('[crm-cs] CRM_API_URL / CRM_API_KEY kosong — petugas diatur manual oleh admin');
    return;
  }
  // Not awaited: a slow CRM must not hold up the server start.
  void syncCrmStaff().then((r) => console.log(`[crm-cs] sumber ${CRM_API_URL} — ${r.ok ? `${r.cs} CS, ${r.outlets} outlet` : 'GAGAL: ' + r.error}`));
  setInterval(() => void syncCrmStaff(), SYNC_EVERY_MS).unref();
}

export async function crmStaffStatus(branchId: string) {
  const b = await one<{ crm_outlet_id: number | null }>('SELECT crm_outlet_id FROM branches WHERE id = $1', [branchId]);
  const outlets = crmSourceEnabled()
    ? await q(
        `SELECT o.id, o.name, o.city, o.province, b.kode AS linked_branch
           FROM crm_outlets o LEFT JOIN branches b ON b.crm_outlet_id = o.id ORDER BY o.name`,
      )
    : [];
  return {
    enabled: crmSourceEnabled(),
    url: CRM_API_URL || null,
    outletId: b?.crm_outlet_id ?? null,
    outlets,
    lastSync: status,
    everyMinutes: SYNC_EVERY_MS / 60_000,
  };
}
