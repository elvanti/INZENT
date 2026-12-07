// 미청구 찾기가 바깥 자료를 받는 포트. 모두 비동기다(이후 CODEF·암호화 저장 어댑터가 네트워크를 탄다).
import type { MedicalProcedure, MedicalVisit, PaidRecord, PriorClaim, UnclaimedPolicy } from '../domain/types.js';

/** 진료 자료 출처(심평원 PDF, 이후 건보 등). 오류는 그대로 던진다. */
export interface MedicalRecordSource {
  load(): Promise<{ visits: MedicalVisit[]; procedures: MedicalProcedure[] }>;
}

/** 피보험자가 이 고객인 계약만 돌려준다. */
export interface PolicySource {
  load(): Promise<UnclaimedPolicy[]>;
}

/** 지급 내역을 받지 못하면 null 을 돌려준다(오류를 던지지 않는다). */
export interface PaymentSource {
  load(): Promise<PaidRecord[] | null>;
}

/** INZENT 청구·설계사 '받음' 표시와 '대상 아님' 후보 key. */
export interface ClaimHistorySource {
  load(): Promise<{ priorClaims: PriorClaim[]; dismissedKeys: string[] }>;
}

export interface UnclaimedSources {
  medical: readonly MedicalRecordSource[];
  policies: PolicySource;
  /** null 이면 지급 내역 대조를 하지 않는다. */
  payments: PaymentSource | null;
  history: ClaimHistorySource;
}
