// 렌더 이미지 비교: 기준(golden, 사람이 눈으로 확인한 렌더) vs Node/브라우저 산출 PDF. 사전: run:node, run:browser
import fs from 'node:fs'; import { PNG } from 'pngjs'; import pixelmatch from 'pixelmatch'; import { createCanvas } from '@napi-rs/canvas';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
async function render(p) { const page = await (await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(p)), isEvalSupported: false }).promise).getPage(1);
  const vp = page.getViewport({ scale: 2 }); const c = createCanvas(vp.width, vp.height); await page.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: vp }).promise; return PNG.sync.read(c.toBuffer('image/png')); }
const gold = PNG.sync.read(fs.readFileSync('golden/reference-static-subset.png')); let fail = 0;
const cases = [['node-static-subset-padfix', true], ['browser-static-subset-padfix', true], ['node-static-full', false], ['browser-static-full', false], ['node-static-subset-plain', false], ['browser-static-subset-plain', false]];
console.log('case | diffPixels/total | ratio | expect');
for (const [n, shouldMatch] of cases) {
  const img = await render(`out/${n}.pdf`); const d = pixelmatch(gold.data, img.data, null, gold.width, gold.height, { threshold: 0.1 });
  const ratio = d / (gold.width * gold.height); const ok = shouldMatch ? ratio < 0.0005 : ratio > 0.001; if (!ok) fail++;
  console.log(`${n} | ${d}/${gold.width * gold.height} | ${(ratio * 100).toFixed(3)}% | ${shouldMatch ? 'match' : 'differ (known defect)'} -> ${ok ? 'PASS' : 'FAIL'}`);
}
for (const f of ['subset-padfix', 'full', 'subset-plain']) { const a = fs.readFileSync(`out/node-static-${f}.pdf`), b = fs.readFileSync(`out/browser-static-${f}.pdf`); console.log(`bytes node==browser ${f}: ${Buffer.compare(a, b) === 0} (${a.length} vs ${b.length})`); }
process.exit(fail ? 1 : 0);
