// CODEF 내보험다보여 계약정보 응답 → 계약(정액·실손)과 실손 지급 내역. 판정 엔진 입력(UnclaimedPolicy·PaidRecord)으로 바꾼다.
import type { CoverageMatcher } from '../../coverage-analysis/match.js';
import type { PaidRecord, UnclaimedPolicy } from '../domain/types.js';
import { normalizeInsurerName } from '../domain/match-paid.js';
import { amount, isActiveStatus, isoDate } from './codef-common.js';

export interface CodefCredit4uData {
  resFlatRateContractList?: {
    resCompanyNm: string;
    resPolicyNumber: string;
    resInsuranceName: string;
    resContractStatus: string;
    commStartDate: string;
    commEndDate: string; // YYYYMMDD 또는 '종신'
    // 가진 보험 카드용(판정에는 안 쓴다). 해지·만기 등에서 빠져 올 수 있다
    resContractor?: string;
    resPremium?: string; // 1회 보험료
    resPaymentCycle?: string;
    resPaymentPeriod?: string;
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
  /** 보장별 본인 금액 대 같은 연령대 평균(리포트용, 단위는 응답 그대로) */
  resFlatRateStatisticsList?: {
    resCoverageName: string;
    resSelfCoverageAmt: string;
    resAvgGroupCoverageAmt: string;
    resCoverageCode?: string;
  }[];
  /** 자동차보험 계약(가진 보험 카드용, 판정에는 안 쓴다). 차명·차량번호는 빠져 올 수 있다 */
  resCarContractList?: {
    resCompanyNm: string;
    resPolicyNumber: string;
    resInsuranceName: string;
    resContractStatus: string;
    commStartDate: string;
    commEndDate: string;
    commCarName?: string;
    resCarNo?: string;
    resContractor?: string;
    resPremium?: string;
    resPaymentCycle?: string;
    resCoverageLists: { resCoverageName: string; resCoverageAmount: string; resCoverageStatus: string }[];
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
export function isInsured(masked: string, insuredName: string): boolean {
  const m = [...masked.trim()];
  const n = [...insuredName.trim()];
  return m.length === n.length && m.length > 0 && m[0] === n[0] && m[m.length - 1] === n[n.length - 1];
}

// CODEF 응답은 목록·칸이 빠져 올 수 있다(가입 0건 등). 입구에서 한 번 채워 둔다:
// 빠진 목록은 빈 목록, 빠진 문자열은 빈 문자열. 실손 지급 목록 키 자체가 없을 때만 그대로 둔다(payments: null 판단).
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const arr = <T>(v: T[] | undefined | null): T[] => (Array.isArray(v) ? v : []);
function filled<T extends object>(row: T | null | undefined, keys: readonly (keyof T)[]): T {
  const out = { ...(row ?? {}) } as T;
  for (const k of keys) (out as Record<keyof T, unknown>)[k] = str((row as Record<keyof T, unknown> | null)?.[k]);
  return out;
}
/** 있으면 문자열로 두고, 없거나 문자열이 아니면 키를 뺀다 */
function opt<T extends object>(row: T | null | undefined, keys: readonly (keyof T)[]): Partial<T> {
  const out: Partial<T> = {};
  for (const k of keys) {
    const v = (row as Record<keyof T, unknown> | null)?.[k];
    if (typeof v === 'string') (out as Record<keyof T, unknown>)[k] = v;
  }
  return out;
}
type Flat = NonNullable<CodefCredit4uData['resFlatRateContractList']>[number];
type Loss = NonNullable<CodefCredit4uData['resActualLossContractList']>[number];
type Car = NonNullable<CodefCredit4uData['resCarContractList']>[number];
type Paid = NonNullable<CodefCredit4uData['resActualLossPaymentList']>[number];
export function clean(input: CodefCredit4uData | null | undefined): CodefCredit4uData {
  const d = input ?? {};
  const head = ['resCompanyNm', 'resPolicyNumber', 'resInsuranceName'] as const;
  return {
    resFlatRateContractList: arr(d.resFlatRateContractList).map((c) => ({
      ...filled<Flat>(c, [...head, 'resContractStatus', 'commStartDate', 'commEndDate']),
      ...opt(c, ['resContractor', 'resPremium', 'resPaymentCycle', 'resPaymentPeriod']),
      resCoverageLists: arr(c?.resCoverageLists).map((v) =>
        filled(v, [
          'resInsuredPerson',
          'resCoverageName',
          'resCoverageAmount',
          'resAgreementType',
          'resCoverageStatus',
        ]),
      ),
    })),
    resActualLossContractList: arr(d.resActualLossContractList).map((c) => ({
      ...filled<Loss>(c, [...head, 'resContractStatus', 'resInsuredPerson']),
      resCoverageLists: arr(c?.resCoverageLists).map((v) =>
        filled(v, [
          'commStartDate',
          'commEndDate',
          'resType',
          'resCoverageName',
          'resCoverageAmount',
          'resCoverageStatus',
        ]),
      ),
    })),
    resFlatRateStatisticsList: arr(d.resFlatRateStatisticsList).map((v) => ({
      ...filled(v, ['resCoverageName', 'resSelfCoverageAmt', 'resAvgGroupCoverageAmt']),
      ...opt(v, ['resCoverageCode']),
    })),
    resCarContractList: arr(d.resCarContractList).map((c) => ({
      ...filled<Car>(c, [...head, 'resContractStatus', 'commStartDate', 'commEndDate']),
      ...opt(c, ['commCarName', 'resCarNo', 'resContractor', 'resPremium', 'resPaymentCycle']),
      resCoverageLists: arr(c?.resCoverageLists).map((v) =>
        filled(v, ['resCoverageName', 'resCoverageAmount', 'resCoverageStatus']),
      ),
    })),
    ...(d.resActualLossPaymentList
      ? {
          resActualLossPaymentList: arr(d.resActualLossPaymentList).map((p) => ({
            ...filled<Paid>(p, [...head, 'resOccurDateTime']),
            resDetailList: arr(p?.resDetailList).map((x) => ({
              ...filled(x, ['resType', 'resReasonForPayment', 'resPaidAmount', 'resPaymentDate']),
              ...(typeof x?.resJudgeResult === 'string' ? { resJudgeResult: x.resJudgeResult } : {}),
            })),
          })),
        }
      : {}),
  };
}

/**
 * 정상(유지)이 아닌 상태면 그 값, 아니면 undefined. 내보험다보여 종료일은 만기일이고 해지일은 오지 않는다.
 * 해지·실효 계약도 살아 있던 동안의 사고는 보장되므로 빼지 않고 상태만 달아 둔다. 빈 상태는 유지로 본다.
 * 살아 있는 상태는 가입내역(isActiveStatus)과 같다: 계약부활·납입완료·납입면제도 유지다(부활한 계약에 예전 실효일을 쓰지 않게).
 */
const ended = (status: string): string | undefined => (isActiveStatus(status) ? undefined : status.trim());

/** 날짜 문자열 → ISO. 종신·빈 값·형식이 다른 값은 null. */
const dateOrNull = (s: string): string | null => (/^\d{8}$/.test(s) ? isoDate(s) : null);

/**
 * 계약 id. 증권번호가 가려져(12****) 같은 회사·같은 가입일의 다른 계약이 같은 id 가 될 수 있다.
 * 겹칠 때만 상품명을(그래도 겹치면 순번을) 붙인다. 안 겹치는 계약은 예전 id 그대로라 저장한 결정·해지일이 이어진다.
 */
function contractIds(rows: readonly { base: string; product: string; extra: string }[]): string[] {
  const count = (k: (r: { base: string; product: string; extra: string }) => string) => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(k(r), (m.get(k(r)) ?? 0) + 1);
    return m;
  };
  const byBase = count((r) => r.base);
  const withProduct = (r: { base: string; product: string }) => `${r.base}|${r.product}`;
  const byProduct = count(withProduct);
  // 상품명까지 같으면 만기·보험료 같은 계약 내용으로 가른다(응답 순서가 바뀌어도 같은 id)
  const withExtra = (r: { base: string; product: string; extra: string }) => `${withProduct(r)}|${r.extra}`;
  const byExtra = count(withExtra);
  const seen = new Map<string, number>();
  return rows.map((r) => {
    if (byBase.get(r.base) === 1) return r.base;
    if (byProduct.get(withProduct(r)) === 1) return withProduct(r);
    const id = withExtra(r);
    if (byExtra.get(id) === 1) return id;
    // 내용까지 모두 같아 가를 수 없을 때만 순번(어느 쪽이든 판정 결과가 같다)
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    return `${id}|${n}`;
  });
}

// 공급처가 특약 번호를 주지 않는다. 순서·다른 특약의 추가와 무관하게 같은 보장을 찾는다.
// 이름과 금액이 같아도 실손 담보 기간이 다르면 별도 보장이다.
function riderKey(
  policyId: string,
  product: string,
  kind: 'flat' | 'loss',
  category: string,
  name: string,
  value: string,
  start: string,
  end: string,
) {
  return (
    policyId + '#v2:' + JSON.stringify([kind, product.trim(), category.trim(), name.trim(), amount(value), start, end])
  );
}

export function fromCodefCredit4u(
  input: CodefCredit4uData | null | undefined,
  matcher: CoverageMatcher,
  insuredName: string,
): {
  policies: UnclaimedPolicy[];
  payments: PaidRecord[] | null;
  skipped: { notInsured: number; unmatchedRiders: number };
} {
  const data = clean(input);
  const policies: UnclaimedPolicy[] = [];
  const skipped = { notInsured: 0, unmatchedRiders: 0 };

  const flat = data.resFlatRateContractList ?? [];
  const flatIds = contractIds(
    flat.map((c) => ({
      base: `credit4u:${c.resCompanyNm}|${c.resPolicyNumber}|${dateOrNull(c.commStartDate)}`,
      product: c.resInsuranceName,
      // 판정에 쓰는 내용(만기·보험료·담보 이름·금액·상태)이 하나라도 다르면 순번 없이 가른다
      extra: `${c.resContractStatus}|${c.commEndDate}|${c.resPremium ?? ''}|${c.resCoverageLists
        .map(
          (v) =>
            `${v.resInsuredPerson}:${v.resAgreementType}:${v.resCoverageName}:${v.resCoverageAmount}:${v.resCoverageStatus}`,
        )
        .sort()
        .join(',')}`,
    })),
  );
  for (const [ci, c] of flat.entries()) {
    const startDate = dateOrNull(c.commStartDate);
    if (!startDate) continue;
    const policyId = flatIds[ci]!;
    // 보장 목록이 아예 없으면 판단할 것이 없다(피보험자 아님으로 세지 않는다)
    if (c.resCoverageLists.length === 0) continue;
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
        riderId: riderKey(
          policyId,
          c.resInsuranceName,
          'flat',
          v.resAgreementType,
          v.resCoverageName,
          v.resCoverageAmount,
          c.commStartDate,
          c.commEndDate,
        ),
        standardCode: hit.standardCode,
        riderName: v.resCoverageName,
        amount: amount(v.resCoverageAmount) ?? 0,
        ...(ended(v.resCoverageStatus) ? { status: ended(v.resCoverageStatus) } : {}),
      });
    }
    if (riders.length === 0) continue;
    policies.push({
      policyId,
      insurerName: normalizeInsurerName(c.resCompanyNm),
      productName: c.resInsuranceName,
      startDate,
      endDate: dateOrNull(c.commEndDate),
      ...(ended(c.resContractStatus) ? { status: ended(c.resContractStatus) } : {}),
      silsonGeneration: null,
      riders,
    });
  }

  const loss = data.resActualLossContractList ?? [];
  const lossIds = contractIds(
    loss.map((c) => ({
      base: `credit4u:${c.resCompanyNm}|${c.resPolicyNumber}|${c.resCoverageLists
        .map((v) => dateOrNull(v.commStartDate))
        .filter((d): d is string => d !== null)
        .reduce<string | null>((a, b) => (a === null || b < a ? b : a), null)}`,
      product: c.resInsuranceName,
      extra: `${c.resContractStatus}|${c.resCoverageLists
        .map(
          (v) =>
            `${v.resType}:${v.resCoverageName}:${v.commStartDate}-${v.commEndDate}:${v.resCoverageAmount}:${v.resCoverageStatus}`,
        )
        .sort()
        .join(',')}`,
    })),
  );
  for (const [ci, c] of loss.entries()) {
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
    const policyId = lossIds[ci]!;
    const riders = c.resCoverageLists.map((v) => ({
      riderId: riderKey(
        policyId,
        c.resInsuranceName,
        'loss',
        v.resType,
        v.resCoverageName,
        v.resCoverageAmount,
        v.commStartDate,
        v.commEndDate,
      ),
      standardCode: v.resType.includes('상해') || v.resCoverageName.includes('상해') ? 'SIL_01' : 'SIL_03',
      riderName: v.resCoverageName,
      amount: amount(v.resCoverageAmount) ?? 0,
      ...(ended(v.resCoverageStatus) ? { status: ended(v.resCoverageStatus) } : {}),
      // 담보마다 보장 기간이 달라(상해 2020, 질병 2025 등) 담보 기간을 그대로 넘긴다. 계약 기간은 그 합
      ...(dateOrNull(v.commStartDate) ? { startDate: dateOrNull(v.commStartDate)! } : {}),
      endDate: dateOrNull(v.commEndDate),
    }));
    policies.push({
      policyId,
      insurerName: normalizeInsurerName(c.resCompanyNm),
      productName: c.resInsuranceName,
      startDate,
      endDate,
      ...(ended(c.resContractStatus) ? { status: ended(c.resContractStatus) } : {}),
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

/**
 * 내보험다보여 계약을 판정 전에 정리한다(이미 저장된 제출본에도 쓴다 — 제출 때가 아니라 판정 때 부른다).
 * - 한 계약 안에서 이름·금액이 같은 특약은 하나만 남긴다. 같은 보장이 분류만 달리 두 줄로 오는 일이 있다.
 * - 수술 분류(SRG)로 맞춰졌어도 이름에 '술'이 없으면 뺀다. CI·주계약·진단비·치료비가 계약 분류 때문에
 *   수술로 잡혀 진료마다 후보가 생겼다(수술비가 아닌 보장).
 * 구형 순번과 같은 내용이 반복되는 특약은 제출본 안에서만 결정을 재사용한다.
 */
export function tidyPolicies(policies: readonly UnclaimedPolicy[], submissionId?: string): UnclaimedPolicy[] {
  // 계약 id 를 가르기 전(2026-12-10)에 저장된 제출본은 가려진 증권번호가 같은 계약들이 id 를 같이 쓴다.
  // 저장된 순서로 순번을 붙여 가른다(그 제출본 안에서는 순서가 고정이다). 예전 공용 key 로 저장한 결정·해지일은
  // 어느 계약 것인지 알 수 없어 어느 쪽에도 붙이지 않는다.
  const dup = new Map<string, number>();
  for (const p of policies) dup.set(p.policyId, (dup.get(p.policyId) ?? 0) + 1);
  const seq = new Map<string, number>();
  const out: UnclaimedPolicy[] = [];
  for (const p of policies) {
    let policyId = p.policyId;
    let renamed = (riderId: string) => riderId;
    if ((dup.get(p.policyId) ?? 0) > 1) {
      const n = (seq.get(p.policyId) ?? 0) + 1;
      seq.set(p.policyId, n);
      policyId = `${p.policyId}|${n}`;
      renamed = (riderId) =>
        riderId.startsWith(`${p.policyId}#`) ? `${policyId}${riderId.slice(p.policyId.length)}` : riderId;
    }
    const seen = new Set<string>();
    const repeated = new Set<string>();
    const ids = new Set<string>();
    for (const r of p.riders) {
      if (ids.has(r.riderId)) repeated.add(r.riderId);
      ids.add(r.riderId);
    }
    const riders = p.riders
      .filter((r) => {
        if (r.standardCode.startsWith('SRG_') && !r.riderName.includes('술')) return false;
        // 담보마다 기간이 따로 온 실손은 기간이 다르면 다른 담보다
        const k = `${r.riderName.trim()}|${r.amount}|${r.startDate ?? ''}|${r.endDate ?? ''}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .map((r) => {
        const old = p.policyId.startsWith('credit4u:') && /#\d+$/.test(r.riderId);
        const scoped = submissionId && (old || repeated.has(r.riderId) || policyId !== p.policyId);
        const riderId = renamed(r.riderId) + (scoped ? '#input:' + submissionId : '');
        return { ...r, riderId };
      });
    if (riders.length > 0) out.push({ ...p, policyId, riders });
  }
  return out;
}

/**
 * 실손 담보별 보장 기간이 없는 예전 제출본인가(2026-12-10 전 저장). 실손 담보가 둘 이상인데 기간이 없으면
 * 계약 전체 기간으로 판정하므로, 화면이 다시 조회를 권한다.
 */
export function lacksSilsonPeriods(policies: readonly UnclaimedPolicy[]): boolean {
  return policies.some((p) => {
    const sil = p.riders.filter((r) => r.standardCode.startsWith('SIL_'));
    return sil.length > 1 && sil.some((r) => r.endDate === undefined);
  });
}
