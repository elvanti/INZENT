// 청구서 PDF 쪽마다 글자 조각과 위치를 뽑는다(좌표 pt, 왼쪽 아래 원점 = front/pdf 오버레이 규약).
//   node scripts/extract.mjs <pdf> [쪽] [찾을 글자(정규식)]
// 쪽을 주지 않으면 모든 쪽. 글자가 없는 쪽(스캔 이미지)은 render.mjs 격자 이미지로 잰다.
import fs from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const [, , file, pageArg, pattern] = process.argv;
if (!file) {
  console.error('사용: node scripts/extract.mjs <pdf> [쪽] [정규식]');
  process.exit(2);
}
const re = pattern ? new RegExp(pattern) : null;
const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(file)), verbosity: 0 }).promise;
const pages = pageArg ? [Number(pageArg)] : Array.from({ length: doc.numPages }, (_, i) => i + 1);
for (const n of pages) {
  const page = await doc.getPage(n);
  const vp = page.getViewport({ scale: 1 });
  // 쪽 크기가 A4 가 아닌 경우(스캔 원본 해상도 등)에도 pt 로 맞추기 위해 view 기준 좌표를 쓴다.
  const [x0, y0] = [page.view[0], page.view[1]];
  console.log(`# page ${n} ${Math.round(vp.width)}x${Math.round(vp.height)}`);
  const { items } = await page.getTextContent();
  for (const it of items) {
    const s = it.str?.trim();
    if (!s || (re && !re.test(s))) continue;
    const [, , , d, e, f] = it.transform;
    const x = Math.round((e - x0) * 10) / 10;
    const y = Math.round((f - y0) * 10) / 10;
    console.log(`${n}\t${x}\t${y}\tw${Math.round(it.width)}\th${Math.round(Math.abs(d) || it.height)}\t${s}`);
  }
}
