// 화면 확인: 설치된 Chrome 을 화면 없이 띄워 주요 흐름을 눌러 보고 스크린샷을 남긴다(추가 패키지 없음, DevTools 프로토콜 직접 사용).
//   npm run build && npm run preview   # 다른 터미널(기본 http://localhost:4173/)
//   npm run smoke                      # 결과는 터미널, 스크린샷은 out/smoke/*.png
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runChecks } from './checks.mjs';

const APP = process.env.APP_URL ?? 'http://localhost:4173/';
const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((p) => p && fs.existsSync(p));
if (!CHROME) {
  console.error('Chrome 을 찾지 못했다. CHROME_PATH 를 적는다.');
  process.exit(2);
}
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'out', 'smoke');
fs.mkdirSync(OUT, { recursive: true });
const PORT = 9337;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'consultations-smoke-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1100,900', 'about:blank']);

let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
  if (!ok) failed++;
};

try {
  let ver;
  for (let i = 0; i < 50 && !ver; i++) ver = await fetch(`http://127.0.0.1:${PORT}/json/version`).then((r) => r.json()).catch(() => sleep(200));
  const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => ((ws.onopen = res), (ws.onerror = rej)));
  let seq = 0;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      m.error ? p.rej(new Error(m.error.message)) : p.res(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.value;
  const shot = async (name) => fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: APP });
  // 고정 대기 대신 첫 화면(합계 카드)이 그려질 때까지 기다린다. 느린 기기에서 1.2초 안에 안 그려지는 경우가 있었다.
  for (let i = 0; i < 75 && !(await evaluate(`!!document.querySelector('[data-total="customers"] strong')`).catch(() => false)); i++) await sleep(200);

  await runChecks({
    evaluate,
    check,
    sleep,
    shot,
    mobile: async () => {
      await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 800, deviceScaleFactor: 2, mobile: true });
      await sleep(300);
    },
  });
  check('스크립트 오류 없음', errors.length === 0, errors.join(' | '));
} catch (e) {
  check('실행', false, e.message);
} finally {
  chrome.kill();
}
process.exit(failed ? 1 : 0);
