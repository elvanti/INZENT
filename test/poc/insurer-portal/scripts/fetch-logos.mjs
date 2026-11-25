// 보험사 로고를 public/logos/ 에 받고 public/logos/logos.json(id → 파일)을 쓴다.
//   npm run logos
// 출처: gaworld.kr/t-fs(모두의 전산) 로고 타일 이미지. 각 사 홈페이지는 로고를 스크립트로 그리거나 자동 접속을 막아
// 자동으로 받을 수 없었다(2026-11-17 확인). 로고는 각 보험사 상표이고 이미지 파일은 gaworld 가 만든 것이라
// 사용·배포 여부를 정하기 전까지 커밋하지 않는다(.gitignore).
// shortcut: 남의 사이트 이미지 주소에 기대므로 주소가 바뀌면 깨진다. 정식 CI 파일을 받으면 public/logos 에 넣고 logos.json 만 고친다.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CDN = 'https://cdn.imweb.me/thumbnail/';
const LOGOS = {
  'kb-insurance': '20250406/35b1a73f72aa2.png', 'heungkuk-fire': '20250406/36efe9b5439ac.png',
  'samsung-fire': '20250406/51d6ab2e63cf9.jpg', 'meritz-fire': '20250406/5215bfefda8d1.png',
  'db-insurance': '20250406/ae592ed957eb3.png', 'hyundai-marine': '20250406/8686a18dc6d55.png',
  'lotte-insurance': '20250406/5410261c3a32c.jpg', 'hanwha-general': '20250406/dd3a588f03f4a.png',
  'yebyeol-general': '20261019/b7fd2c9f1132a.png', 'nh-fire': '20250406/79591f0672108.png',
  'aig-general': '20250406/ed22adc06928f.png', 'hana-insurance': '20250406/5950194539602.png',
  'lina-general': '20250406/c6524d3906127.jpg', 'axa-general': '20250406/0022a68d5c762.jpg',
  'samsung-life': '20230831/dc63f1cdc3bf4.png', 'hanwha-life': '20230831/127b7da42bc0f.png',
  'kyobo-life': '20230831/d66bcc7f1cf44.png', metlife: '20230831/c6bdebb6d2198.png',
  'mirae-life': '20230831/cb1eb08952daf.png', 'db-life': '20230831/9635606de1013.jpg',
  'heungkuk-life': '20230831/eeeb05c804df0.png', 'nh-life': '20230831/17defa7ffd754.png',
  'hana-life': '20230831/e5b2d978d302a.jpg', 'kb-life': '20230831/43515992aee67.jpg',
  'shinhan-life': '20230831/17eed36240992.png', 'im-life': '20250406/b131ad60ec1e2.jpg',
  'kdb-life': '20230831/407a7a1623664.png', 'cardif-life': '20230831/36cf14fc3c424.png',
  'lina-life': '20230831/3db772a46c918.png', 'tongyang-life': '20230831/fbe453f05ccdb.png',
  'abl-life': '20230831/9ac3396c34762.png', 'fubon-hyundai-life': '20230831/0e7e64eed3eb7.jpg',
  'aia-life': '20230831/937f7604279a5.jpg', 'chubb-life': '20230831/61e7d3eef0fee.jpg',
  'ibk-pension': '20230831/2df322fa14dde.jpg',
  'epost-life': '20230610/bdcff45c21d0e.png', 'mg-kfcc': '20230610/2316a49341e6d.png',
  suhyup: '20230610/349f85d07d82d.png', 'cu-mutual': '20230610/2f6ba0f31e193.png',
  carrot: '20261019/503fc876d0adc.png', 'shinhan-ez': '20261019/835354f1383ad.png',
  lifeplanet: '20261019/12e42688943e4.png', 'kakaopay-ins': '20261019/98d72f6d16453.png',
};

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'logos');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

// 이 8곳은 이미지 파일이 빈 배경이고 로고는 페이지가 그린다. 화면 없는 Chrome 으로 페이지를 열어 타일을 4배로 찍는다.
const CAPTURE = ['epost-life', 'mg-kfcc', 'suhyup', 'cu-mutual', 'carrot', 'shinhan-ez', 'lifeplanet', 'kakaopay-ins'];

async function captureTiles(ids) {
  const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome']
    .find((p) => p && fs.existsSync(p));
  if (!CHROME) return console.log('Chrome 이 없어 공제·디지털 8곳은 이름으로 표시한다(CHROME_PATH 로 지정 가능).');
  const PORT = 9345;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'logos-'))}`, '--no-first-run', '--window-size=1280,900', 'about:blank']);
  try {
    for (let i = 0; i < 50; i++) if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => true).catch(() => sleep(200))) break;
    const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res) => (ws.onopen = res));
    let seq = 0;
    const pending = new Map();
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } };
    const send = (method, params = {}) => new Promise((res) => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
    const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true }))?.result?.value;
    await send('Page.navigate', { url: 'https://gaworld.kr/t-fs' });
    await sleep(8000);
    for (const id of ids) {
      const find = `[...document.querySelectorAll('img')].find(i => (i.currentSrc || i.src).includes(${JSON.stringify(path.parse(LOGOS[id]).name)}) && i.getBoundingClientRect().width > 50)`;
      await evaluate(`${find}?.scrollIntoView({ block: 'center' })`);
      await sleep(800);
      const r = await evaluate(`(() => { const r = ${find}?.getBoundingClientRect(); return r && { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height }; })()`);
      if (!r) continue;
      const pad = 7; // 타일 모서리(회색 둥근 테두리)는 빼고 찍는다
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: r.x + pad, y: r.y + pad, width: r.w - pad * 2, height: r.h - pad * 2, scale: 4 } });
      if (shot?.data) {
        fs.writeFileSync(path.join(OUT, `${id}.png`), Buffer.from(shot.data, 'base64'));
        manifest[id] = `${id}.png`;
      }
    }
  } finally {
    chrome.kill();
  }
}

const manifest = {};
for (const [id, file] of Object.entries(LOGOS)) {
  if (CAPTURE.includes(id)) continue;
  const res = await fetch(CDN + file).catch(() => null);
  const buf = res?.ok ? Buffer.from(await res.arrayBuffer()) : null;
  // 그림이 맞는지(PNG·JPEG 머리) 확인하고 저장한다.
  if (!buf || !(buf.subarray(1, 4).toString() === 'PNG' || (buf[0] === 0xff && buf[1] === 0xd8))) {
    console.log(`FAIL  ${id} — ${res?.status ?? '접속 안 됨'}: 이름 글자 배지로 표시`);
    continue;
  }
  const name = `${id}${path.extname(file)}`;
  fs.writeFileSync(path.join(OUT, name), buf);
  manifest[id] = name;
}
await captureTiles(CAPTURE);
for (const id of Object.keys(LOGOS)) if (!manifest[id]) console.log(`FAIL  ${id}: 이름 글자로 표시`);
fs.writeFileSync(path.join(OUT, 'logos.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`${Object.keys(manifest).length}/${Object.keys(LOGOS).length} 저장`);
