import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cocokCabang, wilayahCabang } from './places.ts';

test('wilayah khas cabang: nama kota umum tidak dipakai', () => {
  assert.deepEqual(wilayahCabang('RAJA EMAS - JAKARTA BARAT - CENGKARENG'), ['cengkareng']);
  assert.deepEqual(wilayahCabang('RAJA EMAS - PETOJO - JAKARTA PUSAT'), ['petojo']);
  assert.deepEqual(wilayahCabang('RAJA EMAS - PUSAT'), ['pusat']);
});

test('tempat Google harus menyebut wilayah cabang itu sendiri', () => {
  const cengkareng = 'RAJA EMAS - JAKARTA BARAT - CENGKARENG';
  assert.equal(cocokCabang(cengkareng, { nama: 'Raja Emas Indonesia Cengkareng', alamat: 'Jl. Kamal Raya, Jakarta Barat' }), true);
  // name without the area, address in Cengkareng
  assert.equal(cocokCabang(cengkareng, { nama: 'Raja Emas Indonesia', alamat: 'Jl. Daan Mogot, Cengkareng Tim., Kecamatan Cengkareng, Kota Jakarta Barat' }), true);
  // another branch in the same city: rejected even though "Jakarta Barat" matches
  assert.equal(cocokCabang(cengkareng, { nama: 'Raja Emas Indonesia Kalideres', alamat: 'Jl. Peta Selatan, Kalideres, Kota Jakarta Barat' }), false);
  // a word that only contains the area name does not count
  assert.equal(cocokCabang('RAJA EMAS - DEPOK', { nama: 'Raja Emas Depokan', alamat: 'Bogor' }), false);
});
