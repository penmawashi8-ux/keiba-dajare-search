// 買い目の展開と集計（ブラウザ・Node 共用）

/** ordered: 着順を区別するか / size: 選ぶ頭数 */
export const BET_TYPES = {
  sanrentan: { label: '3連単', size: 3, ordered: true },
  sanrenpuku: { label: '3連複', size: 3, ordered: false },
  umatan: { label: '馬単', size: 2, ordered: true },
  umaren: { label: '馬複', size: 2, ordered: false },
  wide: { label: 'ワイド', size: 2, ordered: false },
};

export function comboKey(horses, ordered) {
  return (ordered ? horses : [...horses].sort((a, b) => a - b)).join('-');
}

const permute = (list) => (list.length < 2 ? [list]
  : list.flatMap((x, i) => permute(list.filter((_, j) => j !== i)).map((rest) => [x, ...rest])));

/**
 * 各着の候補 [[1,2],[3,4],...] を、同じ馬の重複と同一買い目を除いて展開する。
 * multi: 着順をすべて入れ替えた買い目も含める（着順を区別する券種のみ）
 */
export function expandFormation(columns, ordered, multi = false) {
  let rows = [[]];
  for (const col of columns) {
    rows = rows.flatMap((r) => col.filter((h) => !r.includes(h)).map((h) => [...r, h]));
  }
  if (ordered && multi) rows = rows.flatMap(permute);
  return [...new Set(rows.map((r) => comboKey(r, ordered)))];
}

/**
 * 「1,2-3,4-全」のような文字列を各着の候補に変換する。
 * 着の区切りは - / →、馬番の区切りは , . 、 空白。「全」「3~6」も可。
 */
export function parseFormation(text, size, runners) {
  const s = text
    .normalize('NFKC')
    .replace(/[→>/ー−–—―]/g, '-')
    .replace(/[〜~～]/g, '~')
    .replace(/\s*([-~])\s*/g, '$1')
    .trim();
  const parts = s.split('-');
  if (parts.length !== size) {
    throw new Error(`「-」で区切って${size}つ入力してください（例: ${size === 3 ? '1,2-3,4-全' : '1,2-3,4'}）`);
  }
  return parts.map((part) => {
    const set = new Set();
    for (const token of part.split(/[,.、\s]+/).filter(Boolean)) {
      if (token === '全' || token === '全部') {
        runners.forEach((n) => set.add(n));
        continue;
      }
      const m = token.match(/^(\d+)(?:~(\d+))?$/);
      if (!m) throw new Error(`「${token}」を読み取れません`);
      const from = Number(m[1]);
      const to = Number(m[2] ?? m[1]);
      if (from > to || to > 18) throw new Error(`「${token}」の馬番が正しくありません`);
      for (let n = from; n <= to; n++) {
        if (runners.includes(n)) set.add(n);
        else if (!m[2]) throw new Error(`${n}番は出走していません`);
      }
    }
    if (!set.size) throw new Error('馬番が入っていない着があります');
    return [...set].sort((a, b) => a - b);
  });
}

/** オッズは数値、ワイドは [下限, 上限]。計算には下限を使う。0（投票なし）と未取得は null */
export const oddsValue = (o) => (Array.isArray(o) ? o[0] : o) || null;

/**
 * 3連単・3連複のオッズは軸馬ごとに分かれているので、読み込みが必要な軸馬を返す。
 * 3連複はどの買い目も各列の馬を1頭ずつ含むため、いちばん頭数の少ない列だけで足りる。
 * 2頭の券種は1回で全部取れるので [0]。
 */
export function neededAxes(columns, { size, ordered }, multi = false) {
  const keys = expandFormation(columns, ordered, multi);
  if (!keys.length) return [];
  if (size === 2) return [0];
  return ordered ? [...new Set(keys.map((k) => Number(k.split('-')[0])))].sort((a, b) => a - b) : columns.reduce((a, b) => (b.length < a.length ? b : a));
}

/** 合成オッズ。オッズのない買い目が1つでもあれば計算しない */
export function syntheticOdds(values) {
  if (!values.length || values.some((v) => !(v > 0))) return null;
  return 1 / values.reduce((sum, v) => sum + 1 / v, 0);
}
