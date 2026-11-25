// 여러 쪽을 작게 한 장에 모아 본다(서명 칸이 어느 쪽에 있는지 찾기용). node scripts/sheet.mjs <pdf> <out.png> [쪽,쪽,...]
import fs from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { openPdf } from './pdf.mjs';

const [, , file, out, list] = process.argv;
const doc = await openPdf(file);
const pages = list ? list.split(',').map(Number) : Array.from({ length: doc.numPages }, (_, i) => i + 1);
const W = 520;
const imgs = [];
for (const n of pages) {
  const p = await doc.getPage(n);
  const vp = p.getViewport({ scale: W / p.getViewport({ scale: 1 }).width });
  const c = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  await p.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise;
  ctx.fillStyle = 'red';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText(`p${n}`, 8, 30);
  imgs.push(c);
}
const cols = Math.min(3, imgs.length);
const rows = Math.ceil(imgs.length / cols);
const H = Math.max(...imgs.map((c) => c.height));
const sheet = createCanvas(cols * W, rows * H);
const sctx = sheet.getContext('2d');
sctx.fillStyle = '#ddd';
sctx.fillRect(0, 0, sheet.width, sheet.height);
imgs.forEach((c, i) => sctx.drawImage(c, (i % cols) * W, Math.floor(i / cols) * H));
fs.writeFileSync(out, sheet.toBuffer('image/png'));
console.log(out);
