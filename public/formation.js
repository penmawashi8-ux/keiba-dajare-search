// 買い目の展開と集計（ブラウザ・Node 共用）

/** ordered: 着順を区別するか / size: 選ぶ頭数 / overlap: 同じ券種で複数の買い目が同時に当たるか */
export const BET_TYPES = {
  sanrentan: { label: '3連単', size: 3, ordered: true },
  sanrenpuku: { label: '3連複', size: 3, ordered: false },
  umatan: { label: '馬単', size: 2, ordered: true },
  umaren: { label: '馬複', size: 2, ordered: false },
  wide: { label: 'ワイド', size: 2, ordered: false, overlap: true },
  tansho: { label: '単勝', size: 1, ordered: false },
  fukusho: { label: '複勝', size: 1, ordered: false, overlap: true },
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
    throw new Error(size === 1 ? '馬番を「,」で区切って入力してください（例: 1,3,5）' : `「-」で区切って${size}つ入力してください（例: ${size === 3 ? '1,2-3,4-全' : '1,2-3,4'}）`);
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
 * 2頭以下の券種は1回で全部取れるので [0]。
 */
export function neededAxes(columns, { size, ordered }, multi = false) {
  const keys = expandFormation(columns, ordered, multi);
  if (!keys.length) return [];
  if (size <= 2) return [0];
  return ordered ? [...new Set(keys.map((k) => Number(k.split('-')[0])))].sort((a, b) => a - b) : columns.reduce((a, b) => (b.length < a.length ? b : a));
}

/** 合成オッズ。オッズのない買い目が1つでもあれば計算しない */
export function syntheticOdds(values) {
  if (!values.length || values.some((v) => !(v > 0))) return null;
  return 1 / values.reduce((sum, v) => sum + 1 / v, 0);
}

/**
 * どれが当たっても払戻がなるべく同じになるよう、予算を100円単位で配る（最低払戻が最大になる配り方）。
 * weights[i] は i 番目を100円分買うのに必要な点数（マルチの紙なら6点など）。
 * 全買い目に100円ずつも買えない予算なら null。
 */
export function allocate(odds, budget, weights = odds.map(() => 1)) {
  const units = Math.floor(budget / 100);
  if (!odds.length || units < weights.reduce((a, b) => a + b, 0)) return null;
  const plan = (level) => odds.map((o) => Math.max(1, Math.ceil(level / o - 1e-9)));
  const total = (list) => list.reduce((a, b, i) => a + b * weights[i], 0);
  // 予算内に収まる払戻の水準を二分探索し、余りは払戻の低い買い目から足す
  let low = 0;
  let high = units * Math.max(...odds);
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (total(plan(mid)) <= units) low = mid; else high = mid;
  }
  const result = plan(low);
  for (let rest = units - total(result); rest > 0;) {
    let min = 0;
    for (let i = 1; i < odds.length; i++) if (result[i] * odds[i] < result[min] * odds[min]) min = i;
    if (weights[min] > rest) break;
    result[min]++;
    rest -= weights[min];
  }
  return result.map((u) => u * 100);
}

/** マークカードの金額欄にある数字。複数塗ると合計になる（全部で75） */
export const MARK_NUMBERS = [30, 20, 10, 5, 4, 3, 2, 1];
export const MARK_UNITS = [['万円', 10000], ['千円', 1000], ['百円', 100]];

/** 金額をマークカードの行に分ける。1行に単位は1つなので、表せない金額は複数行になる */
export function markLines(amount) {
  if (!(amount >= 100) || amount % 100) return [];
  for (const [unit, value] of [...MARK_UNITS].reverse()) {
    if (amount % value === 0 && amount / value <= 75) {
      let rest = amount / value;
      const numbers = MARK_NUMBERS.filter((n) => n <= rest && ((rest -= n), true));
      return [{ unit, numbers, amount }];
    }
  }
  // 1行に収まらないので、大きい単位で塗れる分を1行にして残りを続ける
  const [, value] = MARK_UNITS.find(([, v]) => amount >= v);
  const head = Math.min(75, Math.floor(amount / value)) * value;
  return [...markLines(head), ...markLines(amount - head)];
}
