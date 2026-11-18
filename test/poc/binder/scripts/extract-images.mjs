// 원본 "바른지사 증권 바인더 속지.html" 안의 base64 사진을 src/img/*.jpg 로 꺼낸다.
// 사용: npm run images -- "<원본 html 경로>"
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const MAP = { img_p2_family: 'cover', img_p5_doctor: 'doctor', img_p1_card1: 'card1', img_p1_card2: 'card2', img_p1_card3: 'card3', img_p1_card4: 'card4' };

const file = process.argv[2];
if (!file) {
  console.error('원본 HTML 경로를 넣어 주세요: npm run images -- "<경로>"');
  process.exit(1);
}
const html = readFileSync(file, 'utf8');
const out = new URL('../src/img/', import.meta.url);
mkdirSync(out, { recursive: true });

let n = 0;
for (const [id, name] of Object.entries(MAP)) {
  const m = html.match(new RegExp(`<img id="${id}"[^>]*?src="data:image/jpeg;base64,([A-Za-z0-9+/=]+)"`));
  if (!m) {
    console.warn(`없음: ${id}`);
    continue;
  }
  writeFileSync(new URL(`${name}.jpg`, out), Buffer.from(m[1], 'base64'));
  n++;
}
console.log(`${n}/${Object.keys(MAP).length}장 저장 → src/img/`);
