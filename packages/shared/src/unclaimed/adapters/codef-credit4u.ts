// CODEF 내보험다보여 계약정보 응답 → 계약(정액·실손)과 실손 지급 내역. 판정 엔진 입력(UnclaimedPolicy·PaidRecord)으로 바꾼다.
import type { CoverageMatcher } from '../../coverage-analysis/match.js';
import type { PaidRecord, UnclaimedPolicy } from '../domain/types.js';
import { normalizeInsurerName } from '../domain/match-paid.js';
import { amount, isoDate } from './codef-common.js';

export interface CodefCredit4uData {
  resFlatRateContractList?: {
    resCompanyNm: string;
    resPolicyNumber: string;
    resInsuranceName: string;
    resContractStatus: string;
    commStartDate: string;
    commEndDate: string; // YYYYMMDD 또는 '종신'
    resCoverageLists: {
      resInsuredPerson: string;
      resCoverageName: string;
      resCoverageAmount: string;
      resAgreementType: string;
      resCoverageStatus: string;
    }[];
  }[];
  resActualLossContractList?: {
    resCompanyNm: string;
    resPolicyNumber: string;
    resInsuranceName: string;
    resContractStatus: string;
    resInsuredPerson: string; // 실손은 피보험자가 계약에, 날짜가 보장마다 있다
    resCoverageLists: {
      commStartDate: string;
      commEndDate: string;
      resType: string;
      resCoverageName: string;
      resCoverageAmount: string;
      resCoverageStatus: string;
    }[];
  }[];
  resActualLossPaymentList?: {
    resCompanyNm: string;
    resPolicyNumber: string;
    resInsuranceName: string;
    resOccurDateTime: string;
    resDetailList: {
      resType: string;
      resReasonForPayment: string;
      resPaidAmount: string;
      resPaymentDate: string;
      resJudgeResult?: string;
    }[];
  }[];
}

/** 내보험다보여는 이름 가운데를 *로 가린다. 길이와 첫·끝 글자가 같으면 같은 사람으로 본다. */
function isInsured(masked: string, insuredName: string): boolean {
  const m = [...masked.trim()];
  const n = [...insuredName.trim()];
  return m.length === n.length && m.length > 0 && m[0] === n[0] && m[m.length - 1] === n[n.length - 1];
}

/** 날짜 문자열 → ISO. 종신·빈 값·형식이 다른 값은 null. */
const dateOrNull = (s: string): string | null => (/^\d{8}$/.test(s) ? isoDate(s) : null);

export function fromCodefCredit4u(
  data: CodefCredit4uData,
  matcher: CoverageMatcher,
  insuredName: string,
): {
  policies: UnclaimedPolicy[];
  payments: PaidRecord[] | null;
  skipped: { notInsured: number; unmatchedRiders: number };
} {
  const policies: UnclaimedPolicy[] = [];
  const skipped = { notInsured: 0, unmatchedRiders: 0 };

  for (const c of data.resFlatRateContractList ?? []) {
    const startDate = dateOrNull(c.commStartDate);
    if (!startDate) continue;
    const policyId = `credit4u:${c.resCompanyNm}|${c.resPolicyNumber}|${startDate}`;
    const mine = c.resCoverageLists.filter((v) => isInsured(v.resInsuredPerson, insuredName));
    if (mine.length === 0) {
      skipped.notInsured += 1;
      continue;
    }
    const riders: UnclaimedPolicy['riders'] = [];
    for (const v of mine) {
      const hit = matcher.match(v.resAgreementType, v.resCoverageName);
      if (!hit) {
        skipped.unmatchedRiders += 1;
        continue;
      }
      riders.push({
        riderId: `${policyId}#${riders.length + 1}`,
        standardCode: hit.standardCode,
        riderName: v.resCoverageName,
        amount: amount(v.resCoverageAmount) ?? 0,
      });
    }
    if (riders.length === 0) continue;
    policies.push({
      policyId,
      insurerName: normalizeInsurerName(c.resCompanyNm),
      productName: c.resInsuranceName,
      startDate,
      endDate: dateOrNull(c.commEndDate),
      silsonGeneration: null,
      riders,
    });
  }

  for (const c of data.resActualLossContractList ?? []) {
    if (!isInsured(c.resInsuredPerson, insuredName)) {
      skipped.notInsured += 1;
      continue;
    }
    const starts = c.resCoverageLists.map((v) => dateOrNull(v.commStartDate)).filter((d): d is string => d !== null);
    if (starts.length === 0) continue;
    const startDate = starts.reduce((a, b) => (b < a ? b : a));
    // 종신처럼 종료일을 알 수 없는 보장이 하나라도 있으면 계약은 끝나지 않은 것으로 본다.
    const ends = c.resCoverageLists.map((v) => dateOrNull(v.commEndDate));
    const endDate = ends.includes(null) ? null : ends.reduce((a, b) => (a! > b! ? a : b));
    const policyId = `credit4u:${c.resCompanyNm}|${c.resPolicyNumber}|${startDate}`;
    const riders = c.resCoverageLists.map((v, i) => ({
      riderId: `${policyId}#${i + 1}`,
      standardCode: v.resType.includes('상해') || v.resCoverageName.includes('상해') ? 'SIL_01' : 'SIL_03',
      riderName: v.resCoverageName,
      amount: amount(v.resCoverageAmount) ?? 0,
    }));
    policies.push({
      policyId,
      insurerName: normalizeInsurerName(c.resCompanyNm),
      productName: c.resInsuranceName,
      startDate,
      endDate,
      silsonGeneration: null,
      riders,
    });
  }

  const payments = data.resActualLossPaymentList
    ? data.resActualLossPaymentList.flatMap((p) =>
        p.resDetailList
          // '일부지급' 같은 부분 지급은 지급이 있었다는 근거라 남긴다. 정확히 '부지급'만 뺀다.
          .filter((d) => (d.resJudgeResult ?? '').trim() !== '부지급')
          .map((d) => ({
            insurerName: normalizeInsurerName(p.resCompanyNm),
            accidentDate: dateOrNull(p.resOccurDateTime.slice(0, 8)),
            paidDate: dateOrNull(d.resPaymentDate),
            amount: amount(d.resPaidAmount),
            description: d.resReasonForPayment,
          })),
      )
    : null;

  return { policies, payments, skipped };
}
