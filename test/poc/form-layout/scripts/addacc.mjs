// node scripts/addacc.mjs <root> <line/ins> <쪽> disease=x,y,w,h injury=x,y,w,h [traffic=x,y,w,h]
// 칸(왼쪽 아래 x,y, 폭 w, 높이 h)마다 claim.accident_type 체크 항목을 붙인다(acctype.mjs 와 같은 배치: 칸 가운데, 크기 0.85).
// MAXSIZE(기본 10pt): 큰 좌표계 스캔 양식은 키운다. traffic 을 주지 않으면 injury 칸을 쓴다(교통사고는 재해·상해).
import fs from 'node:fs';
const [, , root, key, page, ...specs] = process.argv;
const box = Object.fromEntries(specs.map((s) => { const [k, v] = s.split('='); const [x, y, w, h] = v.split(',').map(Number); return [k, { x, y, w, h: h || w }]; }));
box.traffic ??= box.injury;
if (!box.disease || !box.injury) throw new Error('disease·injury 칸이 필요하다');
const file = `${root}/data/claim-forms/${key}/v1.json`;
let s = fs.readFileSync(file, 'utf8');
if (s.includes('"claim.accident_type"')) throw new Error(`${key}: 이미 있음`);
const r1 = (v) => Math.round(v * 10) / 10;
const add = ['disease', 'injury', 'traffic'].map((value) => {
  const b = box[value];
  const sz = r1(Math.min(Number(process.env.MAXSIZE ?? 10), Math.min(b.w, b.h) * 0.85));
  return { source: 'claim.accident_type', kind: 'check', page: +page, x: r1(b.x + (b.w - sz) / 2), y: r1(b.y + b.h / 2 - 0.525 * sz), value, size: sz };
});
const fmt = (it) => '    ' + JSON.stringify(it).replace(/":/g, '": ').replace(/,"/g, ', "').replace(/^\{/, '{ ').replace(/\}$/, ' }');
const i = s.lastIndexOf('\n  ]');
s = s.slice(0, i) + ',\n' + add.map(fmt).join(',\n') + s.slice(i);
JSON.parse(s);
fs.writeFileSync(file, s);
console.log(key, add.map((a) => `${a.value}@${a.x},${a.y}`).join(' '));
