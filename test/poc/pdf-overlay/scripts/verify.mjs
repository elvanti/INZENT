// 사용: node scripts/verify.mjs <pdf> <png출력>  — pdf.js로 텍스트 추출 + 렌더 PNG 생성
import fs from 'node:fs'; import { createCanvas } from '@napi-rs/canvas';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { DUMMY } from '../src/fields.js';
const [pdfPath, pngPath] = process.argv.slice(2);
const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(pdfPath)), useSystemFonts: false, isEvalSupported: false }).promise;
const page = await doc.getPage(1);
const tc = await page.getTextContent();
const text = tc.items.map((i) => i.str).join('');
const norm = (s) => s.replace(/\s+/g, '');
const expected = [...Object.values(DUMMY), '보험금청구서', '주민등록번호', '개인정보수집·이용동의'];
let ok = true;
for (const e of expected) { const hit = norm(text).includes(norm(e)); if (!hit) ok = false; console.log(hit ? 'OK  ' : 'MISS', e.slice(0, 30)); }
const vp = page.getViewport({ scale: 2 }); const canvas = createCanvas(vp.width, vp.height); const ctx = canvas.getContext('2d');
await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
fs.writeFileSync(pngPath, canvas.toBuffer('image/png'));
console.log(`text extraction: ${ok ? 'ALL FOUND' : 'SOME MISSING'}; png=${pngPath} ${vp.width}x${vp.height}`);
process.exit(ok ? 0 : 1);
