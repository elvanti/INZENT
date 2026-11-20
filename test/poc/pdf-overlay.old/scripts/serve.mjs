// 의존성 없는 정적 서버(루트 = PoC 폴더). 사용: node scripts/serve.mjs [port]  — export로 startServer 제공
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.ttf': 'font/ttf', '.jpg': 'image/jpeg', '.pdf': 'application/pdf' };
export function startServer(port = 8071) {
  const srv = http.createServer((req, res) => {
    const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)); const f = p.endsWith('/') ? p + 'index.html' : p;
    if (!f.startsWith(root) || f.includes('node_modules') || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'content-type': types[path.extname(f)] ?? 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  });
  return new Promise((r) => srv.listen(port, '127.0.0.1', () => r(srv)));
}
if (process.argv[1].endsWith('serve.mjs')) { const s = await startServer(+(process.argv[2] ?? 8071)); console.log('http://127.0.0.1:' + s.address().port + '/'); }
