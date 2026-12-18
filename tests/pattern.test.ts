import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectPattern, highlight, maxRun, maxSeq, tailRun } from '../src/lib/pattern.ts';

test('helpers', () => {
  assert.equal(maxRun('12333345'), 4);
  assert.equal(maxSeq('90123456'), 7);
  assert.equal(maxSeq('98765'), 5);
  assert.equal(tailRun('1234444'), 4);
  assert.equal(tailRun('1234'), 1);
});

test('VIP: 6+ same digits, 6+ counting, mirror, two digits only', () => {
  assert.equal(detectPattern('07847444444'), 'vip');   // 444444
  assert.equal(detectPattern('07880123456'), 'vip');   // 0123456 counting
  assert.equal(detectPattern('07891911911'), 'vip');   // only 1 and 9
  assert.equal(detectPattern('07880123321'), 'vip');   // mirror 123321
  assert.equal(detectPattern('07881113333'), 'vip');   // 1113333: two digits
});

test('مكرر: 4 in a row, end run, triples, pairs, x00 blocks, repeating block', () => {
  assert.equal(detectPattern('07874448883'), 'repeated'); // 8888 in a row
  assert.equal(detectPattern('07819834444'), 'repeated'); // ends 4444
  assert.equal(detectPattern('07873331888'), 'repeated'); // two triples
  assert.equal(detectPattern('07877001122'), 'repeated'); // three pairs
  assert.equal(detectPattern('07880500800'), 'repeated'); // 500 800
  assert.equal(detectPattern('07871231239'), 'repeated'); // 123123
});

test('متسلسل: 4+ counting, nothing stronger', () => {
  assert.equal(detectPattern('07851234907'), 'sequence');
  assert.equal(detectPattern('07859876102'), 'sequence');
});

test('عادي and bad input', () => {
  assert.equal(detectPattern('07851937264'), 'regular');
  assert.equal(detectPattern('12345'), 'regular');
});

test('highlight marks the longest run', () => {
  assert.deepEqual(highlight('07874448888'), [7, 10]);
  assert.equal(highlight('07851937264'), null);
});
