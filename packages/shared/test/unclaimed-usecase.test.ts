import { describe, expect, it } from 'vitest';
import type {
  ClaimHistorySource,
  HiraHistory,
  MedicalRecordSource,
  MedicalVisit,
  PaymentSource,
  PolicySource,
  UnclaimedPolicy,
  UnclaimedSources,
} from '../src/index.js';
import { findUnclaimedForCustomer, fromHira, hiraPdfSource } from '../src/index.js';

declare global {
  interface ImportMeta {
    glob(pattern: string, options: { query: string; import: string; eager: true }): Record<string, string>;
  }
}

const visit = (o: Partial<MedicalVisit> = {}): MedicalVisit => ({
  id: 'v1',
  date: '2025-06-20',
  provider: '다라병원',
  providerGrade: null,
  careType: 'inpatient',
  days: 5,
  kcd: 'K35.8',
  diseaseName: '급성 충수염',
  medicine: '양방',
  totalCost: 2500000,
  coveredSelfPay: null,
  nonCoveredSelfPay: null,
  source: 'hira_pdf',
  ...o,
});

const policy: UnclaimedPolicy = {
  policyId: 'p1',
  insurerName: '가나생명',
  productName: '테스트보험',
  startDate: '2022-01-01',
  endDate: null,
  silsonGeneration: null,
  riders: [{ riderId: 'r-hsp', standardCode: 'HSP_05', riderName: '질병입원일당', amount: 30000 }],
};

const medical = (visits: MedicalVisit[]): MedicalRecordSource => ({
  load: async () => ({ visits, procedures: [] }),
});
const policies = (list: UnclaimedPolicy[] = [policy]): PolicySource => ({ load: async () => list });
const history: ClaimHistorySource = { load: async () => ({ priorClaims: [], dismissedKeys: [] }) };
const sources = (o: Partial<UnclaimedSources> = {}): UnclaimedSources => ({
  medical: [medical([visit()])],
  policies: policies(),
  payments: { load: async () => [] },
  history,
  ...o,
});
const TODAY = '2026-12-07';

describe('findUnclaimedForCustomer', () => {
  it('의료 출처가 겹치는 진료를 한 번만 센다', async () => {
    const one = await findUnclaimedForCustomer(sources(), TODAY);
    const two = await findUnclaimedForCustomer(sources({ medical: [medical([visit()]), medical([visit()])] }), TODAY);
    expect(one.candidates.length).toBeGreaterThan(0);
    expect(two.candidates).toEqual(one.candidates);
  });

  it('겹치는 심평원 PDF 두 개의 같은 입원은 줄 번호가 달라도 한 번만 센다', async () => {
    const stay = (seq: number): HiraHistory => ({
      basic: [
        {
          seq,
          date: '2025-06-20',
          provider: '다라병원',
          department: '외과',
          visitType: '입원',
          rawCode: 'AK358',
          kcd: 'K35.8',
          diseaseName: '급성 충수염',
          medicine: '양방',
          days: 5,
          totalCost: 2500000,
        },
      ],
      detail: [],
      prescriptions: [],
      summary: [],
      printedOn: '2026-01-16',
      warnings: [],
    });
    const r = await findUnclaimedForCustomer(sources({ medical: [hiraPdfSource(stay(3)), hiraPdfSource(stay(11))] }), TODAY);
    const hsp = r.candidates.filter((c) => c.standardCode === 'HSP_05');
    expect(hsp).toHaveLength(1);
    expect(hsp[0]!.estimate.amount).toBe(150000);
  });

  it('지급 내역 출처가 없거나 null 을 주면 unavailable, 빈 목록이면 checked', async () => {
    const none = await findUnclaimedForCustomer(sources({ payments: null }), TODAY);
    const nul = await findUnclaimedForCustomer(
      sources({ payments: { load: async () => null } satisfies PaymentSource }),
      TODAY,
    );
    const empty = await findUnclaimedForCustomer(sources({ payments: { load: async () => [] } }), TODAY);
    expect(none.paymentCheck).toBe('unavailable');
    expect(nul.paymentCheck).toBe('unavailable');
    expect(empty.paymentCheck).toBe('checked');
  });

  it('출처의 오류는 감싸지 않고 그대로 올린다', async () => {
    const err = new Error('조회 실패');
    const bad: PolicySource = { load: () => Promise.reject(err) };
    await expect(findUnclaimedForCustomer(sources({ policies: bad }), TODAY)).rejects.toBe(err);
  });
});

describe('hiraPdfSource', () => {
  it('load 결과가 fromHira 의 visits·procedures 와 같다', async () => {
    const h: HiraHistory = {
      basic: [
        {
          seq: 1,
          date: '2025-03-10',
          provider: '가나의원',
          department: '내과',
          visitType: '외래',
          rawCode: 'AJ00',
          kcd: 'J00',
          diseaseName: '급성 비인두염',
          medicine: '양방',
          days: 1,
          totalCost: 40000,
        },
      ],
      detail: [
        {
          seq: 1,
          date: '2025-03-10',
          provider: '가나의원',
          name: '충수절제술',
          category: '처치 및 수술/처치 및 수술(양방)',
          dose: '',
          timesPerDay: '',
          totalDays: null,
        },
      ],
      prescriptions: [],
      summary: [],
      printedOn: '2026-01-16',
      warnings: [],
    };
    const { visits, procedures } = fromHira(h);
    expect(procedures.length).toBe(1);
    expect(await hiraPdfSource(h).load()).toEqual({ visits, procedures });
  });
});

describe('구조 경계', () => {
  // 이 패키지에는 node 타입이 없어 vite 의 glob 으로 원문을 읽는다(패턴은 리터럴이어야 한다).
  const applicationSrc = Object.values(import.meta.glob('../src/unclaimed/application/*.ts', { query: '?raw', import: 'default', eager: true }));
  const domainSrc = Object.values(import.meta.glob('../src/unclaimed/domain/*.ts', { query: '?raw', import: 'default', eager: true }));
  const importsOf = (src: string): string[] =>
    [...src.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]!);

  it('application 과 domain 은 adapters 를 import 하지 않는다', () => {
      expect(applicationSrc.length).toBeGreaterThan(0);
      expect(domainSrc.length).toBeGreaterThan(0);
    for (const src of [...applicationSrc, ...domainSrc]) {
      expect(importsOf(src).filter((p) => /adapters\//.test(p))).toEqual([]);
    }
  });

  it('domain 은 application 을 import 하지 않는다', () => {
    for (const src of domainSrc) {
      expect(importsOf(src).filter((p) => /application\//.test(p))).toEqual([]);
    }
  });
});

describe('공개 면', () => {
  it('unclaimed/index.ts 는 정해진 이름만 내보낸다(내부 단계는 domain 파일에서 직접 가져온다)', async () => {
    const api = await import('../src/unclaimed/index.js');
    expect(Object.keys(api).sort()).toEqual(
      [
        'DIAGNOSIS_GROUPS',
        'UNCLAIMED_COMMON',
        'findUnclaimed',
        'decisionKeysOf',
        'codefHiraHistory',
        'findUnclaimedForCustomer',
        'fromCodefCredit4u',
        'fromCodefHira',
        'fromHira',
        'hiraPdfSource',
        'inferSilsonGeneration',
        'isInjuryKcd',
        'contractsToCoveragePolicies',
        'fromCodefContracts',
        'isActiveStatus',
        'kcdInGroup',
        'normalizeInsurerName',
        'ruleFor',
        'tidyPolicies',
        'lacksSilsonPeriods',
        'damoaFeeOptions',
        'damoaStartDate',
        'fromDamoaCarInfo',
        'fromDamoaCars',
        'fromDamoaFee',
      ].sort(),
    );
  });
});
