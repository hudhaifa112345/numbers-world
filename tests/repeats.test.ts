import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasRepeat, longestRepeat } from '../src/lib/repeats.ts';

test('the longest run of one digit, from 3 up, on the whole number', () => {
  assert.deepEqual(longestRepeat('07891112222', '1'), [4, 3]);
  assert.deepEqual(longestRepeat('07891112222', '2'), [7, 4]);
  assert.deepEqual(longestRepeat('07847444444', '4'), [5, 6]);
  assert.deepEqual(longestRepeat('07889999959', '9'), [4, 5]);
  assert.deepEqual(longestRepeat('07888880001', '8'), [2, 5]);  // what the eye sees: 0788 8880001
  assert.deepEqual(longestRepeat('07888880001', '0'), [7, 3]);
  assert.equal(longestRepeat('07880707080', '8'), null);        // 88 is only two
  assert.equal(longestRepeat('07880707080', '0'), null);
});

test('the first of two equal runs wins, the longer one always wins', () => {
  assert.deepEqual(longestRepeat('07877717770', '7'), [3, 3]);
  assert.deepEqual(longestRepeat('07877717777', '7'), [7, 4]);
});

test('numbers without any repetition are left out', () => {
  assert.equal(hasRepeat('07880707080'), false);
  assert.equal(hasRepeat('07870001988'), true);
});
