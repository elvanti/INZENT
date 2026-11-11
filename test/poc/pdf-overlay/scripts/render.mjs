// 사용: node scripts/render.mjs <pdf> <png> [scale]  (텍스트 검사 없이 렌더만)
import fs from 'node:fs'; import { createCanvas } from '@napi-rs/canvas'; import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
const [a, b, sc = '2'] = process.argv.slice(2);
const page = await (await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(a)), isEvalSupported: false }).promise).getPage(1);
const vp = page.getViewport({ scale: +sc }); const canvas = createCanvas(vp.width, vp.height);
await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport: vp }).promise; fs.writeFileSync(b, canvas.toBuffer('image/png'));
