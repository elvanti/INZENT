// @inzent/pdf(TASK-078): pdf-lib + 패치 고정 fontkit 한글 서브셋, 양식 오버레이, 병합. 브라우저·Node 겸용.
export { FIXED_DATE, embedKoreanFont, fixMeta, saveDeterministic, type PdfMeta } from './doc';
export {
  assembleBundle,
  blankForm,
  sniffAttachment,
  type AttachmentType,
  type BundleInput,
  type BundleResult,
  type FormBox,
} from './bundle';
export { fontkit, patchFontkit } from './fontkit';
export { A4, countPdfPages, imagesToPdf, mergePdfs, type ImageInput } from './merge';
export { renderOverlay, type OverlayField, type OverlayInput, type OverlayResult } from './overlay';
export { baselines, fitText, wrapText, type Measurer } from './text';
