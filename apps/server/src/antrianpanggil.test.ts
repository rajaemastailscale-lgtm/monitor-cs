// Queue machine calls a ticket to a counter; it shows on that counter's CS console. Needs TEST_DATABASE_URL (see cek.test.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const PIN = '123456';
const KUNCI = 'kunci-antrian-uji';
// env.ts is read once, at the first import: set everything before any test imports a module.
process.env.DATABASE_URL = TEST_DATABASE_URL ?? '';
process.env.APP_SECRET = 'test-secret';
process.env.STORAGE_DIR = `${tmpdir()}/rajaemas-test-${randomUUID()}`;
for (const k of ['WA_DIAL_URL', 'WA_DIAL_PASSWORD', 'WA_WEBHOOK_URL', 'AI_API_KEY', 'API_CO_ID_KEY', 'IDV_API_KEY', 'BANK_API_CO_ID_KEY', 'EZMETERAI_API_KEY', 'ANTRIAN_WEBHOOK_URL']) process.env[k] = '';
process.env.ANTRIAN_API_KEY = KUNCI;

test('nomor tiket dari ketikan atau barcode', async () => {
  const { rapikanTiket } = await import('./antrian.ts');
  for (const [dari, ke] of [
    [' a012 ', 'A012'],
    ['A-012', 'A-012'],
    ['https://antrian.rajaemas.id/t?cabang=PST&ticket=b007', 'B007'],
    ['{"branch":"PST","ticket":"C015"}', 'C015'],
    ['tiket: d1', 'D1'],
    ['', null],
    ['A 012', null],
    ['<script>', null],
    ['X'.repeat(40), null],
  ] as const)
    assert.equal(rapikanTiket(dari), ke, dari);
});

test('panggilan antrian ke counter: API, pindai, layani', { skip: TEST_DATABASE_URL ? false : 'TEST_DATABASE_URL belum diatur' }, async (t) => {
  const { applySchema, one, q, pool } = await import('./db.ts');
  const { hashPin } = await import('./auth.ts');
  const { antrianRoutes, catatLayanan, layaniPanggilan, onPanggilan, panggilanCounter } = await import('./antrian.ts');
  const { routes } = await import('./routes.ts');
  const Fastify = (await import('fastify')).default;
  const websocket = (await import('@fastify/websocket')).default;
  await applySchema();

  const suffix = randomUUID().slice(0, 8);
  const kode = `AP-${suffix}`;
  const outlet = Math.floor(Math.random() * 1e9) + 1;
  const branch = await one(`INSERT INTO branches (kode, nama, harga_murni, crm_outlet_id) VALUES ($1, 'Cabang Panggil', 2000000, $2) RETURNING id`, [kode, outlet]);
  const counter = async (nama: string) => (await one(`INSERT INTO counters (branch_id, nama, display_token, agent_token) VALUES ($1, $2, $3, $4) RETURNING id`, [branch.id, nama, randomUUID(), randomUUID()])).id as string;
  const c2 = await counter('Counter 2');
  const c12 = await counter('Counter 12');
  const staff = await one(`INSERT INTO staff (branch_id, nama, username, pin_hash, role) VALUES ($1,'CS UJI',$2,$3,'cs') RETURNING id`, [branch.id, `cs-${suffix}`, hashPin(PIN)]);
  const app = Fastify({ logger: false });
  t.after(async () => {
    await app.close();
    await pool.end();
  });
  await app.register(websocket);
  await app.register(routes);
  await app.register(antrianRoutes, { prefix: '/api/antrian/v1' });
  await app.ready();

  // What the console receives (replaces the realtime hook).
  const layar: { counterId: string; call: any }[] = [];
  onPanggilan((counterId, call) => layar.push({ counterId, call }));
  const terakhir = (cid: string) => layar.filter((x) => x.counterId === cid).at(-1)?.call;

  const api = async (method: 'POST' | 'DELETE', url: string, payload?: object, key = KUNCI) => {
    const r = await app.inject({ method, url: `/api/antrian/v1${url}`, headers: { authorization: `Bearer ${key}` }, ...(payload ? { payload } : {}) });
    return { status: r.statusCode, body: r.json() };
  };

  // ---- key and input ----
  assert.equal((await api('POST', '/calls', { branch: kode, counter: 2, ticket: 'A1' }, 'salah')).status, 401);
  assert.equal((await api('POST', '/calls', { branch: kode, counter: 2 })).body.error.code, 'bad_request');
  assert.equal((await api('POST', '/calls', { ticket: 'A1' })).status, 400);
  assert.equal((await api('POST', '/calls', { branch: 'TIDAK-ADA', counter: 2, ticket: 'A1' })).body.error.code, 'branch_not_found');
  const salah = await api('POST', '/calls', { branch: kode, counter: 9, ticket: 'A1' });
  assert.equal(salah.status, 404);
  assert.equal(salah.body.error.code, 'counter_not_found');
  assert.equal((await api('POST', '/calls', { branch: kode, counter: 2, ticket: 'A1', called_at: 'kemarin' })).status, 400);
  assert.equal(layar.length, 0);

  // ---- "loket 2" of a branch → Counter 2, not Counter 12 ----
  const r1 = await api('POST', '/calls', { branch: kode.toLowerCase(), counter: 2, ticket: 'a012', service: 'Jual emas' });
  assert.equal(r1.status, 200, JSON.stringify(r1.body));
  assert.deepEqual([r1.body.call.ticket, r1.body.call.status, r1.body.call.recalls, r1.body.call.service], ['A012', 'called', 0, 'Jual emas']);
  assert.deepEqual([r1.body.counter.id, r1.body.counter.name, r1.body.branch.code], [c2, 'Counter 2', kode]);
  assert.equal(terakhir(c2).ticket, 'A012');
  assert.equal(terakhir(c12), undefined);
  assert.equal((await api('POST', '/calls', { crm_outlet_id: outlet, counter: '12', ticket: 'A013' })).body.counter.id, c12);
  assert.equal((await api('POST', '/calls', { branch: kode, counter: 'counter 12', ticket: 'A013' })).body.counter.id, c12);
  assert.equal((await api('POST', '/calls', { counter_id: c12, ticket: 'A013' })).body.call.recalls, 2);

  // Called again: same call, newer time. Another ticket: the waiting one is superseded.
  const r2 = await api('POST', '/calls', { branch: kode, counter: '02', ticket: 'A012' });
  assert.equal(r2.body.call.id, r1.body.call.id);
  assert.equal(r2.body.call.recalls, 1);
  const r3 = await api('POST', '/calls', { counter_id: c2, ticket: 'A014' });
  assert.notEqual(r3.body.call.id, r1.body.call.id);
  assert.equal((await one('SELECT status FROM antrian_panggilan WHERE id = $1', [r1.body.call.id])).status, 'diganti');
  assert.equal((await panggilanCounter(c2))?.ticket, 'A014');

  // ---- cancelled by the queue machine ----
  const batal = await api('DELETE', `/calls/${r3.body.call.id}`);
  assert.equal(batal.body.call.status, 'cancelled');
  assert.equal(terakhir(c2), null, 'konsol tidak lagi menampilkan panggilan');
  assert.equal((await api('DELETE', `/calls/${r3.body.call.id}`)).status, 409);
  assert.equal((await api('DELETE', `/calls/${randomUUID()}`)).status, 404);

  // ---- CS scans the ticket's barcode; dismisses it ----
  const token = (await app.inject({ method: 'POST', url: '/api/login', payload: { username: `cs-${suffix}`, pin: PIN } })).json().token;
  const cs = (url: string, payload: object) => app.inject({ method: 'POST', url, headers: { authorization: `Bearer ${token}` }, payload });
  assert.equal((await cs(`/api/counters/${c2}/antrian`, { ticket: '???' })).statusCode, 400);
  const scan = (await cs(`/api/counters/${c2}/antrian`, { ticket: 'https://antrian.example/t?ticket=b007' })).json();
  assert.deepEqual([scan.call.ticket, scan.call.source, scan.call.status], ['B007', 'scan', 'dipanggil']);
  assert.equal((await cs(`/api/counters/${c2}/antrian/${scan.call.id}/abaikan`, {})).statusCode, 200);
  assert.equal(await panggilanCounter(c2), null);
  assert.equal((await cs(`/api/counters/${c2}/antrian/${scan.call.id}/abaikan`, {})).statusCode, 400);
  const lain = await one(`INSERT INTO branches (kode, nama) VALUES ($1, 'Cabang Lain') RETURNING id`, [`APX-${suffix}`]);
  const cLain = (await one(`INSERT INTO counters (branch_id, nama, display_token, agent_token) VALUES ($1, 'Counter 2', $2, $3) RETURNING id`, [lain.id, randomUUID(), randomUUID()])).id;
  assert.equal((await cs(`/api/counters/${cLain}/antrian`, { ticket: 'B008' })).statusCode, 404, 'counter cabang lain');

  // ---- the transaction serves the call; its ticket goes to the queue machine ----
  const call = (await api('POST', '/calls', { branch: kode, counter: 2, ticket: 'A020' })).body.call;
  const tx = await one(
    `INSERT INTO transactions (no, branch_id, counter_id, staff_id, customer, harga_murni, jenis, status) VALUES ($1,$2,$3,$4,'{}',2000000,'jual','aktif') RETURNING id`,
    [`AP/${suffix}`, branch.id, c2, staff.id],
  );
  await q('UPDATE counters SET active_tx_id = $1 WHERE id = $2', [tx.id, c2]);
  await layaniPanggilan(c2, tx.id);
  await catatLayanan('service.started', tx.id);
  const now = await panggilanCounter(c2);
  assert.deepEqual([now?.ticket, now?.status, now?.txId], ['A020', 'dilayani', tx.id]);
  assert.equal(terakhir(c2).status, 'dilayani');
  const ev = await one(`SELECT payload FROM antrian_event WHERE counter_id = $1 ORDER BY id DESC LIMIT 1`, [c2]);
  assert.deepEqual([ev.payload.event, ev.payload.service.ticket], ['service.started', 'A020']);
  assert.equal((await api('DELETE', `/calls/${call.id}`)).body.error.code, 'call_closed');

  // A new call while serving waits for the next transaction; the counter's /counters entry carries the ticket.
  await api('POST', '/calls', { branch: kode, counter: 2, ticket: 'A021' });
  assert.equal((await panggilanCounter(c2))?.ticket, 'A021');
  const daftar = (await app.inject({ url: `/api/antrian/v1/counters?branch=${kode}`, headers: { authorization: `Bearer ${KUNCI}` } })).json();
  assert.equal(daftar.data.find((c: any) => c.id === c2).service.ticket, 'A020');

  // Counter freed: the served call is no longer shown, the waiting one still is.
  await q('UPDATE counters SET active_tx_id = NULL WHERE id = $1', [c2]);
  assert.equal((await panggilanCounter(c2))?.ticket, 'A021');
  await q(`UPDATE antrian_panggilan SET called_at = now() - interval '16 minutes' WHERE counter_id = $1`, [c2]);
  assert.equal(await panggilanCounter(c2), null, 'kedaluwarsa setelah 15 menit');
});
