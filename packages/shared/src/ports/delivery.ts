// plan/extensibility.md §5-1. 문서에 필드가 없는 입출력 타입(DeliveryTarget 등)은 최소 형태만 둔다.
import type { z } from 'zod';
import type { TARGET_STATUSES, DELIVERY_CHANNELS } from '../codes.js';
import type { deliveryCapabilitiesSchema } from '../schemas.js';

export type DeliveryChannel = (typeof DELIVERY_CHANNELS)[number];
export type DeliveryCapabilities = z.infer<typeof deliveryCapabilitiesSchema>;

/** 수신 팩스번호·이메일·보험사 코드 중 하나(§5-1 주석). 세부 구조는 미정이라 문자열 하나. */
export interface DeliveryTarget {
  address: string;
}
/** 암호화된 claim_document 참조(§5-1). 평문이 아니다. id 형식은 TASK-040~ 이후 확정. */
export interface DocumentHandle {
  claimDocumentId: string;
}
/** 벤더 접수번호 또는 배정(assignment) id(§5-1). */
export interface HandOffResult {
  ref: string;
}
/** 상태는 내부 상태로 정규화(§5-1 규칙). 벤더 원본은 어댑터가 vendor_result_code 에 따로 기록. */
export interface DeliveryStatusResult {
  status: (typeof TARGET_STATUSES)[number];
}

export interface DeliveryPort {
  channel: DeliveryChannel;
  capabilities(): DeliveryCapabilities;
  handOff(input: { transmissionId: string; target: DeliveryTarget; document: DocumentHandle }): Promise<HandOffResult>;
  getStatus?(ref: string): Promise<DeliveryStatusResult>;
  cancel?(ref: string): Promise<'canceled' | 'not_cancelable'>;
}
