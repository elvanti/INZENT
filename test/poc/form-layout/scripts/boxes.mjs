// node scripts/boxes.mjs <pdf> <쪽> <y아래> <y위> [x0] [x1] — 그 가로 띠 안의 체크칸(네모)을 왼쪽부터 모두(acctype.mjs findBox)
import { openPdf } from './pdf.mjs';
import { findBox, render } from './acctype.mjs';
const [, , file, n, yb, yt, a = '0', b = '600'] = process.argv;
const doc = await openPdf(file);
const img = await render(await doc.getPage(+n));
const out = [];
for (let x = +a; x < +b; x += 6) {
  const bx = findBox(img, x, x + 20, +yb, +yt, x + 10);
  if (bx && !out.some((o) => Math.abs(o.x - bx.x) < 3)) out.push(bx);
}
console.log(out.map((o) => `x${o.x.toFixed(1)} y${o.y.toFixed(1)} w${o.w.toFixed(1)} h${(o.h ?? o.w).toFixed(1)}`).join('\n'));
