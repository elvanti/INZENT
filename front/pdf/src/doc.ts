import { PDFDocument, type PDFFont } from 'pdf-lib';
import { fontkit as patched, type Fontkit } from './fontkit';

/** 결정적 출력(같은 입력 → 같은 바이트, Node·브라우저 동일)을 위한 고정 메타데이터. */
export const FIXED_DATE = new Date('2026-01-01T00:00:00Z');
export interface PdfMeta {
  title?: string;
  producer?: string;
}

export function fixMeta(doc: PDFDocument, meta: PdfMeta = {}): void {
  doc.setTitle(meta.title ?? 'bozone');
  doc.setProducer(meta.producer ?? 'bozone-pdf');
  doc.setCreator(meta.producer ?? 'bozone-pdf');
  doc.setCreationDate(FIXED_DATE);
  doc.setModificationDate(FIXED_DATE);
}

/** 한글 폰트 임베드(항상 서브셋 — 전체 임베드는 수 MB이고 pdf.js 폭 계산 결함이 있다, PoC 3-2·3-4). */
export async function embedKoreanFont(
  doc: PDFDocument,
  fontBytes: Uint8Array,
  fk: Fontkit = patched,
): Promise<PDFFont> {
  doc.registerFontkit(fk);
  return doc.embedFont(fontBytes, { subset: true });
}

export async function saveDeterministic(doc: PDFDocument, meta?: PdfMeta): Promise<Uint8Array> {
  fixMeta(doc, meta);
  return doc.save({ useObjectStreams: true });
}
