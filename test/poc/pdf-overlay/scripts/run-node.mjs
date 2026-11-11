// 사용: node scripts/run-node.mjs   (환경변수 FONT=폰트경로 TAG=출력접두사, 기본 정적 Regular)
import fs from 'node:fs'; import path from 'node:path';
import * as pdfLib from 'pdf-lib'; import fontkit from '@pdf-lib/fontkit';
import { runAll } from '../src/bench.js';
const FONT = process.env.FONT ?? 'fonts/NotoSansKR-Regular-static.ttf'; const TAG = process.env.TAG ?? 'static';
const rd = (p) => new Uint8Array(fs.readFileSync(p));
const mem = () => { const m = process.memoryUsage(); return { rssMB: +(m.rss / 1e6).toFixed(0), heapUsedMB: +(m.heapUsed / 1e6).toFixed(0), arrayBuffersMB: +(m.arrayBuffers / 1e6).toFixed(0) }; };
const t0 = performance.now();
const res = await runAll({ PDFDocument: pdfLib.PDFDocument, rgb: pdfLib.rgb, fontkit },
  { fontBytes: rd(FONT), signaturePng: rd('assets/signature.png'), attachmentJpg: rd('assets/attachment-dummy.jpg'), memProbe: mem });
fs.mkdirSync('out', { recursive: true });
for (const [k, v] of Object.entries(res.pdfs)) fs.writeFileSync(path.join('out', `node-${TAG}-${k}.pdf`), v);
res.metrics.env = { runtime: `node ${process.version}`, platform: `${process.platform}/${process.arch}`, font: FONT, wallMs: Math.round(performance.now() - t0), peakRssMB: +(process.resourceUsage().maxRSS / 1024).toFixed(0) };
fs.writeFileSync(`out/metrics-node-${TAG}.json`, JSON.stringify(res.metrics, null, 2));
console.log(JSON.stringify(res.metrics));
