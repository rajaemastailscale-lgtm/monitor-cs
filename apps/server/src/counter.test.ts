// Menambah counter: lanjut nomor, banyak sekaligus, urutan, nama kembar. Needs TEST_DATABASE_URL (see cek.test.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

test('counter lebih dari 3 per cabang', { skip: TEST_DATABASE_URL ? false : 'TEST_DATABASE_URL belum diatur' }, async (t) => {
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  process.env.APP_SECRET = 'test-secret';
  process.env.STORAGE_DIR = `${tmpdir()}/rajaemas-test-${randomUUID()}`;
  for (const k of ['WA_DIAL_URL', 'WA_WEBHOOK_URL', 'AI_API_KEY', 'API_CO_ID_KEY', 'EZMETERAI_API_KEY', 'CRM_API_URL', 'CRM_API_KEY']) process.env[k] = '';
  const { applySchema, one, pool } = await import('./db.ts');
  const { issueStaffToken } = await import('./auth.ts');
  const { routes } = await import('./routes.ts');
  const Fastify = (await import('fastify')).default;
  const websocket = (await import('@fastify/websocket')).default;
  await applySchema();
  const x = randomUUID().slice(0, 8);
  const branch = (await one(`INSERT INTO branches (kode, nama, harga_murni) VALUES ($1,$1,2000000) RETURNING id`, [`CT-${x}`])).id as string;
  const akun = async (role: string) => {
    const s = await one(`INSERT INTO staff (branch_id, nama, username, pin_hash, role) VALUES ($1,$2,$3,'',$2) RETURNING id`, [branch, role, `${role}-${x}`]);
    return issueStaffToken({ sid: s.id, branchId: branch, nama: role, role } as any);
  };
  const [admin, cs] = [await akun('admin'), await akun('cs')];
  const app = Fastify({ logger: false });
  t.after(async () => {
    await app.close();
    await pool.end();
  });
  await app.register(websocket);
  await app.register(routes);
  await app.ready();
  const tambah = (payload: object, token = admin) =>
    app.inject({ method: 'POST', url: '/api/admin/counters', headers: { authorization: `Bearer ${token}` }, payload });
  const daftar = async (url: string) =>
    (await app.inject({ url, headers: { authorization: `Bearer ${admin}` } })).json().counters.map((c: { nama: string }) => c.nama);
  const urut = (n: number) => Array.from({ length: n }, (_, i) => `Counter ${i + 1}`);

  assert.equal((await tambah({ jumlah: 3 })).statusCode, 200);
  assert.equal((await tambah({ jumlah: 1 })).json().counters[0].nama, 'Counter 4');
  assert.equal((await tambah({ jumlah: 8 })).statusCode, 200);
  for (const url of ['/api/admin/overview', '/api/tablet/counters', '/api/me', '/api/edge']) assert.deepEqual(await daftar(url), urut(12), url);

  assert.equal((await tambah({ nama: 'Counter VIP' })).statusCode, 200);
  assert.equal((await tambah({ nama: 'counter 4' })).statusCode, 400);
  for (const jumlah of [0, 11, 1.5, 'x', null]) assert.equal((await tambah({ jumlah })).statusCode, 400, String(jumlah));
  assert.equal((await tambah({})).statusCode, 400);
  assert.equal((await tambah({ jumlah: 1 }, cs)).statusCode, 403);

  await Promise.all([tambah({ jumlah: 2 }), tambah({ jumlah: 2 })]);
  const semua = await daftar('/api/admin/overview');
  assert.deepEqual(semua.filter((n: string) => n !== 'Counter VIP'), urut(16));
});
