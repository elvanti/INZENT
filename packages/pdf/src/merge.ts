// 청구 묶음 조립 재료: PDF 이어 붙이기, 첨부 이미지(JPEG/PNG)를 A4 쪽으로.
// pdf-lib은 문서 전체를 메모리에 두고 save()가 한 덩어리 Uint8Array를 만든다(스트리밍 아님) — 상한은 호출자가 정한다(README 측정값).
import { PDFDocument } from 'pdf-lib';
import { saveDeterministic, type PdfMeta } from './doc';

export const A4 = { width: 595.28, height: 841.89 } as const;

export async function mergePdfs(parts: Uint8Array[], meta?: PdfMeta): Promise<Uint8Array> {
  const out = await PDFDocument.create({ updateMetadata: false });
  for (const p of parts) {
    const src = await PDFDocument.load(p, { updateMetadata: false });
    for (const pg of await out.copyPages(src, src.getPageIndices())) out.addPage(pg);
  }
  return saveDeterministic(out, meta);
}

export type ImageInput = { type: 'jpg' | 'png'; bytes: Uint8Array };

function sniff(b: Uint8Array): 'jpg' | 'png' | null {
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  return null;
}

/** 이미지마다 A4 한 쪽, 여백 안에 비율 유지 축소·가운데 정렬(확대하지 않음). JPEG는 재인코딩 없이 통과. */
export async function imagesToPdf(
  images: ImageInput[],
  opts: { margin?: number; meta?: PdfMeta } = {},
): Promise<Uint8Array> {
  const margin = opts.margin ?? 24;
  const doc = await PDFDocument.create({ updateMetadata: false });
  for (const im of images) {
    if (sniff(im.bytes) !== im.type) throw new TypeError(`imagesToPdf: ${im.type}가 아닌 바이트`);
    const img = im.type === 'jpg' ? await doc.embedJpg(im.bytes) : await doc.embedPng(im.bytes);
    const page = doc.addPage([A4.width, A4.height]);
    const scale = Math.min(1, (A4.width - margin * 2) / img.width, (A4.height - margin * 2) / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    page.drawImage(img, { x: (A4.width - w) / 2, y: (A4.height - h) / 2, width: w, height: h });
  }
  return saveDeterministic(doc, opts.meta);
}

/** PDF 쪽수(첨부 50장 상한 계산용). 암호가 걸린 PDF도 쪽수만 읽는다. 읽지 못하면 TypeError */
export async function countPdfPages(bytes: Uint8Array): Promise<number> {
  try {
    return (await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })).getPageCount();
  } catch {
    throw new TypeError('PDF를 읽지 못했습니다.');
  }
}
