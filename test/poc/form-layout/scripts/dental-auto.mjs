// 치과치료확인서 명세(specs/dental/<code>.txt)에 글자 위치로 찾을 수 있는 칸을 자동으로 덧붙인다.
//   node scripts/dental-auto.mjs <specs/dental 디렉터리> <원본 PDF 디렉터리>
// - 결손부위 치아번호(FDI 11~48·51~85): 같은 번호 중 가장 위(첫 치식표)에 있는 글자 위 → field.missing_teeth(_primary) 체크
// - 칸 이름 + 여백 위치에 값: 환자등록번호·연락처·병원명·요양기관번호·병원 전화·주소·의사 성명·면허번호·작성일
// 글자 레이어가 없는 스캔 양식은 건너뛴다(손으로 잼). 이미 있는 자동 구역은 지우고 다시 쓴다.
import fs from 'node:fs';
import path from 'node:path';
import { openPdf } from './pdf.mjs';

const [, , specDir, pdfDir] = process.argv;
const PERM = new Set([18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28, 48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38].map(String));
const PRIM = new Set([55, 54, 53, 52, 51, 61, 62, 63, 64, 65, 85, 84, 83, 82, 81, 71, 72, 73, 74, 75].map(String));
// 결손 치식표가 없고 아래 '작성 시 참조'에 번호 목록만 있는 양식(그 목록을 치식표로 잡으면 안 됨)
const NO_CHART = new Set(['kb_insurance']);
const MARK = '# --- 자동(dental-auto.mjs) ---';
// [정규식, source, 어느 것(top = 가장 위, bottom = 가장 아래)]
const LABELS = [
  [/^(환자등록번호|병록번호)$/, 'field.patient_chart_no', 'top'],
  [/^(병\(?의\)?원명|의료기관명|요양기관명|병원명|기관명)$/, 'field.hospital_name', 'bottom'],
  [/^(요양기관번호|요양기관기호|사업자등록번호|사업자번호)$/, 'field.hospital_reg_no', 'bottom'],
  [/^(의사성명|의사 성명|담당의사|의사명|담당의)$/, 'field.doctor_name', 'bottom'],
  [/^(면허번호|의사면허번호)$/, 'field.doctor_license_no', 'bottom'],
  [/^(작성일|작성일자|발행일|발급일)$/, 'field.written_date', 'bottom'],
  [/^(주소|소재지|병원주소)$/, 'field.hospital_address', 'bottom'],
];
const r1 = (n) => Math.round(n * 10) / 10;

for (const f of fs.readdirSync(specDir).filter((x) => x.endsWith('.txt'))) {
  const file = path.join(specDir, f);
  const text = fs.readFileSync(file, 'utf8').split(MARK)[0].trimEnd();
  const [, , pdfName] = text.split('\n')[0].split(/\s+/);
  const pages = [...text.matchAll(/^(\d+) /gm)].map((m) => Number(m[1]));
  const pageNo = pages.length ? Math.max(...pages) : 1;
  const doc = await openPdf(path.join(pdfDir, pdfName));
  const page = await doc.getPage(pageNo);
  const [x0, y0] = [page.view[0], page.view[1]];
  const items = (await page.getTextContent()).items
    .map((it) => ({ s: it.str?.replace(/\s+/g, ' ').trim() ?? '', x: it.transform[4] - x0, y: it.transform[5] - y0, w: it.width }))
    .filter((it) => it.s);
  const out = [];
  const noChart = NO_CHART.has(f.replace(/.txt$/, ''));
  for (const [set, src] of noChart ? [] : [[PERM, 'field.missing_teeth'], [PRIM, 'field.missing_teeth_primary']]) {
    const top = new Map();
    for (const it of items) if (set.has(it.s) && (!top.has(it.s) || it.y > top.get(it.s).y)) top.set(it.s, it);
    // 치식표가 아닌 우연한 숫자(쪽수 등)를 피하려고 번호 절반 이상이 있을 때만
    if (top.size >= set.size / 2)
      for (const [n, it] of top) out.push(`${pageNo} ${r1(it.x + it.w / 2 - 3)} ${r1(it.y)} ${src} c size=8 value=${n}`);
  }
  const compact = items.map((it) => ({ ...it, k: it.s.replace(/\s/g, '') }));
  for (const [re, src, which] of LABELS) {
    if (text.includes(` ${src} `) || text.includes(` ${src}\n`)) continue;
    const hits = compact.filter((it) => re.test(it.k) || re.test(it.s));
    if (!hits.length) continue;
    const it = hits.reduce((a, b) => ((which === 'top' ? b.y > a.y : b.y < a.y) ? b : a));
    out.push(`${pageNo} ${r1(it.x + it.w + 6)} ${r1(it.y)} ${src} size=8`);
  }
  // 환자 연락처: 첫 치식표보다 위에 있는 전화번호·연락처 칸
  const chartTop = noChart ? Infinity : Math.max(-1, ...items.filter((it) => PERM.has(it.s)).map((it) => it.y));
  const phone = compact.filter((it) => /^(전화번호|연락처|휴대폰)$/.test(it.k) && it.y > chartTop).sort((a, b) => b.y - a.y)[0];
  if (phone && !text.includes('party.insured.phone')) out.push(`${pageNo} ${r1(phone.x + phone.w + 6)} ${r1(phone.y)} party.insured.phone size=8`);
  // 병원 전화: 치식표 아래에서 가장 아래 전화번호
  const hp = compact.filter((it) => /^(전화번호|연락처|전화)$/.test(it.k) && it.y < chartTop).sort((a, b) => a.y - b.y)[0];
  if (hp) out.push(`${pageNo} ${r1(hp.x + hp.w + 6)} ${r1(hp.y)} field.hospital_phone size=8`);
  fs.writeFileSync(file, `${text}\n${MARK}\n${out.join('\n')}\n`);
  console.log(`${f}\t${out.length}칸`);
}
