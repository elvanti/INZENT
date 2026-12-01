// 청구 화면 타입. 서버 응답·요청 모양은 생성 타입(platform/api/generated.ts)에서 가져온다(수기 타입 금지).
import type {
  AddAttachmentApiArg,
  GetClaimApiResponse,
  ListAttachmentsApiResponse,
  ListClaimsApiResponse,
  ListInsurersApiResponse,
  ListSignaturesApiResponse,
  ListSigningLinksApiResponse,
  UpdateClaimApiArg,
} from '../../../platform/api/generated';

export type ClaimDetail = GetClaimApiResponse;
export type ClaimSummary = ListClaimsApiResponse['items'][number];
export type ClaimTarget = ClaimDetail['targets'][number];
export type Insurer = ListInsurersApiResponse['items'][number];
export type AttachmentList = ListAttachmentsApiResponse;
export type AttachmentKind = NonNullable<AddAttachmentApiArg['body']['kind']>;
export type SignatureRow = ListSignaturesApiResponse['items'][number];
export type SigningLinkRow = ListSigningLinksApiResponse['items'][number];
/** 청구 작성 화면 입력(서버 입력에서 version·메모 등 서버 관리 필드를 뺀 것) */
export type ClaimContent = Omit<UpdateClaimApiArg['body'], 'version' | 'revertToDraft' | 'memo'>;
