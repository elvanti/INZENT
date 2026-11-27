// 쪽의 글자를 같은 줄(y)끼리 묶어 "y: [x]글자 [x]글자" 로 출력한다(표의 줄·칸 위치 잡기용).
//   node scripts/rows.mjs <pdf> [쪽] [ymin] [ymax]
import { openPdf } from './pdf.mjs';

const [, , file, pageArg = '1', ymin = '0', ymax = '2000'] = process.argv;
const doc = await openPdf(file);
const page = await doc.getPage(Number(pageArg));
const [x0, y0] = [page.view[0], page.view[1]];
const rows = new Map();
for (const it of (await page.getTextContent()).items) {
  const s = it.str?.replace(/\s+/g, ' ').trim();
  if (!s) continue;
  const x = Math.round(it.transform[4] - x0);
  const y = Math.round(it.transform[5] - y0);
  if (y < Number(ymin) || y > Number(ymax)) continue;
  const key = [...rows.keys()].find((k) => Math.abs(k - y) <= 2) ?? y;
  if (!rows.has(key)) rows.set(key, []);
  rows.get(key).push([x, s]);
}
for (const y of [...rows.keys()].sort((a, b) => b - a))
  console.log(`${y}: ${rows.get(y).sort((a, b) => a[0] - b[0]).map(([x, s]) => `[${x}]${s}`).join(' ')}`);
