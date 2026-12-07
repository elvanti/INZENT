import { describe, expect, it } from 'vitest';
import { fromCodefHira, type CodefHiraData } from '../src/unclaimed/index.js';

const line = (o: Partial<NonNullable<CodefHiraData['resBasicTreatList']>[number]> = {}) => ({
  resTreatStartDate: '20250310',
  resHospitalName: '가나병원',
  resTreatType: '입원',
  resDiseaseCode: 'K80.2',
  resDiseaseName: '담석',
  resVisitDays: '5',
  resTotalAmount: '3,000,000',
  resPublicCharge: '2400000',
  resDeductibleAmt: '600000',
  ...o,
});
const range = { from: '2023-01-01', to: '2025-12-31' };

describe('fromCodefHira', () => {
  it('기본진료 줄을 진료로 바꾼다', () => {
    const { visits, dataRange } = fromCodefHira({ resBasicTreatList: [line()] }, range);
    expect(visits).toHaveLength(1);
    expect(visits[0]).toMatchObject({
      date: '2025-03-10',
      careType: 'inpatient',
      days: 5,
      kcd: 'K80.2',
      totalCost: 3000000,
      coveredSelfPay: 600000,
      nonCoveredSelfPay: null,
      source: 'hira',
      providerGrade: null,
    });
    expect(dataRange).toEqual(range);
  });

  it('약국은 pharmacy, 외래는 outpatient', () => {
    const { visits } = fromCodefHira(
      { resBasicTreatList: [line({ resHospitalName: '온누리약국' }), line({ resTreatType: '외래', resTreatStartDate: '20250401' })] },
      range,
    );
    expect(visits.map((v) => v.careType)).toEqual(['pharmacy', 'outpatient']);
  });

  it('상병코드가 비었거나 가려졌으면 kcd 는 null', () => {
    const { visits } = fromCodefHira(
      { resBasicTreatList: [line({ resDiseaseCode: '' }), line({ resDiseaseCode: 'AA****', resTreatStartDate: '20250311' }), line({ resDiseaseCode: undefined, resTreatStartDate: '20250312' })] },
      range,
    );
    expect(visits.map((v) => v.kcd)).toEqual([null, null, null]);
  });

  it('빈 금액 문자열은 null', () => {
    const { visits } = fromCodefHira({ resBasicTreatList: [line({ resTotalAmount: '', resDeductibleAmt: '' })] }, range);
    expect(visits[0]).toMatchObject({ totalCost: null, coveredSelfPay: null });
  });

  it('세부진료는 수술만 남기고 같은 날·기관·이름은 합친다', () => {
    const d = { resTreatStartDate: '20250310', resHospitalName: '가나병원', resTreatType: '처치 및 수술' };
    const { procedures } = fromCodefHira(
      {
        resDetailTreatList: [
          { ...d, resCodeName: '복강경하 담낭절제술' },
          { ...d, resCodeName: '복강경하 담낭절제술' },
          { ...d, resCodeName: '주사료' },
          { ...d, resTreatType: '검사', resCodeName: '혈액검사' },
        ],
      },
      range,
    );
    expect(procedures).toEqual([
      { date: '2025-03-10', provider: '가나병원', name: '복강경하 담낭절제술', level: 'surgery' },
    ]);
  });

  it('배열 입력은 합친다', () => {
    const { visits } = fromCodefHira(
      [{ resBasicTreatList: [line()] }, { resBasicTreatList: [line({ resTreatStartDate: '20250501' })] }],
      range,
    );
    expect(visits.map((v) => v.date)).toEqual(['2025-03-10', '2025-05-01']);
    expect(new Set(visits.map((v) => v.id)).size).toBe(2);
  });
});
