import test from 'node:test';
import assert from 'node:assert/strict';
import { allocate, BET_TYPES, expandFormation, MARK_UNITS, markLines, neededAxes, parseFormation, syntheticOdds } from '../public/formation.js';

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
test('マルチ: 軸1頭・軸2頭・馬単の点数', () => {
  assert.equal(expandFormation([[5], [1, 2, 3, 4], [1, 2, 3, 4]], true, true).length, 36);
  assert.equal(expandFormation([[5], [6], [1, 2, 3]], true, true).length, 18);
  assert.deepEqual(expandFormation([[1], [2, 3]], true, true).sort(), ['1-2', '1-3', '2-1', '3-1']);
  assert.equal(new Set(expandFormation([runners, runners, runners], true, true)).size, 336);
});
test('マルチ: 着順を区別しない券種には影響しない', () => {
  assert.deepEqual(expandFormation([[1], [2], [3]], false, true), ['1-2-3']);
});
test('マルチ: 1着になりうる馬すべてのオッズが必要', () => {
  assert.deepEqual(neededAxes([[5], [1], [2, 3]], BET_TYPES.sanrentan, true), [1, 2, 3, 5]);
});
test('資金配分: 払戻をそろえ、予算を使い切る', () => {
  assert.deepEqual(allocate([3, 6], 3000), [2000, 1000]);
  assert.deepEqual(allocate([3, 6], 3050), [2000, 1000]);
  assert.deepEqual(allocate([5, 5, 5], 300), [100, 100, 100]);
  assert.equal(allocate([5, 5, 5], 299), null);
  assert.equal(allocate([], 1000), null);
});
test('資金配分: 最低払戻が総当たりの最善と一致', () => {
  const odds = [2.1, 7.3, 31.8];
  for (let units = 3; units <= 40; units++) {
    let best = 0;
    for (let a = 1; a < units; a++) for (let b = 1; a + b < units; b++) best = Math.max(best, Math.min(a * odds[0], b * odds[1], (units - a - b) * odds[2]));
    const got = allocate(odds, units * 100);
    assert.equal(got.reduce((x, y) => x + y), units * 100);
    assert.ok(Math.abs(Math.min(...got.map((g, i) => (g / 100) * odds[i])) - best) < 1e-9, `${units}`);
  }
});
test('資金配分: 点数と予算が大きくても速い', () => {
  const odds = Array.from({ length: 3360 }, (_, i) => 5 + i * 3.7);
  const start = performance.now();
  assert.equal(allocate(odds, 1000000).reduce((x, y) => x + y), 1000000);
  assert.ok(performance.now() - start < 1000);
});
test('マークカード: 塗る数字と単位', () => {
  assert.deepEqual(markLines(1500), [{ unit: '百円', numbers: [10, 5], amount: 1500 }]);
  assert.deepEqual(markLines(700), [{ unit: '百円', numbers: [5, 2], amount: 700 }]);
  assert.deepEqual(markLines(8000), [{ unit: '千円', numbers: [5, 3], amount: 8000 }]);
  assert.deepEqual(markLines(7600).map((l) => l.amount), [7000, 600]);
  assert.deepEqual(markLines(0), []);
  assert.deepEqual(markLines(150), []);
});
test('マークカード: どの金額でも塗った合計が購入額と一致', () => {
  const value = Object.fromEntries(MARK_UNITS);
  for (let amount = 100; amount <= 2000000; amount += 100) {
    let sum = 0;
    for (const l of markLines(amount)) {
      const line = l.numbers.reduce((a, b) => a + b, 0) * value[l.unit];
      if (line !== l.amount || new Set(l.numbers).size !== l.numbers.length) assert.fail(`${amount}`);
      sum += line;
    }
    if (sum !== amount) assert.fail(`${amount}: ${sum}`);
  }
});
test('単勝・複勝の入力', () => {
  assert.deepEqual(expandFormation(parseFormation('1,3', 1, runners), false), ['1', '3']);
  assert.deepEqual(neededAxes([[1, 3]], BET_TYPES.tansho), [0]);
});
test('資金配分: まとめ買いの点数を考慮し、予算を超えない', () => {
  assert.deepEqual(allocate([10, 60], 1200, [6, 1]), [100, 100]);
  assert.equal(allocate([10, 20], 600, [6, 1]), null);
  for (let budget = 700; budget < 9000; budget += 100) {
    const [a, b] = allocate([10, 20], budget, [6, 1]);
    assert.ok(a * 6 + b <= budget && a >= 100 && b >= 100);
  }
});
