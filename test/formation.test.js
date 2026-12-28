import test from 'node:test';
import assert from 'node:assert/strict';
import { expandFormation, parseFormation, syntheticOdds } from '../public/formation.js';

const runners = [1, 2, 3, 4, 5, 6, 7, 8];

test('3連単: 同じ馬を含む買い目は除く', () => {
  assert.deepEqual(expandFormation([[1], [1, 2], [1, 2, 3]], true), ['1-2-3']);
  assert.equal(expandFormation([runners, runners, runners], true).length, 336);
});
test('3連複・馬複: 順序違いは1点にまとめる', () => {
  assert.equal(expandFormation([runners, runners, runners], false).length, 56);
  assert.deepEqual(expandFormation([[2, 1], [1, 2]], false), ['1-2']);
});
test('馬番は数値順（10番が2番より後）', () => {
  assert.deepEqual(expandFormation([[10], [2]], false), ['2-10']);
});
test('候補が空なら0点', () => assert.deepEqual(expandFormation([[1], [], [2]], true), []));
test('テキスト入力', () => {
  assert.deepEqual(parseFormation('１，２→3 4→全', 3, runners), [[1, 2], [3, 4], runners]);
  assert.deepEqual(parseFormation('1 - 2~4', 2, runners), [[1], [2, 3, 4]]);
  assert.deepEqual(parseFormation('1-6〜8', 2, runners), [[1], [6, 7, 8]]);
  assert.throws(() => parseFormation('1-2', 3, runners));
  assert.throws(() => parseFormation('1-9', 2, runners), /9番/);
  assert.throws(() => parseFormation('1-', 2, runners));
});
test('合成オッズ', () => {
  assert.equal(syntheticOdds([4, 4]), 2);
  assert.equal(syntheticOdds([4, null]), null);
});
