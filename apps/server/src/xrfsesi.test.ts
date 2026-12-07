// XRF readings from the device belong to the customer being served: readings received before the
// transaction on the counter started (an earlier customer) are not listed and cannot be attached.
// Needs TEST_DATABASE_URL (see cek.test.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const PIN = '123456';
process.env.DATABASE_URL = TEST_DATABASE_URL ?? '';
process.env.APP_SECRET = 'test-secret';
process.env.STORAGE_DIR = `${tmpdir()}/rajaemas-test-${randomUUID()}`;
for (const k of ['WA_DIAL_URL', 'WA_DIAL_PASSWORD', 'WA_WEBHOOK_URL', 'AI_API_KEY', 'API_CO_ID_KEY', 'IDV_API_KEY', 'BANK_API_CO_ID_KEY', 'EZMETERAI_API_KEY', 'ANTRIAN_WEBHOOK_URL']) process.env[k] = '';

test('hasil XRF alat hanya untuk transaksi yang sedang aktif', { skip: TEST_DATABASE_URL ? false : 'TEST_DATABASE_URL belum diatur' }, async (t) => {
  const { applySchema, one, q, pool } = await import('./db.ts');
  const { hashPin } = await import('./auth.ts');
  const { routes } = await import('./routes.ts');
  const { unassignedXrf } = await import('./realtime.ts');
  const Fastify = (await import('fastify')).default;
  const websocket = (await import('@fastify/websocket')).default;
  await applySchema();
  const app = Fastify({ logger: false });
  t.after(async () => {
    await app.close();
    await pool.end();
  });
  await app.register(websocket);
  await app.register(routes);
  await app.ready();

  const x = randomUUID().slice(0, 8);
  const branch = (await one(`INSERT INTO branches (kode, nama, harga_murni) VALUES ($1,$2,2000000) RETURNING id`, [`XS${x}`, `Cabang XS ${x}`])).id;
  await q(`INSERT INTO staff (branch_id, nama, username, pin_hash, role) VALUES ($1,'CS',$2,$3,'cs')`, [branch, `xs-${x}`, hashPin(PIN)]);
  const token = (await app.inject({ method: 'POST', url: '/api/login', payload: { username: `xs-${x}`, pin: PIN } })).json().token as string;
  const cs = (await one(`SELECT id FROM staff WHERE username = $1`, [`xs-${x}`])).id;
  const counter = (await one(`INSERT INTO counters (branch_id, nama, display_token, agent_token) VALUES ($1,'Counter 1',$2,$3) RETURNING id`, [branch, randomUUID(), randomUUID()])).id as string;
  const sn = `SN${x}`;
  const baca = async (no: number, menitLalu: number) =>
    (
      await one(
        `INSERT INTO xrf_device_readings (serial_number, reading_no, au, elements, measured_at, raw, counter_id, created_at)
         VALUES ($1,$2,75,'{"Au":75}',now() - $3 * interval '1 minute','{}',$4, now() - $3 * interval '1 minute') RETURNING id`,
        [sn, no, menitLalu, counter],
      )
    ).id as string;

  // previous customer's reading; no transaction on the counter yet: nothing listed
  const lama = await baca(1, 30);
  assert.equal((await unassignedXrf(counter)).length, 0);

  // a new customer started 10 minutes ago
  const tx = (
    await one(
      `INSERT INTO transactions (no, branch_id, counter_id, staff_id, customer, harga_murni, jenis, step, status, created_at)
       VALUES ($1,$2,$3,$4,'{"nama":"UJI","nik":"3201010101010001","hp":"081200000000"}',2000000,'jual','cek','aktif', now() - interval '10 minutes') RETURNING id`,
      [`XS/1/${x}`, branch, counter, cs],
    )
  ).id as string;
  await q('UPDATE counters SET active_tx_id = $1 WHERE id = $2', [tx, counter]);
  const item = (await one(`INSERT INTO items (tx_id, no, nama, jenis, report_code) VALUES ($1,1,'Cincin','Perhiasan',$2) RETURNING id`, [tx, `XS-${x}`])).id as string;
  const baru = await baca(2, 1);
  assert.deepEqual((await unassignedXrf(counter)).map((r) => r.id), [baru], 'hanya hasil sesi ini');

  const tautkan = (id: string) =>
    app.inject({ method: 'POST', url: `/api/items/${item}/xrf-device/attach`, headers: { authorization: `Bearer ${token}` }, payload: { phase: 'awal', readingIds: [id] } });
  assert.equal((await tautkan(lama)).statusCode, 400, 'hasil pelanggan sebelumnya tidak bisa ditautkan');
  const ok = await tautkan(baru);
  assert.equal(ok.statusCode, 200, ok.body);
  assert.equal((await unassignedXrf(counter)).length, 0);

  // counter closed: nothing listed
  await q('UPDATE counters SET active_tx_id = NULL WHERE id = $1', [counter]);
  await baca(3, 0);
  assert.equal((await unassignedXrf(counter)).length, 0);
});
