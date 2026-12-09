// CODEF 내보험다보여 계약정보 응답 → 고객이 가진 보험(카드·보장분석용)과 보장별 연령대 통계.
// 판정 입력(fromCodefCredit4u)과 달리 해지 계약·남이 피보험자인 계약·대조 안 되는 특약도 그대로 담는다.
import { createCoverageMatcher } from '../../coverage-analysis/match.js';
import { calculatePolicyPayments } from '../../coverage-analysis/dates.js';
import { DEFAULT_END_DATE, DEFAULT_PAYMENT_YEARS, toInsuranceRider } from '../../coverage-analysis/normalize.js';
import {
  PolicyStatus,
  RenewalType,
  type CoverageMasterItem,
  type InsurancePolicy,
} from '../../coverage-analysis/types.js';
import { normalizeInsurerName } from '../domain/match-paid.js';
import { amount, isoDate } from './codef-common.js';
import { clean, isInsured, type CodefCredit4uData } from './codef-credit4u.js';

export interface InsuranceContractRider {
  name: string;
  amount: number;
  /** 약정구분(정액) 또는 유형(실손) 원문 */
  type: string;
  status: string;
  /** 내보험다보여가 가린 피보험자 이름 */
  insured: string;
  isSelf: boolean;
}

export interface InsuranceContract {
  kind: 'flat' | 'silson';
  insurerName: string;
  productName: string;
  /** 내보험다보여가 가린 그대로 */
  policyNumber: string;
  contractor: string | null;
  /** 계약 상태 원문 */
  status: string;
  /** 정상·유지·계약부활 */
  active: boolean;
  startDate: string | null;
  /** 종신·모름은 null */
  endDate: string | null;
  /** 1회 보험료(원). 실손·빈 칸은 null */
  premium: number | null;
  paymentCycle: string | null;
  paymentPeriod: string | null;
  /** 월납 그대로, 연납 ÷12, 일시납·그 밖 0. 보험료가 없으면 null */
  monthlyPremium: number | null;
  renewal: boolean;
  /** 특약 중 하나라도 본인이 피보험자 */
  insuredIsSelf: boolean;
  riders: InsuranceContractRider[];
}

export interface CoverageStatistic {
  name: string;
  /** 응답 단위 그대로(문서 예시상 만원으로 보임, 리포트 작업 때 확인) */
  selfAmount: string;
  groupAverage: string;
  code: string | null;
}

const date = (s: string): string | null => (/^\d{8}$/.test(s) ? isoDate(s) : null);
const orNull = (s: string | undefined): string | null => (s && s.trim() ? s.trim() : null);
const isActive = (status: string) => status.trim() === '' || /정상|유지|부활/.test(status);
const isRenewal = (...names: string[]) => names.some((n) => n.includes('갱신') && !n.includes('비갱신'));

function monthly(premium: number | null, cycle: string | null): number | null {
  if (premium === null) return null;
  if (!cycle || /월/.test(cycle)) return premium;
  if (/연|년/.test(cycle)) return Math.round(premium / 12);
  return 0;
}

export function fromCodefContracts(
  input: CodefCredit4uData | null | undefined,
  insuredName: string,
): { contracts: InsuranceContract[]; statistics: CoverageStatistic[] } {
  const data = clean(input);
  const contracts: InsuranceContract[] = [];

  for (const c of data.resFlatRateContractList ?? []) {
    const riders = c.resCoverageLists.map((v) => ({
      name: v.resCoverageName,
      amount: amount(v.resCoverageAmount) ?? 0,
      type: v.resAgreementType,
      status: v.resCoverageStatus,
      insured: v.resInsuredPerson,
      isSelf: isInsured(v.resInsuredPerson, insuredName),
    }));
    const premium = amount(c.resPremium ?? '');
    const paymentCycle = orNull(c.resPaymentCycle);
    contracts.push({
      kind: 'flat',
      insurerName: normalizeInsurerName(c.resCompanyNm),
      productName: c.resInsuranceName,
      policyNumber: c.resPolicyNumber,
      contractor: orNull(c.resContractor),
      status: c.resContractStatus,
      active: isActive(c.resContractStatus),
      startDate: date(c.commStartDate),
      endDate: date(c.commEndDate),
      premium,
      paymentCycle,
      paymentPeriod: orNull(c.resPaymentPeriod),
      monthlyPremium: monthly(premium, paymentCycle),
      renewal: isRenewal(c.resInsuranceName, ...riders.map((r) => r.name)),
      insuredIsSelf: riders.some((r) => r.isSelf),
      riders,
    });
  }

  for (const c of data.resActualLossContractList ?? []) {
    const isSelf = isInsured(c.resInsuredPerson, insuredName);
    const starts = c.resCoverageLists.map((v) => date(v.commStartDate)).filter((d): d is string => d !== null);
    const ends = c.resCoverageLists.map((v) => date(v.commEndDate));
    contracts.push({
      kind: 'silson',
      insurerName: normalizeInsurerName(c.resCompanyNm),
      productName: c.resInsuranceName,
      policyNumber: c.resPolicyNumber,
      contractor: null,
      status: c.resContractStatus,
      active: isActive(c.resContractStatus),
      startDate: starts.length ? starts.reduce((a, b) => (b < a ? b : a)) : null,
      // 종료일을 모르는 보장이 하나라도 있으면 계약 종료도 모른다(판정과 같은 규칙)
      endDate: ends.length && !ends.includes(null) ? ends.reduce((a, b) => (a! > b! ? a : b)) : null,
      premium: null,
      paymentCycle: null,
      paymentPeriod: null,
      monthlyPremium: null,
      renewal: isRenewal(c.resInsuranceName),
      insuredIsSelf: isSelf,
      riders: c.resCoverageLists.map((v) => ({
        name: v.resCoverageName,
        amount: amount(v.resCoverageAmount) ?? 0,
        type: v.resType,
        status: v.resCoverageStatus,
        insured: c.resInsuredPerson,
        isSelf,
      })),
    });
  }

  const statistics = (data.resFlatRateStatisticsList ?? []).map((s) => ({
    name: s.resCoverageName,
    selfAmount: s.resSelfCoverageAmt,
    groupAverage: s.resAvgGroupCoverageAmt,
    code: orNull(s.resCoverageCode),
  }));
  return { contracts, statistics };
}

/** 보장분석 입력: 살아 있고 본인이 피보험자인 계약의 본인 특약만 */
export function contractsToCoveragePolicies(
  contracts: readonly InsuranceContract[],
  opts: { customerId: string; master: readonly CoverageMasterItem[]; today: Date },
): InsurancePolicy[] {
  const matcher = createCoverageMatcher(opts.master);
  return contracts
    .filter((c) => c.active && c.insuredIsSelf && c.startDate)
    .map((c, i) => {
      const renewal = c.renewal ? RenewalType.RENEWAL : RenewalType.NON_RENEWAL;
      const policyId = `credit4u-${i + 1}`;
      const riders = c.riders
        .filter((r) => r.isSelf)
        .map((r, j) =>
          toInsuranceRider(
            { rawCategory: r.type, rawRiderName: r.name, rawAmountText: String(r.amount), rawStatus: r.status },
            matcher,
            renewal,
            `${policyId}-${j + 1}`,
          ),
        );
      const years = /(\d{1,2})\s*년/.exec(c.paymentPeriod ?? '');
      const paymentYears = years ? Math.max(1, Number(years[1])) : DEFAULT_PAYMENT_YEARS;
      const monthlyPremium = c.monthlyPremium ?? 0;
      const startDate = c.startDate!;
      const { paidAmount, remainingAmount } = calculatePolicyPayments(
        startDate,
        paymentYears,
        monthlyPremium,
        opts.today,
      );
      return {
        policyId,
        customerId: opts.customerId,
        status: PolicyStatus.ACTIVE,
        renewalType: renewal,
        productName: c.productName,
        startDate,
        endDate: c.endDate ?? DEFAULT_END_DATE,
        paymentYears,
        monthlyPremium,
        paidAmount,
        remainingAmount,
        riders,
      };
    });
}
