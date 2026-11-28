// node scripts/cols.mjs <pdf> <쪽> <y> [x0] [x1] — 그 글자 줄(y-2~y+8pt)을 위아래로 다 지나는 세로선 x(pt) 목록(연속 픽셀은 하나로)
import { createCanvas } from '@napi-rs/canvas';
import { openPdf } from './pdf.mjs';
const [, , file, n, yy, a = '0', b = '9999'] = process.argv;
const doc = await openPdf(file);
const page = await doc.getPage(+n);
const sc = 1224 / (page.view[2] - page.view[0]);
const vp = page.getViewport({ scale: sc });
const c = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
const ctx = c.getContext('2d');
ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
await page.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise;
const d = ctx.getImageData(0, 0, c.width, c.height).data;
const k = (page.view[2] - page.view[0]) / 612;
const py = (y) => Math.round(vp.height - (y - page.view[1]) * sc);
const y0 = py(+yy + 8 * k), y1 = py(+yy - 2 * k);
const xs = [];
for (let x = Math.max(0, Math.round((+a - page.view[0]) * sc)); x < Math.min(c.width, (+b - page.view[0]) * sc); x++) {
  let m = 0;
  for (let y = y0; y <= y1; y++) { const i = (y * c.width + x) * 4; if (d[i] + d[i + 1] + d[i + 2] < 620) m++; }
  if (m >= (y1 - y0 + 1) * 0.95) xs.push(x);
}
const runs = [];
for (const x of xs) { const r = runs.at(-1); if (r && x - r[1] <= 1) r[1] = x; else runs.push([x, x]); }
console.log(runs.map(([p, q]) => Math.round(((p + q) / 2 / sc + page.view[0]) * 10) / 10).join(' '));
