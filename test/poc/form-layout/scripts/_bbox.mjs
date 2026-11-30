// node _bbox.mjs <pdf> <쪽> <y아래> <y위> <x0:x1>... — 각 x 구간·y 띠 안 진한(<200) 화소의 범위 = 칸(점선·글자 □ 포함) → x,y,w,h
import { openPdf } from './pdf.mjs';
import { render } from './acctype.mjs';

const [file, n, yb, yt, ...ranges] = process.argv.slice(2);
const img = await render(await (await openPdf(file)).getPage(+n));
const { d, W, H, sc, view } = img;
for (const r of ranges) {
  const [a, b] = r.split(':').map(Number);
  let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
  for (let py = Math.round(H - (+yt - view[1]) * sc); py < Math.round(H - (+yb - view[1]) * sc); py++)
    for (let px = Math.round((a - view[0]) * sc); px < Math.round((b - view[0]) * sc); px++) {
      const i = (py * W + px) * 4;
      if (d[i] < 200 || d[i + 1] < 200 || d[i + 2] < 200) {
        x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
      }
    }
  if (x1 < 0) { console.log(`${r} 없음`); continue; }
  const X = view[0] + x0 / sc, Wd = (x1 - x0 + 1) / sc, Yb = view[1] + (H - y1 - 1) / sc, Hh = (y1 - y0 + 1) / sc;
  console.log(`${r} ${X.toFixed(1)},${Yb.toFixed(1)},${Wd.toFixed(1)},${Hh.toFixed(1)}`);
}
