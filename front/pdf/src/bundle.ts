// 청구 전송 묶음(D-053 T2-4, FN-040): 자체 서식(빈 A4 + 칸 테두리) 위 오버레이 → 첨부(PDF·JPEG·PNG)를 순서대로 이어 붙인 한 PDF.
// 브라우저·Node 겸용. 평문(값·첨부·결과 PDF)은 호출자 메모리에서만 다루고 이 모듈은 저장·전송·로깅을 하지 않는다.
import { PDFDocument, PDFName, rgb } from 'pdf-lib';
import { saveDeterministic, type PdfMeta } from './doc';
import { A4, imagesToPdf, type ImageInput } from './merge';
import { renderOverlay, type OverlayInput } from './overlay';

/** 칸 테두리(pt, 왼쪽 아래 원점). page는 0부터 */
export interface FormBox {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 빈 A4 pages쪽 + 칸 테두리(보험사 원본 양식이 없을 때 쓰는 자체 서식의 바탕) */
export async function blankForm(pages: number, boxes: FormBox[] = [], meta?: PdfMeta): Promise<Uint8Array> {
  if (!Number.isInteger(pages) || pages < 1) throw new RangeError('blankForm: 1쪽 이상');
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ps = Array.from({ length: pages }, () => doc.addPage([A4.width, A4.height]));
  for (const b of boxes) {
    const p = ps[b.page];
    if (!p) throw new RangeError(`blankForm: page ${b.page} 없음(${pages}쪽)`);
    p.drawRectangle({
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      borderColor: rgb(0.45, 0.45, 0.45),
      borderWidth: 0.8,
    });
  }
  return saveDeterministic(doc, meta);
}

export type AttachmentType = 'pdf' | 'jpg' | 'png';

/** 첨부 바이트 형식(머리 바이트). 모르면 null */
export function sniffAttachment(b: Uint8Array): AttachmentType | null {
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'pdf'; // %PDF
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  return null;
}

export interface BundleInput {
  /** 청구서(양식 + 오버레이 필드) */
  form: OverlayInput;
  /** 첨부 평문 바이트(순서 그대로). 이미지는 A4 한 쪽씩, PDF는 모든 쪽 */
  attachments: Uint8Array[];
  meta?: PdfMeta;
}
export interface BundleResult {
  bytes: Uint8Array;
  pageCount: number;
  /** 청구서 오버레이에서 칸을 넘친 텍스트 필드 인덱스(조용히 자르지 않는다) */
  overflow: number[];
}

/** 쪽의 능동 콘텐츠: 열기·닫기 동작(/AA)과 주석(/Annots: 링크·양식 필드의 /A·JavaScript). 팩스용 묶음에는 필요 없다 */
const PAGE_ACTIVE = ['AA', 'Annots'].map((k) => PDFName.of(k));
/** 문서 수준 능동 콘텐츠: 열 때 동작, 문서 동작, 이름 트리(JavaScript·EmbeddedFiles), 양식(AcroForm) */
const DOC_ACTIVE = ['OpenAction', 'AA', 'Names', 'AcroForm'].map((k) => PDFName.of(k));

/**
 * 청구서 + 첨부 → 한 PDF. 연속한 이미지는 한 번에 A4로 바꾼다(JPEG 재인코딩 없음). 읽을 수 없는·암호 걸린 PDF·이미지는 몇 번째인지 알리는 TypeError.
 * 첨부 PDF 쪽은 복사하기 전에 /AA·/Annots를 지워(L1) 링크·스크립트 객체가 결과에 아예 들어오지 않게 한다. 결과 문서의 OpenAction·Names 등도 지운다.
 */
export async function assembleBundle(input: BundleInput): Promise<BundleResult> {
  const form = await renderOverlay(input.form);
  const out = await PDFDocument.create({ updateMetadata: false });
  const append = async (bytes: Uint8Array, what: string, strip: boolean) => {
    let pages;
    try {
      const src = await PDFDocument.load(bytes, { updateMetadata: false });
      if (strip) {
        // 채워진 양식 PDF 의 보이는 값(위젯 모양)은 /Annots 에 있다 — 지우기 전에 쪽 내용으로 옮긴다(flatten). 양식이 없으면 그대로
        try {
          const f = src.getForm();
          // pdf-lib flatten 은 숨김 플래그를 보지 않고 모든 위젯을 그린다 — 숨김(Hidden 2·NoView 32) 위젯은 빈 모양으로 바꿔 둔다
          const blank = src.context.register(src.context.formXObject([]));
          for (const field of f.getFields())
            for (const w of field.acroField.getWidgets()) if (w.getFlags() & (2 | 32)) w.setNormalAppearance(blank);
          f.flatten();
        } catch {
          // 망가진 양식 정의: 값 보존은 못 하지만 묶음은 만든다(능동 콘텐츠 제거가 우선)
        }
        for (const p of src.getPages()) for (const k of PAGE_ACTIVE) p.node.delete(k);
      }
      pages = await out.copyPages(src, src.getPageIndices());
    } catch {
      throw new TypeError(`${what}를 읽지 못했습니다(암호가 걸렸거나 손상).`);
    }
    for (const pg of pages) out.addPage(pg);
  };
  await append(form.bytes, '청구서 PDF', false);
  let run: ImageInput[] = [];
  let runStart = 0;
  const flush = async () => {
    if (!run.length) return;
    const what =
      run.length > 1 ? `첨부 ${runStart + 1}~${runStart + run.length}번 이미지` : `첨부 ${runStart + 1}번 이미지`;
    let pdf: Uint8Array;
    try {
      pdf = await imagesToPdf(run);
    } catch {
      throw new TypeError(`${what}를 읽지 못했습니다(손상되었거나 지원하지 않는 형식).`);
    }
    run = [];
    await append(pdf, what, false);
  };
  for (const [n, b] of input.attachments.entries()) {
    const t = sniffAttachment(b);
    if (!t) throw new TypeError(`첨부 ${n + 1}번은 PDF·JPEG·PNG가 아닙니다.`);
    if (t === 'pdf') {
      await flush();
      await append(b, `첨부 ${n + 1}번 PDF`, true);
    } else {
      if (!run.length) runStart = n;
      run.push({ type: t, bytes: b });
    }
  }
  await flush();
  for (const k of DOC_ACTIVE) out.catalog.delete(k);
  return { bytes: await saveDeterministic(out, input.meta), pageCount: out.getPageCount(), overflow: form.overflow };
}
