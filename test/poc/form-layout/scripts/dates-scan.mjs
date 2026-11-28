// 일반 청구서(생명·손해) 배치마다 원본 PDF 에서 "년 … 월 … 일" 이 있는 줄과 그 줄의 앞 글자(라벨)를 찾는다.
//   node scripts/dates-scan.mjs <repo 루트> [보험사] → JSON(줄마다 page, y, 년·월·일·시 x, 라벨, "20" 접두)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { openPdf } from './pdf.mjs';

const [, , root, only] = process.argv;
const bySha = new Map();
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (p.endsWith('.pdf')) bySha.set(crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'), p);
  }
};
walk(path.join(root, 'data/claim-forms/_base'));

export async function scan(pdf) {
  const doc = await openPdf(pdf);
  const out = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const [x0, y0] = page.view;
    const items = (await page.getTextContent()).items
      .filter((i) => i.str?.trim())
      .map((i) => ({ s: i.str.trim(), x: i.transform[4] - x0, y: i.transform[5] - y0, w: i.width }));
    // 글자 하나짜리 "년"·"월"·"일"(또는 "년"으로 끝나는 조각) 줄 단위로 묶는다
    // "일(" "일 (" "시경"처럼 괄호·꼬리가 붙은 조각도 그 글자 자리(조각 시작)로 본다
    const marks = items
      .filter((i) => /^(년|월|일|시)(\s*\(|경)?$/.test(i.s))
      .map((i) => ({ ...i, s: i.s[0] }));
    const lines = new Map();
    for (const m of marks) {
      const key = [...lines.keys()].find((y) => Math.abs(y - m.y) < 3) ?? m.y;
      lines.set(key, [...(lines.get(key) ?? []), m]);
    }
    for (const [y, ms] of lines) {
      ms.sort((a, b) => a.x - b.x);
      // 년 다음 월 다음 일 순서인 묶음
      for (let i = 0; i < ms.length; i++) {
        if (ms[i].s !== '년') continue;
        const mo = ms.slice(i + 1).find((m) => m.s === '월');
        const da = mo && ms.slice(ms.indexOf(mo) + 1).find((m) => m.s === '일');
        if (!mo || !da || da.x - ms[i].x > 220) continue;
        const hr = ms.slice(ms.indexOf(da) + 1).find((m) => m.s === '시' && m.x - da.x < 80);
        const left = items
          .filter((t) => Math.abs(t.y - y) < 6 && t.x < ms[i].x - 2)
          .sort((a, b) => b.x - a.x);
        const prefix20 = left[0] && /^20$/.test(left[0].s) ? left[0] : null;
        const label = left
          .filter((t) => !/^20$/.test(t.s))
          .slice(0, 3)
          .reverse()
          .map((t) => t.s)
          .join(' ');
        out.push({
          page: n,
          y: Math.round(y * 10) / 10,
          yearX: Math.round(ms[i].x),
          monthX: Math.round(mo.x),
          dayX: Math.round(da.x),
          hourX: hr ? Math.round(hr.x) : null,
          prefix20X: prefix20 ? Math.round(prefix20.x) : null,
          label,
        });
      }
    }
  }
  return out;
}

if (root && process.argv[1]?.endsWith('dates-scan.mjs')) {
  const res = {};
  for (const line of ['life', 'non_life']) {
    for (const ins of fs.readdirSync(path.join(root, 'data/claim-forms', line))) {
      if (only && ins !== only) continue;
      const l = JSON.parse(fs.readFileSync(path.join(root, 'data/claim-forms', line, ins, 'v1.json'), 'utf8'));
      const pdf = bySha.get(l.basePdf.sha256);
      res[`${line}/${ins}`] = pdf ? await scan(pdf) : 'PDF 없음';
    }
  }
  console.log(JSON.stringify(res, null, 1));
}
