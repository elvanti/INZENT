// @vitest-environment jsdom
// 고객 상세 [고지의무] 탭: 고객 링크 제출본의 심평원 자료로 바로 판정한다. 값은 모두 지어낸 것.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { DisclosureTab } from '../src/features/disclosure/DisclosureTab';
import type { CustomerSubmission } from '../src/features/unclaimed';

afterEach(cleanup);

// 2025-10-01 충수염 입원 4일, 조회일 2025-11-20
const V3: CustomerSubmission = {
  kind: 'ok',
  fileId: 'f1',
  submission: {
    version: 3,
    fetchedAt: '2025-11-20T01:00:00.000Z',
    medical: {
      lists: [
        {
          resBasicTreatList: [
            {
              resTreatStartDate: '20251001',
              resHospitalName: '셋병원',
              resDepartment: '외과',
              resTreatType: '입원',
              resDiseaseCode: 'K358',
              resDiseaseName: '급성 충수염',
              resVisitDays: '4',
              resTotalAmount: '1200000',
            },
          ],
          resDetailTreatList: [],
          resPrescribeDrugList: [],
        },
      ],
      range: { from: '2020-11-20', to: '2025-11-20' },
    },
    insurance: { policies: [], payments: null, skipped: { notInsured: 0, unmatchedRiders: 0 }, contracts: [], statistics: [] },
  } as never,
};

describe('DisclosureTab', () => {
  it('제출본 심평원 자료로 바로 판정한다(기준일을 비우면 조회한 날)', () => {
    render(<DisclosureTab data={V3} />);
    const result = screen.getByLabelText('판정 결과');
    expect(within(result).getByText('결과(기준일 2025-11-20)')).toBeTruthy();
    expect(within(within(result).getByLabelText(/^S1 /)).getByText('예')).toBeTruthy();
    expect(screen.queryByText(/PDF/)).toBeNull();
  });

  it('제출본이 없으면 링크 조회 안내, 옛 v1 이면 다시 조회 안내', () => {
    render(<DisclosureTab data={{ kind: 'none' }} />);
    expect(screen.getByText(/고객 링크로 조회해 주세요/)).toBeTruthy();
    cleanup();
    const v1: CustomerSubmission = {
      kind: 'ok',
      fileId: 'f1',
      submission: {
        version: 1,
        fetchedAt: '',
        medical: { visits: [], procedures: [], dataRange: { from: '', to: '' } },
        insurance: { policies: [], payments: null, skipped: { notInsured: 0, unmatchedRiders: 0 } },
      },
    };
    render(<DisclosureTab data={v1} />);
    expect(screen.getByText(/다시 조회해 주세요/)).toBeTruthy();
    expect(screen.queryByLabelText('판정 결과')).toBeNull();
  });
});
