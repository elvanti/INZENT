import { describe, expect, it } from 'vitest';
import type { BasicVisit, DetailItem, HiraHistory } from '../src/index.js';
import { findUnclaimed, fromHira } from '../src/index.js';

const basic = (o: Partial<BasicVisit> & { seq: number; date: string; provider: string }): BasicVisit => ({
  department: '내과',
  visitType: '외래',
  rawCode: 'AJ00',
  kcd: 'J00',
  diseaseName: '급성 비인두염',
  medicine: '양방',
  days: 1,
  totalCost: 40000,
  ...o,
});
const detail = (o: Partial<DetailItem> & { seq: number; date: string; provider: string; name: string }): DetailItem => ({
  category: '처치 및 수술/처치 및 수술(양방)',
  dose: '',
  timesPerDay: '',
  totalDays: null,
  ...o,
});

const history = (): HiraHistory => ({
  basic: [
    basic({ seq: 1, date: '2025-03-10', provider: '가나의원' }),
    basic({ seq: 2, date: '2025-04-02', provider: '가나의원' }),
    basic({
      seq: 3,
      date: '2025-06-20',
      provider: '다라병원',
      visitType: '입원',
      kcd: 'K35.8',
      diseaseName: '급성 충수염',
      days: 5,
      totalCost: 2500000,
    }),
    basic({ seq: 4, date: '2025-03-10', provider: '마바약국', rawCode: '$', kcd: null, diseaseName: '', medicine: '', totalCost: 8000 }),
  ],
  detail: [
    detail({ seq: 1, date: '2025-06-21', provider: '다라병원', name: '충수절제술' }),
    detail({ seq: 2, date: '2025-06-21', provider: '다라병원', name: '충수절제술' }), // 중복
    detail({ seq: 3, date: '2025-06-21', provider: '다라병원', name: '창상처치' }), // 수술 아님
    detail({ seq: 4, date: '2025-06-22', provider: '다라병원', name: '관절경하 활막 생검술' }),
    detail({ seq: 5, date: '2025-03-10', provider: '가나의원', name: '감기약', category: '약제' }),
    detail({ seq: 6, date: '2025-06-23', provider: '다라병원', name: '관절강내주사술' }), // 수술 이름은 아니지만 …술 → 확인 대상
  ],
  prescriptions: [],
  summary: [],
  printedOn: '2026-01-16',
  warnings: [],
});

describe('fromHira', () => {
  it('진료 한 줄을 MedicalVisit 으로 바꾸고 급여·비급여 본인부담은 모른다고 둔다', () => {
    const { visits } = fromHira(history());
    expect(visits.map((v) => v.careType)).toEqual(['outpatient', 'outpatient', 'inpatient', 'pharmacy']);
    expect(visits.every((v) => v.coveredSelfPay === null && v.nonCoveredSelfPay === null)).toBe(true);
    expect(visits.every((v) => v.providerGrade === null && v.source === 'hira_pdf')).toBe(true);
    expect(visits[0]).toMatchObject({
      id: 'hira:2025-03-10|가나의원|외래|J00|1|40000#1',
      kcd: 'J00',
      diseaseName: '급성 비인두염',
      medicine: '양방',
      days: 1,
      totalCost: 40000,
    });
    expect(visits[2]).toMatchObject({ days: 5, kcd: 'K35.8' });
    expect(visits[3]!.kcd).toBeNull();
  });

  it('진료 id 는 내용으로 만든다: 줄 번호가 달라도 같은 줄은 같은 id, 한 PDF 안의 똑같은 두 줄은 다른 id', () => {
    const row = { date: '2025-03-10', provider: '가나 의원' };
    const a = fromHira({ ...history(), basic: [basic({ seq: 7, ...row })] }).visits;
    const b = fromHira({ ...history(), basic: [basic({ seq: 1, date: '2025-03-10', provider: '가나의원' })] }).visits;
    expect(a[0]!.id).toBe(b[0]!.id);
    const twice = fromHira({ ...history(), basic: [basic({ seq: 1, ...row }), basic({ seq: 2, ...row })] }).visits;
    expect(new Set(twice.map((v) => v.id)).size).toBe(2);
  });

  it('세부 진료 중 수술·확인 대상만 같은 날·기관·이름 중복 없이 뽑는다', () => {
    const { procedures } = fromHira(history());
    expect(procedures).toEqual([
      { date: '2025-06-21', provider: '다라병원', name: '충수절제술', level: 'surgery' },
      { date: '2025-06-22', provider: '다라병원', name: '관절경하 활막 생검술', level: 'surgery' },
      { date: '2025-06-23', provider: '다라병원', name: '관절강내주사술', level: 'check' },
    ]);
  });

  it('자료 범위는 진료일의 최소·최대, 비었으면 null', () => {
    expect(fromHira(history()).dataRange).toEqual({ from: '2025-03-10', to: '2025-06-20' });
    expect(fromHira({ ...history(), basic: [], detail: [] }).dataRange).toEqual({ from: null, to: null });
  });

  it('findUnclaimed 와 이어 붙이면 정액(수술비·입원일당)은 확인 필요, 실손은 청구 가능 목록에 없다', () => {
    const r = findUnclaimed({
      ...fromHira(history()),
      today: '2026-12-07',
      policies: [
        {
          policyId: 'p1',
          insurerName: '가나생명',
          productName: '테스트보험',
          startDate: '2022-01-01',
          endDate: null,
          silsonGeneration: 'gen4',
          riders: [
            { riderId: 'r-srg', standardCode: 'SRG_04', riderName: '질병수술비', amount: 500000 },
            { riderId: 'r-hsp', standardCode: 'HSP_05', riderName: '질병입원일당', amount: 30000 },
            { riderId: 'r-sil', standardCode: 'SIL_03', riderName: '실손 통원', amount: 0 },
          ],
        },
      ],
      payments: null,
      priorClaims: [],
      dismissedKeys: [],
    });
    const confirm = r.candidates.filter((c) => c.tier === 'needs_check').map((c) => c.standardCode);
    expect(confirm).toContain('SRG_04');
    expect(confirm).toContain('HSP_05');
    // 심평원 자료는 본인부담금이 없고 지급 내역도 못 받아 실손은 청구 가능으로 낼 수 없다.
    expect(r.candidates.filter((c) => c.standardCode === 'SILSON')).toEqual([]);
    expect(r.excluded.some((e) => e.reason === 'silson_not_claimable')).toBe(true);
    expect(r.dataRange).toEqual({ from: '2025-03-10', to: '2025-06-20' });
  });

  it('상해: 입원 둘째 날 수술(기관 띄어쓰기 다름)은 상해수술비 확인 필요, 질병수술비 후보는 없다', () => {
    const h = history();
    const injury: HiraHistory = {
      ...h,
      basic: [
        ...h.basic,
        basic({
          seq: 5,
          date: '2025-09-01',
          provider: '라마 정형외과',
          department: '정형외과',
          visitType: '입원',
          rawCode: 'AS821',
          kcd: 'S82.1',
          diseaseName: '경골 근위부의 골절',
          days: 7,
          totalCost: 3200000,
        }),
      ],
      detail: [...h.detail, detail({ seq: 7, date: '2025-09-02', provider: '라마정형외과', name: '경골 골절 관혈적 정복 및 내고정술' })],
    };
    const r = findUnclaimed({
      ...fromHira(injury),
      today: '2026-12-07',
      policies: [
        {
          policyId: 'p1',
          insurerName: '가나생명',
          productName: '테스트보험',
          startDate: '2022-01-01',
          endDate: null,
          silsonGeneration: 'gen4',
          riders: [
            { riderId: 'r-srg', standardCode: 'SRG_04', riderName: '질병수술비', amount: 500000 },
            { riderId: 'r-inj', standardCode: 'SRG_12', riderName: '상해수술비', amount: 300000 },
          ],
        },
      ],
      payments: null,
      priorClaims: [],
      dismissedKeys: [],
    });
    const sept = r.candidates.filter((c) => c.event.date === '2025-09-02');
    expect(sept.map((c) => [c.standardCode, c.tier])).toEqual([['SRG_12', 'needs_check']]);
    expect(sept[0]!.event.kcd).toBe('S82.1');
  });
});
