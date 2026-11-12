// TASK-020 apps/web 실점검 (DevTools 프로토콜, 추가 패키지 없음). 사용: APP_URL=http://localhost:5199 node check.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const APP = process.env.APP_URL ?? 'http://localhost:5199';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = path.dirname(fileURLToPath(import.meta.url));
const PORT = 9444;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'web-tester-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--disable-extensions', 'about:blank'], { stdio: 'ignore' });
const log = [];
const L = (s) => { log.push(s); console.log(s); };
async function up() { for (let i = 0; i < 50; i++) { try { return await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch { await sleep(200); } } throw new Error('chrome'); }

const VPS = [[360, 800, true], [430, 932, true], [1280, 900, false]];
const HELP = `window.__t={
 text(){return document.body.innerText},
 byText(tag,t){return [...document.querySelectorAll(tag)].find(e=>e.textContent.replace(/\\s+/g,' ').includes(t))},
 nav(p){history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate'));},
 set(el,v){const proto=el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,v);el.dispatchEvent(new Event(el instanceof HTMLSelectElement?'change':'input',{bubbles:true}));},
 lum(c){const m=c.match(/[\\d.]+/g).map(Number);const [r,g,b]=m.slice(0,3).map(v=>{v/=255;return v<=0.03928?v/12.92:((v+0.055)/1.055)**2.4});return 0.2126*r+0.7152*g+0.0722*b},
 contrast(){ // 텍스트 요소의 전경/유효배경 대비
  const bgOf=(el)=>{while(el){const c=getComputedStyle(el).backgroundColor;const m=c.match(/[\\d.]+/g).map(Number);if(m.length<4||m[3]>0.5)return c;el=el.parentElement}return 'rgb(255,255,255)'};
  const bad=[];const seen=new Set();
  for(const el of document.querySelectorAll('body *')){
   if(![...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()))continue;
   const cs=getComputedStyle(el);if(cs.visibility==='hidden'||cs.display==='none')continue;
   const fg=cs.color,bg=bgOf(el);const a=this.lum(fg),b=this.lum(bg);const cr=(Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
   const big=parseFloat(cs.fontSize)>=24||(parseFloat(cs.fontSize)>=18.66&&+cs.fontWeight>=700);
   if(cr<(big?3:4.5)){const k=el.tagName+el.textContent.trim().slice(0,20)+fg+bg;if(!seen.has(k)){seen.add(k);bad.push(el.tagName+' "'+el.textContent.trim().slice(0,24)+'" '+fg+' on '+bg+' = '+cr.toFixed(2))}}}
  return bad},
 smallInputs(){return [...document.querySelectorAll('input:not([type=radio]):not([type=checkbox]),select,textarea')].filter(e=>parseFloat(getComputedStyle(e).fontSize)<16).map(e=>e.id||e.tagName+e.type)},
 hscroll(){return {sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth}},
 small(){return [...document.querySelectorAll('button,a,input,select')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.height<40)&&!['radio','checkbox'].includes(e.type)}).map(e=>(e.textContent||e.id).trim().slice(0,15)+':'+Math.round(e.getBoundingClientRect().height))},
};true`;

try {
  await up();
  const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let seq = 0; const pend = new Map(); let problems = []; const netFail = []; const reqs = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { const { r, j } = pend.get(m.id); pend.delete(m.id); m.error ? j(new Error(m.error.message)) : r(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') problems.push('exception: ' + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text));
    else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) problems.push(`console.${m.params.type}: ` + m.params.args.map((a) => a.value ?? a.description).join(' '));
    else if (m.method === 'Log.entryAdded' && ['error', 'warning'].includes(m.params.entry.level)) problems.push(`log.${m.params.entry.level}: ${m.params.entry.text} ${m.params.entry.url ?? ''}`);
    else if (m.method === 'Network.responseReceived') { if (m.params.response.status >= 400) netFail.push(`${m.params.response.status} ${m.params.response.url}`); }
    else if (m.method === 'Network.loadingFailed') netFail.push(`FAILED ${m.params.errorText} ${m.params.requestId}`);
  };
  const send = (method, params = {}) => new Promise((r, j) => { seq++; pend.set(seq, { r, j }); ws.send(JSON.stringify({ id: seq, method, params })); });
  const js = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
  for (const d of ['Runtime', 'Log', 'Page', 'Network']) await send(d + '.enable');
  const waitFor = async (e, t = 5000) => { const s = Date.now(); while (Date.now() - s < t) { if (await js(e).catch(() => false)) return true; await sleep(100); } return false; };
  const shot = async (name) => {
    const { cssContentSize } = await send('Page.getLayoutMetrics');
    const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: cssContentSize.width, height: Math.min(cssContentSize.height, 4000), scale: 1 } });
    fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(data, 'base64'));
  };
  const flush = (tag) => { if (problems.length) L(`  [${tag}] 콘솔 문제: ` + [...new Set(problems)].join(' | ')); problems = []; };
  const has = (t) => js(`window.__t.text().includes(${JSON.stringify(t)})`);

  for (const scheme of ['light', 'dark']) {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    for (const [w, h, mobile] of VPS) {
      const tag = `${w}-${scheme}`;
      L(`\n=== ${tag} ===`);
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
      await send('Page.navigate', { url: APP + '/' });
      await waitFor(`document.querySelector('#root')?.children.length>0`);
      await sleep(300); await js(HELP);
      L('1. 미인증 / -> path=' + await js('location.pathname'));
      L('   hscroll ' + JSON.stringify(await js('window.__t.hscroll()')) + ' 16px미만 입력: ' + JSON.stringify(await js('window.__t.smallInputs()')));
      L('   버튼높이<40: ' + JSON.stringify(await js('window.__t.small()')));
      L('   대비 미달: ' + JSON.stringify(await js('window.__t.contrast()')));
      await shot(`${tag}-01-login`);
      await js(`window.__t.byText('button','개발용').click()`); await sleep(400);
      L('2. 로그인 후 path=' + await js('location.pathname'));
      L('   hscroll ' + JSON.stringify(await js('window.__t.hscroll()')) + ' 대비: ' + JSON.stringify(await js('window.__t.contrast()')));
      L('   버튼높이<40: ' + JSON.stringify(await js('window.__t.small()')));
      await shot(`${tag}-02-home`);
      for (const [p, n] of [['/customers', '03-customers'], ['/claims', '04-claims'], ['/nope', '05-404']]) {
        await js(`window.__t.nav('${p}')`); await sleep(300);
        L(`   ${p}: h1/본문="${(await js('document.querySelector("main")?.innerText')).replace(/\n/g, ' / ').slice(0, 80)}" hscroll ${JSON.stringify(await js('window.__t.hscroll()'))} 대비: ${JSON.stringify(await js('window.__t.contrast()'))}`);
        await shot(`${tag}-${n}`);
      }
      // 헤더 링크로 이동
      await js(`[...document.querySelectorAll('nav a')].find(a=>a.textContent==='청구').click()`); await sleep(200);
      L('   헤더 링크 청구 -> ' + await js('location.pathname'));
      await js(`window.__t.nav('/claims/new')`); await sleep(500);
      L('3. /claims/new');
      L('   입력 16px 미만: ' + JSON.stringify(await js('window.__t.smallInputs()')) + ' hscroll ' + JSON.stringify(await js('window.__t.hscroll()')));
      L('   대비: ' + JSON.stringify(await js('window.__t.contrast()')));
      L('   안내문 표시: ' + await has('저장되지 않습니다'));
      await shot(`${tag}-06-claims-new`);
      if (scheme === 'light' && w === 430 || (scheme === 'light' && w === 1280) || (scheme === 'light' && w === 360)) {
        const opts = await js(`[...document.querySelectorAll('#template-select option')].map(o=>o.value+'|'+o.textContent)`);
        L('   템플릿 옵션: ' + JSON.stringify(opts));
        // non_life: 조건부 필드
        await js(`window.__t.set(document.getElementById('template-select'),'non_life/v1')`); await sleep(300);
        const keys = () => js(`[...document.querySelectorAll('[data-testid^=field-]')].map(e=>e.dataset.testid.slice(6))`);
        const k0 = await keys(); L('   non_life 초기 필드: ' + k0.join(','));
        L('   컨텍스트 입력란: ' + JSON.stringify(await js(`[...document.querySelectorAll('[id^=ctx-]')].map(e=>e.id)`)));
        for (const [ck, cv] of [['insured_is_minor', 'true'], ['accident_type', 'auto'], ['accident_type', 'accident'], ['accident_type', '교통사고']]) {
          await js(`window.__t.set(document.getElementById('ctx-${ck}'),'${cv}')`); await sleep(200);
          const k = await keys();
          L(`   ctx ${ck}=${cv}: +[${k.filter((x) => !k0.includes(x))}] -[${k0.filter((x) => !k.includes(x))}]`);
        }
        await shot(`${tag}-07-nonlife-ctx`);
        await js(`window.__t.set(document.getElementById('ctx-insured_is_minor'),'false')`); await sleep(200);
        L('   minor=false 후 필드 수 ' + (await keys()).length);
        // 필수 오류
        await js(`window.__t.byText('button','입력 확인').click()`); await sleep(300);
        L('   입력 확인 후: ' + await js(`document.querySelector('[role=status]')?.innerText`) + ' / alert 수 ' + await js(`document.querySelectorAll('[role=alert]').length`) + ' 첫 오류: ' + await js(`document.querySelector('[role=alert]')?.innerText`));
        await shot(`${tag}-08-nonlife-errors`);
        // pet: 민감
        await js(`window.__t.set(document.getElementById('template-select'),'pet/v1')`); await sleep(300);
        L('   pet 필드: ' + (await keys()).join(','));
        L('   민감 input type: ' + JSON.stringify(await js(`['f-diagnosis','f-treatment_detail'].map(i=>{const e=document.getElementById(i);return i+':'+(e?e.tagName+'/'+e.type:'없음')})`)));
        L('   "저장 안 됨" 배지 수: ' + await js(`document.body.innerText.split('저장 안 됨').length-1`));
        await shot(`${tag}-09-pet`);
        // 필수 입력 후 오류 사라짐
        await js(`window.__t.set(document.getElementById('f-pet_name'),'콩이')`); await sleep(200);
        L('   pet_name 입력 후 해당 오류: ' + await js(`document.querySelector('[data-testid=field-pet_name] [role=alert]')?.innerText ?? '없음'`));
      }
      flush(tag);
    }
  }
  // manifest / SW
  await send('Emulation.setEmulatedMedia', { features: [] });
  const man = await js(`fetch('/manifest.webmanifest').then(async r=>({s:r.status,ct:r.headers.get('content-type'),b:await r.text()})).catch(e=>String(e))`);
  L('\n4. manifest: ' + JSON.stringify(man).slice(0, 500));
  L('   link rel=manifest: ' + await js(`document.querySelector('link[rel=manifest]')?.href ?? '없음'`));
  L('   sw 파일: ' + JSON.stringify(await js(`Promise.all(['/sw.js','/registerSW.js','/dev-sw.js?dev-sw'].map(p=>fetch(p).then(r=>p+' '+r.status)))`)));
  L('   theme-color: ' + await js(`document.querySelector('meta[name=theme-color]')?.content ?? '없음'`));
  L('   icon: ' + JSON.stringify(await js(`fetch('/icon.svg').then(r=>r.status)`)));
  L('   네트워크 실패: ' + JSON.stringify([...new Set(netFail)]));
  ws.close();
} catch (e) { L('스크립트 오류: ' + e.stack); } finally {
  chrome.kill(); fs.writeFileSync(path.join(OUT, 'run.log'), log.join('\n'));
}
