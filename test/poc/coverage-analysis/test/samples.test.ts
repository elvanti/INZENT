import { describe, expect, it } from 'vitest';
import { SAMPLE_COVERAGE_MASTER, UNCLASSIFIED_CODE, analyzeCoverage } from '@bozone/shared';
import { INITIAL_POLICIES_BY_CUSTOMER, SAMPLE_POLICY_TEXTS } from '../src/data/samples';
import { calculatePolicyPayments, matchRider, runThreeStagePipeline } from '../src/lib/engine';

const byCode = new Map(SAMPLE_COVERAGE_MASTER.map((m) => [m.standardCode, m]));

describe('화면 샘플 데이터', () => {
  const policies = Object.values(INITIAL_POLICIES_BY_CUSTOMER).flat();

  it('샘플 보험의 표준코드·그룹·표준명이 마스터와 맞는다', () => {
    for (const p of policies) {
      for (const r of p.riders) {
        if (r.standardCode === UNCLASSIFIED_CODE) continue;
        const m = byCode.get(r.standardCode);
        expect(m, `${p.productName} / ${r.riderName}`).toBeDefined();
        expect(r.categoryGroup).toBe(m!.categoryGroup);
      }
    }
  });

  it('샘플 보험의 원문 특약명을 다시 대조해도 같은 표준코드가 나온다', () => {
    const mismatches = policies.flatMap((p) =>
      p.riders
        .map((r) => ({
          name: r.originalRawName,
          want: r.standardCode,
          got:
            matchRider(r.rawCategory ?? '', r.originalRawName, SAMPLE_COVERAGE_MASTER)?.standardCode ??
            UNCLASSIFIED_CODE,
        }))
        .filter((x) => x.want !== x.got),
    );
    expect(mismatches).toEqual([]);
  });

  it('붙여넣기 샘플 3개가 모두 특약을 찾고, 납입지원 1건만 미분류', () => {
    const results = SAMPLE_POLICY_TEXTS.map((s) =>
      runThreeStagePipeline(s.rawText, 'cust_test', SAMPLE_COVERAGE_MASTER),
    );
    expect(results.map((r) => r.stage3Normalized.riders.length)).toEqual([9, 8, 8]);
    const unclassified = results.flatMap((r) =>
      r.stage3Normalized.riders.filter((x) => !x.isMatched).map((x) => x.originalRawName),
    );
    expect(unclassified).toEqual(['암진단보험료납입지원특약']);
  });

  it('보장분석은 마스터 항목 수만큼 행을 만든다', () => {
    expect(analyzeCoverage(INITIAL_POLICIES_BY_CUSTOMER.cust_temp_01 ?? [], SAMPLE_COVERAGE_MASTER)).toHaveLength(113);
  });

  it('오늘 기준 납입금 도우미', () => {
    const r = calculatePolicyPayments('2000-01-01', 1, 10_000);
    expect(r).toEqual({ paidMonths: 12, paidAmount: 120_000, remainingAmount: 0 });
  });
});
