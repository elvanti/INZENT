import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'recheck'); const PORT = 9446;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${fs.mkdtempSync(os.tmpdir() + '/wt3-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${PORT}/json/version`); break; } catch { await sleep(200); } }
const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let n = 0; const p = new Map(); const probs = [];
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && p.has(m.id)) { p.get(m.id)(m); p.delete(m.id); } else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) probs.push(m.params.args.map((a) => a.value ?? a.description).join(' ')); else if (m.method === 'Runtime.exceptionThrown') probs.push('exc'); else if (m.method === 'Log.entryAdded' && ['error','warning'].includes(m.params.entry.level)) probs.push(m.params.entry.text); };
const send = (method, params = {}) => new Promise((r) => { n++; p.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async (e) => (await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result?.result?.value;
for (const d of ['Runtime', 'Log', 'Page']) await send(d + '.enable');
const SET = `(id,v)=>{const s=document.getElementById(id);Object.getOwnPropertyDescriptor(s.constructor.prototype,'value').set.call(s,v);s.dispatchEvent(new Event(s instanceof HTMLSelectElement?'change':'input',{bubbles:true}))}`;
for (const scheme of ['light', 'dark']) {
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await send('Page.navigate', { url: 'http://localhost:5199/' }); await sleep(1200);
  await js(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('개발용')).click()`); await sleep(300);
  await js(`history.pushState({}, '', '/claims/new'); dispatchEvent(new PopStateEvent('popstate'))`); await sleep(400);
  const shot = async (nm) => { const { data } = (await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })).result; fs.writeFileSync(`${OUT}/${scheme}-${nm}.png`, Buffer.from(data, 'base64')); };
  // E: select 말줄임/넘침, legend
  console.log(scheme, 'E liability:', await js(`(()=>{const s=document.getElementById('template-select');const sel=s.options[s.selectedIndex].text;return JSON.stringify({sw:s.scrollWidth,cw:s.clientWidth,h:s.getBoundingClientRect().height,text:sel,hs:document.documentElement.scrollWidth})})()`));
  console.log(scheme, 'legend:', await js(`(()=>{const l=document.querySelector('fieldset legend');if(!l)return 'none';const f=l.parentElement.getBoundingClientRect(),r=l.getBoundingClientRect(),cs=getComputedStyle(l.parentElement);return JSON.stringify({legendTop:r.top,fsTop:f.top,legendBottom:r.bottom,pt:cs.paddingTop,legendBg:getComputedStyle(l).backgroundColor,dispLegend:getComputedStyle(l).display})})()`));
  await shot('01-claims-new');
  // B
  await js(`(${SET})('template-select','pet/v1')`); await sleep(300);
  const st = () => js(`(()=>{const e=document.getElementById('f-treatment_detail');const b=[...e.parentElement.querySelectorAll('button')].map(x=>x.textContent);const cs=getComputedStyle(e);return JSON.stringify({btn:b,ts:cs.webkitTextSecurity||cs.getPropertyValue('-webkit-text-security'),h:document.documentElement.scrollWidth})})()`);
  await js(`(${SET})('f-treatment_detail','비밀 진료내용')`); await sleep(200);
  console.log(scheme, 'B 기본:', await st()); await shot('02-pet-masked');
  await js(`document.getElementById('f-treatment_detail').parentElement.querySelector('button').click()`); await sleep(200);
  console.log(scheme, 'B 보기 후:', await st()); await shot('03-pet-revealed');
  await js(`document.getElementById('f-treatment_detail').parentElement.querySelector('button').click()`); await sleep(200);
  console.log(scheme, 'B 다시 가림:', await st());
  console.log(scheme, '진단명 type', await js(`document.getElementById('f-diagnosis').type`));
}
console.log('콘솔 문제', JSON.stringify([...new Set(probs)]));
chrome.kill();
