/** 利用者にそのまま見せてよいエラー */
export class UserError extends Error {
  constructor(message, status = 502) { super(message); this.status = status; }
}

/** query → データ の関数を、JSON を返すハンドラーにする */
export const jsonHandler = (fn, maxAge) => async (req, res) => {
  const send = (status, body, cache = 'no-store') => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': cache });
    res.end(JSON.stringify(body));
  };
  try {
    const query = new URL(req.url, 'http://localhost').searchParams;
    send(200, await fn(query), `public, max-age=0, s-maxage=${maxAge}`);
  } catch (e) {
    if (!(e instanceof UserError)) console.error(e);
    send(e.status ?? 500, { error: e instanceof UserError ? e.message : 'データの処理に失敗しました。' });
  }
};
