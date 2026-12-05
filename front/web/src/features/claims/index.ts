// claims feature의 유일한 공개 면(A1). 다른 feature·app은 이 파일로만 import한다.
export { ClaimsPage } from './ClaimsPage';
export { ClaimDetailPage } from './ClaimDetailPage';
export { ClaimEditPage } from './ClaimEditPage';
export { useListClaimsPageQuery, useListInsurersQuery, claimsApi } from './api';
export { openEncryptedFile, uploadEncryptedFile } from './flows';
export { nonSensitiveValues } from './components/ClaimForm';
export { STATUS_TONE } from './model/statusTone';
export { TEMPLATES, findTemplate, latestTemplateOf, loadTemplates } from './model/templates';
export type { ClaimContent, ClaimSummary, Insurer } from './model/types';
// 수동 발송(delivery feature, D-053 T2-5)이 쓰는 면: 파일 암호문 받기·증빙 첨부 상수
export { ATTACHMENT_MIMES, ATTACHMENT_MAX_BYTES } from './model/attachments';
