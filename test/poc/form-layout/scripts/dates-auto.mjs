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
import { openPdf } from './pdf.mjs';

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

const MANUAL = JSON.parse(fs.readFileSync(new URL('./dates-manual.json', import.meta.url), 'utf8'));
const DIGIT = 5.2;
const before = (markX, chars) => Math.round((markX - chars * DIGIT - 2) * 10) / 10;
const ACCIDENT = /(사고|발병|일\s*시)/;
const NOT_ACCIDENT = /(녹취|발송|접수|발급)/;
const WRITTEN = /(작성일|청구\s*일|신청일)/;

const BLANK_LABEL = /^(사고\(?발병\)?일시?|사고일시|발생일시|사고일\(발병일\)|사고\(발병\)일):?$/;
/** 1·2쪽에서 라벨 바로 오른쪽 빈칸(같은 줄 다음 글자 앞까지) */
async function blankAfter(pdf, re) {
  const doc = await openPdf(pdf);
  for (let n = 1; n <= Math.min(2, doc.numPages); n++) {
    const page = await doc.getPage(n);
    const [x0, y0] = page.view;
    const items = (await page.getTextContent()).items
      .filter((i) => i.str?.trim())
      .map((i) => ({ s: i.str.trim(), x: i.transform[4] - x0, y: i.transform[5] - y0, w: i.width }));
    // "사고 ( 발병 ) 일"처럼 조각난 라벨은 같은 줄 연속 조각을 이어 본다(공백 무시)
    for (let i = 0; i < items.length; i++) {
      const row = items.filter((t) => Math.abs(t.y - items[i].y) < 3 && t.x >= items[i].x).sort((a, b) => a.x - b.x);
      let text = '';
      for (let k = 0; k < Math.min(row.length, 6); k++) {
        text += row[k].s.replace(/\s+/g, '');
        if (!re.test(text)) continue;
        const end = row[k].x + row[k].w;
        const next = row[k + 1];
        const x = Math.round((end + 8) * 10) / 10;
        const w = next ? Math.round(next.x - x - 4) : 120;
        if (w < 40) break;
        return { page: n, x, y: Math.round(row[0].y * 10) / 10, w: Math.min(w, 160), label: text };
      }
    }
  }
  return null;
}

const report = [];
for (const line of ['life', 'non_life']) {
  for (const ins of fs.readdirSync(path.join(root, 'data/claim-forms', line))) {
    const file = path.join(root, 'data/claim-forms', line, ins, 'v1.json');
    const l = JSON.parse(fs.readFileSync(file, 'utf8'));
    const pdf = bySha.get(l.basePdf.sha256);
    if (!pdf) continue;
    const found = (await scan(pdf)).filter((d) => d.page <= 2);
    const has = (s) => l.fieldMap.some((it) => it.source?.startsWith(s));
    const add = [];
    const place = (d, src, timeSrc) => {
      const yy = d.prefix20X !== null || /2\s?0$/.test(d.label);
      add.push({ source: `${src}.${yy ? 'yy' : 'year'}`, kind: 'text', page: d.page, x: before(d.yearX, yy ? 2 : 4), y: d.y });
      add.push({ source: `${src}.month`, kind: 'text', page: d.page, x: before(d.monthX, 2), y: d.y });
      add.push({ source: `${src}.day`, kind: 'text', page: d.page, x: before(d.dayX, 2), y: d.y });
      if (timeSrc && d.hourX !== null)
        add.push({ source: `${timeSrc}.hour`, kind: 'text', page: d.page, x: before(d.hourX, 2), y: d.y });
    };
    const acc = found.find((d) => ACCIDENT.test(d.label) && !NOT_ACCIDENT.test(d.label));
    const wr = found.find((d) => WRITTEN.test(d.label));
    if (acc && !has('field.accident_date')) place(acc, 'field.accident_date', 'field.accident_time');
    // "년 월 일"이 인쇄되지 않은 칸: 라벨 오른쪽 빈칸에 날짜 통째로(다음 글자 앞까지)
    let blank = null;
    const manualAcc = (MANUAL[`${line}/${ins}`] ?? []).some((it) => it.source.startsWith('field.accident_date'));
    if (!acc && !manualAcc && !has('field.accident_date')) {
      blank = await blankAfter(pdf, BLANK_LABEL);
      if (blank) add.push({ source: 'field.accident_date', kind: 'text', page: blank.page, x: blank.x, y: blank.y, w: blank.w });
    }
    if (wr && !has('claim.written_date')) place(wr, 'claim.written_date');
    // 격자로 잰 좌표(스캔·칸 나눔 양식)
    for (const it of MANUAL[`${line}/${ins}`] ?? [])
      if (!l.fieldMap.some((x) => x.source === it.source) && !add.some((x) => x.source === it.source)) add.push(it);
    report.push(`${line}/${ins}: 사고일 ${acc ? `«${acc.label}»` : blank ? `빈칸 «${blank.label}»` : '못 찾음'} · 작성일 ${wr ? `«${wr.label}»` : '못 찾음'}`);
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
