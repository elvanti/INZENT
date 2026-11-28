// node scripts/dash.mjs <pdf> <쪽> <y아래> <y위> <x0> <x1> [기준] — 띠 안 열마다 어두운 비율, 기준(기본 0.35) 넘는 열 묶음(점선 세로 변) x
import { openPdf } from './pdf.mjs';
import { render } from './acctype.mjs';
const [, , file, n, yb, yt, a, b, th = '0.35'] = process.argv;
const doc = await openPdf(file);
const img = await render(await doc.getPage(+n));
const { d, W, H, sc, view } = img;
const X = (x) => Math.round((x - view[0]) * sc), Y = (y) => Math.round(H - (y - view[1]) * sc);
const cols = [];
for (let x = X(+a); x <= X(+b); x++) {
  let k = 0, t = 0;
  for (let y = Y(+yt); y <= Y(+yb); y++) { t++; const i = (y * W + x) * 4; if (d[i] + d[i + 1] + d[i + 2] < 560) k++; }
  if (k / t >= +th) cols.push(x);
}
const runs = []; for (const x of cols) { const r = runs.at(-1); if (r && x - r[1] <= 2) r[1] = x; else runs.push([x, x]); }
console.log(runs.map(([p, q]) => ((p + q) / 2 / sc + view[0]).toFixed(1)).join(' '));
// 가로 변(점선): 위·아래
const rows = [];
for (let y = Y(+yt + 10); y <= Y(+yb - 10); y++) {
  let k = 0, t = 0;
  for (let x = X(+a); x <= X(+b); x++) { t++; const i = (y * W + x) * 4; if (d[i] + d[i + 1] + d[i + 2] < 560) k++; }
  rows.push([y, k / t]);
}
const top = rows.filter(([, r]) => r > 0.15).map(([y]) => ((H - y) / sc + view[1]).toFixed(1));
console.log('가로선 후보 y:', [...new Set(top)].join(' '));
