// 화면 확인 스크립트: 설치된 Chrome 을 화면 없이 띄워 주요 흐름을 실제로 눌러 보고 스크린샷을 남긴다.
// 추가 패키지 없이 DevTools 프로토콜을 직접 쓴다. 샘플 데이터(고객·보험사 수 등)에 맞춰 쓴 검사라 데이터를 바꾸면 같이 고친다.
//
//   npm run dev                      # 다른 터미널에서 개발 서버를 먼저 띄운다
//   npm run smoke                    # 결과는 터미널, 스크린샷은 out/smoke/*.png
//
// 환경변수: APP_URL(기본 http://localhost:5173/), CHROME_PATH(Chrome·Edge 실행 파일)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
const PORT = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'coverage-analysis-smoke-'));
const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  '--no-first-run',
  '--disable-extensions',
  '--window-size=1280,900',
  'about:blank',
]);

async function waitForChrome() {
  for (let i = 0; i < 50; i += 1) {
    try {
      return await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
    } catch {
      await sleep(200);
    }
  }
  throw new Error('Chrome 이 뜨지 않았다');
}

const results = [];
const problems = [];
let failed = 0;
function check(name, ok, detail = '') {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
  if (!ok) failed += 1;
}

try {
  await waitForChrome();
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
      problems.push(
        `exception: ${msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text}`,
      );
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

  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

  // 페이지 안에서 쓰는 도우미
  const HELPERS = `
    window.__t = {
      byText(tag, text) { return [...document.querySelectorAll(tag)].find((el) => el.textContent.replace(/\\s+/g, ' ').trim().includes(text)); },
      click(tag, text) { const el = this.byText(tag, text); if (!el) throw new Error('없음: ' + tag + ' ' + text); el.click(); return true; },
      set(el, value) {
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
        el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
      },
      field(label) { const l = this.byText('label', label); if (!l) throw new Error('라벨 없음: ' + label); return document.getElementById(l.htmlFor); },
      text() { return document.body.innerText; },
      rect(el) { el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; },
    };
    true`;

  const waitFor = async (expression, label, timeout = 8000) => {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      if (await js(expression).catch(() => false)) return true;
      await sleep(100);
    }
    check(`대기: ${label}`, false, '시간 초과');
    return false;
  };
  const has = (text) => js(`window.__t.text().includes(${JSON.stringify(text)})`);
  const mouse = async (type, x, y) =>
    send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      clickCount: 1,
    });
  const realClick = async (expression) => {
    const r = await js(`window.__t.rect(${expression})`);
    const x = r.x + r.w / 2;
    const y = r.y + r.h / 2;
    await mouse('mousePressed', x, y);
    await mouse('mouseReleased', x, y);
  };
  const shot = async (name, width = 1280) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    await sleep(250);
    const { cssContentSize } = await send('Page.getLayoutMetrics');
    const { data } = await send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: cssContentSize.width, height: Math.min(cssContentSize.height, 5000), scale: 1 },
    });
    fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  };

  await waitFor(`document.querySelector('#root')?.children.length > 0`, '앱 첫 화면');
  await js(HELPERS);
  await sleep(500);
  if (process.env.DUMP) {
    console.log(await js(`window.__t.text()`));
    console.log(
      'BUTTONS:',
      await js(
        `[...document.querySelectorAll('button')].map(b => b.textContent.replace(/\s+/g,' ').trim()).filter(Boolean).join(' | ')`,
      ),
    );
  }

  // 1. 첫 화면(샘플 고객 cust_temp_01)
  check('보험 카드 3장', await has('전체 카드 (3)'));
  check('월 납입금 합계(유지 2건)', (await has('유지 2건 합산')) && (await has('182,700원')));
  check('권유 포함 예상 납입금', await has('239,100원'));
  check('샘플 납입금을 오늘 기준으로 다시 계산', !(await has('699만 1,500원')));
  await shot('01-board');

  // 2. 증권 붙여넣기 → 검수 → 등록
  await js(`window.__t.click('button', '증권 파싱 & 데이터 갈이 등록')`);
  await waitFor(`!!window.__t.byText('button', '샘플 1')`, '등록 창');
  check('AI 파서 선택지 없음(규칙 기반만)', !(await has('Gemini')) && (await has('규칙 기반 파서')));
  await js(`window.__t.click('button', '샘플 1')`);
  await sleep(150);
  await js(`window.__t.click('button', '데이터 갈이 결과 검수')`);
  await waitFor(`window.__t.text().includes('[Stage 3] 데이터 갈이 완료')`, '검수 결과');
  check('매칭 8건 / 미분류 1건', await has('8건 매칭 / 미분류 1건'));
  check('원문 해지 경고', await has("원문에 계약 상태가 '해지'로 적혀 있습니다"));
  check('미분류 경고', await has('특약 9건 중 1건은 표준 보장과 매칭되지 않아'));
  await shot('02-register-review');
  await js(`window.__t.click('button', '[Stage 1] Raw 분해 JSON 확인')`);
  await sleep(150);
  check('1단계 JSON 보기', (await has('"rawRiderName": "암진단보험료납입지원특약"')) && (await has('규칙 기반 파서')));
  await js(`window.__t.click('button', '데이터 갈이 완료본 보험 등록')`);
  await sleep(300);
  check('등록 후 카드 4장', await has('전체 카드 (4)'));
  check('등록 알림', await has("'(무) 내Mom대로 보장보험2401' 등록 완료"));

  // 3. 빈 원문은 버튼이 막힌다
  await js(`window.__t.click('button', '증권 파싱 & 데이터 갈이 등록')`);
  await sleep(200);
  check('빈 원문이면 검수 버튼 비활성', await js(`window.__t.byText('button', '데이터 갈이 결과 검수').disabled`));
  await js(`document.querySelector('[aria-label="닫기"]').click()`);
  await sleep(200);

  // 4. 1페이지 리포트
  await js(`window.__t.click('button', '1페이지 리포트 & PDF 출력')`);
  await waitFor(`!!window.__t.byText('button', '113개 전체 표준보장 보기')`, '리포트');
  check('리포트 바닥글 이름 변경', (await has('Bozone 보장분석 엔진(프로토타입)')) && !(await has('InsurLens')));
  await shot('03-report');
  await js(`window.__t.click('button', '113개 전체 표준보장 보기')`);
  await sleep(300);
  check('통합암 MAX 표시(쪼개 적힌 3줄 중 하나만)', await has('통합암 진단비(유사암 제외)'));
  await js(`document.querySelector('[aria-label="닫기"], [aria-label="리포트 닫기"]')?.click()`);
  await sleep(200);

  // 5. 마스터 편집 창
  await js(`window.__t.click('button', '스태틱 마스터 DB (113)')`);
  await sleep(300);
  check('마스터 편집 창', (await has('DTH_01')) && (await has('DNT_05')));
  await shot('04-master');

  // 6. 고객 전환과 저장
  await send('Page.reload');
  await waitFor(`window.__t?.text?.() || (document.querySelector('#root')?.children.length > 0)`, '새로고침');
  await js(HELPERS);
  await sleep(300);
  check('새로고침 후에도 카드 4장(브라우저 저장)', await has('전체 카드 (4)'));
  await js(`window.__t.set(document.querySelector('select[aria-label="테스트 고객 전환"]'), 'cust_new_03')`);
  await sleep(300);
  check('빈 고객으로 바꾸면 카드 0장', await has('전체 카드 (0)'));
  await js(`window.__t.set(document.querySelector('select[aria-label="테스트 고객 전환"]'), 'cust_temp_01')`);
  await sleep(300);
  check('원래 고객으로 돌아오면 카드 4장(섞이지 않음)', await has('전체 카드 (4)'));
  await shot('05-board-mobile', 390);
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true });
  await sleep(250);
  const sw = await js(`document.documentElement.scrollWidth`);
  check('모바일(390px) 가로 넘침 없음', sw <= 390, `scrollWidth ${sw}`);

  ws.close();
} catch (e) {
  check('스크립트 실행', false, e.stack ?? String(e));
} finally {
  chrome.kill();
  await sleep(300);
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
}
console.log(results.join('\n'));
console.log(`
콘솔 오류·경고 ${problems.length}건`);
for (const p of [...new Set(problems)]) console.log('  ' + p);
console.log(`
${results.length - failed}/${results.length} 통과`);
process.exit(failed || problems.length ? 1 : 0);
