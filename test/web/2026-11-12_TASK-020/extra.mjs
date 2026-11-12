// 보충: 라디오 연쇄 조건부 필드 + 프로덕션 미리보기(dist)의 manifest/SW/로그인
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PORT = 9445;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${fs.mkdtempSync(os.tmpdir() + '/wt2-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${PORT}/json/version`); break; } catch { await sleep(200); } }
const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let n = 0; const p = new Map(); const probs = [];
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && p.has(m.id)) { p.get(m.id)(m); p.delete(m.id); } else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) probs.push(m.params.args.map((a) => a.value ?? a.description).join(' ')); else if (m.method === 'Log.entryAdded') probs.push(m.params.entry.text + ' ' + (m.params.entry.url ?? '')); };
const send = (method, params = {}) => new Promise((r) => { n++; p.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async (e) => (await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result?.result?.value;
await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
const wait = async (e) => { for (let i = 0; i < 50; i++) { if (await js(e)) return; await sleep(100); } };
// dev: 라디오 연쇄
await send('Page.navigate', { url: 'http://localhost:5199/' }); await wait(`document.querySelector('#root')?.children.length>0`); await sleep(300);
await js(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('개발용')).click()`); await sleep(300);
await js(`history.pushState({}, '', '/claims/new'); dispatchEvent(new PopStateEvent('popstate'))`); await sleep(300);
await js(`(()=>{const s=document.getElementById('template-select');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,'non_life/v1');s.dispatchEvent(new Event('change',{bubbles:true}))})()`); await sleep(300);
const keys = () => js(`[...document.querySelectorAll('[data-testid^=field-]')].map(e=>e.dataset.testid.slice(6)).join(',')`);
console.log('초기', await keys());
await js(`document.querySelector('input[name=accident_detail_mode][type=radio]:nth-of-type(1)')?.click(); [...document.querySelectorAll('label')].find(l=>l.textContent.trim()==='직접 입력').querySelector('input').click()`); await sleep(300);
console.log('직접 입력 선택 후', await keys());
console.log('사고장소 필수표시', await js(`document.querySelector('[data-testid=field-accident_place]')?.innerText.slice(0,40)`));
await js(`[...document.querySelectorAll('label')].find(l=>l.textContent.trim()==='첨부서류로 대체').querySelector('input').click()`); await sleep(300);
console.log('첨부 선택 후', await keys());
// prod preview
probs.length = 0;
await send('Page.navigate', { url: 'http://localhost:5198/' }); await wait(`document.querySelector('#root')?.children.length>0`); await sleep(1500);
console.log('prod path', await js('location.pathname'), '본문', (await js('document.body.innerText')).replace(/\n/g, ' / '));
console.log('manifest link', await js(`document.querySelector('link[rel=manifest]')?.href`));
console.log('manifest fetch', await js(`fetch('/manifest.webmanifest').then(async r=>r.status+' '+r.headers.get('content-type'))`));
console.log('sw 등록', await js(`navigator.serviceWorker.getRegistrations().then(r=>r.length+' '+(r[0]?.active?.state??'none'))`));
console.log('SPA 폴백 /claims/new', await js(`fetch('/claims/new').then(async r=>r.status+' '+(await r.text()).includes('id="root"'))`));
console.log('prod 콘솔', JSON.stringify(probs));
chrome.kill();
