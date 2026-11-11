// 헤드리스 Chrome 실행 도우미(Node 22+, 의존성 없음). 사용: node run-headless.mjs <출력.json> <프로필 디렉터리> [URL]
// 매 실행마다 Chrome을 새로 띄우고 Browser.close로 정상 종료하므로 재실행은 "브라우저 재시작 후"에 해당한다.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const [out, prof, url = 'http://localhost:8765/', port = '9333'] = process.argv.slice(2);
const ch = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ['--headless=new', `--user-data-dir=${prof}`, `--remote-debugging-port=${port}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 50; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.some(t => t.type === 'page')) break; } catch {} await sleep(200); }
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(); const logs = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } else if (d.method === 'Runtime.consoleAPICalled' || d.method === 'Runtime.exceptionThrown') logs.push(d); };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Runtime.enable'); await send('Page.enable');
await send('Page.navigate', { url });
let json = null;
for (let i = 0; i < 100; i++) {
  await sleep(200);
  const r = await send('Runtime.evaluate', { expression: `document.documentElement.dataset.pocDone==='1' ? document.getElementById('json').textContent : null`, returnByValue: true });
  if (r.result?.result?.value) { json = r.result.result.value; break; }
}
if (logs.length) console.error('LOGS', JSON.stringify(logs).slice(0, 800));
await send('Browser.close').catch(() => {});
await sleep(500); ch.kill();
if (!json) { console.error('timeout'); process.exit(1); }
writeFileSync(out, json);
const j = JSON.parse(json); console.log(out, 'schemaVersion', j.schemaVersion, 'errors', JSON.stringify(j.errors));
