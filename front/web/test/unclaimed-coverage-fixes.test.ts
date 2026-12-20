// 보장분석·미청구 판정 보강(2026-12-20 리뷰 재확인). 가짜 계약·진료만 쓴다.
import { describe, expect, it } from 'vitest';
import {
  createCoverageMatcher,
  SAMPLE_COVERAGE_MASTER,
  fromCodefContracts,
  fromCodefCredit4u,
  tidyPolicies,
  findUnclaimed,
  decisionKeysOf,
  type MedicalVisit,
  type UnclaimedPolicy,
} from '@inzent/shared';
import { readPastedPolicy } from '../src/features/customers/model/pastePolicy';
import { coverageContracts, runAnalysisFromContracts } from '../src/features/coverage-analysis/model/analysis';
import { withPolicyEnds } from '../src/features/unclaimed/model/lapse';
import { applyChanges, emptyDecisions, claimedKeys, dismissedKeys } from '../src/features/unclaimed/model/decisions';

const matcher = createCoverageMatcher(SAMPLE_COVERAGE_MASTER);
const name = '가상인';
const person = '가*인';
const today = '2026-12-17';
const now = new Date(today + 'T01:00:00Z');
const date = '2025-03-10';
const provider = '가상의원';
const visit = (careType: 'outpatient' | 'inpatient'): MedicalVisit => ({
  id: 'demo-' + careType,
  date,
  provider,
  careType,
  providerGrade: 'clinic',
  days: 1,
  kcd: 'K35.8',
  diseaseName: '충수염',
  medicine: '',
  totalCost: 50000,
  coveredSelfPay: 30000,
  nonCoveredSelfPay: null,
  source: 'hira',
});
const evaluate = (policies: UnclaimedPolicy[], dismissedKeys: string[] = [], inpatient = false) =>
  findUnclaimed({
    today,
    policies,
    dismissedKeys,
    visits: inpatient ? [visit('outpatient'), visit('inpatient')] : [visit('outpatient')],
    procedures: [{ date, provider, name: '충수절제술', level: 'surgery' }],
    payments: [],
    priorClaims: [],
  });
const base = {
  resCompanyNm: '가상손해보험',
  resPolicyNumber: 'Q-1300',
  resInsuranceName: '가상건강보험',
  resContractStatus: '정상',
};
const rider = (status = '정상') => ({
  resInsuredPerson: person,
  resCoverageName: '질병수술비',
  resCoverageAmount: '1,000,000',
  resAgreementType: '특약',
  resCoverageStatus: status,
});
const flat = (status = '정상', product = base.resInsuranceName, riderStatus = '정상') => ({
  resFlatRateContractList: [
    {
      ...base,
      resInsuranceName: product,
      resContractStatus: status,
      commStartDate: '20230301',
      commEndDate: '20991231',
      resPremium: '52300',
      resPaymentCycle: '월납',
      resCoverageLists: [rider(riderStatus)],
    },
  ],
});
const lossRider = (start: string, end: string) => ({
  commStartDate: start,
  commEndDate: end,
  resType: '급여',
  resCoverageName: '질병실손의료비',
  resCoverageAmount: '30,000,000',
  resCoverageStatus: '정상',
});
const loss = (resCoverageLists: ReturnType<typeof lossRider>[]) => ({
  resActualLossContractList: [
    {
      ...base,
      resInsuranceName: '가상실손보험',
      resInsuredPerson: person,
      resCoverageLists,
    },
  ],
});
const policies = (data: Parameters<typeof fromCodefCredit4u>[0], inputId = 'file-1') =>
  tidyPolicies(fromCodefCredit4u(data, matcher, name).policies, inputId);

const current = lossRider('20240101', '20261231');
const past = lossRider('20220101', '20231231');

describe('보장분석·미청구 판정', () => {
  it('붙여 넣은 증권의 증권번호를 남겨 같은 계약의 링크 조회와 두 번 합산하지 않는다', () => {
    const text = [
      '가상손해보험',
      '가상건강보험',
      '증권번호 Q-1300',
      '정상 2023.03.01 ~ 2099.12.31',
      '(매월납, 20년)',
      '52,300원',
      '특약 | 질병수술비 | 100만원 | 유지',
    ].join('\n');
    const p = readPastedPolicy(text, now);
    expect(p.policyNumber).toBe('Q-1300');
    const linked = fromCodefContracts(flat(), name).contracts;
    const saved = { ...p, premiumKrw: p.premium, contractStatus: 'existing' as const, keepStatus: 'in_force' as const };
    const r = runAnalysisFromContracts(coverageContracts(linked, [saved], today), 'client', now);
    expect(r.warnings).toHaveLength(0);
    expect(r.policies).toHaveLength(1);
    expect(r.rows.find((row) => row.standardCode === 'SRG_04')!.currentAmount).toBe(1000000);
  });

  it('가린 증권번호는 남기지 않는다', () => {
    const p = readPastedPolicy(['가상손해보험', '가상건강보험', '증권번호 Q-13**', '52,300원'].join('\n'), now);
    expect(p.policyNumber).toBeNull();
  });

  it('같은 원인 실손 담보가 과거·갱신 두 줄이면 순서와 관계없이 사고일을 보장하는 줄로 판정한다', () => {
    const run = (rs: ReturnType<typeof lossRider>[]) => evaluate(policies(loss(rs)));
    expect([run([past, current]).totals.claimable, run([current, past]).totals.claimable]).toEqual([20000, 20000]);
  });

  it('같은 날 같은 병원의 외래만 해당 없음으로 하면 입원은 후보로 남는다', () => {
    const input = policies(loss([current]));
    const all = evaluate(input, [], true);
    const outKey = all.candidates.find((c) => c.event.careType === 'outpatient')!.key;
    const result = evaluate(input, [outKey], true);
    expect(result.candidates.map((c) => c.event.careType)).toEqual(['inpatient']);
    expect(result.candidates[0]!.estimate.amount).toBe(24000);
  });

  it('같은 제출본을 다시 열어 특약 id에 꼬리표가 붙어도 예전 key로 저장한 해당 없음·청구 표시를 찾는다', () => {
    const raw = policies(flat())[0]!;
    const legacy = [{ ...raw, riders: [{ ...raw.riders[0]!, riderId: raw.policyId + '#1' }] }];
    const old = evaluate(tidyPolicies(legacy)).candidates[0]!;
    const newPolicies = tidyPolicies(legacy, 'file-1');
    const current = evaluate(newPolicies).candidates[0]!;
    expect(current.key).not.toBe(old.key);
    const dismissed = applyChanges(emptyDecisions(), {
      [old.key]: { decision: 'not_applicable', decidedAt: now.toISOString() },
    });
    const claimed = applyChanges(emptyDecisions(), { [old.key]: { decision: 'claim', decidedAt: now.toISOString() } });
    expect(evaluate(newPolicies, dismissedKeys(dismissed)).excluded.filter((x) => x.reason === 'dismissed')).toHaveLength(1);
    expect(decisionKeysOf(current).some((k) => claimedKeys(claimed).includes(k))).toBe(true);
  });

  it('계약부활로 다시 살아난 계약에는 예전 실효일을 쓰지 않는다', () => {
    const old = policies(flat('실효'))[0]!;
    const latest = policies(flat('계약부활'), 'file-2');
    expect(latest[0]?.status).toBeUndefined();
    const p = withPolicyEnds(latest, { [old.policyId]: '2024-04-05' });
    expect(p[0]?.endDate).not.toBe('2024-04-05');
    expect(evaluate(p).excluded.map((x) => x.reason)).not.toContain('outside_contract');
  });
});
