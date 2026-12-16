// 상담 기록(영업 7단계) 엔진의 데이터 모양. [제안] plan/ 문서에 상담 기록 범위가 아직 없다(bocare 분석 3-2 기준).
// 날짜·시각은 시간대 없는 현지 문자열로 다룬다. '지금'은 항상 인자로 받는다.

/**
 * 영업 7단계. bocare 상담현황의 집계 순서와 같다.
 * bocare 상담등록 화면은 전화상담을 고를 수 없지만(6개), 여기서는 7개 모두 등록할 수 있게 한다. [제안]
 */
export const CONSULT_STAGES = [
  'phone',
  'first_meeting',
  'info_gathering',
  'proposal',
  'contract',
  'policy_delivery',
  'other',
] as const;
export type ConsultStage = (typeof CONSULT_STAGES)[number];

export const CONSULT_STAGE_LABELS: Record<ConsultStage, string> = {
  phone: '전화상담',
  first_meeting: '초회상담',
  info_gathering: '정보수집',
  proposal: '상품제안',
  contract: '계약체결',
  policy_delivery: '증권전달',
  other: '기타상담',
};

/** 영업 진행 순서가 있는 단계(기타상담 제외). 고객별 '가장 멀리 간 단계' 계산에 쓴다. */
export const PIPELINE_STAGES: readonly ConsultStage[] = CONSULT_STAGES.filter((s) => s !== 'other');

/**
 * 상담 한 건의 기록 상태.
 * - scheduled: 잡아 둔 상담(아직 완료 표시 전)
 * - done: 완료
 * - canceled: 취소(집계에서 뺀다)
 */
export const CONSULT_STATUSES = ['scheduled', 'done', 'canceled'] as const;
export type ConsultStatus = (typeof CONSULT_STATUSES)[number];

/** 상담 미리 알림(웹 푸시, 0080): 몇 분 전에 알릴지. 없으면 알리지 않는다. 새 상담의 기본은 30분 전. */
export const CONSULT_REMIND_MINUTES = [10, 30, 60, 1440] as const;
export type ConsultRemindMinutes = (typeof CONSULT_REMIND_MINUTES)[number];
export const DEFAULT_CONSULT_REMIND_MINUTES: ConsultRemindMinutes = 30;
export const CONSULT_REMIND_LABELS: Record<ConsultRemindMinutes, string> = {
  10: '10분 전',
  30: '30분 전',
  60: '1시간 전',
  1440: '하루 전',
};

/** 'YYYY-MM-DD' */
export type LocalDate = string;
/** 'YYYY-MM-DDTHH:mm' (시간대 없음) */
export type LocalDateTime = string;

export interface ConsultPlace {
  address: string;
  detail?: string | undefined;
}

export interface Consultation {
  id: string;
  tenantId: string;
  /** 상담을 맡은 설계사(기록 소유자). */
  plannerUserId: string;
  /** 고객관리에 등록된 고객이면 id. 미등록(가망) 고객이면 null. */
  customerId: string | null;
  /** 화면 표시용 이름. 고객 기록이 바뀌어도 상담 당시 이름을 남긴다. */
  customerName: string;
  /** 숫자만. 없으면 null. */
  phone: string | null;
  stage: ConsultStage;
  status: ConsultStatus;
  /** 상담 일시. */
  at: LocalDateTime;
  memo: string;
  place: ConsultPlace | null;
}

/** 지금 기준으로 본 상태. scheduled 인데 시각이 지났으면 overdue(완료 표시 누락). */
export type ConsultState = 'upcoming' | 'overdue' | 'done' | 'canceled';

export const CONSULT_STATE_LABELS: Record<ConsultState, string> = {
  upcoming: '예정',
  overdue: '지난 예정',
  done: '완료',
  canceled: '취소',
};
