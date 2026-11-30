// node _row.mjs <pdf> <쪽> <y> [x0] [x1] — 그 줄(y-4..y+12)의 글자와 체크칸(그림 네모 findBox + 진한 화소 정사각형 덩어리)
import { openPdf } from './pdf.mjs';
import { findBox, render } from './acctype.mjs';

const [file, n, ys, xa = '0', xb = '620'] = process.argv.slice(2);
const y = +ys;
const doc = await openPdf(file);
const page = await doc.getPage(+n);
const [vx, vy] = page.view;
for (const it of (await page.getTextContent()).items) {
  const ty = it.transform[5] - vy;
  const tx = it.transform[4] - vx;
  if (it.str?.trim() && Math.abs(ty - y) <= 5 && tx >= +xa && tx <= +xb) console.log(`  글자 x${tx.toFixed(1)} y${ty.toFixed(1)} w${it.width.toFixed(1)} fs${Math.abs(it.transform[0]).toFixed(1)} ${JSON.stringify(it.str)}`);
}
const img = await render(page);
const boxes = [];
for (let x = +xa; x < +xb; x += 5) {
  const b = findBox(img, x, x + 18, y - 4, y + 12, x + 9);
  if (b && !boxes.some((o) => Math.abs(o.x - b.x) < 3)) boxes.push(b);
}
for (const b of boxes.sort((a, c) => a.x - c.x)) console.log(`  칸 x${b.x.toFixed(1)} y${b.y.toFixed(1)} w${b.w.toFixed(1)} h${(b.h ?? b.w).toFixed(1)}`);
// 글자 □(작은 정사각형): 진한 화소 세로 열 덩어리 중 폭 2.5~9pt, 높이 비슷한 것
const { d, W, H, sc, view } = img;
const X = (px) => view[0] + px / sc;
const Y = (py) => view[1] + (H - py) / sc;
const y0 = Math.round(H - (y + 12 - view[1]) * sc);
const y1 = Math.round(H - (y - 4 - view[1]) * sc);
const dark = (px, py) => {
  const i = (py * W + px) * 4;
  return d[i] < 120 && d[i + 1] < 120 && d[i + 2] < 120;
};
const sq = [];
for (let px = Math.round((+xa - view[0]) * sc); px < Math.round((+xb - view[0]) * sc); px++) {
  // 세로 변 후보: 이 열에서 연속 진한 화소 길이
  let run = 0, best = 0, end = 0;
  for (let py = y0; py < y1; py++) {
    if (dark(px, py)) { run++; if (run > best) { best = run; end = py; } } else run = 0;
  }
  const h = best / sc;
  if (h < 2.5 || h > 9) continue;
  // 오른쪽 같은 높이의 세로 변 찾기(폭 2.5~9pt), 위·아래 변이 이어져야
  for (let w = Math.round(2.5 * sc); w <= Math.round(9 * sc); w++) {
    const qx = px + w;
    let ok = true;
    for (let py = end - best + 1; py <= end; py++) if (!dark(qx, py) && !dark(qx - 1, py) && !dark(qx + 1, py)) { ok = false; break; }
    if (!ok) continue;
    let top = 0, bot = 0;
    for (let k = px; k <= qx; k++) { if (dark(k, end - best + 1) || dark(k, end - best + 2)) top++; if (dark(k, end) || dark(k, end - 1)) bot++; }
    if (top / (w + 1) > 0.85 && bot / (w + 1) > 0.85 && Math.abs(w / sc - h) < 1.5) {
      if (!sq.some((s) => Math.abs(s.x - X(px)) < 2)) sq.push({ x: X(px), y: Y(end), w: w / sc, h });
      break;
    }
  }
}
for (const s of sq) console.log(`  □ x${s.x.toFixed(1)} y${s.y.toFixed(1)} w${s.w.toFixed(1)} h${s.h.toFixed(1)}`);
