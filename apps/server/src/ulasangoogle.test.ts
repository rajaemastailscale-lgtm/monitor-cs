// Google review link of every branch, looked up on Google Places (stubbed here) by admin pusat only.
// Needs TEST_DATABASE_URL (see cek.test.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const PIN = '123456';
process.env.DATABASE_URL = TEST_DATABASE_URL ?? '';
process.env.APP_SECRET = 'test-secret';
process.env.GOOGLE_PLACES_API_KEY = 'kunci-uji';
process.env.STORAGE_DIR = `${tmpdir()}/rajaemas-test-${randomUUID()}`;
for (const k of ['WA_DIAL_URL', 'WA_DIAL_PASSWORD', 'WA_WEBHOOK_URL', 'AI_API_KEY', 'API_CO_ID_KEY', 'IDV_API_KEY', 'BANK_API_CO_ID_KEY', 'EZMETERAI_API_KEY', 'ANTRIAN_WEBHOOK_URL', 'S3_BUCKET', 'S3_ENDPOINT']) process.env[k] = '';

test('link ulasan Google dicari lewat Google Places', { skip: TEST_DATABASE_URL ? false : 'TEST_DATABASE_URL belum diatur' }, async (t) => {
  const { applySchema, one, q, pool } = await import('./db.ts');
  const { hashPin } = await import('./auth.ts');
  const { routes } = await import('./routes.ts');
  const Fastify = (await import('fastify')).default;
  const websocket = (await import('@fastify/websocket')).default;
  await applySchema();
  const app = Fastify({ logger: false });
  const fetchAsli = globalThis.fetch;
  // Google Places stub: answers from the name in the query
  const jawab: Record<string, unknown> = {};
  globalThis.fetch = (async (input: any, init?: any) => {
    const u = String(input);
    if (!u.startsWith('https://maps.googleapis.com/')) return fetchAsli(input, init);
    const teks = new URL(u).searchParams.get('input') ?? '';
    const key = Object.keys(jawab).find((k) => teks.includes(k));
    return new Response(JSON.stringify(key ? jawab[key] : { status: 'ZERO_RESULTS', candidates: [] }), { headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  t.after(async () => {
    globalThis.fetch = fetchAsli;
    await app.close();
    await pool.end();
  });
  await app.register(websocket);
  await app.register(routes);
  await app.ready();

  const x = randomUUID().slice(0, 8).toUpperCase();
  const cabang = async (n: string) => (await one(`INSERT INTO branches (kode, nama, alamat, harga_murni) VALUES ($1,$2,'Jl. Uji 1',2000000) RETURNING id`, [`GP${n}${x}`, `RAJA EMAS - ${n}${x}`])).id as string;
  const A = await cabang('AAA');
  const B = await cabang('BBB');
  const C = await cabang('CCC');
  const D = await cabang('DDD');
  const E = await cabang('EEE');
  jawab[`AAA${x}`] = { status: 'OK', candidates: [{ place_id: `pA${x}`, name: `Raja Emas Indonesia - AAA${x}`, formatted_address: 'Jl. A' }] };
  jawab[`BBB${x}`] = { status: 'OK', candidates: [{ place_id: `pB${x}`, name: 'Toko Emas Lain', formatted_address: 'Jl. B' }] };
  // same Google place as A, its address happens to name CCC too
  jawab[`CCC${x}`] = { status: 'OK', candidates: [{ place_id: `pA${x}`, name: `Raja Emas Indonesia - AAA${x}`, formatted_address: `Jl. A, CCC${x}` }] };
  // a Raja Emas store of another area (e.g. Kalideres when looking for Cengkareng)
  jawab[`EEE${x}`] = { status: 'OK', candidates: [{ place_id: `pE${x}`, name: `Raja Emas Indonesia - AAA${x}`, formatted_address: 'Jl. A' }] };
  const akun = async (u: string, role: string) => {
    await q(`INSERT INTO staff (branch_id, nama, username, pin_hash, role) VALUES ($1,$2,$3,$4,$5)`, [A, u.toUpperCase(), u, hashPin(PIN), role]);
    return (await app.inject({ method: 'POST', url: '/api/login', payload: { username: u, pin: PIN } })).json().token as string;
  };
  const pusat = await akun(`gpp-${x.toLowerCase()}`, 'superadmin');
  const admin = await akun(`gpa-${x.toLowerCase()}`, 'admin');
  const cari = (tok: string, id: string, payload: object = {}) =>
    app.inject({ method: 'POST', url: `/api/admin/ulasan-google/${id}/cari`, payload, headers: { authorization: `Bearer ${tok}` } });

  assert.equal((await cari(admin, A)).statusCode, 403, 'khusus admin pusat');
  const a = (await cari(pusat, A)).json();
  assert.equal(a.ok, true);
  assert.equal(a.url, `https://search.google.com/local/writereview?placeid=pA${x}`);
  const rowA = await one('SELECT google_review_url, google_place_nama FROM branches WHERE id = $1', [A]);
  assert.equal(rowA.google_review_url, a.url);
  assert.equal(rowA.google_place_nama, `Raja Emas Indonesia - AAA${x}`);
  assert.equal((await cari(pusat, A)).json().dilewati, true, 'yang sudah punya link dilewati');
  assert.match((await cari(pusat, B)).json().error, /bukan toko Raja Emas/);
  assert.match((await cari(pusat, C)).json().error, /sudah dipakai/, 'satu tempat Google untuk satu cabang');
  assert.match((await cari(pusat, D)).json().error, /tidak ditemukan/);
  assert.match((await cari(pusat, E)).json().error, /bukan cabang/, 'Raja Emas wilayah lain tidak dipakai');
  assert.equal((await one('SELECT google_review_url FROM branches WHERE id = $1', [E])).google_review_url, null);
  // a link saved earlier for a place of another area: flagged, searched again, and never shown to the customer
  await q(`UPDATE branches SET google_review_url = 'https://salah', google_place_id = $2, google_place_nama = $3, google_place_alamat = 'Jl. A' WHERE id = $1`, [
    E,
    `pX${x}`,
    `Raja Emas Indonesia - AAA${x}`,
  ]);
  assert.notEqual((await cari(pusat, E)).json().dilewati, true, 'link yang salah dicari ulang');
  assert.equal((await one('SELECT google_review_url FROM branches WHERE id = $1', [B])).google_review_url, null);
  const daftar = (await app.inject({ url: '/api/admin/ulasan-google', headers: { authorization: `Bearer ${pusat}` } })).json();
  assert.equal(daftar.aktif, true);
  assert.equal(daftar.cabang.find((c: any) => c.id === A).placeNama, `Raja Emas Indonesia - AAA${x}`);
  assert.equal(daftar.cabang.find((c: any) => c.id === A).cocok, true);
  assert.equal(daftar.cabang.find((c: any) => c.id === E).cocok, false, 'link tempat wilayah lain ditandai');
});
