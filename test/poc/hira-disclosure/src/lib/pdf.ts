// PDF 열기(암호 해제 포함) → 페이지별 글자 조각. 파일은 메모리에서만 다루고 어디에도 저장하지 않는다.
// pdf.js 모듈은 호출하는 쪽이 넘긴다(브라우저는 일반 빌드 + 워커, Node 는 legacy 빌드).
import type { PdfPageText } from '@bozone/shared';

/** pdf.js 중 여기서 쓰는 부분만. */
export interface PdfJsLike {
  getDocument(src: { data: Uint8Array; password?: string; isEvalSupported?: boolean }): {
    destroy(): Promise<void>;
    promise: Promise<{
      numPages: number;
      getPage(n: number): Promise<{
        getTextContent(): Promise<{ items: unknown[] }>;
      }>;
    }>;
  };
}

export type PdfOpenErrorCode = 'NEED_PASSWORD' | 'WRONG_PASSWORD' | 'NOT_PDF';

export class PdfOpenError extends Error {
  constructor(
    readonly code: PdfOpenErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'PdfOpenError';
  }
}

interface RawItem {
  str?: string;
  transform?: number[];
  width?: number;
}

/** 암호가 걸려 있으면 password 로 연다. 암호가 없는 파일에 password 를 줘도 그냥 열린다. */
export async function readPdfPages(pdfjs: PdfJsLike, bytes: Uint8Array, password?: string): Promise<PdfPageText[]> {
  // pdf.js 는 넘긴 버퍼를 워커로 옮겨 버리므로 복사본을 넘긴다.
  const data = bytes.slice();
  const task = pdfjs.getDocument({ data, password: password || undefined, isEvalSupported: false });
  let doc;
  try {
    doc = await task.promise;
  } catch (e) {
    await task.destroy();
    const err = e as { name?: string; code?: number; message?: string };
    if (err.name === 'PasswordException') {
      throw err.code === 2
        ? new PdfOpenError('WRONG_PASSWORD', '비밀번호가 맞지 않습니다.')
        : new PdfOpenError('NEED_PASSWORD', '비밀번호가 걸린 PDF입니다. 비밀번호를 넣어 주세요.');
    }
    if (err.name === 'InvalidPDFException') throw new PdfOpenError('NOT_PDF', 'PDF 파일이 아니거나 깨진 파일입니다.');
    throw e;
  }
  try {
    const pages: PdfPageText[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const tc = await (await doc.getPage(p)).getTextContent();
      pages.push({
        items: (tc.items as RawItem[])
          .filter((i) => typeof i.str === 'string' && Array.isArray(i.transform))
          .map((i) => ({ str: i.str!, x: i.transform![4]!, y: i.transform![5]!, width: i.width ?? 0 })),
      });
    }
    return pages;
  } finally {
    await task.destroy();
  }
}
