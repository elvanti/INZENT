import * as pdfLib from 'pdf-lib'; import fontkit from '@pdf-lib/fontkit';
import { runAll } from './bench.js';

const log = document.getElementById('log');
const fetchBytes = async (u) => new Uint8Array(await (await fetch(u)).arrayBuffer());
const toB64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const mem = () => performance.memory ? { usedJSHeapMB: +(performance.memory.usedJSHeapSize / 1e6).toFixed(0), totalJSHeapMB: +(performance.memory.totalJSHeapSize / 1e6).toFixed(0) } : null;

async function main() {
  const params = new URLSearchParams(location.search);
  const font = params.get('font') ?? 'fonts/NotoSansKR-Regular-static.ttf';
  log.textContent = '폰트·자산 로딩...';
  const t0 = performance.now();
  const [fontBytes, signaturePng, attachmentJpg] = await Promise.all([fetchBytes(font), fetchBytes('assets/signature.png'), fetchBytes('assets/attachment-dummy.jpg')]);
  const fetchMs = Math.round(performance.now() - t0);
  log.textContent = '생성 중...';
  const res = await runAll({ PDFDocument: pdfLib.PDFDocument, rgb: pdfLib.rgb, fontkit }, { fontBytes, signaturePng, attachmentJpg, memProbe: mem });
  res.metrics.env = { runtime: navigator.userAgent, font, fetchMs, crossOriginIsolated: self.crossOriginIsolated };
  const links = document.getElementById('links'); links.textContent = '';
  const b64 = {};
  for (const [k, v] of Object.entries(res.pdfs)) {
    if (k === 'attach50') { b64[k] = null; continue; } // 35MB는 전달 생략(크기·메모리만 기록)
    b64[k] = toB64(v);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([v], { type: 'application/pdf' })); a.download = `browser-${k}.pdf`; a.textContent = `${k}.pdf (${v.length} B)`;
    links.append(a, document.createElement('br'));
  }
  log.textContent = JSON.stringify(res.metrics, null, 2);
  window.__RESULT = { metrics: res.metrics, pdfs: b64 };
}
main().catch((e) => { log.textContent = 'ERROR ' + (e.stack ?? e); window.__ERROR = String(e.stack ?? e); });
