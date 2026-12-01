// 설계사·팀 실적 엔진의 데이터 모양. [제안] plan/ 문서에 아직 없는 범위다(팀·계약 상태·유지율).
// 대표(owner·admin)가 보는 화면에는 숫자만 나간다. 고객 이름·연락처·병력은 이 엔진에 들어오지 않는다.
import type { TenantRole } from '../roles.js';

/** YYYY-MM */
export type YearMonth = string;

/** 팀. [제안] 한 단계만 둔다. 본부·지점이 필요해지면 parentTeamId 로 넓힌다. */
export interface Team {
  id: string;
  tenantId: string;
  name: string;
  /** 팀장(planner). 없으면 null. */
  leaderUserId: string | null;
}

/** 조직 구성원. 실적은 planner 에게 쌓인다. */
export interface Member {
  userId: string;
  tenantId: string;
  name: string;
  role: TenantRole;
  teamId: string | null;
  /** 퇴사·비활성이면 false. 지난 실적 집계에는 남지만 목록에서는 뺄 수 있다. */
  active: boolean;
}

/**
 * 계약 상태. [제안]
 * - planned: 예정(설계사가 입력하는 영업 파이프라인)
 * - dropped: 예정이었으나 무산
 * - in_force: 완료(성립) 후 유지 중
 * - lapsed: 실효(보험료 미납)
 * - terminated: 해지
 */
export const CONTRACT_STATUSES = ['planned', 'dropped', 'in_force', 'lapsed', 'terminated'] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

export const CONTRACT_STATUS_LABELS: Record<ContractStatus, string> = {
  planned: '예정',
  dropped: '무산',
  in_force: '유지',
  lapsed: '실효',
  terminated: '해지',
};

/** 완료(성립)된 계약인지. 실효·해지도 한 번은 성립했으므로 신계약 실적에 들어간다. */
export const isCompleted = (s: ContractStatus): boolean => s === 'in_force' || s === 'lapsed' || s === 'terminated';

/** 실적 집계용 계약 한 건. 고객 식별 정보는 없다. */
export interface PerformanceContract {
  id: string;
  tenantId: string;
  /** 실적이 쌓이는 설계사. */
  plannerUserId: string;
  status: ContractStatus;
  /** 월납보험료(원). 정수. */
  monthlyPremium: number;
  /** 예정일(YYYY-MM-DD). planned·dropped 에서 쓴다. */
  expectedDate: string | null;
  /** 계약일(YYYY-MM-DD). 완료된 계약에 있다. */
  contractDate: string | null;
  /** 첫 보험료 납입일(YYYY-MM-DD). 모르면 null. */
  firstPaidDate: string | null;
  /** 지금까지 낸 회차 수. 유지율 계산에 쓴다. */
  paidInstallments: number;
  insurerName?: string | undefined;
  productName?: string | undefined;
}

/** 실적 인정 기준. 기본은 계약일. firstPayment 는 첫 납입일이 없으면 계약일로 대신한다. */
export type RecognitionBasis = 'contract' | 'firstPayment';

/** 월 목표(월납보험료 합계, 원). userId 나 teamId 중 하나. 둘 다 없으면 조직 전체 목표. */
export interface PerformanceTarget {
  month: YearMonth;
  userId?: string | undefined;
  teamId?: string | undefined;
  premium: number;
}
