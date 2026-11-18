// 화면 확인: 설치된 Chrome 을 화면 없이 띄워 실제로 파일을 넣고 결과를 확인한다(DevTools 프로토콜, 추가 패키지 없음).
//
//   npm run dev                                  # 다른 터미널에서 개발 서버
//   npm run smoke                                # 잠긴 합성 PDF 로 비밀번호 흐름만 확인
//   HIRA_PDFS="a.pdf;b.pdf" npm run smoke        # 실제 심평원 PDF 까지 넣어 판정 화면 확인(파일은 복사·저장하지 않음)
//
// 환경변수: APP_URL(기본 http://localhost:5173/), CHROME_PATH, HIRA_PDFS(';' 로 구분), HIRA_PASSWORD
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makePdf } from '../out/make-pdf.mjs';

const APP = process.env.APP_URL ?? 'http://localhost:5173/';
const CHROME = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => p && fs.existsSync(p));
if (!CHROME) {
  console.error('Chrome 을 찾지 못했다. CHROME_PATH 환경변수에 실행 파일 경로를 적는다.');
  process.exit(2);
}
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'out', 'smoke');
fs.mkdirSync(OUT, { recursive: true });
const LOCKED = path.join(OUT, 'locked-sample.pdf');
fs.writeFileSync(LOCKED, makePdf('SMOKE LOCKED', '135790'));
const REAL = (process.env.HIRA_PDFS ?? '').split(';').map((s) => s.trim()).filter(Boolean).map((p) => path.resolve(p));

const PORT = 9334;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'hira-disclosure-smoke-'));
const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  '--no-first-run',
  '--disable-extensions',
  '--window-size=1280,900',
  'about:blank',
]);

const results = [];
const problems = [];
let failed = 0;
function check(name, ok, detail = '') {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
  if (!ok) failed += 1;
}

try {
  let version;
  for (let i = 0; i < 50 && !version; i += 1) {
    try {
      version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
    } catch {
      await sleep(200);
    }
  }
  if (!version) throw new Error('Chrome 이 뜨지 않았다');
  const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${APP}`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      problems.push(`exception: ${msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text}`);
    } else if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
      problems.push(`console.${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description).join(' ')}`);
    } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      problems.push(`log: ${msg.params.entry.text} ${msg.params.entry.url ?? ''}`);
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      seq += 1;
      pending.set(seq, { resolve, reject });
      ws.send(JSON.stringify({ id: seq, method, params }));
    });
  const js = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expression, ms = 15000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await js(expression)) return true;
      await sleep(150);
    }
    return false;
  };
  const shot = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
  };
  const setFiles = async (files) => {
    const { root } = await send('DOM.getDocument');
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#file-input' });
    await send('DOM.setFileInputFiles', { nodeId, files });
  };
  const setValue = (selector, value) =>
    js(`(() => { const el = document.querySelector(${JSON.stringify(selector)});
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  const clickText = (text) =>
    js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes(${JSON.stringify(text)})); if (!b) return false; b.click(); return true; })()`);
  const bodyText = () => js('document.body.innerText');

  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  await send('DOM.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  check('첫 화면', await waitFor(`document.body.innerText.includes('알릴의무 판정')`));

  // 1) 잠긴 PDF
  await setFiles([LOCKED]);
  check('잠긴 PDF → 비밀번호 필요', await waitFor(`document.body.innerText.includes('비밀번호 필요')`));
  await setValue('#pw', '000000');
  await clickText('잠긴 파일 다시 열기');
  check('틀린 비밀번호 → 비밀번호 틀림', await waitFor(`document.body.innerText.includes('비밀번호 틀림')`));
  await setValue('#pw', '135790');
  await clickText('잠긴 파일 다시 열기');
  check('맞는 비밀번호 → 열림(심평원 문서 아님으로 판별)', await waitFor(`document.body.innerText.includes('알 수 없는 문서')`));
  await clickText('빼기');
  await waitFor(`!document.body.innerText.includes('locked-sample.pdf')`);

  // 2) 실제 심평원 PDF(있을 때만)
  if (REAL.length) {
    if (process.env.HIRA_PASSWORD) await setValue('#pw', process.env.HIRA_PASSWORD);
    await setFiles(REAL);
    const ok = await waitFor(`document.body.innerText.includes('3. 결과') && !document.body.innerText.includes('읽는 중')`, 60000);
    check(`실제 PDF ${REAL.length}개 → 결과`, ok);
    const text = await bodyText();
    for (const label of ['기본진료정보', '세부진료정보', '처방조제정보', '진료정보요약']) {
      if (REAL.length >= 4) check(`종류 판별: ${label}`, text.includes(label));
    }
    for (const id of ['S1', 'S2', 'S3', 'S4', 'E1', 'E2', 'E3']) check(`질문 카드 ${id}`, text.includes(id));
    check('상병별 요약 표', text.includes('상병별 요약'));
    await shot('result-desktop');
    // 기준일을 바꾸면 3개월 창이 바뀐다
    await setValue('#ref', '2026-11-13');
    check('기준일 변경 반영', await waitFor(`document.body.innerText.includes('2026-08-13 ~ 2026-11-13')`));
    await setValue('#ref', '');
    // 휴대폰 폭
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await sleep(300);
    const overflow = await js('document.documentElement.scrollWidth - window.innerWidth');
    check('휴대폰 폭에서 가로 넘침 없음', overflow <= 1, `scrollWidth 차이 ${overflow}px`);
    await shot('result-mobile');
  } else {
    results.push('SKIP  실제 심평원 PDF(HIRA_PDFS 환경변수 없음)');
  }
  check('콘솔 오류 없음', problems.length === 0, problems.slice(0, 5).join(' | '));
  ws.close();
} catch (e) {
  check('실행', false, e instanceof Error ? e.message : String(e));
} finally {
  chrome.kill();
  fs.rmSync(LOCKED, { force: true });
}
console.log(results.join('\n'));
console.log(`\n${results.filter((r) => r.startsWith('PASS')).length} PASS, ${failed} FAIL. 스크린샷: ${OUT}`);
process.exit(failed ? 1 : 0);
