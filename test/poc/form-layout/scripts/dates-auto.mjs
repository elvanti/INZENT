// 일반 청구서(생명·손해) 배치에 사고(발병)일·시각과 작성일을 자동으로 넣는다(2026-11-28).
//   node scripts/dates-auto.mjs <repo 루트> [--write]
// dates-scan 의 "년 월 일" 줄 중 1쪽의
//   사고: 라벨에 사고·발병·일시(녹취·발송·접수·발급 제외) → field.accident_date.(year|yy)/.month/.day, "시" 칸이 있으면 field.accident_time.hour
//   작성일: 라벨에 작성일·청구일·청구 일자·신청일 → claim.written_date.*
// "20" 이 인쇄된 칸은 뒤 두 자리(.yy). 글자는 "년·월·일·시" 글자 바로 왼쪽에 끝나게 둔다(9pt 숫자 폭 ≈ 5.2pt).
// 이미 그 source 가 있는 배치는 건드리지 않는다. 스캔 양식(글자 없음)은 대상 밖.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { scan } from './dates-scan.mjs';

const [, , root, flag] = process.argv;
const bySha = new Map();
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (p.endsWith('.pdf')) bySha.set(crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'), p);
  }
};
walk(path.join(root, 'data/claim-forms/_base'));

const DIGIT = 5.2;
const before = (markX, chars) => Math.round((markX - chars * DIGIT - 2) * 10) / 10;
const ACCIDENT = /(사고|발병|일\s*시)/;
const NOT_ACCIDENT = /(녹취|발송|접수|발급)/;
const WRITTEN = /(작성일|청구\s*일|신청일)/;

const report = [];
for (const line of ['life', 'non_life']) {
  for (const ins of fs.readdirSync(path.join(root, 'data/claim-forms', line))) {
    const file = path.join(root, 'data/claim-forms', line, ins, 'v1.json');
    const l = JSON.parse(fs.readFileSync(file, 'utf8'));
    const pdf = bySha.get(l.basePdf.sha256);
    if (!pdf) continue;
    const found = (await scan(pdf)).filter((d) => d.page === 1);
    const has = (s) => l.fieldMap.some((it) => it.source?.startsWith(s));
    const add = [];
    const place = (d, src, timeSrc) => {
      const yy = d.prefix20X !== null || /2\s?0$/.test(d.label);
      add.push({ source: `${src}.${yy ? 'yy' : 'year'}`, kind: 'text', page: 1, x: before(d.yearX, yy ? 2 : 4), y: d.y });
      add.push({ source: `${src}.month`, kind: 'text', page: 1, x: before(d.monthX, 2), y: d.y });
      add.push({ source: `${src}.day`, kind: 'text', page: 1, x: before(d.dayX, 2), y: d.y });
      if (timeSrc && d.hourX !== null)
        add.push({ source: `${timeSrc}.hour`, kind: 'text', page: 1, x: before(d.hourX, 2), y: d.y });
    };
    const acc = found.find((d) => ACCIDENT.test(d.label) && !NOT_ACCIDENT.test(d.label));
    const wr = found.find((d) => WRITTEN.test(d.label));
    if (acc && !has('field.accident_date')) place(acc, 'field.accident_date', 'field.accident_time');
    if (wr && !has('claim.written_date')) place(wr, 'claim.written_date');
    report.push(`${line}/${ins}: 사고일 ${acc ? `«${acc.label}»` : '못 찾음'} · 작성일 ${wr ? `«${wr.label}»` : '못 찾음'}`);
    if (flag === '--write' && add.length) {
      l.fieldMap.push(...add);
      // 다른 배치 파일과 같은 형식: 칸 하나를 한 줄로
      const items = l.fieldMap.map((it) => '    ' + JSON.stringify(it).replace(/":/g, '": ').replace(/,"/g, ', "').replace(/^\{/, '{ ').replace(/\}$/, ' }'));
      const head = JSON.stringify({ ...l, fieldMap: '__MAP__' }, null, 2);
      fs.writeFileSync(file, head.replace('"__MAP__"', `[\n${items.join(',\n')}\n  ]`) + '\n');
    }
  }
}
console.log(report.join('\n'));
