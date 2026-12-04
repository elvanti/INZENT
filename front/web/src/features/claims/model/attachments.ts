// 첨부 규칙(TASK-065 웹): 한도·형식·종류 라벨. 파일 이름은 서버로 보내지 않는다(이름에 고객 정보가 섞이기 쉬움).
import type { AttachmentKind } from './types';

export const ATTACHMENT_MAX_PAGES = 50;
export const ATTACHMENT_MAX_BYTES = 20 * 1024 * 1024;
export const ATTACHMENT_MIMES = ['image/jpeg', 'image/png', 'application/pdf'] as const;
export const ATTACHMENT_KIND_LABELS: Record<AttachmentKind, string> = {
  document: '청구 서류',
  id_card: '신분증',
  fax_memo: '팩스 메모',
};

export async function pagesOf(file: File, bytes: Uint8Array): Promise<number> {
  if (file.type !== 'application/pdf') return 1;
  // pdf-lib·fontkit(iconv-lite 포함)은 크다 — PDF 첨부를 고를 때만 별도 청크로 불러온다(초기 번들 제외).
  const { countPdfPages } = await import('@inzent/pdf');
  return countPdfPages(bytes);
}
