// 심평원 PDF 열기(features/disclosure/pdf): 잠금 해제·오류 구분. 실제 의료 기록은 저장소에 넣을 수 없어 합성 PDF 로 확인한다.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { PdfOpenError, readPdfPages, type PdfJsLike } from '../src/features/disclosure/pdf';
import { makePdf } from './fixtures/make-pdf';

const lib = pdfjs as unknown as PdfJsLike;
const texts = (pages: Awaited<ReturnType<typeof readPdfPages>>) => pages.flatMap((p) => p.items.map((i) => i.str));
const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return 'OK';
  } catch (e) {
    return e instanceof PdfOpenError ? e.code : String(e);
  }
};

describe('심평원 PDF 열기', () => {
  it('잠기지 않은 PDF 는 그냥 연다(비밀번호를 줘도 됨)', async () => {
    const bytes = makePdf('HELLO HIRA');
    expect(texts(await readPdfPages(lib, bytes))).toContain('HELLO HIRA');
    expect(texts(await readPdfPages(lib, bytes, '900101'))).toContain('HELLO HIRA');
  });

  it('잠긴 PDF: 비밀번호 없음 / 틀림 / 맞음', async () => {
    const bytes = makePdf('LOCKED 123', '900101');
    expect(await codeOf(readPdfPages(lib, bytes))).toBe('NEED_PASSWORD');
    expect(await codeOf(readPdfPages(lib, bytes, '000000'))).toBe('WRONG_PASSWORD');
    expect(texts(await readPdfPages(lib, bytes, '900101'))).toContain('LOCKED 123');
  });

  it('PDF 가 아니면 NOT_PDF, 넘긴 바이트는 망가뜨리지 않는다', async () => {
    expect(await codeOf(readPdfPages(lib, new TextEncoder().encode('not a pdf')))).toBe('NOT_PDF');
    const bytes = makePdf('AGAIN', '1234');
    await codeOf(readPdfPages(lib, bytes, 'x'));
    expect(texts(await readPdfPages(lib, bytes, '1234'))).toContain('AGAIN');
  });
});
