// @vitest-environment jsdom
// 고객 상세 [고지의무] 탭: 고객 링크 제출본의 심평원 자료로 바로 판정하고, 없으면 그 고객으로 PDF·직접 입력 판정. 값은 모두 지어낸 것.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { Provider } from 'react-redux';
import { ToastProvider } from '@inzent/ui';
import { DisclosureTab } from '../src/features/disclosure/DisclosureTab';
import { PdfOpenError } from '../src/features/disclosure/pdf';
import { StepUpProvider } from '../src/features/security';
import type { CustomerSubmission } from '../src/features/unclaimed';
import { baseApi } from '../src/platform/api/baseApi';
import { store } from '../src/state/store';
import { BASIC_COLUMNS, hiraPage } from './fixtures/hira-pages';
import { fakeApi, signedIn } from './app-harness';

const read = vi.hoisted(() => vi.fn());
vi.mock('../src/features/disclosure/pdf', async (orig) => ({
  ...(await orig<typeof import('../src/features/disclosure/pdf')>()),
  readHiraPdf: read,
}));
// 링크 자료는 탭 묶음이 이미 열어 넘긴다 — 탭 안에서 다시 열면(본인 확인 창이 뜬다) 안 된다
const linkHira = vi.hoisted(() => vi.fn());
vi.mock('../src/features/unclaimed', async (orig) => ({
  ...(await orig<typeof import('../src/features/unclaimed')>()),
  loadLinkHira: (id: string) => () => linkHira(id),
}));

afterEach(() => {
  cleanup();
  read.mockReset();
  linkHira.mockReset();
});

/** 직접 입력·PDF 판정은 고객 조회(API 훅)를 써서 스토어·라우터 안에서 그린다 */
const renderTab = (data: CustomerSubmission) => {
  signedIn();
  store.dispatch(baseApi.util.resetApiState());
  return render(
    <Provider store={store}>
      <ToastProvider>
        <StepUpProvider>
          <MemoryRouter>
            <DisclosureTab customerId="c1" data={data} />
          </MemoryRouter>
        </StepUpProvider>
      </ToastProvider>
    </Provider>,
  );
};
const C1 = { 'GET /v1/customers/c1': (): [number, unknown] => [200, { id: 'c1', name: '최손해', rrnMasked: '920408-1******' }] };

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
    render(<DisclosureTab customerId="c1" data={V3} />);
    const result = screen.getByLabelText('판정 결과');
    expect(within(result).getByText('결과(기준일 2025-11-20)')).toBeTruthy();
    expect(within(within(result).getByLabelText(/^S1 /)).getByText('예')).toBeTruthy();
    expect(screen.queryByLabelText('PDF 올리기')).toBeNull();
  });

  it('링크 결과가 있어도 [PDF·직접 입력으로 판정]으로 바꿔 PDF 를 올릴 수 있고, 다시 링크 결과로 돌아온다', async () => {
    fakeApi(C1);
    renderTab(V3);
    fireEvent.click(screen.getByRole('button', { name: 'PDF·직접 입력으로 판정' }));
    expect(await screen.findByLabelText('PDF 올리기')).toBeTruthy();
    expect(screen.getByLabelText('상병코드 1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '링크 조회 결과로 판정' }));
    expect(within(screen.getByLabelText('판정 결과')).getByText('결과(기준일 2025-11-20)')).toBeTruthy();
    expect(screen.queryByLabelText('PDF 올리기')).toBeNull();
  });

  it('맨 위 요약 칸: 표준체·간편체 답과 고지 질병·이유를 한 글로 모으고 [전체 복사]로 그대로 복사한다', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<DisclosureTab customerId="c1" data={V3} />);
    const box = screen.getByLabelText('고지의무 요약');
    const text = box.querySelector('pre')!.textContent!;
    expect(text).toContain('[고지의무 요약] 기준일 2025-11-20');
    expect(text).toContain('■ 표준체');
    expect(text).toContain('■ 간편체');
    expect(text).toMatch(/S1\. .+: 예/);
    expect(text).toContain('[고지] K35');
    expect(text).toContain('충수염');
    // 요약이 판정 결과보다 위에 있다
    expect(box.compareDocumentPosition(screen.getByLabelText('판정 결과')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(within(box).getByRole('button', { name: '전체 복사' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(text));
    expect(await within(box).findByText('복사했습니다.')).toBeTruthy();
  });

  it('제출본이 없으면 링크 안내와 함께 이 고객으로 직접 입력해 판정한다(고객 검색·링크 다시 열기 없음)', async () => {
    const api = fakeApi(C1);
    renderTab({ kind: 'none' });
    expect(screen.getByText(/고객 링크로 조회하면/)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: '고지의무 판정' })).toBeNull();
    expect(screen.queryByLabelText(/^고객/)).toBeNull();
    expect(screen.queryByRole('button', { name: '고객 링크 조회 결과로 보기' })).toBeNull();
    fireEvent.change(screen.getByLabelText('기준일'), { target: { value: '2026-11-01' } });
    fireEvent.change(screen.getByLabelText('진료일 1'), { target: { value: '2026-10-10' } });
    fireEvent.change(screen.getByLabelText('상병코드 1'), { target: { value: 'I10.9' } });
    fireEvent.change(screen.getByLabelText('상병명 1'), { target: { value: '고혈압' } });
    fireEvent.click(screen.getByRole('button', { name: '판정' }));
    expect(within(screen.getByLabelText('판정 결과')).getByText('결과(기준일 2026-11-01)')).toBeTruthy();
    await waitFor(() => expect(api.calls.map((c) => c.key)).toContain('GET /v1/customers/c1'));
    expect(linkHira).not.toHaveBeenCalled();
  });

  it('제출본이 없어도 잠긴 심평원 PDF 를 이 고객의 생년월일 8자리로 열어 바로 판정한다', async () => {
    // 1992-04-08 생 고객의 PDF 만 열린다(심평원 PDF 비밀번호 = 생년월일 8자리)
    read.mockImplementation(async (_b: Uint8Array, pw?: string) => {
      if (pw !== '19920408') throw new PdfOpenError(pw ? 'WRONG_PASSWORD' : 'NEED_PASSWORD', '비밀번호');
      return [
        hiraPage({
          title: '기본진료정보',
          printed: '2025-11-20 5:06 PM',
          columns: BASIC_COLUMNS,
          rows: [[['1'], ['2025-10-01'], ['셋병원'], ['외과'], ['입원'], ['AK358'], ['(양방)급성 충수염'], ['4'], ['1,200,000']]],
        }),
      ];
    });
    fakeApi(C1);
    renderTab({ kind: 'none' });
    fireEvent.change(screen.getByLabelText('PDF 올리기'), {
      target: { files: [new File([new Uint8Array([37, 80, 68, 70])], '기본진료정보.pdf', { type: 'application/pdf' })] },
    });
    const list = await screen.findByRole('list', { name: '올린 PDF' });
    await within(list).findByText('읽음');
    expect(read).toHaveBeenLastCalledWith(expect.any(Uint8Array), '19920408');
    const result = await screen.findByLabelText('판정 결과');
    expect(within(result).getByText('결과(기준일 2025-11-20)')).toBeTruthy();
  });

  it('옛 v1 제출본이면 다시 조회 안내와 함께 직접 입력 칸을 둔다', () => {
    fakeApi(C1);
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
    renderTab(v1);
    expect(screen.getByText(/다시 조회하거나/)).toBeTruthy();
    expect(screen.queryByLabelText('판정 결과')).toBeNull();
    expect(screen.getByLabelText('상병코드 1')).toBeTruthy();
    expect(screen.getByRole('button', { name: '판정' })).toBeTruthy();
  });
});
