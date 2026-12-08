// Religion and city read from the KTP (api.co.id OCR or AI) are tidied for the form.
import assert from 'node:assert/strict';
import test from 'node:test';

process.env.DATABASE_URL ??= '';
process.env.APP_SECRET ??= 'test-secret';

test('agama dari KTP dirapikan', async () => {
  const { cleanAgama } = await import('./ktp.ts');
  for (const [dari, ke] of [
    ['ISLAM', 'Islam'],
    ['Kristen Protestan', 'Kristen'],
    ['KATHOLIK', 'Katolik'],
    ['katolik', 'Katolik'],
    ['BUDHA', 'Buddha'],
    ['Khonghucu', 'Konghucu'],
    ['KEPERCAYAAN TERHADAP TUHAN YME', 'Kepercayaan terhadap Tuhan YME'],
    ['-', null],
    [null, null],
  ] as const)
    assert.equal(cleanAgama(dari), ke, String(dari));
});

test('kota dari kolom OCR', async () => {
  const { cleanKota } = await import('./ktp.ts');
  assert.equal(cleanKota({ kabupaten_kota: 'Kota Bandung' }), 'KOTA BANDUNG');
  assert.equal(cleanKota({ city: 'JAKARTA PUSAT' }), 'JAKARTA PUSAT');
  assert.equal(cleanKota({ kota: '-' }), null);
  assert.equal(cleanKota(null), null);
});

test('NIK dari hasil OCR dirapikan', async () => {
  const { cleanNik, nikWajar, nikCocokTgl } = await import('./ktp.ts');
  for (const [dari, ke] of [
    ['3201011203900001', '3201011203900001'],
    ['3201 0112 0390 0001', '3201011203900001'],
    ['NIK : 3201011203900001', '3201011203900001'],
    ['32010112O39OOOO1', '3201011203900001'], // O for 0
    ['32O1O112O3BOOOO1', '3201011203800001'], // B for 8
    ['320101120390000', null], // 15 digits
    ['-', null],
    [null, null],
  ] as const)
    assert.equal(cleanNik(dari), ke, String(dari));
  assert.equal(nikWajar('3201011203900001'), true);
  assert.equal(nikWajar('3201015203900001'), true, 'perempuan: tanggal + 40');
  assert.equal(nikWajar('0001011203900001'), false, 'kode provinsi');
  assert.equal(nikWajar('3201011213900001'), false, 'bulan 13');
  assert.equal(nikCocokTgl('3201011203900001', '12-03-1990'), true);
  assert.equal(nikCocokTgl('3201015203900001', '12-03-1990'), true);
  assert.equal(nikCocokTgl('3201011803900001', '12-03-1990'), false);
  assert.equal(nikCocokTgl('3201011203900001', null), true);
});

test('hasil OCR dan AI digabung, NIK yang cocok dengan tanggal lahir dipilih', async () => {
  const { gabungKtp } = await import('./ktp.ts');
  const kosong = { nik: null, nama: null, tglLahir: null, alamat: null, agama: null, kota: null };
  // OCR read the name but no NIK; AI read the NIK
  const a = gabungKtp([
    { ...kosong, nama: 'BUDI', tglLahir: '12-03-1990', alamat: 'JL. A', source: 'api.co.id' },
    { ...kosong, nik: '3201011203900001', nama: 'BUDl', source: 'ai' },
  ]);
  assert.equal(a.nik, '3201011203900001');
  assert.equal(a.nama, 'BUDI', 'nama dari OCR lebih dulu');
  assert.equal(a.alamat, 'JL. A');
  assert.equal(a.source, 'ai');
  assert.equal(a.note, undefined);
  // OCR misread one digit (date part); AI got it right
  const b = gabungKtp([
    { ...kosong, nik: '3201011803900001', tglLahir: '12-03-1990', source: 'api.co.id' },
    { ...kosong, nik: '3201011203900001', source: 'ai' },
  ]);
  assert.equal(b.nik, '3201011203900001');
  // only a NIK-only reread found it
  assert.equal(gabungKtp([{ ...kosong, nama: 'BUDI', source: 'api.co.id' }], ['3201011203900001']).nik, '3201011203900001');
  // nothing agrees: the NIK is kept for CS to correct, with a warning
  const c = gabungKtp([{ ...kosong, nik: '3201011803900001', tglLahir: '12-03-1990', source: 'api.co.id' }]);
  assert.equal(c.nik, '3201011803900001');
  assert.match(c.note ?? '', /tidak cocok dengan tanggal lahir/);
});
