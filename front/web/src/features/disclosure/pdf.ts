// 심평원 '내 진료정보 열람' PDF 열기(암호 해제 포함) → 페이지별 글자 조각. test/poc/hira-disclosure/src/lib/pdf.ts 에서 옮김.
// 파일은 이 브라우저 메모리에서만 다루고 저장·전송하지 않는다(진료기록 저장 정책 미정).
import type { PdfPageText } from '@inzent/shared';

/** pdf.js 중 여기서 쓰는 부분만(테스트는 Node 용 legacy 빌드를 넘긴다). */
export interface PdfJsLike {
  getDocument(src: { data: Uint8Array; password?: string; isEvalSupported?: boolean }): {
    destroy(): Promise<void>;
    promise: Promise<{
      numPages: number;
      getPage(n: number): Promise<{ getTextContent(): Promise<{ items: unknown[] }> }>;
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
  // pdf.js 는 넘긴 버퍼를 워커로 옮겨 버리므로 복사본을 넘긴다(같은 파일을 다른 비밀번호로 다시 열 수 있게)
  const task = pdfjs.getDocument({ data: bytes.slice(), password: password || undefined, isEvalSupported: false });
  let doc;
  try {
    doc = await task.promise;
  } catch (e) {
    await task.destroy();
    const err = e as { name?: string; code?: number };
    if (err.name === 'PasswordException')
      throw err.code === 2
        ? new PdfOpenError('WRONG_PASSWORD', '비밀번호가 맞지 않습니다.')
        : new PdfOpenError('NEED_PASSWORD', '비밀번호가 걸린 PDF입니다. 비밀번호를 넣어 주세요.');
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

/**
 * 브라우저에서 연다. pdf.js(약 1MB)는 처음 부를 때만 불러온다. 워커는 같은 출처 파일이라 CSP worker-src 'self' 안이다.
 * legacy 빌드: 일반 빌드(6.x)는 최신 기능을 폴리필 없이 써서 그 기능이 없는 브라우저(삼성 인터넷 등)에서 잠긴 PDF 해제 중 워커가 죽는다.
 */
export async function readHiraPdf(bytes: Uint8Array, password?: string): Promise<PdfPageText[]> {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return readPdfPages(pdfjs as unknown as PdfJsLike, bytes, password);
}
