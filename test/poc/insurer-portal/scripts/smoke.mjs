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
const PORT = 9335;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'insurer-portal-smoke-'));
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
  const cards = () => evaluate('document.querySelectorAll(".ins-portal-card").length');
  const clickTab = (key) => evaluate(`document.querySelector('[data-tab="${key}"]').click()`);
  const search = (q) => evaluate(`(() => { const i = document.querySelector('#search'); i.value = ${JSON.stringify(q)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: APP });
  await sleep(1200);
  await evaluate('localStorage.clear(); location.reload()');
  await sleep(1200);

  check('전체 42곳', (await cards()) === 42);
  check('로고 41곳(한국교직원공제회는 로고가 없어 이름 글자)', (await evaluate('document.querySelectorAll(".ins-portal-grid img.ins-portal-tile-logo").length')) === 41);
  check('이름 글자 타일은 로고 없는 The·K 하나(화면 읽기용 이름은 있음)', (await evaluate('document.querySelectorAll(".ins-portal-tile b").length + ":" + document.querySelector(".ins-portal-tile").getAttribute("aria-label")')) === '1:삼성화재');
  await evaluate('Promise.all([...document.querySelectorAll(".ins-portal-tile-logo")].map(i => i.decode().catch(() => {})))');
  const badImgs = await evaluate('[...document.querySelectorAll(".ins-portal-tile-logo")].filter(i => !(i.naturalWidth > 100)).map(i => i.closest("button").dataset.open + ":" + i.naturalWidth).join()');
  check('로고 그림이 실제로 읽힘', badImgs === '', badImgs);
  check('출처·권장 브라우저 없음', (await evaluate('document.body.innerText.includes("출처") || /Edge|Chrome/.test(document.body.innerText)')) === false);
  await shot('1-all');
  await evaluate('window.scrollTo(0, document.body.scrollHeight)');
  await sleep(300);
  await shot('1-all-bottom');
  await evaluate('window.scrollTo(0, 0)');
  for (const [key, n] of [['nonlife', 12], ['life', 21], ['mutual', 6], ['other', 3]]) {
    await clickTab(key);
    check(`${key} 탭 ${n}곳`, (await cards()) === n);
  }
  await clickTab('all');
  await search('ㅅㅅㅎ');
  check('초성 검색 ㅅㅅㅎ → 삼성화재', (await evaluate('[...document.querySelectorAll(".ins-portal-tile")].map(b => b.getAttribute("aria-label")).join()')) === '삼성화재');

  await evaluate(`document.querySelector('[data-open="samsung-fire"]').click()`);
  check('상세 모달 열림, 4개 영역', (await evaluate(`document.querySelector('#detail').open + ':' + document.querySelectorAll('#detail .ins-portal-sec').length`)) === 'true:4');
  check('대표번호 전화 링크', (await evaluate(`document.querySelector('#detail a[href^="tel:"]').getAttribute('href')`)) === 'tel:15885114');
  check('설계페이지는 새 창', (await evaluate(`document.querySelector('#detail .ins-portal-sec a').target`)) === '_blank');
  await shot('2-detail');
  await evaluate(`document.querySelector('#detail .ins-portal-star').click()`);
  check('모달 별표가 바로 바뀜', (await evaluate(`document.querySelector('#detail .ins-portal-star').textContent`)) === '★');
  await evaluate(`document.querySelector('#detail .ins-portal-close').click()`);
  check('닫기', (await evaluate(`document.querySelector('#detail').open`)) === false);

  await search('');
  await clickTab('favorites');
  check('즐겨찾기 1곳', (await cards()) === 1);
  await evaluate('location.reload()');
  await sleep(1200);
  await clickTab('favorites');
  check('새로고침 후 즐겨찾기 유지', (await evaluate('document.querySelector(".ins-portal-tile")?.getAttribute("aria-label")')) === '삼성화재');

  await evaluate(`document.querySelector('[data-tab="all"]').click(); document.querySelector('[data-open="epost-life"]').click()`);
  check('우체국은 고정 팩스 없이 가상번호 안내', (await evaluate(`(() => { const s = document.querySelectorAll('#detail .ins-portal-sec')[3]; return s.querySelectorAll('.ins-portal-row').length + ':' + s.querySelector('.ins-portal-hint')?.textContent; })()`)) === '0:콜센터 상담 후 가상번호 부여');
  await evaluate(`document.querySelector('#detail').close(); document.querySelector('[data-open="ibk-pension"]').click()`);
  check('IBK연금은 홈페이지·고객센터 2개 영역만', (await evaluate(`[...document.querySelectorAll('#detail .ins-portal-sec h3')].map((h) => h.textContent).join('|')`)) === '1) 홈페이지|2) 고객센터');
  await evaluate(`document.querySelector('#detail').close()`);

  await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 800, deviceScaleFactor: 2, mobile: true });
  await sleep(300);
  check('모바일 375px 가로 스크롤 없음', (await evaluate('document.documentElement.scrollWidth <= 375')) === true);
  await shot('3-mobile');
  await evaluate(`document.querySelector('[data-open="hana-life"]').click()`);
  await sleep(200);
  await shot('4-mobile-detail');

  check('스크립트 오류 없음', errors.length === 0, errors.join(' | '));
} catch (e) {
  check('실행', false, e.message);
} finally {
  chrome.kill();
}
process.exit(failed ? 1 : 0);
