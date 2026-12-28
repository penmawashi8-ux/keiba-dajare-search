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

/**
 * rows: [{ key, buy }] → 記入するカードの一覧。
 * merge なら、同じ金額の買い目をフォーメーション・マルチの1枚にまとめる（5点以上まとまるときだけ）。
 * どのまとめ方でも、買い目と金額は rows と完全に一致する。
 */
export function planCards(rows, bet, columns, merge) {
  const { size, ordered } = bet;
  const cards = [];
  const addMerged = (card, buy) => {
    for (const mark of markLines(buy)) cards.push({ ...card, mark, points: cardKeys(card, bet).length });
  };
  let rest = rows.filter((r) => r.buy);
  if (merge && rest.length > LINES_PER_SIDE) {
    const keys = new Set(rest.map((r) => r.key));
    const formation = expandFormation(columns, ordered);
    if (rest.every((r) => r.buy === rest[0].buy) && formation.length === keys.size && formation.every((k) => keys.has(k))) {
      addMerged({ kind: 'formation', columns }, rest[0].buy);
      rest = [];
    } else if (ordered) {
      const perms = size === 2 ? 2 : 6;
      const groups = new Map();
      for (const r of rest) {
        const id = `${r.buy}/${setKey(horsesOf(r.key))}`;
        groups.set(id, (groups.get(id) ?? 0) + 1);
      }
      const byAmount = new Map();
      for (const [id, count] of groups) {
        if (count !== perms) continue;
        const [buy, set] = id.split('/');
        if (!byAmount.has(buy)) byAmount.set(buy, new Set());
        byAmount.get(buy).add(set);
      }
      const done = new Set();
      for (const [buy, sets] of byAmount) {
        while (sets.size) {
          const card = bestMulti(sets, size);
          const covered = cardKeys(card, bet);
          if (covered.length <= LINES_PER_SIDE) break;
          addMerged(card, Number(buy));
          for (const k of covered) { done.add(k); sets.delete(setKey(horsesOf(k))); }
        }
      }
      rest = rest.filter((r) => !done.has(r.key));
    }
  }
  const lines = rest.flatMap((r) => markLines(r.buy).map((mark) => ({ key: r.key, mark })));
  for (let i = 0; i < lines.length; i += LINES_PER_SIDE) cards.push({ kind: 'basic', back: (i / LINES_PER_SIDE) % 2 === 1, lines: lines.slice(i, i + LINES_PER_SIDE) });
  return cards;
}

/** 紙の枚数（水色のカードは表裏で1枚） */
export const sheetCount = (cards) => cards.filter((c) => !c.back).length;

const PLACES = { 門別: '北海道', '帯広(ば)': '帯広', 盛岡: '盛岡・水沢', 水沢: '盛岡・水沢', 園田: 'そのだ・ひめじ', 姫路: 'そのだ・ひめじ' };
/** カードの場名欄の表記 */
export const placeOnCard = (name) => PLACES[name] ?? name;
