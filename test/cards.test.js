import test from 'node:test';
import assert from 'node:assert/strict';
import { cardKeys, joinCards, planCards, sheetCount } from '../public/cards.js';
import { BET_TYPES, expandFormation } from '../public/formation.js';

const tan3 = BET_TYPES.sanrentan;
const rowsOf = (cols, bet, multi, buy) => expandFormation(cols, bet.ordered, multi).map((key, i) => ({ key, buy: typeof buy === 'function' ? buy(key, i) : buy }));
/** カードを買い目ごとの金額に戻す */
function total(cards, bet) {
  const sum = {};
  for (const c of cards) {
    for (const [key, m] of c.kind === 'basic' ? c.lines.map((l) => [l.key, l.mark]) : cardKeys(c, bet).map((k) => [k, c.mark])) sum[key] = (sum[key] ?? 0) + m.amount;
  }
  return sum;
}
const same = (rows, cards, bet) => assert.deepEqual(total(cards, bet), Object.fromEntries(rows.filter((r) => r.buy).map((r) => [r.key, r.buy])));

test('軸1頭マルチは緑1枚', () => {
  const cols = [[5], [3, 9, 10], [3, 9, 10]];
  const rows = rowsOf(cols, tan3, true, 100);
  const cards = planCards(rows, tan3).max;
  assert.equal(cards.length, 1);
  assert.deepEqual([cards[0].axes, cards[0].partners, cards[0].points], [[5], [3, 9, 10], 18]);
  same(rows, cards, tan3);
});
test('軸2頭マルチは緑1枚、全馬なら紫1枚', () => {
  const cols = [[5], [6], [1, 2, 3]];
  const cards = planCards(rowsOf(cols, tan3, true, 100), tan3).max;
  assert.deepEqual([cards.length, cards[0].axes, cards[0].partners], [1, [5, 6], [1, 2, 3]]);
  const box = [[1, 2, 3, 4], [1, 2, 3, 4], [1, 2, 3, 4]];
  assert.deepEqual(planCards(rowsOf(box, tan3, true, 100), tan3).max.map((c) => c.kind), ['formation']);
});
test('馬単マルチ・3連複フォーメーション', () => {
  const cols = [[2], [1, 3, 4]];
  const cards = planCards(rowsOf(cols, BET_TYPES.umatan, true, 200), BET_TYPES.umatan).max;
  assert.deepEqual([cards.length, cards[0].kind, cards[0].points], [1, 'multi', 6]);
  const fuku = [[1, 2], [3, 4], [5, 6]];
  assert.equal(planCards(rowsOf(fuku, BET_TYPES.sanrenpuku, false, 100), BET_TYPES.sanrenpuku, [fuku]).max[0].kind, 'formation');
});
test('まとめない指定では1点ずつ。水色は表裏8点で1枚', () => {
  const cols = [[5], [3, 9, 10], [3, 9, 10]];
  const cards = planCards(rowsOf(cols, tan3, true, 100), tan3).none;
  assert.equal(cards.length, 5);
  assert.equal(sheetCount(cards), 3);
});
test('どんな買い方でもカードの合計が購入額と一致する', () => {
  let seed = 1;
  const rand = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const pick = () => Array.from({ length: 8 }, (_, i) => i + 1).filter(() => rand(3) === 0);
  for (let i = 0; i < 400; i++) {
    const bet = Object.values(BET_TYPES)[rand(7)];
    const cols = Array.from({ length: bet.size }, pick);
    const multi = rand(2) === 1;
    const kinds = [100, (k) => 100 * (k.split('-').reduce((a, b) => a + Number(b), 0) % 3), () => 100 * rand(90), 7600];
    const rows = rowsOf(cols, bet, multi, kinds[rand(4)]);
    same(rows, planCards(rows, bet, multi ? [] : [cols])[['max', 'few', 'none'][rand(3)]], bet);
  }
});
test('頭数が多くても速い', () => {
  const all = Array.from({ length: 16 }, (_, i) => i + 1);
  const cols = [[1, 2], [3, 4, 5], all];
  const rows = rowsOf(cols, tan3, true, 100);
  const start = performance.now();
  same(rows, planCards(rows, tan3).max, tan3);
  assert.ok(performance.now() - start < 1000);
});
test('同じ金額の一部だけでもフォーメーションにまとめる', () => {
  const amount = { '11-8-3': 1400, '8-11-3': 1400, '8-3-11': 900 };
  const rows = Object.entries(amount).map(([key, buy]) => ({ key, buy }));
  const cards = planCards(rows, tan3, [[[8, 11], [3, 8, 11], [3, 11]]]).max;
  assert.deepEqual(cards.map((c) => c.kind), ['formation', 'basic']);
  assert.deepEqual(cards[0].columns, [[8, 11], [8, 11], [3]]);
  same(rows, cards, tan3);
});
test('枚数優先は、ほかのまとめ方より紙が増えない', () => {
  const cols = [[1, 2, 3], [1, 2, 3, 4, 5], [1, 2, 3, 4, 5, 6]];
  const rows = rowsOf(cols, tan3, false, (k, i) => 100 * (1 + (i % 7)));
  const count = Object.fromEntries(['max', 'few', 'none'].map((m) => [m, sheetCount(planCards(rows, tan3)[m])]));
  assert.ok(count.few <= count.max && count.few <= count.none);
});
test('点数の多い資金配分でも速い', () => {
  const all = Array.from({ length: 16 }, (_, i) => i + 1);
  const cols = [[1, 2, 3], all.slice(0, 8), all];
  const rows = rowsOf(cols, tan3, false, (k, i) => 100 * (1 + ((i * 7919) % 5)));
  const start = performance.now();
  const plans = planCards(rows, tan3);
  assert.ok(performance.now() - start < 1000, `${performance.now() - start}ms`);
  for (const m of ['max', 'few', 'none']) same(rows, plans[m], tan3);
});
test('券種が違っても水色の表裏に詰める', () => {
  const tan = planCards([{ key: '1', buy: 100 }], BET_TYPES.tansho).max;
  const wide = planCards([{ key: '1-2', buy: 100 }], BET_TYPES.wide).max;
  const cards = joinCards([tan, wide]);
  assert.deepEqual(cards.map((c) => c.back), [false, true]);
  assert.equal(sheetCount(cards), 1);
});
