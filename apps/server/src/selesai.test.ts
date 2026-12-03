// When an item counts as done (console moves to the next one, tablet follows).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { itemSelesai, kadarAcuan, labelAcuan, perluPilihKadar, type PhaseData } from '@rajaemas/shared';

const x = (...au: number[]) => au.map((v, i) => ({ id: `x${i + 1}`, au: v })) as unknown as PhaseData['xrf'];
const air = [{ id: 'a1', kadar: 70.5 }] as unknown as PhaseData['airs'];
const p = (d: Partial<PhaseData>): PhaseData => ({ berat: 5, beratSumber: 'manual', beratFoto: null, nonEmas: 0, foto: null, xrf: [], ...d });

test('item selesai: XRF saja', () => {
  assert.equal(itemSelesai(p({ xrf: x(75, 75) }), 'awal'), false);
  assert.equal(itemSelesai(p({ xrf: x(75, 75, 75) }), 'awal'), true);
  assert.equal(itemSelesai(p({ xrf: x(75, 75) }), 'validasi'), true);
  assert.equal(itemSelesai(p({ berat: null, xrf: x(75, 75, 75) }), 'awal'), false);
});

test('item selesai: dengan timbangan air menunggu pilihan kadar', () => {
  assert.equal(itemSelesai(p({ airs: air }), 'awal'), false);
  assert.equal(itemSelesai(p({ airs: air, acuan: { sumber: 'air', id: 'a1' } }), 'awal'), true);
  assert.equal(itemSelesai(p({ berat: null, airs: air, acuan: { sumber: 'air', id: 'a1' } }), 'awal'), false);
  const dua = p({ airs: air, xrf: x(75, 76, 77) });
  assert.equal(perluPilihKadar(dua), true);
  assert.equal(itemSelesai(dua, 'awal'), false);
  const rata = { ...dua, acuan: { sumber: 'rata' } as const };
  assert.equal(itemSelesai(rata, 'awal'), true);
  assert.equal(kadarAcuan(rata), 76);
  assert.equal(labelAcuan(rata), 'Rata-rata XRF (3 titik)');
  assert.equal(itemSelesai({ ...dua, acuan: { sumber: 'xrf', id: 'dihapus' } }, 'awal'), false);
});
