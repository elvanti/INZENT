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

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'claim-wizard-smoke-'));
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

  // 1. 첫 화면
  check(
    '머리글과 탭 3개',
    (await has('초간편 보험금 청구서 생성 & 팩스 전송')) &&
      (await js(`document.querySelectorAll('nav button').length`)) === 3,
  );
  check('주민등록번호 뒷자리 가림', (await has('900815-1******')) && !(await has('900815-1234567')));
  check('고객 5명(미성년 예시 포함)', await has('김하준'));
  check('선호 보험사 2곳 자동 선택', await has('2곳 선택됨'));
  check('섹션: 청구사유 · 수익자 계좌 정보', (await has('청구사유')) && (await has('수익자 계좌 정보')));
  check('성인은 친권자 섹션 없음', !(await has('미성년자 친권자 확인')));
  check(
    '손대지 않은 필수 항목은 입력란 아래에 오류를 띄우지 않음',
    (await js(`document.querySelectorAll('[aria-invalid="true"]').length`)) === 0,
  );
  check(
    '빠진 것 목록에 필수 입력·서명 안내',
    (await has("'진단명 / 청구사유")) && (await has('피보험자 자필서명을 입력해 주세요')),
  );
  check(
    '인쇄·팩스 버튼 비활성',
    await js(
      `window.__t.byText('button', 'PDF로 인쇄하기').disabled && window.__t.byText('button', '팩스 전송').disabled`,
    ),
  );
  await shot('01-wizard-initial');

  // 2. 입력
  await js(`window.__t.set(window.__t.field('진단명 / 청구사유'), '급성 위염으로 통원 치료')`);
  check(
    '사유 입력 후 안내에서 빠짐',
    !(await has("'진단명 / 청구사유 (치아보험은 치아번호·치료내용 기재)' 항목은 필수")),
  );
  check('필수 카운터 3/3', await has('필수 3/3'));

  // 3. 서명: 피보험자는 실제로 그리고, 수익자는 같은 사람이라 붙여넣기
  const canvas = `document.querySelector('canvas[aria-label="피보험자 자필서명"]')`;
  const c = await js(`window.__t.rect(${canvas})`);
  await mouse('mousePressed', c.x + 40, c.y + 40);
  for (let i = 1; i <= 12; i += 1)
    await send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: c.x + 40 + i * 18,
      y: c.y + 40 + (i % 2 ? 30 : -10),
      button: 'left',
      buttons: 1,
    });
  await mouse('mouseReleased', c.x + 260, c.y + 60);
  await sleep(200);
  check('직접 그린 서명이 저장됨', (await js(`document.body.innerText.match(/서명 입력 완료/g)?.length ?? 0`)) === 1);
  check(
    '같은 사람(수익자)에게만 서명 붙여넣기 제공',
    await js(`!!window.__t.byText('button', '피보험자 서명 붙여넣기')`),
  );
  await js(`window.__t.click('button', '피보험자 서명 붙여넣기')`);
  await sleep(200);
  check(
    '서명 2개 완료 → 준비 완료',
    (await js(`document.body.innerText.match(/서명 입력 완료/g)?.length ?? 0`)) === 2 &&
      !(await js(`window.__t.byText('button', 'PDF로 인쇄하기').disabled`)),
  );
  await shot('02-wizard-ready');

  // 4. 인쇄: 새 창에 문서가 그려지는지(인쇄 대화상자는 띄우지 않도록 print 만 가로챈다)
  await js(
    `(() => { const open = window.open.bind(window); window.open = (...a) => { const w = open(...a); if (w) { w.print = () => { window.__printed = (window.__printed ?? 0) + 1; }; window.__printWin = w; } return w; }; return true; })()`,
  );
  await realClick(`window.__t.byText('button', 'PDF로 인쇄하기')`);
  await sleep(700);
  const printed = await js(
    `(() => { const w = window.__printWin; if (!w) return null; return { printed: window.__printed ?? 0, title: w.document.title, h1: [...w.document.querySelectorAll('h1')].map((h) => h.textContent), sheets: w.document.querySelectorAll('.sheet').length, imgs: w.document.querySelectorAll('img').length, text: w.document.body.innerText }; })()`,
  );
  check(
    '인쇄 창이 열리고 보험사마다 한 장',
    printed?.sheets === 2 && printed?.h1.join('|') === '삼성화재 — 통합 보험금 청구서|KB손해보험 — 통합 보험금 청구서',
    JSON.stringify(printed?.h1),
  );
  check(
    '인쇄물에 입력값·등록계좌·서명 이미지',
    !!printed &&
      printed.text.includes('급성 위염으로 통원 치료') &&
      printed.text.includes('KB국민은행 123401-04-567890') &&
      printed.text.includes('900815-1234567') &&
      printed.imgs === 6,
    `imgs=${printed?.imgs}`,
  );
  check('인쇄 호출 1회', printed?.printed === 1, `printed=${printed?.printed}`);
  await js(`window.__printWin?.close(); true`);

  // 5. 모의 팩스
  await realClick(`window.__t.byText('button', '팩스 전송 (모의)')`);
  await waitFor(`(document.body.innerText.match(/모의 발송 완료/g) ?? []).length === 2`, '모의 발송 2건');
  check(
    '모의 발송 표시와 안내문',
    (await has('실제 팩스는 발송되지 않습니다')) && (await has('SIM-0001')) && (await has('SIM-0002')),
  );
  await shot('03-wizard-fax');

  // 6. 치아보험 · 상해 분기
  await js(`window.__t.click('button', '치아보험 (치과치료확인서)')`);
  await sleep(150);
  check(
    '치아보험: 양식 안내 상자 + 사고 위치 없음',
    (await has('보험사별 치과치료확인서 양식')) &&
      !(await has('사고발생 위치')) &&
      (await has('삼성화재_치과치료확인서.pdf')),
  );
  await js(`window.__t.click('button', '상해')`);
  await sleep(150);
  check(
    '상해: 사고 위치 입력란이 생기고 필수',
    (await has('사고발생 위치')) && (await js(`window.__t.byText('button', 'PDF로 인쇄하기').disabled`)),
  );
  await js(`window.__t.click('button', '질병')`);

  // 7. 종목 전환: 배상책임(원본에서는 없는 항목 오류로 막히던 경로) · 펫
  await js(`window.__t.click('button', '눌러서 보험사 선택')`);
  await sleep(150);
  await js(`window.__t.click('button', '배상책임보험 (일상생활·대물)')`);
  await sleep(200);
  check('배상책임: 없는 항목 오류 없이 입력란이 나옴', (await has('배상 구분')) && !(await has('템플릿에 없는 항목')));
  check('배상책임: 취급 보험사만(16곳)', await has('청구 가능 16개사'));
  await js(`window.__t.click('button', '펫보험 (반려동물 의료비)')`);
  await sleep(200);
  check('펫: 9개사, 복수 선택 항목', (await has('청구 가능 9개사')) && (await has('주요 증상')));
  await js(`window.__t.click('button', '기타')`);
  await sleep(150);
  check("펫: '기타' 선택 시 기타 증상 입력란", await has('기타 증상 입력'));
  await shot('04-wizard-pet');
  await js(`window.__t.click('button', '통합청구 (질병·상해·교통·치아)')`);
  await sleep(200);
  check(
    '통합청구로 돌아오면 앞서 쓴 값 유지',
    (await js(`window.__t.field('진단명 / 청구사유').value`)) === '급성 위염으로 통원 치료',
  );

  // 8. 고객 전환: 서명·발송 내역 초기화, 미성년 흐름
  await js(`window.__t.click('button', '이서연')`);
  await sleep(250);
  check(
    '고객을 바꾸면 앞 고객 서명·발송 내역이 사라짐',
    !(await has('서명 입력 완료')) && !(await has('모의 발송 완료')) && (await has('880402-2******')),
  );
  await js(`window.__t.click('button', '김하준')`);
  await sleep(250);
  check(
    '미성년: 표시 + 친권자 확인 섹션',
    (await has('미성년')) && (await has('미성년자 친권자 확인')) && (await has('친권 행사 형태')),
  );
  await js(`window.__t.click('button', '단독 친권')`);
  await sleep(150);
  await js(`window.__t.click('button', '부 단독')`);
  await sleep(200);
  const pads = await js(`[...document.querySelectorAll('canvas')].map((c) => c.getAttribute('aria-label'))`);
  check(
    '서명 자리: 피보험자·수익자·친권자(부)',
    pads.join('|') === '피보험자 자필서명|수익자 자필서명|친권자(부) 자필서명',
    pads.join('|'),
  );
  check(
    '친권자 성명을 먼저 받음',
    (await has('친권자(부) 성명을 입력해 주세요')) &&
      (await js(
        `window.__t.byText('button', '이름으로 채우기 (데모)') && [...document.querySelectorAll('button')].filter((b) => b.textContent.includes('이름으로 채우기')).at(-1).disabled`,
      )),
  );
  await js(
    `window.__t.set(document.querySelector('input[placeholder="성명을 입력하면 서명할 수 있습니다"]'), '김보존')`,
  );
  await sleep(150);
  check('성명 입력 후 서명 안내로 바뀜', await has('친권자(부) 자필서명을 입력해 주세요'));
  await shot('05-wizard-minor');

  // 9. 보험사 탭
  await js(`window.__t.click('nav button', '보험사 팩스/치아양식')`);
  await sleep(300);
  check(
    '보험사 탭: 미검증 데이터 경고 + 44행',
    (await has('확인되지 않은 샘플 데이터')) && (await js(`document.querySelectorAll('tbody tr').length`)) === 44,
  );
  check('치아보험 34개사', await has('치아보험 가능 (34)'));
  await js(`document.querySelector('tbody tr button[aria-pressed="true"]').click()`);
  await sleep(150);
  check('치아보험 끄면 33개사', await has('치아보험 가능 (33)'));
  await js(`window.__t.set(document.querySelector('tbody input[type="tel"]'), '1234')`);
  await sleep(150);
  check('팩스번호 형식이 틀리면 표시', await has('번호가 없거나 형식이 달라 바로 발송할 수 없습니다'));
  await shot('06-insurers');

  // 10. 템플릿 편집 탭
  await js(`window.__t.click('nav button', '템플릿 엔진')`);
  await sleep(300);
  check('편집 탭: 등록 템플릿 5종', await has('등록된 템플릿 (5종'));
  await waitFor(`/[0-9a-f]{16}/.test(document.querySelector('[title*="SHA-256"]')?.textContent ?? '')`, '민감 값 지문');
  await js(`window.__t.set(document.querySelector('textarea[aria-label="템플릿 JSON"]'), '{ "schemaVersion": 1 ')`);
  await js(`window.__t.click('button', '검증하고 반영')`);
  await sleep(150);
  check('JSON 문법 오류 안내', await has('JSON 문법 오류'));
  await js(`window.__t.click('button', '새 업권 JSON 예시 불러오기')`);
  await sleep(150);
  await js(`window.__t.click('button', '검증하고 반영')`);
  await sleep(250);
  check(
    '새 업권 등록',
    (await has('templates/dental_special/v1.json 로 등록했습니다')) && (await has('등록된 템플릿 (6종')),
  );
  await shot('07-studio');
  await js(`window.__t.click('nav button', '간편 청구 작성')`);
  await sleep(300);
  check(
    '등록한 업권이 청구 작성 화면에 바로 반영',
    (await has('치과 치료 내역')) && (await has('치료 치아번호 (FDI 치식)')),
  );
  await shot('08-wizard-mobile', 390);

  ws.close();
} catch (e) {
  check('스크립트 실행', false, e.stack ?? String(e));
} finally {
  chrome.kill();
  await sleep(300);
  // Windows 는 종료 직후 파일을 잠깐 잡고 있을 수 있다. 임시 프로필이라 지우지 못해도 문제없다.
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
}

console.log(results.join('\n'));
console.log(`\n콘솔 오류·경고 ${problems.length}건`);
for (const p of [...new Set(problems)]) console.log('  ' + p);
console.log(`\n${results.length - failed}/${results.length} 통과`);
process.exit(failed || problems.length ? 1 : 0);
