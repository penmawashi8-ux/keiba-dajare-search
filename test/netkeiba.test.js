import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRaceList, parseHorses, parseOdds, parseTanfuku, getOdds, getRaces } from '../lib/netkeiba.js';
import { neededAxes, BET_TYPES } from '../public/formation.js';

test('レース一覧', () => {
  const html = `<p class="RaceList_DataTitle ">\n<small>14回</small>\n大井\n<small>3日目</small><small class="icon-nighter"></small></p>
  <li class="RaceList_DataItem "><a href="../race/shutuba.html?race_id=202644122801&rf=race_list"><span class="ItemTitle">A&amp;B賞</span><span>15:25</span></a></li>`;
  assert.deepEqual(parseRaceList(html, '20261228'), [{ name: '大井', races: [{ id: '202644122801', no: 1, name: 'A&B賞', time: '15:25' }] }]);
  assert.deepEqual(parseRaceList(html, '20261229'), []);
});
test('出馬表: 取消馬に印を付け、馬番のない行は無視', () => {
  const row = (cls, no, name) => `<tr class="HorseList${cls}"><td class="Umaban6 Txt_Bold">${no}</td><span class="HorseName"><a href="#">${name}</a></span></tr>`;
  assert.deepEqual(parseHorses(`${row('" id="tr_6', 6, 'ア')}${row(' Cancel', 7, 'イ')}<tr class="HorseList" role="row"><td>x</td></tr>`),
    [{ no: 6, name: 'ア', scratched: false }, { no: 7, name: 'イ', scratched: true }]);
});
test('オッズ: カンマ・投票なし・幅・取消', () => {
  const td = (code, k, v) => `<td class="Odds" cart-item="a1-36-1_${code}_c0_${k}" onClick="">${v}\n<input cart-item="a1-36-1_${code}_c0_${k}" id="x">`;
  assert.deepEqual(parseOdds(td('b8', '1_2_10', '11,246.5') + td('b8', '1_2_3', '0.0') + '<td cart-item="" onClick=""><font>取消</font>', 'sanrentan'), { '1-2-10': 11246.5, '1-2-3': 0 });
  assert.deepEqual(parseOdds(td('b5', '1_2', '35.6 - 36.7'), 'wide'), { '1-2': [35.6, 36.7] });
});
test('不正な指定は 400', async () => {
  await assert.rejects(getRaces(new URLSearchParams('date=2026')), { status: 400 });
  await assert.rejects(getOdds(new URLSearchParams('race=202644122801&type=toString')), { status: 400 });
  await assert.rejects(getOdds(new URLSearchParams('race=202644122801&type=sanrentan')), { status: 400 });
});
test('必要な軸馬', () => {
  assert.deepEqual(neededAxes([[1, 2], [3], [4]], BET_TYPES.sanrentan), [1, 2]);
  assert.deepEqual(neededAxes([[1, 2], [3], [4, 5]], BET_TYPES.sanrenpuku), [3]);
  assert.deepEqual(neededAxes([[1, 2], [3]], BET_TYPES.wide), [0]);
  assert.deepEqual(neededAxes([[1], [], [4]], BET_TYPES.sanrentan), []);
});
test('単勝・複勝: 大井の形・取消・予想オッズ', () => {
  const row = (no, odds) => `<tr>\n<td class="Waku1">1</td>\n<td>${no}</td><td class="Horse_Name">ア</td><td class="Odds"><span class="Odds ">${odds}</span></td></tr>`;
  const cancel = '<tr class="Cancel"><td class="Waku6">6</td><td class="W31">7</td><td class="Odds"></td></tr>';
  assert.deepEqual(parseTanfuku(`<h2>単勝</h2><table>${row(1, '1,038.0')}${cancel}</table><h2>複勝</h2><table>${row(1, '2.9 - 6.2')}</table>`), { tansho: { 1: 1038 }, fukusho: { 1: [2.9, 6.2] } });
  assert.deepEqual(parseTanfuku(`<h2>予想オッズ（単勝）</h2><table>${row(1, '1.8')}</table>`), { tansho: {}, fukusho: {} });
});
