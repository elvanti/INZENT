import { readFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { decodePDFRawStream, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, rgb } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { embedKoreanFont, saveDeterministic, type OverlayField } from '../src';
import { unpatchedFontkit } from '../src/fontkit';

export const FIX = (f: string) => new URL(`./fixtures/${f}`, import.meta.url);
export const FONT = new Uint8Array(readFileSync(FIX('NotoSansKR-fixture.ttf')));
export const fontkit = unpatchedFontkit; // 원본 폰트 파싱용(파싱에는 버그 없음)

/** 칸이 있는 A4 샘플 양식(실제 보험사 양식 대체, PoC buildSampleForm과 같은 역할). */
export async function sampleForm(): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const page = doc.addPage([595.28, 841.89]);
  const font = await embedKoreanFont(doc, FONT);
  page.drawText('보험금 청구서', { x: 220, y: 790, size: 20, font });
  const rows = ['피보험자 성명', '주민등록번호', '연락처', '주소', '사고경위', '청구금액'];
  rows.forEach((label, i) => {
    const y = 720 - i * 60;
    page.drawRectangle({ x: 40, y, width: 515, height: 44, borderColor: rgb(0.4, 0.4, 0.4), borderWidth: 1 });
    page.drawText(label, { x: 48, y: y + 16, size: 11, font });
  });
  ['질병', '상해', '교통사고'].forEach((l, i) => {
    page.drawRectangle({ x: 48 + i * 120, y: 330, width: 12, height: 12, borderColor: rgb(0, 0, 0), borderWidth: 1 });
    page.drawText(l, { x: 66 + i * 120, y: 331, size: 11, font });
  });
  page.drawText('서명', { x: 360, y: 250, size: 11, font });
  return saveDeterministic(doc, { title: 'sample form' });
}

/** 서명 흉내 PNG(수식 곡선, 투명 배경) */
export function signaturePng(w = 240, h = 80): Uint8Array {
  const png = new PNG({ width: w, height: h });
  for (let x = 4; x < w - 4; x++) {
    const y = Math.round(h / 2 + Math.sin(x / 14) * (h / 3) * Math.cos(x / 53));
    for (let d = -2; d <= 2; d++) {
      const i = ((y + d) * w + x) * 4;
      png.data[i] = 20;
      png.data[i + 1] = 30;
      png.data[i + 2] = 90;
      png.data[i + 3] = 255;
    }
  }
  return new Uint8Array(PNG.sync.write(png));
}

export const DUMMY = { name: '김가나다', rrn: '900101-1234567', phone: '010-1234-5678', rare: '똠 뷁 쒦', address: '서울특별시 강남구 테헤란로 123 아파트 101동 1203호', detail: '교통사고 상해 진단 입원 치료기간 2026-01-02 ~ 2026-01-09 수술 확인 본인 배우자 자녀 부모 대리인 관계 위임 동의 개인정보 수집 이용 제공', amount: '1,234,567원' };
export function sampleFields(sig: Uint8Array): OverlayField[] {
  return [
    { kind: 'text', page: 0, x: 160, y: 736, text: DUMMY.name, size: 12 },
    { kind: 'text', page: 0, x: 160, y: 676, text: DUMMY.rrn, size: 12 },
    { kind: 'text', page: 0, x: 160, y: 616, text: `${DUMMY.phone} ${DUMMY.rare}`, size: 12 },
    { kind: 'text', page: 0, x: 160, y: 556, text: DUMMY.address, size: 12, minSize: 8, maxWidth: 380, maxLines: 1 },
    { kind: 'text', page: 0, x: 160, y: 504, text: DUMMY.detail, size: 10, minSize: 7, maxWidth: 380, maxLines: 2, lineHeight: 12 },
    { kind: 'text', page: 0, x: 160, y: 436, text: DUMMY.amount, size: 12 },
    { kind: 'check', page: 0, x: 49, y: 331, size: 10, checked: false },
    { kind: 'check', page: 0, x: 169, y: 331, size: 10, checked: true },
    { kind: 'check', page: 0, x: 289, y: 331, size: 10, checked: true },
    { kind: 'image', page: 0, x: 400, y: 230, width: 120, height: 40, png: sig },
  ];
}

/** 출력 PDF에 임베드된 TrueType(FontFile2)들을 꺼낸다 */
export async function embeddedFonts(pdf: Uint8Array): Promise<Uint8Array[]> {
  const doc = await PDFDocument.load(pdf);
  const out: Uint8Array[] = [];
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict) || obj.get(PDFName.of('Type')) !== PDFName.of('FontDescriptor')) continue;
    const ref = obj.get(PDFName.of('FontFile2'));
    const s = ref instanceof PDFRef ? doc.context.lookup(ref) : undefined;
    if (s instanceof PDFRawStream) out.push(decodePDFRawStream(s).decode());
  }
  return out;
}

/** 오버레이가 새로 넣은 폰트만(양식 PDF에서 그대로 복사된 폰트 스트림은 제외) */
export async function overlayFonts(out: Uint8Array, template: Uint8Array): Promise<Uint8Array[]> {
  const t = (await embeddedFonts(template)).map((b) => Buffer.from(b));
  return (await embeddedFonts(out)).filter((b) => !t.some((x) => x.equals(Buffer.from(b))));
}

/**
 * 원본 폰트에서 texts가 쓰는 글리프 윤곽 중, 서브셋 폰트에 그대로 없는 것의 수(0이어야 정상).
 * 서브셋이 깨져 글리프를 읽을 수조차 없으면 그 글리프는 없는 것으로 센다.
 */
export function missingGlyphOutlines(subsetBytes: Uint8Array, texts: string[]): { missing: number; total: number } {
  const orig = fontkit.create(Buffer.from(FONT));
  const want = new Set<number>();
  for (const t of texts) for (const g of orig.layout(t).glyphs) want.add(g.id);
  const have = new Set<string>();
  try {
    const sub = fontkit.create(Buffer.from(subsetBytes));
    for (let g = 0; g < sub.numGlyphs; g++) {
      try {
        have.add(sub.getGlyph(g).path.toSVG());
      } catch {
        /* 깨진 글리프 */
      }
    }
  } catch {
    /* 폰트 자체가 깨짐 */
  }
  let missing = 0;
  for (const id of want) {
    const svg = orig.getGlyph(id).path.toSVG();
    if (svg && !have.has(svg)) missing++;
  }
  return { missing, total: want.size };
}

export async function renderPng(pdf: Uint8Array, scale = 1.5, pageNo = 1): Promise<PNG> {
  const doc = await pdfjs.getDocument({ data: pdf.slice(), verbosity: 0 }).promise;
  const page = await doc.getPage(pageNo);
  const vp = page.getViewport({ scale });
  const canvas = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas: canvas as unknown as HTMLCanvasElement, canvasContext: ctx as unknown as CanvasRenderingContext2D, viewport: vp }).promise;
  await doc.cleanup();
  return PNG.sync.read(canvas.toBuffer('image/png'));
}

export function diffRatio(a: PNG, b: PNG): number {
  if (a.width !== b.width || a.height !== b.height) return 1;
  return pixelmatch(a.data, b.data, null, a.width, a.height, { threshold: 0.1 }) / (a.width * a.height);
}
