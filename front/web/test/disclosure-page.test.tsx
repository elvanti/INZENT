// @vitest-environment jsdom
// 고지의무 판정 화면: 심평원 PDF 를 올리면 그 기록으로 판정(잠긴 파일은 비밀번호로 다시 열기). pdf.js 는 흉내 내고 합성 페이지를 돌려준다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { BASIC_COLUMNS, hiraPage } from './fixtures/hira-pages';
import { PdfOpenError } from '../src/features/disclosure/pdf';
import { fakeApi, renderApp, signedIn } from './app-harness';

const read = vi.hoisted(() => vi.fn());
vi.mock('../src/features/disclosure/pdf', async (orig) => ({
  ...(await orig<typeof import('../src/features/disclosure/pdf')>()),
  readHiraPdf: read,
}));

// 출력일 2025-11-20, 3개월 안(2025-10-01) 충수염 입원 4일 — 지어낸 자료
const BASIC = hiraPage({
  title: '기본진료정보',
  printed: '2025-11-20 5:06 PM',
  columns: BASIC_COLUMNS,
  rows: [
    [['1'], ['2025-10-01'], ['셋병원'], ['외과'], ['입원'], ['AK358'], ['(양방)급성 충수염'], ['4'], ['1,200,000']],
    [['2'], ['2024-03-02'], ['하나의원'], ['내과'], ['외래'], ['AJ00'], ['(양방)급성 비인두염'], ['1'], ['12,000']],
  ],
});

afterEach(() => {
  cleanup();
  read.mockReset();
});

const upload = (name: string) =>
  fireEvent.change(screen.getByLabelText('PDF 올리기'), {
    target: { files: [new File([new Uint8Array([37, 80, 68, 70])], name, { type: 'application/pdf' })] },
  });

describe('고지의무 판정 — 심평원 PDF', () => {
  it('잠긴 PDF 는 비밀번호로 다시 열고, 올린 기록으로 바로 판정(기준일을 비우면 출력일)', async () => {
    read.mockImplementation(async (_b: Uint8Array, pw?: string) => {
      if (pw !== '900101') throw new PdfOpenError(pw ? 'WRONG_PASSWORD' : 'NEED_PASSWORD', '비밀번호');
      return [BASIC];
    });
    signedIn();
    renderApp('/tools/disclosure');
    upload('기본진료정보.pdf');
    const list = await screen.findByRole('list', { name: '올린 PDF' });
    await within(list).findByText('비밀번호 필요');
    // PDF 가 아직 안 열렸으면 직접 입력 칸이 보인다
    expect(screen.getByLabelText('상병코드 1')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^PDF 비밀번호/), { target: { value: '900101' } });
    fireEvent.click(screen.getByRole('button', { name: '다시 열기' }));
    await within(list).findByText('읽음');
    expect(within(list).getByText('기본진료정보')).toBeTruthy();
    expect(screen.queryByLabelText('상병코드 1')).toBeNull();
    // 판정 버튼 없이 PDF 가 열리면 바로 결과가 나온다
    expect(screen.queryByRole('button', { name: '판정' })).toBeNull();
    const result = await screen.findByLabelText('판정 결과');
    expect(within(result).getByText('결과(기준일 2025-11-20)')).toBeTruthy();
    expect(within(result).getByText('자료 2024-03-02 ~ 2025-10-01')).toBeTruthy();
    const s1 = within(result).getByLabelText(/^S1 /);
    expect(within(s1).getByText('예')).toBeTruthy();
    expect(within(s1).getByText(/K35\.8/)).toBeTruthy();
    expect(read).toHaveBeenLastCalledWith(expect.any(Uint8Array), '900101');
  });

  it('PDF 가 아니면 읽기 실패로 표시하고 빼면 다시 직접 입력', async () => {
    read.mockRejectedValue(new PdfOpenError('NOT_PDF', 'PDF 파일이 아니거나 깨진 파일입니다.'));
    signedIn();
    renderApp('/tools/disclosure');
    upload('memo.pdf');
    const list = await screen.findByRole('list', { name: '올린 PDF' });
    await within(list).findByText('읽기 실패');
    fireEvent.click(within(list).getByRole('button', { name: '빼기' }));
    await waitFor(() => expect(screen.queryByRole('list', { name: '올린 PDF' })).toBeNull());
    expect(screen.getByLabelText('상병코드 1')).toBeTruthy();
  });
  it('고객을 고르면 잠긴 PDF 를 그 고객의 생년월일 8자리(주민번호로 계산)로 자동으로 연다(비밀번호 입력 없음)', async () => {
    read.mockImplementation(async (_b: Uint8Array, pw?: string) => {
      if (pw !== '19920408') throw new PdfOpenError(pw ? 'WRONG_PASSWORD' : 'NEED_PASSWORD', '비밀번호');
      return [BASIC];
    });
    signedIn();
    fakeApi({
      'GET /v1/customers?q=%EC%B5%9C&sort=name&limit=5&offset=0': () => [
        200,
        { items: [{ id: 'c1', name: '최손해', rrnMasked: '920408-1******' }], total: 1 },
      ],
    });
    renderApp('/tools/disclosure');
    // 먼저 올리면 잠겨 있다가, 고객을 고르면 다시 열린다
    upload('기본진료정보.pdf');
    const list = await screen.findByRole('list', { name: '올린 PDF' });
    await within(list).findByText('비밀번호 필요');
    fireEvent.change(screen.getByLabelText(/^고객/), { target: { value: '최' } });
    fireEvent.click(await screen.findByRole('button', { name: /최손해/ }));
    await within(list).findByText('읽음');
    expect(read).toHaveBeenLastCalledWith(expect.any(Uint8Array), '19920408');
    // 고객을 고른 뒤 올린 파일은 바로 열린다
    upload('처방.pdf');
    await waitFor(() => expect(within(list).getAllByText('읽음')).toHaveLength(2));
    expect((screen.getByLabelText(/^PDF 비밀번호/) as HTMLInputElement).value).toBe('');
  });
});
