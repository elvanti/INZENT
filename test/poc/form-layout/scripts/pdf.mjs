// pdf.js 문서 열기(공통). 한글 CID 글꼴은 cMap·표준 글꼴 자료가 없으면 글자가 안 그려지고 추출도 안 된다.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const base = path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
// Node 에서는 URL 이 아니라 파일 경로를 준다(한글 폴더 이름이 퍼센트 인코딩되면 못 읽는다)
const dir = (d) => path.join(base, d).split(path.sep).join('/') + '/';
export const openPdf = (file) =>
  getDocument({
    data: new Uint8Array(fs.readFileSync(file)),
    verbosity: Number(process.env.PDF_VERBOSE ?? 0),
    cMapUrl: dir('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: dir('standard_fonts'),
    // Node 캔버스는 FontFace 를 못 써서 일부 CFF 글꼴이 안 그려진다 — 글리프를 경로로 그린다
    disableFontFace: true,
  }).promise;
