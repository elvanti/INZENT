// zod 요청·응답 스키마(OpenAPI 원천).
import { z } from 'zod';

const CHANNELS = ['self_manual'] as const;
const ALL_CHANNELS = ['self_manual', 'popbill_fax'] as const;
const DELIVERY_STATUSES = ['queued', 'sending', 'delivered', 'failed', 'canceled'] as const;
const CLAIM_STATUSES = [
  'draft',
  'awaiting_signature',
  'signed',
  'document_ready',
  'sending',
  'sent',
  'partially_failed',
  'failed',
  'canceled',
] as const;
const TARGET_STATUSES = ['pending', 'document_ready', 'queued', 'sending', 'delivered', 'failed', 'canceled'] as const;

export const RecordOutcomeIn = z.object({
  /** 멱등 키(클라이언트가 한 번의 결과 기록마다 새로 만든다, 테넌트 안 유일). 같은 키 + 같은 내용 = 같은 결과 */
  requestNo: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  channel: z.enum(CHANNELS).default('self_manual'),
  outcome: z.enum(['delivered', 'failed']),
  /** 보낸 곳(접수 팩스 등, 수기) */
  receiverNumber: z.string().max(40).nullish(),
  /** 수기 결과 메모. 감사·로그에는 남지 않는다 */
  note: z.string().trim().max(500).nullish(),
  /** 증빙 파일(선택): 청구 담당자의 claim_attachment 용도 파일 */
  evidenceFileId: z.uuid().nullish(),
});
export type RecordOutcomeBody = z.infer<typeof RecordOutcomeIn>;

export const TransmissionOut = z.object({
  id: z.uuid(),
  claimTargetId: z.uuid(),
  channel: z.enum(ALL_CHANNELS),
  requestNo: z.string(),
  status: z.enum(DELIVERY_STATUSES),
  attempt: z.number().int(),
  receiverNumber: z.string().nullable(),
  note: z.string().nullable(),
  evidenceFileId: z.uuid().nullable(),
  /** 팩스 업체 결과 코드(팝빌 result: 100 성공, 504 잘못된 번호 등). 수기 기록·결과 전에는 null */
  vendorResultCode: z.number().int().nullable(),
  recordedAt: z.string(),
});
export type TransmissionDto = z.infer<typeof TransmissionOut>;

export const RecordOutcomeOut = z.object({
  transmission: TransmissionOut,
  /** 같은 requestNo 재요청이면 true(새로 만들지 않았다) */
  replayed: z.boolean(),
  targetStatus: z.enum(TARGET_STATUSES),
  claimStatus: z.enum(CLAIM_STATUSES),
});
export const SendFaxQuery = z.object({
  /** 멱등 키(전송 한 번마다 새로). 팝빌 requestNum 으로도 쓴다(36자 이하) */
  requestNo: z.string().regex(/^[A-Za-z0-9_-]{8,36}$/),
});

export type RecordOutcomeDto = z.infer<typeof RecordOutcomeOut>;

export const ClaimDeliveryOut = z.object({
  claimId: z.uuid(),
  claimStatus: z.enum(CLAIM_STATUSES),
  /** 팩스 자동 전송(팝빌)이 설정돼 있으면 true — 화면이 '팩스로 보내기'를 보일지 정한다 */
  faxAutoSend: z.boolean(),
  /** 대상(보험사) 상태 집계 */
  summary: z.object({
    total: z.number().int(),
    delivered: z.number().int(),
    failed: z.number().int(),
    canceled: z.number().int(),
    inProgress: z.number().int(),
  }),
  targets: z.array(
    z.object({
      claimTargetId: z.uuid(),
      seq: z.number().int(),
      insurerId: z.number().int(),
      status: z.enum(TARGET_STATUSES),
      /** 살아 있는 fax_bundle 문서의 파일 id(없으면 null). 암호문은 files 키·본문 API로 받아 이 기기에서 복호화한다 */
      documentFileId: z.uuid().nullable(),
      transmissions: z.array(TransmissionOut),
    }),
  ),
});
export type ClaimDeliveryDto = z.infer<typeof ClaimDeliveryOut>;
