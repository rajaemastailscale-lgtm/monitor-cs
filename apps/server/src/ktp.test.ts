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
