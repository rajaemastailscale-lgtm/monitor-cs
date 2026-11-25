import test from 'node:test';
import assert from 'node:assert/strict';
import { parseXrfText } from './xrfpdf.ts';

test('table layout with average row skipped', () => {
  const text = `PEDX Test Report Sample: RR9V 2026-11-25 13:50:39 2026-11-25 13:52:44
  No Au(%) Ag(%) Cu(%) Zn(%)
  1 75.94 4.81 19.24 0.01
  2 75,72 4,48 19,79 0,01
  Average 75.83 4.65 19.52 0.01
  Method Quick(30)`;
  const pts = parseXrfText(text);
  assert.equal(pts.length, 2);
  assert.equal(pts[0].au, 75.94);
  assert.deepEqual(pts[1].elements, { Au: 75.72, Ag: 4.48, Cu: 19.79, Zn: 0.01 });
  assert.equal(pts[0].method, 'Quick(30)');
  assert.ok(pts[1].measuredAt);
});

test('pair layout', () => {
  const text = `Test Report  Time: 2026/11/25 13:54:50  Element Content(%)  Au : 75.86 Ag : 4.96 Cu : 19.17  Karat 18K`;
  const pts = parseXrfText(text);
  assert.equal(pts.length, 1);
  assert.equal(pts[0].au, 75.86);
  assert.equal(pts[0].elements.Cu, 19.17);
});

test('no gold -> empty', () => {
  assert.equal(parseXrfText('Hello world 12.5').length, 0);
});
