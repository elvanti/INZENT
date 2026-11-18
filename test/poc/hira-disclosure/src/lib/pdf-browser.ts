// 브라우저용 pdf.js(워커 포함). 파일은 메모리에서만 읽고 서버로 보내지 않는다.
// legacy 빌드를 쓴다: 일반 빌드(6.x)는 Map.prototype.getOrInsertComputed 같은 최신 기능을 폴리필 없이 써서
// 그 기능이 없는 브라우저(Chromium 141 등, 삼성 인터넷)에서 잠긴 PDF 해제 중 워커가 UnknownErrorException 을 낸다.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import type { PdfPageText } from '@bozone/shared';
import { readPdfPages, type PdfJsLike } from './pdf';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export function readPdfInBrowser(bytes: Uint8Array, password?: string): Promise<PdfPageText[]> {
  return readPdfPages(pdfjs as unknown as PdfJsLike, bytes, password);
}
