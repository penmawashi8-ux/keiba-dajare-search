import { allocate, BET_TYPES, comboKey, MARK_NUMBERS, MARK_UNITS, expandFormation, parseFormation, neededAxes, oddsValue, syntheticOdds } from './formation.js';
import { placeOnCard, planCards, sheetCount } from './cards.js';

const $ = (id) => document.getElementById(id);
const PAGE = 200;
const state = { venues: [], venue: 0, race: null, horses: [], type: 'sanrentan', multi: false, view: 'list', merge: 'max', cols: [], odds: {}, loaded: new Map(), shown: PAGE };
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const yen = (n) => `${Math.floor(n).toLocaleString('ja-JP')}円`;
const fmt = (o) => (o == null ? '—' : o === 0 ? '票なし' : Array.isArray(o) ? o.map((v) => v.toFixed(1)).join('–') : o.toLocaleString('ja-JP', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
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
    state.venues = venues;
    status('race-status', venues.length ? 'レースを選んでください。' : 'この日の開催は見つかりませんでした。');
    renderPicker();
  } catch (e) { if (req === raceReq) status('race-status', e.message, true); }
}
function renderPicker() {
  $('venues').replaceChildren(...state.venues.map((v, i) => chip(v.name, i === state.venue, () => { state.venue = i; renderPicker(); })));
  $('races').replaceChildren(...(state.venues[state.venue]?.races ?? []).map((r) =>
    chip([`${r.no}R`, el('small', { textContent: r.time ?? '' })], r.id === state.race?.id, () => selectRace(r))));
}
let raceSeq = 0; // レース・券種・更新のたびに進め、古い応答を捨てる
function clearOdds() { raceSeq++; state.odds = {}; state.loaded = new Map(); }
async function selectRace(race) {
  Object.assign(state, { race, horses: [] });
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
    renderInput();
  } catch (e) { if (seq === raceSeq) status('race-status', e.message, true); }
}
function resetCols() { state.cols = Array.from({ length: bet().size }, () => new Set()); state.shown = PAGE; }

const columns = () => state.cols.map((c) => [...c].sort((a, b) => a - b));
let timer;
/** 買い目に必要で、まだ読んでいない軸馬のオッズだけを読み込む */
function queueOdds() { clearTimeout(timer); timer = setTimeout(loadOdds, 300); }
async function loadOdds() {
  const seq = raceSeq;
  const todo = neededAxes(columns(), bet(), state.multi).filter((a) => !state.loaded.has(a));
  if (!todo.length) return oddsStatus();
  todo.forEach((a) => state.loaded.set(a, { loading: true }));
  oddsStatus();
  const { id } = state.race, { type } = state;
  const worker = async () => {
    for (let axis; (axis = todo.shift());) await one(axis);
  };
  const one = async (axis) => {
    try {
      const data = await api(`api/odds?race=${id}&type=${type}&axis=${axis}`);
      if (seq !== raceSeq) return;
      Object.assign(state.odds, data.odds);
      state.loaded.set(axis, { at: Date.parse(data.fetchedAt), empty: !Object.keys(data.odds).length });
    } catch (e) {
      if (seq !== raceSeq) return;
      state.loaded.set(axis, { error: e.message });
    }
    renderResult();
  };
  if (bet().size === 2) { todo.length = 0; await one(0); } else await Promise.all([worker(), worker(), worker()]);
}
function oddsStatus() {
  const need = neededAxes(columns(), bet(), state.multi).map((a) => state.loaded.get(a) ?? { loading: true });
  $('reload').disabled = !need.length || need.some((x) => x.loading);
  if (!need.length) return status('odds-status', '');
  if (need.some((x) => x.loading)) return status('odds-status', 'オッズを読み込み中…');
  const failed = need.find((x) => x.error);
  if (failed) return status('odds-status', `${failed.error} 「オッズ更新」で再取得できます。`, true);
  if (need.every((x) => x.empty)) return status('odds-status', 'オッズはまだ発表されていません。発売開始後に「オッズ更新」を押してください。');
  const oldest = new Date(Math.min(...need.map((x) => x.at)));
  status('odds-status', `${oldest.toLocaleTimeString('ja-JP', { timeZone: 'Asia/Tokyo' })} 取得`);
}

function renderInput() {
  const { size, ordered } = bet();
  const names = Array.from({ length: size }, (_, i) => (ordered && !state.multi ? `${i + 1}着` : `${i + 1}頭目`));
  $('types').replaceChildren(...Object.entries(BET_TYPES).map(([k, t]) => chip(t.label, k === state.type, () => changeType(k))));
  $('multi-row').hidden = !ordered;
  $('multi').checked = state.multi;
  $('text').placeholder = size === 3 ? '例: 1,2-3,4-全' : '例: 1,2-3,4';
  const allOn = (c) => runners().length > 0 && runners().every((n) => c.has(n));
  $('grid').tHead.replaceChildren(el('tr', {}, el('th', { className: 'name', textContent: '馬' }), ...names.map((n, i) => {
    const b = chip('全', allOn(state.cols[i]), () => { state.cols[i] = new Set(allOn(state.cols[i]) ? [] : runners()); touched(); });
    b.setAttribute('aria-label', `${n}をすべて選択`);
    return el('th', {}, el('div', { textContent: n }), b);
  })));
  $('grid').tBodies[0].replaceChildren(...state.horses.map((h) => el('tr', {},
    el('td', { className: `name${h.scratched ? ' scratched' : ''}` }, el('span', { className: 'no', textContent: h.no }), h.name),
    ...names.map((n, i) => {
      const b = chip(String(h.no), state.cols[i].has(h.no), () => { state.cols[i].has(h.no) ? state.cols[i].delete(h.no) : state.cols[i].add(h.no); touched(); });
      b.disabled = !!h.scratched; b.dataset.cell = `${h.no}/${i}`;
      b.setAttribute('aria-label', `${n} ${h.no}番 ${h.name}`);
      return el('td', {}, b);
    }))));
  renderResult();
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
  clearOdds(); resetCols();
  state.cols = state.cols.map((c, i) => old[i] ?? c);
  $('text').value = ''; $('text-error').textContent = '';
  renderInput(); queueOdds();
}

function renderResult() {
  oddsStatus();
  const keys = expandFormation(columns(), bet().ordered, state.multi);
  const rows = keys.map((key) => { const odds = state.odds[key] ?? null; return { key, odds, v: oddsValue(odds) }; });
  const sort = $('sort').value;
  const byNum = (a, b) => { const x = a.key.split('-'), y = b.key.split('-'); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
  rows.sort((a, b) => sort === 'num' ? byNum(a, b)
    : a.v == null || b.v == null ? (a.v == null) - (b.v == null) || byNum(a, b)
    : (sort === 'asc' ? a.v - b.v : b.v - a.v) || byNum(a, b));
  // 「マルチの紙用」は着順違いを同額にする配分。マルチ以外では通常の配分になる
  const canPaper = bet().ordered && state.multi;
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
      const id = paper ? comboKey(r.key.split('-').map(Number), false) : r.key;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(r);
    }
    const units = [...groups.values()].filter((g) => g.some((r) => r.v != null));
    const points = units[0].length;
    const plan = allocate(units.map((g) => Math.min(...g.map((r) => r.v ?? Infinity))), amount('budget') / points);
    if (plan) units.forEach((g, i) => g.forEach((r) => { r.buy = plan[i]; }));
    else notes.push(`${units.length * points}点に配分するには、予算が${yen(units.length * points * 100)}以上必要です。`);
  }
  const total = rows.reduce((sum, r) => sum + (r.buy ?? 0), 0);
  priced.forEach((r) => { if (r.buy) r.pay = Math.round(r.v * r.buy); });
  const pays = priced.filter((r) => r.pay != null).map((r) => r.pay);
  if (complete && noVotes) notes.push(paper ? `票なしの${noVotes}点は合成オッズから除いています（マルチの紙では一緒に買うことがあります）。` : split ? `票なしの${noVotes}点は配分と合成オッズから除いています。` : `合成オッズは、票なしの${noVotes}点を除いた値です。`);
  if (complete && pays.some((p) => p < total)) notes.push('赤い払戻は、購入金額を下回る買い目（トリガミ）です。');
  status('note', notes.join(' '));
  // ワイドは複数的中があるため合成オッズの対象外
  const syn = complete && state.type !== 'wide' ? syntheticOdds(priced.map((r) => r.v)) : null;
  const lo = priced.length ? Math.min(...priced.map((r) => r.v)) : null;
  const item = (label, value) => el('div', {}, label, el('b', { textContent: value }));
  $('summary').replaceChildren(item('点数', `${rows.length}点`), item('購入金額', yen(total)),
    split ? item('最低払戻', pays.length ? yen(Math.min(...pays)) : '—')
      : item('最低–最高', priced.length ? `${fmt(lo)}–${fmt(Math.max(...priced.map((r) => r.v)))}` : '—'),
    item('合成オッズ', syn ? syn.toFixed(2) : '—'));
  const body = rows.slice(0, state.shown).map((r) => el('tr', { className: r.v != null && r.v === lo ? 'best' : '' },
    el('td', { textContent: r.key }), el('td', { textContent: fmt(r.odds) }),
    el('td', { textContent: r.buy ? yen(r.buy) : '—' }),
    el('td', { className: complete && r.pay < total ? 'loss' : '', textContent: r.pay == null ? '—' : yen(r.pay) + (Array.isArray(r.odds) ? '〜' : '') })));
  if (!body.length) body.push(el('tr', {}, el('td', { colSpan: 4, textContent: '各着の馬を選ぶと、ここに買い目ごとのオッズが並びます。' })));
  $('list').tBodies[0].replaceChildren(...body);
  const isList = state.view === 'list';
  $('views').replaceChildren(...[['list', 'オッズ一覧'], ['cards', 'マークカード']].map(([view, label]) =>
    chip(label, state.view === view, () => { state.view = view; state.shown = PAGE; renderResult(); })));
  $('list').hidden = !isList; $('cards').hidden = isList;
  if (!isList) return renderCards(rows);
  $('cards').replaceChildren();
  $('more').hidden = rows.length <= state.shown;
  $('more').textContent = `残り${rows.length - state.shown}点を表示`;
}

const CARD_TYPE = { sanrentan: '3連単', sanrenpuku: '3連複', umatan: '馬連単', umaren: '普馬複', wide: 'ワイド' };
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
function renderCards(rows) {
  const { size, ordered } = bet();
  const plans = planCards(rows, bet(), columns());
  const cards = plans[state.merge];
  const shown = cards.slice(0, state.shown === PAGE ? 10 : Infinity);
  const col = (i) => (ordered ? `${i + 1}着` : `${i + 1}頭目`);
  const place = placeOnCard(state.venues.find((v) => v.races.includes(state.race))?.name ?? '');
  let sheet = 0;
  const view = (c) => {
    if (!c.back) sheet++;
    const type = CARD_TYPE[state.type];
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
$('clear').onclick = () => { resetCols(); $('text').value = ''; touched(); };
$('reload').onclick = () => { clearOdds(); renderResult(); loadOdds(); };
$('stake').oninput = $('budget').oninput = $('mode').onchange = $('sort').onchange = renderResult;
$('more').onclick = () => { state.shown = Infinity; renderResult(); };
$('date').onchange = loadRaces;
$('date').value = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
renderPicker(); loadRaces();
