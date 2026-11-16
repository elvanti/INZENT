// 화면 확인: 설치된 Chrome 을 화면 없이 띄워 주요 흐름을 눌러 보고 스크린샷을 남긴다(추가 패키지 없음, DevTools 프로토콜 직접 사용).
//   npm run build && npm run preview   # 다른 터미널(기본 http://localhost:4173/)
//   npm run smoke                      # 결과는 터미널, 스크린샷은 out/smoke/*.png
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = process.env.APP_URL ?? 'http://localhost:4173/';
const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome']
  .find((p) => p && fs.existsSync(p));
if (!CHROME) {
  console.error('Chrome 을 찾지 못했다. CHROME_PATH 를 적는다.');
  process.exit(2);
}
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'out', 'smoke');
fs.mkdirSync(OUT, { recursive: true });
const PORT = 9334;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'binder-smoke-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1100,1400', 'about:blank']);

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
  await sleep(1500);
  await evaluate('localStorage.clear(); location.reload()');
  await sleep(1500);

  check('기본 템플릿 9쪽', (await evaluate('document.querySelectorAll(".a4-page").length')) === 9);
  check('페이지 스타일(BINDER_CSS·Tailwind) 적용', Math.round(await evaluate('parseFloat(getComputedStyle(document.querySelector(".a4-page")).width)')) === 794);

  await evaluate(`(() => { const i = document.querySelector('[data-field="customerName"]'); i.value = '홍길동'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  check('고객명이 페이지에 반영', (await evaluate(`[...document.querySelectorAll('[data-sync="customerName"]')].every(e => e.textContent === '홍길동')`)) === true);
  await evaluate(`(() => { const i = document.querySelector('[data-field="companyName"]'); i.value = '한빛지사'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  check('소속이 꼬리말에 반영', (await evaluate(`[...document.querySelectorAll('[data-sync="companyName"]')].every(e => e.textContent === '한빛지사')`)) === true);
  await shot('1-family-cover');

  await evaluate(`document.querySelector('[data-toggle-exclude="3"]').click()`);
  check('인쇄 제외 표시', (await evaluate(`document.querySelectorAll('.a4-page.page-excluded').length`)) === 1);

  await evaluate(`document.querySelector('#tplToggle').click(); document.querySelector('[data-template="pet"]').click()`);
  check('펫보험으로 전환(9쪽, 제외 초기화)', (await evaluate(`document.querySelectorAll('.a4-page').length + ':' + document.querySelectorAll('.page-excluded').length`)) === '9:0');
  check('전환 후 고객명 유지', (await evaluate(`document.querySelector('[data-sync="customerName"]').textContent`)) === '홍길동');
  await evaluate(`(() => { const f = document.querySelector('[data-pet-field="이름"]'); f.textContent = '초코'; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await evaluate('location.reload()');
  await sleep(1500);
  check('새로고침 후 저장값 복원', (await evaluate(`document.querySelector('[data-pet-field="이름"]').textContent + '/' + document.querySelector('[data-field="customerName"]').value`)) === '초코/홍길동');
  await evaluate(`document.querySelectorAll('.a4-page')[1].scrollIntoView()`);
  await shot('2-pet-card');

  for (const [i, key] of ['family', 'summer', 'driver', 'fire', 'homecare', 'fetus', 'dental', 'pet'].entries()) {
    await evaluate(`document.querySelector('#tplToggle').click(); document.querySelector('[data-template="${key}"]').click()`);
    const overflow = await evaluate(`[...document.querySelectorAll('.a4-white-card')].filter(c => c.scrollHeight > c.clientHeight + 2).length`);
    check(`${key}: 카드 넘침 없음`, overflow === 0, overflow ? `${overflow}쪽 넘침` : '');
    await evaluate(`document.querySelectorAll('.a4-page')[2].scrollIntoView()`);
    await shot(`3-${i + 1}-${key}-p3`);
  }
  check('스크립트 오류 없음', errors.length === 0, errors.join(' | '));
} catch (e) {
  check('실행', false, e.message);
} finally {
  chrome.kill();
}
process.exit(failed ? 1 : 0);
