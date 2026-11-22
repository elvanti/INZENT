// 첨부 규칙(TASK-065 웹): 한도·형식·종류 라벨. 파일 이름은 서버로 보내지 않는다(이름에 고객 정보가 섞이기 쉬움).
import { countPdfPages } from '@bozone/pdf';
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
  return file.type === 'application/pdf' ? countPdfPages(bytes) : 1;
}
