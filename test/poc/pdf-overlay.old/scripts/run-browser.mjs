// 헤드리스 Chrome(이미 설치된 것, 전역 설치 없음)으로 index.html 실행. 사용: CHROME=경로 node scripts/run-browser.mjs
import fs from 'node:fs'; import puppeteer from 'puppeteer-core'; import { startServer } from './serve.mjs';
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FONT = process.env.FONT ?? 'fonts/NotoSansKR-Regular-static.ttf'; const TAG = process.env.TAG ?? 'static';
const srv = await startServer(8071);
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage(); page.on('pageerror', (e) => console.error('pageerror', e.message));
  await page.goto(`http://127.0.0.1:8071/index.html?font=${encodeURIComponent(FONT)}`);
  await page.waitForFunction('window.__RESULT || window.__ERROR', { timeout: 120000 });
  const err = await page.evaluate('window.__ERROR'); if (err) throw new Error(err);
  const { metrics, pdfs } = await page.evaluate('window.__RESULT');
  metrics.env.browserVersion = await browser.version();
  fs.mkdirSync('out', { recursive: true });
  for (const [k, b64] of Object.entries(pdfs)) if (b64) fs.writeFileSync(`out/browser-${TAG}-${k}.pdf`, Buffer.from(b64, 'base64'));
  fs.writeFileSync(`out/metrics-browser-${TAG}.json`, JSON.stringify(metrics, null, 2));
  console.log(JSON.stringify(metrics));
} finally { await browser.close(); srv.close(); }
