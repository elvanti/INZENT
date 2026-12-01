// 일정관리 엔진의 데이터 모양. [제안] plan/ 문서에 일정관리 범위가 아직 없다(bocare 분석 1-5·§9 기준).
// 날짜는 시간대 없는 현지 문자열('YYYY-MM-DD', 상담은 'YYYY-MM-DDTHH:mm')로 다룬다. '오늘'은 항상 인자로 받는다.
// 고객·상담 엔진을 import 하지 않는다. 각 엔진의 데이터는 화면·서버가 아래 입력 모양으로 바꿔 넘긴다(customerId 로만 잇는다).

/** 일정 종류. 같은 날·같은 시각이면 이 순서로 놓는다. */
export const SCHEDULE_KINDS = [
  'consultation',
  'birthday',
  'anniversary',
  'policy_maturity',
  'car_insurance',
  'fire_insurance',
  'disclaimer_end',
] as const;
export type ScheduleKind = (typeof SCHEDULE_KINDS)[number];

export const SCHEDULE_KIND_LABELS: Record<ScheduleKind, string> = {
  consultation: '상담',
  birthday: '생일',
  anniversary: '기념일',
  policy_maturity: '보험 만기',
  car_insurance: '자동차보험 만기',
  fire_insurance: '화재보험 만기',
  disclaimer_end: '면책·감액 종료',
};

/** 고객상세의 기념일 한 줄(bocare: 이름·월·일·메모). 해마다 반복한다. 음력은 아직 다루지 않는다. */
export interface ScheduleAnniversary {
  id: string;
  name: string;
  month: number;
  day: number;
  memo?: string | undefined;
}

/** 고객상세의 자동차·화재보험 만기, 면책/감액 종료일(bocare: 보험사·년·월·일·메모). 한 번만 온다. */
export interface ScheduleDueDate {
  /** 'YYYY-MM-DD' */
  date: string;
  company?: string | undefined;
  memo?: string | undefined;
}

/** 일정에 필요한 고객 정보. 고객관리 엔진의 고객에서 이 칸만 뽑아 넘긴다. */
export interface ScheduleCustomer {
  id: string;
  tenantId: string;
  /** 담당 설계사(고객 기록 소유자). */
  ownerUserId: string;
  name: string;
  /** 숫자만. 없으면 null. */
  phone: string | null;
  /** 'YYYY-MM-DD'. 없으면 null(생일·'N세 만기' 계산 불가). */
  birthDate: string | null;
  anniversaries?: readonly ScheduleAnniversary[] | undefined;
  carInsurance?: ScheduleDueDate | null | undefined;
  fireInsurance?: ScheduleDueDate | null | undefined;
  disclaimerEnd?: ScheduleDueDate | null | undefined;
}

/** 보험 만기에 필요한 증권 정보. 보장분석 엔진 InsurancePolicy 의 부분집합이다. */
export interface SchedulePolicy {
  policyId: string;
  customerId: string;
  productName: string;
  /** 'YYYY-MM-DD', '2045.03.01' 같은 날짜 표기, 또는 '100세 만기' 같은 원문 표기. */
  endDate: string;
  /** 보장분석 엔진 PolicyStatus('유지'·'해지'·'권유'). '유지'이거나 없을 때만 만기 일정을 만든다. */
  status?: string | undefined;
}

/** 일정에 필요한 상담 정보. 상담 기록 엔진의 Consultation 에서 이 칸만 뽑아 넘긴다. */
export interface ScheduleConsultation {
  id: string;
  tenantId: string;
  plannerUserId: string;
  /** 미등록(가망) 고객이면 null. */
  customerId: string | null;
  customerName: string;
  phone: string | null;
  /** 화면에 쓸 단계 이름(예: '초회상담'). */
  stageLabel: string;
  /** 'YYYY-MM-DDTHH:mm' */
  at: string;
  status: 'scheduled' | 'done' | 'canceled';
  memo?: string | undefined;
}

export interface ScheduleSources {
  customers: readonly ScheduleCustomer[];
  policies?: readonly SchedulePolicy[] | undefined;
  consultations?: readonly ScheduleConsultation[] | undefined;
}

/** 캘린더·목록에 놓이는 일정 한 건. */
export interface ScheduleEvent {
  /** 종류·출처·날짜로 만든 고유 키(반복 일정은 해마다 다르다). */
  id: string;
  kind: ScheduleKind;
  /** 'YYYY-MM-DD' */
  date: string;
  /** 상담만 'HH:mm', 나머지는 null(종일). */
  time: string | null;
  tenantId: string;
  /** 고객 담당 설계사 또는 상담 담당 설계사. */
  ownerUserId: string;
  customerId: string | null;
  customerName: string;
  phone: string | null;
  /** 화면 제목. 예: '생일(만 41세)', '결혼기념일', '든든종신보험 만기', '초회상담'. */
  title: string;
  /** 보조 문구(보험사 등). 없으면 ''. */
  detail: string;
  memo: string;
  /** 고객의 기념일 id·증권 id·상담 id 등. 고객 자체 칸(생일·자동차/화재·면책)은 고객 id. */
  sourceId: string;
  /** 상담만. */
  consultStatus?: 'scheduled' | 'done' | undefined;
}

/** 날짜를 정하지 못해 일정에 넣지 못한 항목. 화면에서 고쳐 달라고 알린다. */
export interface ScheduleUnresolved {
  kind: ScheduleKind;
  sourceId: string;
  customerId: string | null;
  customerName: string;
  /** 원문 값(만기 표기, 날짜 문자열 등). */
  raw: string;
  reason: ScheduleUnresolvedReason;
}

export type ScheduleUnresolvedReason = 'invalid_date' | 'no_birth_date' | 'unknown_format' | 'no_customer';

export const SCHEDULE_UNRESOLVED_LABELS: Record<ScheduleUnresolvedReason, string> = {
  invalid_date: '날짜가 올바르지 않음',
  no_birth_date: '생년월일이 없어 만기일을 계산할 수 없음',
  unknown_format: '만기 표기를 읽을 수 없음',
  no_customer: '고객 정보가 없음',
};
