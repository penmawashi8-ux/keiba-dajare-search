// netkeiba 地方競馬ページの取得と解析。サイト構造が変わったらこのファイルだけ直す。
import { UserError } from './http.js';

const BASE = 'https://nar.netkeiba.com';
// tanfuku は単勝と複勝をまとめて返す
const TYPE_CODE = { tanfuku: 'b1', umaren: 'b4', wide: 'b5', umatan: 'b6', sanrenpuku: 'b7', sanrentan: 'b8' };
const NEEDS_AXIS = new Set(['sanrenpuku', 'sanrentan']);

const cache = new Map();
/** 同じページへの連続アクセスを避けるため、短時間だけ結果を使い回す */
function cached(key, seconds, load) {
  const now = Date.now();
  for (const [k, v] of cache) if (v.expires < now) cache.delete(k);
  if (!cache.has(key)) {
    const value = load();
    cache.set(key, { value, expires: now + seconds * 1000 });
    value.catch(() => cache.delete(key));
  }
  return cache.get(key).value;
}

async function getPage(path) {
  let res;
  try {
    res = await fetch(BASE + path, { signal: AbortSignal.timeout(15000) });
  } catch {
    throw new UserError('netkeibaに接続できませんでした。少し待ってからもう一度お試しください。');
  }
  if (!res.ok) throw new UserError(`netkeibaからデータを取得できませんでした（${res.status}）。`);
  return res.text();
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#039': "'" };
const text = (html = '') => html.replace(/<[^>]*>/g, '').replace(/&(#?\w+);/g, (m, e) => ENTITIES[e] ?? m).replace(/\s+/g, ' ').trim();

export function parseRaceList(html, date) {
  // 会場の見出しとレースが上から順に並んでいるので、見出しごとに区切る
  return html.split(/<p class="RaceList_DataTitle/).slice(1).map((block) => {
    const title = block.slice(block.indexOf('>') + 1, block.indexOf('</p>'));
    const races = block.split(/<li class="RaceList_DataItem/).slice(1).flatMap((item) => {
      const id = item.match(/race_id=(\d{12})/)?.[1];
      if (!id || id.slice(6, 10) !== date.slice(4)) return [];
      return [{
        id,
        no: Number(id.slice(10)),
        name: text(item.match(/class="ItemTitle">([\s\S]*?)<\/span>/)?.[1]),
        time: item.match(/<span>\s*(\d{1,2}:\d{2})\s*<\/span>/)?.[1] ?? null,
      }];
    });
    return { name: text(title.replace(/<small[\s\S]*?<\/small>/g, '')), races };
  }).filter((v) => v.races.length);
}

export function parseHorses(html) {
  return html.split(/<tr class="HorseList/).slice(1).flatMap((row) => {
    const no = Number(row.match(/<td class="Umaban[^"]*">\s*(\d+)/)?.[1]);
    const name = text(row.match(/class="HorseName">([\s\S]*?)<\/span>/)?.[1]);
    return no && name ? [{ no, name, scratched: /^[^">]*\bCancel\b/.test(row) }] : [];
  });
}

/** { "1-2-3": 45.6 }。0 は投票なし、ワイドは [下限, 上限] */
export function parseOdds(html, type) {
  const odds = {};
  const cell = /cart-item="[^"]*_(b\d)_c0_([\d_]+)" onClick="[^"]*">\s*([\d,.]+)(?:\s*-\s*([\d,.]+))?/g;
  for (const [, code, horses, a, b] of html.matchAll(cell)) {
    if (code !== TYPE_CODE[type]) continue;
    const low = Number(a.replaceAll(',', ''));
    const high = b && Number(b.replaceAll(',', ''));
    odds[horses.replaceAll('_', '-')] = low && high ? [low, high] : low;
  }
  return odds;
}

/** { tansho: { 1: 31 }, fukusho: { 1: [3.4, 6.5] } }。発売前の「予想オッズ」は含めない */
export function parseTanfuku(html) {
  const result = { tansho: {}, fukusho: {} };
  for (const block of html.split(/<h2>/).slice(1)) {
    const type = { 単勝: 'tansho', 複勝: 'fukusho' }[block.slice(0, block.indexOf('<')).trim()];
    if (!type) continue;
    for (const row of block.split(/<tr/).slice(1)) {
      const no = row.match(/<td class="Waku\d">\s*\d+\s*<\/td>\s*<td[^>]*>\s*(\d+)\s*<\/td>/)?.[1];
      const odds = row.match(/<td class="Odds">\s*<span[^>]*>\s*([\d,.]+)(?:\s*-\s*([\d,.]+))?/);
      if (!no || !odds) continue;
      const [low, high] = odds.slice(1).map((v) => v && Number(v.replaceAll(',', '')));
      result[type][no] = low && high ? [low, high] : low;
    }
  }
  return result;
}

export async function getRaces(query) {
  const date = query.get('date') ?? '';
  if (!/^\d{8}$/.test(date)) throw new UserError('開催日が正しくありません。', 400);
  return cached(`races:${date}`, 300, async () =>
    ({ venues: parseRaceList(await getPage(`/top/race_list_sub.html?kaisai_date=${date}`), date) }));
}

function raceId(query) {
  const id = query.get('race') ?? '';
  if (!/^\d{12}$/.test(id)) throw new UserError('レースの指定が正しくありません。', 400);
  return id;
}

export async function getHorses(query) {
  const id = raceId(query);
  return cached(`horses:${id}`, 60, async () => {
    const horses = parseHorses(await getPage(`/race/shutuba.html?race_id=${id}`));
    if (!horses.length) throw new UserError('出馬表がまだ発表されていないか、読み取れませんでした。', 404);
    return { horses };
  });
}

export async function getOdds(query) {
  const id = raceId(query);
  const type = query.get('type');
  if (!Object.hasOwn(TYPE_CODE, type)) throw new UserError('券種の指定が正しくありません。', 400);
  const axis = Number(query.get('axis'));
  if (NEEDS_AXIS.has(type) && !(Number.isInteger(axis) && axis >= 1 && axis <= 18)) throw new UserError('軸馬の指定が正しくありません。', 400);
  const jiku = NEEDS_AXIS.has(type) ? `&jiku=${axis}` : '';
  return cached(`odds:${id}:${type}:${jiku}`, 20, async () => {
    const html = await getPage(`/odds/odds_get_form.html?type=${TYPE_CODE[type]}&race_id=${id}${jiku}`);
    return { odds: type === 'tanfuku' ? parseTanfuku(html) : parseOdds(html, type), fetchedAt: new Date().toISOString() };
  });
}
