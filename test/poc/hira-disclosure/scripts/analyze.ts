// 사용: npm run analyze -- <pdf...> [--password 900101] [--ref 2026-01-16] [--dump]
// PDF 를 읽어 종류를 판별하고 알릴의무 판정 결과를 출력한다. 결과 파일은 out/ 에 남긴다(git 제외).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  HIRA_DOC_LABEL,
  evaluateDisclosure,
  formatDisclosureReport,
  mergeHiraDocuments,
  parseHiraDocument,
} from '@bozone/shared';
import { readPdfPages, type PdfJsLike } from '../src/lib/pdf';

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const password = opt('--password');
const ref = opt('--ref');
const dump = args.includes('--dump');
const files = args.filter((a) => !a.startsWith('--'));
if (files.length === 0) {
  console.error('PDF 파일을 하나 이상 주세요.');
  process.exit(1);
}

const docs = [];
for (const f of files) {
  const pages = await readPdfPages(pdfjs as unknown as PdfJsLike, new Uint8Array(readFileSync(f)), password);
  const doc = parseHiraDocument(pages, basename(f));
  docs.push(doc);
  const n = doc.basic.length + doc.detail.length + doc.prescriptions.length + doc.summary.length;
  console.log(`${basename(f)} → ${HIRA_DOC_LABEL[doc.kind]} (${pages.length}쪽, ${n}줄, 출력일 ${doc.printedOn})`);
  for (const w of doc.warnings) console.log('  ! ' + w);
}
const history = mergeHiraDocuments(docs);
mkdirSync('out', { recursive: true });
if (dump) writeFileSync('out/history.json', JSON.stringify(history, null, 2));
const report = evaluateDisclosure(history, { referenceDate: ref });
const text = formatDisclosureReport(report);
writeFileSync('out/report.json', JSON.stringify(report, null, 2));
writeFileSync('out/report.txt', text);
console.log('');
console.log(text);
