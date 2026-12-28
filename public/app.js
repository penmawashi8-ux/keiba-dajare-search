import { allocate, BET_TYPES, comboKey, MARK_NUMBERS, MARK_UNITS, expandFormation, parseFormation, neededAxes, oddsValue, syntheticOdds } from './formation.js';
import { joinCards, placeOnCard, planCards, sheetCount } from './cards.js';

const $ = (id) => document.getElementById(id);
const PAGE = 200;
const state = { venues: [], venue: 0, race: null, horses: [], type: 'sanrentan', multi: false, view: 'list', merge: 'max', cols: [], slips: [], odds: {}, loaded: new Map(), shown: PAGE };
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const yen = (n) => `${Math.floor(n).toLocaleString('ja-JP')}円`;
const fmt = (o) => (o == null ? '—' : o === 0 ? '票なし' : Array.isArray(o) ? o.map((v) => v.toFixed(1)).join('–') : o.toLocaleString('ja-JP', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
const SOUTH = ['大井', '川崎', '船橋', '浦和'];
const bet = () => BET_TYPES[state.type];
const runners = () => state.horses.filter((h) => !h.scratched).map((h) => h.no);

function status(id, text, bad = false) { $(id).textContent = text; $(id).classList.toggle('bad', bad); }
async function api(path) {
  let res;
  try { res = await fetch(path); } catch { throw new Error('サーバーに接続できませんでした。通信状態を確認してください。'); }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `取得に失敗しました（${res.status}）`);
  return body;
}
function chip(label, pressed, onclick) {
  const b = el('button', { type: 'button', onclick }, ...[label].flat());
  b.setAttribute('aria-pressed', pressed);
  return b;
}

let raceReq = 0;
async function loadRaces() {
  const req = ++raceReq;
  Object.assign(state, { venues: [], race: null, venue: 0 });
  raceSeq++; $('work').hidden = true; renderPicker();
  const date = $('date').value.replaceAll('-', '');
  if (!date) return status('race-status', '開催日を選んでください。');
  status('race-status', 'レースを読み込み中…');
  try {
    const { venues } = await api(`api/races?date=${date}`);
    if (req !== raceReq) return;
    // 南関東を先頭に並べ、最初に選んでおく
    state.venues = [...venues.filter((v) => SOUTH.includes(v.name)), ...venues.filter((v) => !SOUTH.includes(v.name))];
    status('race-status', venues.length ? 'レースを選んでください。' : 'この日の開催は見つかりませんでした。');
    renderPicker();
  } catch (e) { if (req === raceReq) status('race-status', e.message, true); }
}
function renderPicker() {
  $('venues').replaceChildren(...state.venues.map((v, i) => chip(v.name, i === state.venue, () => { state.venue = i; renderPicker(); })));
  $('races').replaceChildren(...(state.venues[state.venue]?.races ?? []).map((r) =>
    chip([`${r.no}R`, el('small', { textContent: r.time ?? '' })], r.id === state.race?.id, () => selectRace(r))));
}
let raceSeq = 0; // レースの切り替えと更新のたびに進め、古い応答を捨てる
function clearOdds() { raceSeq++; state.odds = {}; state.loaded = new Map(); }
async function selectRace(race) {
  Object.assign(state, { race, horses: [], slips: [] });
  clearOdds(); resetCols(); renderPicker();
  $('text').value = ''; $('text-error').textContent = ''; $('work').hidden = true;
  status('race-status', '出馬表を読み込み中…');
  const seq = raceSeq;
  try {
    const { horses } = await api(`api/horses?race=${race.id}`);
    if (seq !== raceSeq) return;
    state.horses = horses;
    status('race-status', '');
    $('race-title').textContent = `${state.venues.find((v) => v.races.includes(race)).name} ${race.no}R ${race.name}`;
    $('work').hidden = false;
    renderInput(); loadOdds();
  } catch (e) { if (seq === raceSeq) status('race-status', e.message, true); }
}
function resetCols() { state.cols = Array.from({ length: bet().size }, () => new Set()); state.shown = PAGE; }

const columns = () => state.cols.map((c) => [...c].sort((a, b) => a - b));
const canMulti = (b) => b.ordered && b.size > 1;
/** 追加済みの馬券と、いま入力中の馬券 */
function allBets() {
  const now = { type: state.type, multi: state.multi && canMulti(bet()), columns: columns() };
  return [...state.slips, now].filter((b) => keysOf(b).length);
}
const keysOf = (b) => expandFormation(b.columns, BET_TYPES[b.type].ordered, b.multi);
/** 必要なオッズの読み込み単位。「券種/軸馬」で表す */
const neededLoads = (bets) => [...new Set(bets.flatMap((b) => (BET_TYPES[b.type].size === 1 ? ['tanfuku/0']
  : neededAxes(b.columns, BET_TYPES[b.type], b.multi).map((axis) => `${b.type}/${axis}`))))];

let timer;
/** 買い目に必要で、まだ読んでいないオッズだけを読み込む（単勝・複勝は出馬表に出すので常に読む） */
function queueOdds() { clearTimeout(timer); timer = setTimeout(loadOdds, 300); }
async function loadOdds() {
  const seq = raceSeq;
  const todo = [...new Set(['tanfuku/0', ...neededLoads(allBets())])].filter((id) => !state.loaded.has(id));
  todo.forEach((id) => state.loaded.set(id, { loading: true }));
  oddsStatus();
  const { id: race } = state.race;
  const worker = async () => {
    for (let id; (id = todo.shift());) {
      const [type, axis] = id.split('/');
      try {
        const data = await api(`api/odds?race=${race}&type=${type}&axis=${axis}`);
        if (seq !== raceSeq) return;
        const byType = type === 'tanfuku' ? data.odds : { [type]: data.odds };
        for (const [t, odds] of Object.entries(byType)) state.odds[t] = { ...state.odds[t], ...odds };
        state.loaded.set(id, { at: Date.parse(data.fetchedAt), empty: Object.values(byType).every((o) => !Object.keys(o).length) });
      } catch (e) {
        if (seq !== raceSeq) return;
        state.loaded.set(id, { error: e.message });
      }
      renderTanfuku(); renderResult();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
}
function oddsStatus() {
  const loads = neededLoads(allBets());
  const need = (loads.length ? loads : ['tanfuku/0']).map((id) => state.loaded.get(id) ?? { loading: true });
  $('reload').disabled = need.some((x) => x.loading);
  if (need.some((x) => x.loading)) return status('odds-status', 'オッズを読み込み中…');
  const failed = need.find((x) => x.error);
  if (failed) return status('odds-status', `${failed.error} 「オッズ更新」で再取得できます。`, true);
  if (need.every((x) => x.empty)) return status('odds-status', 'オッズはまだ発表されていません。発売開始後に「オッズ更新」を押してください。');
  const oldest = new Date(Math.min(...need.map((x) => x.at)));
  status('odds-status', `${oldest.toLocaleTimeString('ja-JP', { timeZone: 'Asia/Tokyo' })} 取得`);
}

/** 出馬表の馬名の下に単勝・複勝オッズを出す */
function renderTanfuku() {
  for (const e of document.querySelectorAll('[data-tanfuku]')) {
    const no = e.dataset.tanfuku;
    const tan = state.odds.tansho?.[no], fuku = state.odds.fukusho?.[no];
    e.textContent = tan == null && fuku == null ? '' : `単 ${fmt(tan)}　複 ${fmt(fuku)}`;
  }
}
function renderInput() {
  const { size, ordered, label } = bet();
  const names = size === 1 ? [label] : Array.from({ length: size }, (_, i) => (ordered && !state.multi ? `${i + 1}着` : `${i + 1}頭目`));
  $('types').replaceChildren(...Object.entries(BET_TYPES).map(([k, t]) => chip(t.label, k === state.type, () => changeType(k))));
  $('multi-row').hidden = !canMulti(bet());
  $('multi').checked = state.multi;
  $('text').placeholder = ['例: 1,3,5', '例: 1,2-3,4', '例: 1,2-3,4-全'][size - 1];
  const allOn = (c) => runners().length > 0 && runners().every((n) => c.has(n));
  $('grid').tHead.replaceChildren(el('tr', {}, el('th', { className: 'name', textContent: '馬' }), ...names.map((n, i) => {
    const b = chip('全', allOn(state.cols[i]), () => { state.cols[i] = new Set(allOn(state.cols[i]) ? [] : runners()); touched(); });
    b.setAttribute('aria-label', `${n}をすべて選択`);
    return el('th', {}, el('div', { textContent: n }), b);
  })));
  $('grid').tBodies[0].replaceChildren(...state.horses.map((h) => el('tr', {},
    el('td', { className: `name${h.scratched ? ' scratched' : ''}` }, el('span', { className: 'no', textContent: h.no }), h.name,
      el('small', { className: 'tanfuku' })),
    ...names.map((n, i) => {
      const b = chip(String(h.no), state.cols[i].has(h.no), () => { state.cols[i].has(h.no) ? state.cols[i].delete(h.no) : state.cols[i].add(h.no); touched(); });
      b.disabled = !!h.scratched; b.dataset.cell = `${h.no}/${i}`;
      b.setAttribute('aria-label', `${n} ${h.no}番 ${h.name}`);
      return el('td', {}, b);
    }))));
  $('grid').querySelectorAll('.tanfuku').forEach((e, i) => { e.dataset.tanfuku = state.horses[i].no; });
  renderTanfuku(); renderResult();
}
function touched() {
  const cell = document.activeElement?.dataset?.cell;
  state.shown = PAGE; $('text-error').textContent = '';
  renderInput(); queueOdds();
  if (cell) document.querySelector(`[data-cell="${cell}"]`)?.focus();
}
function changeType(type) {
  if (type === state.type) return;
  const old = state.cols;
  state.type = type;
  resetCols();
  state.cols = state.cols.map((c, i) => old[i] ?? c);
  $('text').value = ''; $('text-error').textContent = '';
  renderInput(); queueOdds();
}

const slipText = (b) => `${BET_TYPES[b.type].label}${b.multi ? 'マルチ' : ''} ${b.columns.map((c) => (c.length === runners().length ? '全' : c.join(','))).join(' - ')}`;
/** 追加済みの馬券の一覧と、追加ボタン */
function renderSlips() {
  const change = () => { state.shown = PAGE; renderInput(); queueOdds(); };
  $('slips').hidden = !state.slips.length;
  $('slips').replaceChildren(...state.slips.map((b, i) => {
    const remove = el('button', { type: 'button', textContent: '削除', onclick: () => { state.slips.splice(i, 1); change(); } });
    remove.setAttribute('aria-label', `${slipText(b)} を削除`);
    return el('li', {}, el('span', {}, slipText(b), el('small', { textContent: `${keysOf(b).length}点` })), remove);
  }));
  $('add').disabled = !expandFormation(columns(), bet().ordered).length;
  $('add').onclick = () => {
    state.slips.push({ type: state.type, multi: state.multi && canMulti(bet()), columns: columns() });
    resetCols(); $('text').value = ''; change();
  };
}

function renderResult() {
  oddsStatus(); renderSlips();
  const bets = allBets();
  const types = [...new Set(bets.map((b) => b.type))];
  const typeOrder = Object.keys(BET_TYPES);
  // 同じ買い目が重なったら1点にまとめる
  const byId = new Map();
  let repeated = 0;
  for (const b of bets) {
    for (const key of keysOf(b)) {
      const id = `${b.type}:${key}`;
      const known = byId.get(id);
      if (known) { repeated++; known.multi ||= b.multi; continue; }
      const odds = state.odds[b.type]?.[key] ?? null;
      byId.set(id, { id, type: b.type, key, multi: b.multi, odds, v: oddsValue(odds) });
    }
  }
  const rows = [...byId.values()];
  const sort = $('sort').value;
  const byNum = (a, b) => { if (a.type !== b.type) return typeOrder.indexOf(a.type) - typeOrder.indexOf(b.type); const x = a.key.split('-'), y = b.key.split('-'); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
  rows.sort((a, b) => sort === 'num' ? byNum(a, b)
    : a.v == null || b.v == null ? (a.v == null) - (b.v == null) || byNum(a, b)
    : (sort === 'asc' ? a.v - b.v : b.v - a.v) || byNum(a, b));
  // 「マルチの紙用」は着順違いを同額にする配分。マルチ以外では通常の配分になる
  const canPaper = bets.some((b) => b.multi);
  $('mode').querySelector('[value=paper]').disabled = !canPaper;
  if ($('mode').value === 'paper' && !canPaper) $('mode').value = 'split';
  const paper = $('mode').value === 'paper';
  const split = paper || $('mode').value === 'split';
  $('stake-row').hidden = split; $('budget-row').hidden = !split;
  const amount = (id) => Math.max(0, Number($(id).value) || 0);
  // 票なし（オッズ0）の買い目は計算から除く。未取得が残っているうちは計算しない
  const priced = rows.filter((r) => r.v != null);
  const noVotes = rows.filter((r) => r.odds === 0).length;
  const complete = rows.length > 0 && priced.length + noVotes === rows.length;
  const notes = [];
  rows.forEach((r) => { r.buy = split ? null : amount('stake'); });
  if (split && complete && priced.length) {
    // 同じ金額で買う単位（通常は1点、マルチの紙用は同じ馬の着順違い全部）ごとに、いちばん低いオッズを基準に配る
    const groups = new Map();
    for (const r of rows) {
      const id = paper && r.multi ? `${r.type}:${comboKey(r.key.split('-').map(Number), false)}` : r.id;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(r);
    }
    const units = [...groups.values()].filter((g) => g.some((r) => r.v != null));
    const weights = units.map((g) => g.length);
    const points = weights.reduce((a, b) => a + b, 0);
    const plan = allocate(units.map((g) => Math.min(...g.map((r) => r.v ?? Infinity))), amount('budget'), weights);
    if (plan) units.forEach((g, i) => g.forEach((r) => { r.buy = plan[i]; }));
    else notes.push(`${points}点に配分するには、予算が${yen(points * 100)}以上必要です。`);
  }
  const total = rows.reduce((sum, r) => sum + (r.buy ?? 0), 0);
  priced.forEach((r) => { if (r.buy) r.pay = Math.round(r.v * r.buy); });
  const pays = priced.filter((r) => r.pay != null).map((r) => r.pay);
  if (complete && noVotes) notes.push(paper ? `票なしの${noVotes}点は合成オッズから除いています（マルチの紙では一緒に買うことがあります）。` : split ? `票なしの${noVotes}点は配分と合成オッズから除いています。` : `合成オッズは、票なしの${noVotes}点を除いた値です。`);
  if (complete && pays.some((p) => p < total)) notes.push('赤い払戻は、購入金額を下回る買い目（トリガミ）です。');
  const exclusive = types.length === 1 && !BET_TYPES[types[0]].overlap;
  if (repeated) notes.push(`重なった${repeated}点は1点にまとめています。`);
  if (types.length > 1) notes.push(`${split ? 'どの1点が当たっても払戻がそろうように配分しています。' : ''}券種をまたいで同時に当たることがあるため、合成オッズは出しません。`);
  status('note', notes.join(' '));
  // 合成オッズは、当たりが必ず1点だけになる買い方でしか意味を持たない
  const syn = complete && exclusive ? syntheticOdds(priced.map((r) => r.v)) : null;
  const lo = priced.length ? Math.min(...priced.map((r) => r.v)) : null;
  const item = (label, value) => el('div', {}, label, el('b', { textContent: value }));
  $('summary').replaceChildren(item('点数', `${rows.length}点`), item('購入金額', yen(total)),
    split ? item('最低払戻', pays.length ? yen(Math.min(...pays)) : '—')
      : item('最低–最高', priced.length ? `${fmt(lo)}–${fmt(Math.max(...priced.map((r) => r.v)))}` : '—'),
    item('合成オッズ', syn ? syn.toFixed(2) : '—'));
  const body = rows.slice(0, state.shown).map((r) => el('tr', { className: r.v != null && r.v === lo ? 'best' : '' },
    el('td', {}, ...(types.length > 1 ? [el('small', { textContent: BET_TYPES[r.type].label })] : []), r.key), el('td', { textContent: fmt(r.odds) }),
    el('td', { textContent: r.buy ? yen(r.buy) : '—' }),
    el('td', { className: complete && r.pay < total ? 'loss' : '', textContent: r.pay == null ? '—' : yen(r.pay) + (Array.isArray(r.odds) ? '〜' : '') })));
  if (!body.length) body.push(el('tr', {}, el('td', { colSpan: 4, textContent: '各着の馬を選ぶと、ここに買い目ごとのオッズが並びます。' })));
  $('list').tBodies[0].replaceChildren(...body);
  const isList = state.view === 'list';
  $('views').replaceChildren(...[['list', 'オッズ一覧'], ['cards', 'マークカード']].map(([view, label]) =>
    chip(label, state.view === view, () => { state.view = view; state.shown = PAGE; renderResult(); })));
  $('list').hidden = !isList; $('cards').hidden = isList;
  if (!isList) return renderCards(rows, bets, types);
  $('cards').replaceChildren();
  $('more').hidden = rows.length <= state.shown;
  $('more').textContent = `残り${rows.length - state.shown}点を表示`;
}

const CARD_TYPE = { sanrentan: '3連単', sanrenpuku: '3連複', umatan: '馬連単', umaren: '普馬複', wide: 'ワイド', tansho: '単勝', fukusho: '複勝' };
const mark = (text, on) => el('span', { className: on ? 'on' : '', textContent: text });
const group = (title, className, items) => el('div', { className: `mk ${className}` }, el('small', { textContent: title }), el('div', {}, ...items));
const horseMarks = (title, picked) => group(title, 'horses', Array.from({ length: 16 }, (_, n) => mark(n + 1, picked.includes(n + 1))));
const moneyMarks = (m) => [group('金額', 'money', MARK_NUMBERS.map((n) => mark(n, m.numbers.includes(n)))),
  group('単位', 'unit', MARK_UNITS.map(([u]) => mark(u, u === m.unit)))];
const moneyText = (m) => `金額 ${m.numbers.join(' と ')} ／ 単位 ${m.unit}`;
function marks(...groups) {
  const box = el('div', { className: 'marks' }, ...groups);
  box.setAttribute('aria-hidden', 'true');
  return box;
}

/** 購入額のある買い目を、地方競馬専用投票カードの塗り方で表示する */
function renderCards(rows, bets, types) {
  const planned = types.map((type) => [type, planCards(rows.filter((r) => r.type === type), BET_TYPES[type], bets.filter((b) => b.type === type && !b.multi).map((b) => b.columns))]);
  const plans = Object.fromEntries(['max', 'few', 'none'].map((m) => [m, joinCards(planned.map(([type, p]) => p[m].map((c) => ({ ...c, type }))))]));
  const cards = plans[state.merge];
  const shown = cards.slice(0, state.shown === PAGE ? 10 : Infinity);
  const place = placeOnCard(state.venues.find((v) => v.races.includes(state.race))?.name ?? '');
  let sheet = 0;
  const view = (c) => {
    if (!c.back) sheet++;
    const { size, ordered } = BET_TYPES[c.type];
    const col = (i) => (size === 1 ? '1着・1頭目' : ordered ? `${i + 1}着` : `${i + 1}頭目`);
    const type = CARD_TYPE[c.type];
    const cost = c.mark && el('span', { className: 'how', textContent: `${c.points}点 × ${yen(c.mark.amount)} ＝ ${yen(c.points * c.mark.amount)}` });
    let paper, side, kind = type, body;
    if (c.kind === 'basic') {
      paper = '水色'; side = c.back ? '裏面' : '表面';
      body = el('ol', {}, ...c.lines.map((l) => {
        const h = l.key.split('-').map(Number);
        return el('li', {}, el('p', {}, el('b', { textContent: l.key }), ` ${yen(l.mark.amount)}`, el('span', { className: 'how', textContent: moneyText(l.mark) })),
          marks(...h.map((n, i) => horseMarks(col(i), [n])), ...moneyMarks(l.mark)));
      }));
    } else if (c.kind === 'multi') {
      paper = '緑'; side = '連単ながし面';
      if (size === 3) kind = `3連単 軸${c.axes.length}頭`;
      body = el('div', { className: 'one' }, el('p', {}, el('b', { textContent: `軸 ${c.axes.join('・')} ／ 相手 ${c.partners.join('・')} ／ マルチ` }), cost,
        el('span', { className: 'how', textContent: moneyText(c.mark) })),
      marks(...c.axes.map((n, i) => horseMarks(`軸（${i + 1}着の欄）`, [n])), horseMarks('相手', c.partners), ...moneyMarks(c.mark), group('マルチ', 'unit flag', [mark('マルチ', true)])));
    } else {
      paper = '紫'; side = 'フォーメーション面';
      body = el('div', { className: 'one' }, el('p', {}, el('b', { textContent: c.columns.map((x) => x.join(',')).join(' － ') }), cost,
        el('span', { className: 'how', textContent: moneyText(c.mark) })),
      marks(...c.columns.map((x, i) => horseMarks(col(i), x)), ...moneyMarks(c.mark)));
    }
    return el('article', { className: `card k-${c.kind}` }, el('h3', { textContent: `${sheet}枚目 ${paper}のカード・${side}` }),
      el('p', { className: 'head', textContent: `場名 ${place} ／ レース ${state.race.no} ／ 式別 ${kind}` }), body);
  };
  const merge = el('div', { className: 'chips' }, ...[['max', 'まとめる'], ['few', '枚数を少なく'], ['none', '1点ずつ']].map(([m, name]) =>
    chip([name, el('small', { textContent: `${sheetCount(plans[m])}枚` })], state.merge === m, () => { state.merge = m; state.shown = PAGE; renderResult(); })));
  merge.setAttribute('role', 'group'); merge.setAttribute('aria-label', '紙のまとめ方');
  const badStake = rows.some((r) => r.buy && r.buy % 100);
  const help = badStake ? '購入額は100円単位で入力してください。'
    : !cards.length ? '買い目と購入額が決まると、ここに塗り方が出ます。'
      : `全部で${sheetCount(cards)}枚です。地方競馬専用投票カードの塗り方です。前日に買うときは「前日」も塗ってください。`;
  $('cards').replaceChildren(merge,
    el('p', { className: `status${badStake ? ' bad' : ''}`, textContent: help }), ...(badStake ? [] : shown.map(view)));
  $('more').hidden = badStake || shown.length === cards.length;
  $('more').textContent = `残り${cards.length - shown.length}面を表示`;
}

$('quick').onsubmit = (e) => {
  e.preventDefault();
  try { state.cols = parseFormation($('text').value, bet().size, runners()).map((c) => new Set(c)); touched(); }
  catch (err) { $('text-error').textContent = err.message; }
};
$('multi').onchange = () => { state.multi = $('multi').checked; touched(); };
$('clear').onclick = () => { resetCols(); state.slips = []; $('text').value = ''; touched(); };
$('reload').onclick = () => { clearOdds(); renderTanfuku(); renderResult(); loadOdds(); };
$('stake').oninput = $('budget').oninput = $('mode').onchange = $('sort').onchange = renderResult;
$('more').onclick = () => { state.shown = Infinity; renderResult(); };
$('date').onchange = loadRaces;
$('date').value = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
renderPicker(); loadRaces();
