// SNI gold codes from a measured gold content (packages/shared).
import assert from 'node:assert/strict';
import test from 'node:test';
import { kodeSni, teksSni } from '@rajaemas/shared';

test('kode SNI: kadar terukur → kode kadar tertinggi yang dipenuhi', () => {
  for (const [kadar, kode] of [
    [99.99, '999'],
    [99.5, '990'],
    [91.7, '916'],
    [91.5, '875'], // just under 22K: never claims more gold than measured
    [75, '750'],
    [74.9, '700'],
    [70.2, '700'],
    [58.5, '585'],
    [37.5, '375'],
    [33.3, '333'],
  ] as const)
    assert.equal(kodeSni(kadar)?.kode, kode, String(kadar));
  assert.equal(kodeSni(30), null);
  assert.equal(kodeSni(null), null);
  assert.equal(teksSni(75.4), '750 (18K)');
  assert.equal(teksSni(20), 'di bawah 8K');
});
