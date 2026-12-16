import { describe, expect, it } from 'vitest';
import {
  applyChanges,
  claimedKeys,
  dismissedKeys,
  emptyDecisions,
  parseDecisions,
} from '../../../src/features/unclaimed/model/decisions';
import { aliveAtLeastUntil, withPolicyEnds } from '../../../src/features/unclaimed/model/lapse';
import { fromCodefCredit4u, tidyPolicies, createCoverageMatcher, SAMPLE_COVERAGE_MASTER, findUnclaimed, type MedicalVisit } from '@inzent/shared';

// 결정 묶음(spec §4.3): { version: 1, decisions: { [candidateKey]: { decision, decidedAt, claimId? } } }
const AT = '2026-12-08T00:00:00.000Z';

describe('결정 묶음', () => {
  it('빈 묶음 + 해당 없음 → dismissedKeys 에 그 key, 되돌리기 → 빠진다', () => {
    const a = applyChanges(emptyDecisions(), { k1: { decision: 'not_applicable', decidedAt: AT } });
    expect(dismissedKeys(a)).toEqual(['k1']);
    const b = applyChanges(a, { k1: null });
    expect(dismissedKeys(b)).toEqual([]);
    expect(b.decisions).toEqual({});
  });

  it('청구는 목록에 남기고(dismissed 아님) 표시만 한다', () => {
    const a = applyChanges(emptyDecisions(), { k2: { decision: 'claim', decidedAt: AT } });
    expect(dismissedKeys(a)).toEqual([]);
    expect(claimedKeys(a)).toEqual(['k2']);
  });

  it('409 합치기: 서버 {a:claim} + 내 변경 {b:not_applicable} → 둘 다, 같은 key 는 내 변경 우선', () => {
    const server = applyChanges(emptyDecisions(), {
      a: { decision: 'claim', decidedAt: AT },
      b: { decision: 'claim', decidedAt: AT },
    });
    const merged = applyChanges(server, { b: { decision: 'not_applicable', decidedAt: AT } });
    expect(merged.decisions.a?.decision).toBe('claim');
    expect(merged.decisions.b?.decision).toBe('not_applicable');
    expect(server.decisions.b?.decision).toBe('claim'); // 원본은 그대로
  });

  it('읽기: 모양이 틀린 항목은 버리고, 버전이 다르면 빈 묶음', () => {
    const p = parseDecisions({
      version: 1,
      decisions: { ok: { decision: 'claim', decidedAt: AT }, bad: { decision: 'maybe' }, worse: 3 },
    });
    expect(Object.keys(p.decisions)).toEqual(['ok']);
    expect(parseDecisions({ version: 2, decisions: {} })).toEqual(emptyDecisions());
    expect(parseDecisions(null)).toEqual(emptyDecisions());
  });
});

describe('해지·실효일(policyEnds)', () => {
  it('결정 묶음에 같이 저장·복원되고 null 이면 지운다, 형식이 틀린 날짜는 버린다', () => {
    const a = applyChanges(emptyDecisions(), {}, { p1: '2025-01-01', p2: '2024-06-30' });
    expect(a.policyEnds).toEqual({ p1: '2025-01-01', p2: '2024-06-30' });
    const b = applyChanges(a, {}, { p1: null });
    expect(b.policyEnds).toEqual({ p2: '2024-06-30' });
    expect(applyChanges(b, {}, { p2: null }).policyEnds).toBeUndefined();
    expect(parseDecisions(JSON.parse(JSON.stringify(b))).policyEnds).toEqual({ p2: '2024-06-30' });
    expect(parseDecisions({ version: 1, decisions: {}, policyEnds: { p: '20250101', q: 3 } }).policyEnds).toBeUndefined();
  });
});

describe('withPolicyEnds · aliveAtLeastUntil', () => {
  const pol = {
    policyId: 'p1',
    insurerName: '마바생명',
    productName: '마바건강',
    startDate: '2018-01-01',
    endDate: '2040-01-01',
    status: '실효',
    silsonGeneration: null,
    riders: [],
  };
  it('넣은 날을 종료일로 쓰고(만기보다 이를 때) 해지일 모름 상태를 뗀다', () => {
    const [p] = withPolicyEnds([pol], { p1: '2025-01-01' });
    expect(p).toMatchObject({ endDate: '2025-01-01' });
    expect(p!.status).toBeUndefined();
    expect(withPolicyEnds([pol], { p1: '2050-01-01' })[0]!.endDate).toBe('2040-01-01');
    expect(withPolicyEnds([pol], undefined)[0]).toEqual(pol);
  });
  it('특약 id 로 넣은 날은 그 특약(소멸 보장)의 종료일로 쓰고 소멸 상태를 뗀다. 계약은 그대로', () => {
    const live = {
      ...pol,
      status: undefined,
      riders: [
        { riderId: 'p1#1', standardCode: 'SRG_04', riderName: '질병수술비', amount: 500000, status: '소멸' },
        { riderId: 'p1#2', standardCode: 'CAN_01', riderName: '암진단비', amount: 1000000 },
      ],
    };
    const [p] = withPolicyEnds([live], { 'p1#1': '2024-06-30' });
    expect(p!.endDate).toBe('2040-01-01');
    expect(p!.riders[0]).toMatchObject({ endDate: '2024-06-30' });
    expect(p!.riders[0]!.status).toBeUndefined();
    expect(p!.riders[1]).toBe(live.riders[1]);
    // 그 특약의 사고: 소멸일 뒤면 계약 기간 밖, 앞이면 후보
    const visit = (date: string): MedicalVisit => ({
      id: date,
      date,
      provider: '가나병원',
      providerGrade: 'hospital',
      careType: 'outpatient',
      days: 1,
      kcd: 'K35.8',
      diseaseName: '충수염',
      medicine: '',
      totalCost: null,
      coveredSelfPay: null,
      nonCoveredSelfPay: null,
      source: 'hira',
    });
    const run = (date: string) =>
      findUnclaimed({
        today: '2026-12-08',
        visits: [visit(date)],
        procedures: [{ date, provider: '가나병원', name: '충수절제술', level: 'surgery' }],
        policies: [p!],
        payments: [],
        priorClaims: [],
        dismissedKeys: [],
      });
    expect(run('2025-03-10').excluded.find((x) => x.standardCode === 'SRG_04')?.reason).toBe('outside_contract');
    expect(run('2024-03-10').candidates.map((c) => c.standardCode)).toContain('SRG_04');
  });
  it('같은 보험사 실손 지급 기록의 가장 늦은 사고일', () => {
    const paid = (insurerName: string, accidentDate: string | null) => ({
      insurerName,
      accidentDate,
      paidDate: null,
      amount: null,
      description: '',
    });
    expect(
      aliveAtLeastUntil(pol, [paid('마바생명', '2023-05-01'), paid('마바생명', '2024-02-01'), paid('가나', '2025-01-01')]),
    ).toBe('2024-02-01');
    expect(aliveAtLeastUntil(pol, null)).toBeNull();
  });
});

it('재조회에서 순서만 달라진 특약은 실효일이 뒤바뀌지 않는다', () => {
  const matcher = createCoverageMatcher(SAMPLE_COVERAGE_MASTER);
  const cover = (o: Record<string, string> = {}) => ({
    resInsuredPerson: '홍*동',
    resCoverageName: '질병수술비',
    resCoverageAmount: '1,000,000',
    resAgreementType: '특약',
    resCoverageStatus: '정상',
    ...o,
  });
  const flat = (o: Record<string, unknown> = {}) => ({
    resCompanyNm: '가나손해보험',
    resPolicyNumber: '12****',
    resInsuranceName: '테스트건강',
    commStartDate: '20230301',
    commEndDate: '20991231',
    resContractStatus: '정상',
    resCoverageLists: [cover()],
    ...o,
  });

  const a = cover({ resCoverageStatus: '실효' });
  const b = cover({ resCoverageName: '질병입원일당' });
  const load = (resCoverageLists: unknown[]) =>
    tidyPolicies(
      fromCodefCredit4u({ resFlatRateContractList: [flat({ resCoverageLists })] }, matcher, '홍길동').policies,
    );
  const old = load([a, b]);
  expect(old[0]!.riders).toHaveLength(2);
  const ends = { [old[0]!.riders[0]!.riderId]: '2024-03-04' };
  expect(withPolicyEnds(load([b]), ends)[0]!.riders[0]!.endDate).toBeUndefined();
  expect(withPolicyEnds(load([cover()]), ends)[0]!.riders[0]!.endDate).toBeUndefined();
  const now = withPolicyEnds(load([b, cover({ resCoverageAmount: '3000000' }), a]), ends)[0]!;
  expect(now.riders.find((r) => r.endDate === '2024-03-04')?.riderName).toBe('질병수술비');
});
