import assert from 'node:assert/strict';
import test from 'node:test';
import { parseAirAnswer, tanyaBerurutan } from './airvision.ts';

const ans = (readings: unknown[], extra = {}) => parseAirAnswer(JSON.stringify({ readable: true, metal: null, readings, ...extra }));

test('timbangan air AI: berat, karat, kadar, densitas', () => {
  assert.equal(ans([{ value: '5.18', unit: 'g' }]).berat, 5.18);
  assert.equal(ans([{ value: '4.85', unit: 'g', place: 'air' }]).tempat, 'air');
  const k = ans([{ value: '18.0', unit: 'K' }]);
  assert.deepEqual([k.karat, k.kadar, k.berat], [18, 75, null]);
  assert.equal(ans([{ value: '75.2', unit: '%' }, { value: '18.0', unit: 'K' }]).kadar, 75.2);
  assert.equal(ans([{ value: '750', unit: 'permil' }]).kadar, 75);
  assert.equal(ans([{ value: '15,62', unit: 'g/cm³' }]).densitas, 15.62);
});

test('timbangan air AI: angka besar tanpa satuan = karat', () => {
  const r = ans([{ value: '18.0', unit: null, main: true }]);
  assert.deepEqual([r.karat, r.kadar, r.karatDugaan, r.note], [18, 75, true, null]);
  assert.equal(ans([{ value: '22', unit: null, main: true }, { value: '91.6', unit: '%', main: false }]).kadar, 91.6);
  assert.equal(ans([{ value: '18.0', unit: 'K', main: true }]).karatDugaan, false);
  // a weight whose "g" was missed (3 decimals), a small number, or a number no karat can be
  for (const x of [{ value: '18.335', unit: null, main: true }, { value: '18', unit: null, main: false }, { value: '75', unit: null, main: true }])
    assert.deepEqual([ans([x]).karat, ans([x]).kadar], [null, null]);
});

test('timbangan air AI: yang meragukan tidak dipakai', () => {
  const kosong = (r: ReturnType<typeof ans>) => {
    assert.deepEqual([r.berat, r.kadar, r.karat, r.densitas], [null, null, null, null]);
    assert.ok(r.note);
  };
  kosong(parseAirAnswer('maaf'));
  kosong(ans([{ value: '5.18', unit: 'g' }], { readable: false }));
  kosong(ans([{ value: '18.0', unit: null }]));
  kosong(ans([{ value: '5.18', unit: 'ct' }]));
  kosong(ans([{ value: '-0.02', unit: 'g' }]));
  kosong(ans([{ value: '0.00', unit: 'g' }]));
  kosong(ans([{ value: '180', unit: 'K' }]));
  // real GKS-300 display: "105%  Gold Hi  1CA"
  for (const r of [ans([{ value: '105', unit: '%' }], { metal: 'emas', range: 'hi' }), ans([{ value: '105', unit: '%' }]), ans([], { range: 'hi' })]) {
    kosong(r);
    assert.match(r.note!, /terlalu tinggi.*di luar rentang/);
  }
  assert.match(ans([], { range: 'lo' }).note!, /terlalu rendah/);
  kosong(ans([{ value: '5.18', unit: 'g' }, { value: '4.85', unit: 'g' }]));
  kosong(ans([{ value: '90', unit: '%' }], { metal: 'platina' }));
});

test('timbangan air AI: layar asli GKS-300', () => {
  // "Gold" small, "o", "1.335 g"
  const g = { value: '1.335', unit: 'g', main: true };
  assert.deepEqual([ans([g], { stable: true }).berat, ans([g], { stable: null }).berat], [1.335, 1.335]);
  assert.match(ans([g], { stable: false }).note!, /belum stabil/);
  assert.match(ans([{ ...g, value: '1335' }], { stable: true }).note!, /desimal/);
  // "64.7%", "Gold 16", "1CA": the % is the exact result, the karat is rounded
  const p = { value: '64.7', unit: '%', main: false };
  const k = { value: '16', unit: 'K', main: true };
  for (const stable of [null, false]) {
    const r = ans([p, k], { metal: 'emas', stable });
    assert.deepEqual([r.kadar, r.karat, r.berat, r.karatDugaan, r.kadarDariKarat, r.note], [64.7, 16, null, false, false, null]);
  }
  const s = ans([k], { metal: 'emas' });
  assert.deepEqual([s.kadar, s.kadarDariKarat], [66.67, true]);
  assert.match(ans([{ ...p, value: '84.7' }, k]).note!, /tidak cocok/);
  assert.equal(ans([{ ...k, value: '1.335' }]).kadar, null);
});

test('timbangan air AI: model cadangan', async () => {
  const j = (readings: unknown[], extra = {}) => JSON.stringify({ readable: true, readings, ...extra });
  const baik = j([{ value: '1.335', unit: 'g', main: true }]);
  const mati = j([], { readable: false });
  const raguKoma = j([{ value: '378', unit: '%' }, { value: '9', unit: 'K', main: true }]);
  const jalan = async (a: string | Error, b: string | Error) => {
    const dipakai: string[] = [];
    const out = await tanyaBerurutan(['a', 'b'], async (m) => {
      dipakai.push(m);
      const x = m === 'a' ? a : b;
      if (x instanceof Error) throw x;
      return x;
    });
    return [out, dipakai.join('')];
  };
  assert.deepEqual(await jalan(baik, mati), [baik, 'a']);
  assert.deepEqual(await jalan(mati, baik), [mati, 'a']); // layar mati: tidak ditanyakan lagi
  assert.deepEqual(await jalan(new Error('kuota habis'), baik), [baik, 'ab']);
  assert.deepEqual(await jalan('', baik), [baik, 'ab']);
  assert.deepEqual(await jalan(raguKoma, baik), [baik, 'ab']);
  assert.deepEqual(await jalan(raguKoma, new Error('mati')), [raguKoma, 'ab']);
  assert.deepEqual(await jalan(new Error('x'), new Error('y')), [null, 'ab']);
});
