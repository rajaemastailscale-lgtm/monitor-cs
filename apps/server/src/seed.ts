// Dev seed: 1 branch, 1 counter, 2 staff. Safe to re-run.
import { applySchema, one, pool, q } from './db.ts';
import { hashPin, randomToken } from './auth.ts';

await applySchema();

const branch = await one(
  `INSERT INTO branches (kode, nama, alamat, harga_murni, harga_updated_at)
   VALUES ('PST', 'RAJA EMAS - PUSAT', 'Alamat cabang (ubah di database)', 2050000, now())
   ON CONFLICT (kode) DO UPDATE SET nama = EXCLUDED.nama RETURNING id`,
);

let counter = await one('SELECT * FROM counters WHERE branch_id = $1 AND nama = $2', [branch.id, 'Counter 1']);
if (!counter) {
  counter = await one(
    `INSERT INTO counters (branch_id, nama, display_token, agent_token) VALUES ($1,'Counter 1',$2,$3) RETURNING *`,
    [branch.id, randomToken(), randomToken()],
  );
}

// Admin: only created when no admin exists yet, so re-running the seed never brings back a
// default login. Set ADMIN_USERNAME / ADMIN_PASSWORD (in .env) for production.
const hasAdmin = await one("SELECT 1 FROM staff WHERE role = 'admin' LIMIT 1");
const adminUser = (process.env.ADMIN_USERNAME || 'admin').toLowerCase();
if (!hasAdmin) {
  await q(
    `INSERT INTO staff (branch_id, nama, username, pin_hash, role) VALUES ($1,'ADMIN PUSAT',$2,$3,'admin')
     ON CONFLICT (username) DO NOTHING`,
    [branch.id, adminUser, hashPin(process.env.ADMIN_PASSWORD || '123456')],
  );
}
// Demo CS login (PIN 123456) only outside production.
if (process.env.NODE_ENV !== 'production') {
  await q(
    `INSERT INTO staff (branch_id, nama, username, pin_hash, role) VALUES ($1,'CS SATU','cs1',$2,'cs')
     ON CONFLICT (username) DO NOTHING`,
    [branch.id, hashPin('123456')],
  );
}

console.log(`
Seed selesai.
  Login CS      : ${process.env.NODE_ENV !== 'production' ? 'cs1 / 123456' : '(tidak dibuat di produksi)'}
  Admin         : ${hasAdmin ? 'sudah ada (tidak diubah)' : `${adminUser} / ${process.env.ADMIN_PASSWORD ? '(dari ADMIN_PASSWORD)' : '123456'}`}
  Tablet        : http://localhost:5173/tablet/${counter.display_token}
  Agent token   : ${counter.agent_token}
`);
await pool.end();
