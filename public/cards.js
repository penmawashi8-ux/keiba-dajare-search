// 買い目と購入額を、地方競馬専用投票カードの記入内容に変換する
// 参考: https://www.iwatekeiba.or.jp/guide/buy_markcard
import { comboKey, expandFormation, markLines } from './formation.js';

const LINES_PER_SIDE = 4;
const setKey = (horses) => comboKey(horses, false);
const horsesOf = (key) => key.split('-').map(Number);

/** カード1枚で買う買い目の一覧 */
export function cardKeys(card, { ordered }) {
  if (card.kind === 'formation') return expandFormation(card.columns, ordered);
  const [a, b] = card.axes;
  const p = card.partners;
  const columns = card.size === 2 ? [[a], p] : b ? [[a], [b], p] : [[a], p, p];
  return expandFormation(columns, true, true);
}

/** 組（着順なし）の集まりから、1枚のマルチ（または全馬フォーメーション）で最も多く買えるものを探す */
function bestMulti(sets, size) {
  const all = [...new Set([...sets].flatMap(horsesOf))].sort((x, y) => x - y);
  const n = all.length;
  const boxCount = size === 2 ? (n * (n - 1)) / 2 : (n * (n - 1) * (n - 2)) / 6;
  if (n > size && sets.size === boxCount) return { kind: 'formation', columns: Array(size).fill(all) };
  let best = null;
  let bestCount = 0;
  const consider = (axes, partners, count) => {
    if (count > bestCount) { best = { kind: 'multi', size, axes, partners: [...partners].sort((x, y) => x - y) }; bestCount = count; }
  };
  for (const a of all) {
    const others = all.filter((h) => h !== a);
    if (size === 2) {
      const p = others.filter((h) => sets.has(setKey([a, h])));
      consider([a], p, p.length);
      continue;
    }
    for (const b of others) {
      const p = others.filter((h) => h !== b && sets.has(setKey([a, b, h])));
      if (a < b) consider([a, b], p, p.length);
      // 軸1頭: 相手どうしのどの組も揃っているように相手を増やす
      const group = [b];
      for (const h of p) if (group.every((g) => sets.has(setKey([a, g, h])))) group.push(h);
      if (group.length > 1) consider([a], group, (group.length * (group.length - 1)) / 2);
    }
  }
  return best;
}

/** keys（同じ金額の買い目）だけで作れる、できるだけ大きいフォーメーションを1つ探す */
function bestFormation(keys, { size, ordered }) {
  const horses = [...new Set([...keys].flatMap(horsesOf))].sort((x, y) => x - y);
  // i列目に h を足したときに増える買い目。keys からはみ出すなら null
  const gainOf = (columns, i, h) => {
    const [a, b, c = [0]] = columns.map((col, j) => (j === i ? [h] : col));
    const gain = [];
    for (const x of a) for (const y of b) for (const z of c) {
      if (x === y || x === z || y === z) continue;
      const k = comboKey(size === 2 ? [x, y] : [x, y, z], ordered);
      if (!keys.has(k)) return null;
      if (!current.has(k) && !gain.includes(k)) gain.push(k);
    }
    return gain;
  };
  let current;
  let best = null;
  let bestCount = 0;
  let seeds = 0;
  for (const seed of keys) {
    if (++seeds > 12) break;
    const columns = horsesOf(seed).map((h) => [h]);
    current = new Set([seed]);
    for (;;) {
      // keys からはみ出さずに足せる馬のうち、いちばん点数が増えるものを足す。
      // 「8,11-8,11-3」のように、足した時点では増えない馬も後で効くので候補に残す
      let pick = null;
      for (let i = 0; i < size; i++) {
        for (const h of horses) {
          if (columns[i].includes(h)) continue;
          const gain = gainOf(columns, i, h);
          if (!gain) continue;
          if (!pick || gain.length > pick.gain.length) pick = { i, h, gain };
        }
      }
      if (!pick) break;
      columns[pick.i].push(pick.h);
      pick.gain.forEach((k) => current.add(k));
    }
    if (current.size > bestCount) { best = columns; bestCount = current.size; }
    if (bestCount === keys.size) break;
  }
  // 塗っても買い目が増えない馬は外す
  for (let i = 0; i < size; i++) {
    for (const h of [...best[i]]) {
      const slim = best.map((c, j) => (j === i ? c.filter((x) => x !== h) : c));
      if (expandFormation(slim, ordered).length === bestCount) best = slim;
    }
  }
  return best.map((c) => c.sort((x, y) => x - y));
}

/** 同じ金額の買い目を、緑・紫のカードで買える組に分ける（2点以上まとまるものだけ） */
function mergeRows(rows, bet, formations) {
  const { size, ordered } = bet;
  const merged = [];
  if (size === 1) return merged; // 単勝・複勝は水色のカードだけ
  const byAmount = new Map();
  for (const r of rows) {
    if (!byAmount.has(r.buy)) byAmount.set(r.buy, new Set());
    byAmount.get(r.buy).add(r.key);
  }
  for (const [buy, keys] of byAmount) {
    const use = (card) => {
      const covered = cardKeys(card, bet);
      merged.push({ card, buy, keys: covered });
      covered.forEach((k) => keys.delete(k));
      return covered;
    };
    // 入力したフォーメーションそのままで買えるなら、それを優先する
    for (const columns of formations) {
      const whole = expandFormation(columns, ordered);
      if (whole.length > 1 && whole.every((k) => keys.has(k))) use({ kind: 'formation', columns });
    }
    if (ordered) {
      const count = new Map();
      for (const k of keys) count.set(setKey(horsesOf(k)), (count.get(setKey(horsesOf(k))) ?? 0) + 1);
      const sets = new Set([...count].filter(([, n]) => n === (size === 2 ? 2 : 6)).map(([k]) => k));
      while (sets.size) {
        const card = bestMulti(sets, size);
        if (cardKeys(card, bet).length <= LINES_PER_SIDE) break;
        for (const k of use(card)) sets.delete(setKey(horsesOf(k)));
      }
    }
    while (keys.size > 1) {
      const card = { kind: 'formation', columns: bestFormation(keys, bet) };
      if (cardKeys(card, bet).length < 2) break;
      use(card);
    }
  }
  return merged;
}

/** 組をカードにし、どの組にも入らない買い目を水色に書く */
function layOut(rows, merged) {
  const cards = merged.flatMap(({ card, buy, keys }) => markLines(buy).map((mark) => ({ ...card, mark, points: keys.length })));
  const done = new Set(merged.flatMap((m) => m.keys));
  const lines = rows.filter((r) => !done.has(r.key)).flatMap((r) => markLines(r.buy).map((mark) => ({ key: r.key, mark })));
  for (let i = 0; i < lines.length; i += LINES_PER_SIDE) cards.push({ kind: 'basic', back: (i / LINES_PER_SIDE) % 2 === 1, lines: lines.slice(i, i + LINES_PER_SIDE) });
  return cards;
}

/**
 * rows: [{ key, buy }]（1つの券種）, formations: 入力したフォーメーションの一覧 → 記入するカードの一覧。どのまとめ方でも買い目と金額は rows と完全に一致する。
 * max: 2点からまとめる / few: 紙の枚数が最も少ない / none: 1点ずつ
 */
export function planCards(rows, bet, formations = []) {
  const list = rows.filter((r) => r.buy);
  const merged = mergeRows(list, bet, formations);
  const max = layOut(list, merged);
  const few = [...new Set(merged.map((m) => m.keys.length + 1))].sort((a, b) => a - b)
    .map((min) => layOut(list, merged.filter((m) => m.keys.length >= min)))
    .reduce((a, b) => (sideCost(b) < sideCost(a) ? b : a), max);
  return { max, few, none: layOut(list, []) };
}

/** 使う紙を面の数で表したもの。緑・紫は片面しか使えないので2面分 */
const sideCost = (cards) => cards.reduce((sum, c) => sum + (c.kind === 'basic' ? 1 : 2), 0);

/** 券種ごとのカードを1つに並べる。水色は表と裏で券種が違ってもよいので、面を詰める */
export function joinCards(lists) {
  const all = lists.flat();
  return [...all.filter((c) => c.kind !== 'basic'),
    ...all.filter((c) => c.kind === 'basic').map((c, i) => ({ ...c, back: i % 2 === 1 }))];
}

/** 紙の枚数（水色のカードは表裏で1枚） */
export const sheetCount = (cards) => cards.filter((c) => !c.back).length;

const PLACES = { 門別: '北海道', '帯広(ば)': '帯広', 盛岡: '盛岡・水沢', 水沢: '盛岡・水沢', 園田: 'そのだ・ひめじ', 姫路: 'そのだ・ひめじ' };
/** カードの場名欄の表記 */
export const placeOnCard = (name) => PLACES[name] ?? name;
