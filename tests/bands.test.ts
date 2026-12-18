import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GIFTS, NUMBERS_LIST, placeOf, rangeKey, rangeLabel, say } from '../src/lib/bands.ts';

test('the list reads exactly as Huthaifa wants it (18 Dec): heavy prices only, no 13 million', () => {
  assert.deepEqual(NUMBERS_LIST.map((r) => rangeLabel(r) + (r.tag ? ` ${r.tag}` : '')), [
    'مليون', 'مليون ونص', 'مليون و800 ألف', 'مليونين', 'مليونين ونص VIP', '3 ملايين VIP']);
});

test('lines rise and never overlap, every page address is different', () => {
  NUMBERS_LIST.forEach((r, i) => assert.ok(r.from <= r.to && (i === 0 || r.from > NUMBERS_LIST[i - 1].to), rangeKey(r)));
  assert.equal(new Set(NUMBERS_LIST.map(rangeKey)).size, NUMBERS_LIST.length);
  assert.deepEqual(NUMBERS_LIST.map(rangeKey), ['price-1000', 'price-1500', 'price-1800', 'price-2000', 'price-2500', 'price-3000']);
});

test('a price outside the list gets its own place', () => {
  assert.deepEqual(placeOf(1_200_000, NUMBERS_LIST), { from: 1_200_000, to: 1_200_000 });
  assert.equal(rangeKey(placeOf(1_200_000, NUMBERS_LIST)), 'price-1200');
  assert.equal(rangeKey(placeOf(275_500, NUMBERS_LIST)), 'price-275500iqd');
  assert.equal(placeOf(1_800_000, NUMBERS_LIST), NUMBERS_LIST[2]);
});

test('prices in plain words', () => {
  assert.deepEqual([150_000, 1_000_000, 1_250_000, 1_500_000, 2_000_000, 2_500_000, 3_000_000, 13_000_000].map(say),
    ['150 ألف', 'مليون', 'مليون و250 ألف', 'مليون ونص', 'مليونين', 'مليونين ونص', '3 ملايين', '13 مليون']);
});

test('no gift offers until the company gives its own', () => {
  assert.deepEqual(GIFTS, {});
});
