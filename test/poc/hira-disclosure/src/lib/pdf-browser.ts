// 브라우저용 pdf.js(워커 포함). 파일은 메모리에서만 읽고 서버로 보내지 않는다.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PdfPageText } from '@bozone/shared';
import { readPdfPages, type PdfJsLike } from './pdf';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export function readPdfInBrowser(bytes: Uint8Array, password?: string): Promise<PdfPageText[]> {
  return readPdfPages(pdfjs as unknown as PdfJsLike, bytes, password);
}
