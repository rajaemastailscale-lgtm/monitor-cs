import assert from 'node:assert/strict';
import test from 'node:test';
import { parseAirAnswer } from './airvision.ts';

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
    assert.match(r.note!, /di luar rentang/);
  }
  kosong(ans([{ value: '5.18', unit: 'g' }, { value: '4.85', unit: 'g' }]));
  kosong(ans([{ value: '90', unit: '%' }], { metal: 'platina' }));
});
