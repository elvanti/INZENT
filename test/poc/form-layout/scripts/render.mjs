// 청구서 한 쪽을 PNG 로 그린다: 좌표 격자(pt, 왼쪽 아래 원점) + 배치 파일의 칸(빨간 상자·이름).
//   node scripts/render.mjs <pdf> <쪽> <out.png> [layout.json] [x0,y0,x1,y1 확대 영역(pt)]
// 격자: 10pt 옅은 선, 50pt 진한 선과 숫자. 스캔 양식은 이 격자로 칸 위치를 잰다.
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { openPdf } from './pdf.mjs';

const [, , file, pageArg, out, layoutFile, crop] = process.argv;
if (!file || !pageArg || !out) {
  console.error('사용: node scripts/render.mjs <pdf> <쪽> <out.png> [layout.json|-] [x0,y0,x1,y1]');
  process.exit(2);
}
const n = Number(pageArg);
const doc = await openPdf(file);
const page = await doc.getPage(n);
const base = page.getViewport({ scale: 1 });
const [W, H] = [base.width, base.height];
const [cx0, cy0, cx1, cy1] = crop ? crop.split(',').map(Number) : [0, 0, W, H];
// 확대 영역이 작을수록 크게 그린다(긴 변 약 1600px)
const scale = 1600 / Math.max(cx1 - cx0, cy1 - cy0);
const vp = page.getViewport({ scale });
const full = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
const fctx = full.getContext('2d');
fctx.fillStyle = '#fff';
fctx.fillRect(0, 0, full.width, full.height);
await page.render({ canvas: full, canvasContext: fctx, viewport: vp }).promise;

// pt(왼쪽 아래 원점) → 확대 캔버스 px
const px = (x) => (x - cx0) * scale;
const py = (y) => (cy1 - y) * scale;
const c = createCanvas(Math.ceil((cx1 - cx0) * scale), Math.ceil((cy1 - cy0) * scale));
const ctx = c.getContext('2d');
ctx.drawImage(full, -cx0 * scale, -(H - cy1) * scale);

const step = cx1 - cx0 > 300 ? 50 : 10;
ctx.font = '13px sans-serif';
for (let x = Math.ceil(cx0 / 10) * 10; x <= cx1; x += 10) {
  const major = x % step === 0;
  if (!major && step === 50) continue;
  ctx.strokeStyle = major ? 'rgba(0,120,255,0.55)' : 'rgba(0,120,255,0.18)';
  ctx.beginPath();
  ctx.moveTo(px(x), 0);
  ctx.lineTo(px(x), c.height);
  ctx.stroke();
  if (major) {
    ctx.fillStyle = 'rgb(0,90,220)';
    ctx.fillText(String(x), px(x) + 2, 12);
  }
}
for (let y = Math.ceil(cy0 / 10) * 10; y <= cy1; y += 10) {
  const major = y % step === 0;
  if (!major && step === 50) continue;
  ctx.strokeStyle = major ? 'rgba(0,120,255,0.55)' : 'rgba(0,120,255,0.18)';
  ctx.beginPath();
  ctx.moveTo(0, py(y));
  ctx.lineTo(c.width, py(y));
  ctx.stroke();
  if (major) {
    ctx.fillStyle = 'rgb(0,90,220)';
    ctx.fillText(String(y), 2, py(y) - 2);
  }
}

if (layoutFile && layoutFile !== '-') {
  const layout = JSON.parse(fs.readFileSync(layoutFile, 'utf8'));
  ctx.font = 'bold 12px sans-serif';
  // 표(table) 항목은 줄×칸으로 펼쳐 칸마다 상자로 그린다(줄 번호·칸 이름 표시)
  const items = layout.fieldMap.flatMap((f) =>
    f.kind === 'table'
      ? f.rows.flatMap((y, r) =>
          f.columns.map((c) => ({ source: `${f.source}[${r + 1}].${c.key}`, kind: c.kind ?? 'text', page: f.page, x: c.x, y: y + (c.dy ?? 0), w: c.w ?? 40, size: f.size ?? 8, value: c.value })),
        )
      : [f],
  );
  for (const it of items.filter((f) => f.page === n)) {
    const size = it.size ?? 10;
    const w = it.kind === 'check' ? size : it.kind === 'signature' ? (it.w ?? 60) : (it.w ?? 80);
    const h = it.kind === 'signature' ? size * 2 : size;
    ctx.strokeStyle = 'rgba(230,0,0,0.9)';
    ctx.lineWidth = 2;
    ctx.strokeRect(px(it.x), py(it.y + h), w * scale, h * scale);
    ctx.fillStyle = 'rgb(200,0,0)';
    const tag = it.source.replace(/^(field|party)\./, '') + (it.value ? `=${it.value}` : '') + (it.cells ? `[${it.cells}]` : '');
    ctx.fillText(tag, px(it.x), py(it.y + h) - 3);
  }
}
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, c.toBuffer('image/png'));
console.log(`${out} (${c.width}x${c.height}, 쪽 ${Math.round(W)}x${Math.round(H)}pt)`);
