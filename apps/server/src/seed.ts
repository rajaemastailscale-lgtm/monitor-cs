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

for (const [username, nama, role] of [
  ['admin', 'ADMIN PUSAT', 'admin'],
  ['cs1', 'CS SATU', 'cs'],
]) {
  await q(
    `INSERT INTO staff (branch_id, nama, username, pin_hash, role) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (username) DO NOTHING`,
    [branch.id, nama, username, hashPin('123456'), role],
  );
}

console.log(`
Seed selesai.
  Login CS      : cs1 / 123456   (admin: admin / 123456)
  Tablet        : http://localhost:5173/tablet/${counter.display_token}
  Agent token   : ${counter.agent_token}
`);
await pool.end();
