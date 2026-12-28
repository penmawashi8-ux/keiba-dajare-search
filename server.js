// ローカル実行用サーバー（Vercel では api/ と public/ がそのまま使われる）
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import races from './api/races.js';
import horses from './api/horses.js';
import odds from './api/odds.js';

const root = fileURLToPath(new URL('./public', import.meta.url));
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const api = { '/api/races': races, '/api/horses': horses, '/api/odds': odds };
const port = process.env.PORT || 3000;

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (Object.hasOwn(api, pathname)) return api[pathname](req, res);
  try {
    const file = normalize(join(root, pathname === '/' ? 'index.html' : decodeURIComponent(pathname)));
    if (!file.startsWith(root)) throw new Error('outside');
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': `${mime[extname(file)] ?? 'application/octet-stream'}; charset=utf-8` }).end(data);
  } catch {
    res.writeHead(404).end('Not Found');
  }
}).listen(port, () => console.log(`http://localhost:${port}`));
