// @vitest-environment jsdom
// 고지의무 판정 화면: 심평원 PDF(고른 고객의 생년월일 8자리로만 자동으로 열고 비밀번호 입력 칸 없음, 열리면 바로 판정),
// 고객 링크 조회 결과(심평원 5년), 직접 입력. pdf.js 는 흉내 내고 합성 페이지를 돌려준다(실제 의료 기록 아님).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { BASIC_COLUMNS, hiraPage } from './fixtures/hira-pages';
import { PdfOpenError } from '../src/features/disclosure/pdf';
import { ME, T1, fakeApi, renderApp, signedIn } from './app-harness';
import type { LinkHira } from '../src/features/unclaimed';

// 고객 링크 조회 결과(미청구 제출본 v2)는 이 기기 복호화 흐름을 흉내 낸다 — 복호화 자체는 unclaimed 테스트가 본다
const linkHira = vi.hoisted(() => vi.fn<(id: string) => Promise<unknown>>());
vi.mock('../src/features/unclaimed', async (orig) => ({
  ...(await orig<typeof import('../src/features/unclaimed')>()),
  loadLinkHira: (id: string) => () => linkHira(id),
}));
// 2025-10-01 충수염 입원 4일 — 지어낸 자료. 조회일 2025-11-20 기준 3개월 안
const LINK_OK: LinkHira = {
  kind: 'ok',
  range: { from: '2020-11-20', to: '2025-11-20' },
  history: {
    basic: [
      { seq: 1, date: '2025-10-01', provider: '셋병원', department: '외과', visitType: '입원', rawCode: 'AK358', kcd: 'K35.8', diseaseName: '급성 충수염', medicine: '양방', days: 4, totalCost: 1200000 },
    ],
    detail: [],
    prescriptions: [],
    summary: [],
    printedOn: null,
    warnings: [],
  },
};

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
// 1992-04-08 생 고객의 PDF 만 열린다(심평원 PDF 비밀번호 = 생년월일 8자리)
const lockedFor19920408 = async (_b: Uint8Array, pw?: string) => {
  if (pw !== '19920408') throw new PdfOpenError(pw ? 'WRONG_PASSWORD' : 'NEED_PASSWORD', '비밀번호');
  return [BASIC];
};
const CUSTOMERS = {
  'GET /v1/customers?q=%EC%B5%9C&sort=name&limit=5&offset=0': (): [number, unknown] => [
    200,
    { items: [{ id: 'c1', name: '최손해', rrnMasked: '920408-1******' }], total: 1 },
  ],
  'GET /v1/customers?q=%EB%B0%95&sort=name&limit=5&offset=0': (): [number, unknown] => [
    200,
    { items: [{ id: 'c2', name: '박다른', rrnMasked: '850101-2******' }], total: 1 },
  ],
};

afterEach(() => {
  cleanup();
  read.mockReset();
  linkHira.mockReset();
});

const upload = (name: string) =>
  fireEvent.change(screen.getByLabelText('PDF 올리기'), {
    target: { files: [new File([new Uint8Array([37, 80, 68, 70])], name, { type: 'application/pdf' })] },
  });

const pick = async (q: string, name: RegExp) => {
  fireEvent.change(screen.getByLabelText(/^고객/), { target: { value: q } });
  fireEvent.click(await screen.findByRole('button', { name }));
};

describe('고지의무 판정 — 심평원 PDF', () => {
  it('비밀번호 입력 칸이 없다. 잠긴 PDF 는 고객을 고를 때까지 판정하지 않는다', async () => {
    read.mockImplementation(lockedFor19920408);
    signedIn();
    fakeApi(CUSTOMERS);
    renderApp('/tools/disclosure');
    expect(screen.queryByLabelText(/비밀번호/)).toBeNull();
    upload('기본진료정보.pdf');
    const list = await screen.findByRole('list', { name: '올린 PDF' });
    await within(list).findByText('고객 선택 필요');
    expect(screen.queryByLabelText('판정 결과')).toBeNull();
    // 아직 열린 PDF 가 없으니 직접 입력 칸이 보인다
    expect(screen.getByLabelText('상병코드 1')).toBeTruthy();
  });

  it('고객을 고르면 생년월일 8자리로 열고, 판정 버튼 없이 바로 결과(기준일을 비우면 출력일)', async () => {
    read.mockImplementation(lockedFor19920408);
    signedIn();
    fakeApi(CUSTOMERS);
    renderApp('/tools/disclosure');
    upload('기본진료정보.pdf');
    const list = await screen.findByRole('list', { name: '올린 PDF' });
    await within(list).findByText('고객 선택 필요');
    await pick('최', /최손해/);
    await within(list).findByText('읽음');
    expect(read).toHaveBeenLastCalledWith(expect.any(Uint8Array), '19920408');
    expect(within(list).getByText('기본진료정보')).toBeTruthy();
    expect(screen.queryByLabelText('상병코드 1')).toBeNull();
    expect(screen.queryByRole('button', { name: '판정' })).toBeNull();
    const result = await screen.findByLabelText('판정 결과');
    expect(within(result).getByText('결과(기준일 2025-11-20)')).toBeTruthy();
    const s1 = within(result).getByLabelText(/^S1 /);
    expect(within(s1).getByText('예')).toBeTruthy();
    expect(within(s1).getByText(/K35\.8/)).toBeTruthy();
    // 고객을 고른 뒤 올린 파일은 바로 열린다
    upload('처방.pdf');
    await waitFor(() => expect(within(list).getAllByText('읽음')).toHaveLength(2));
  });

  it('생년월일이 다른 고객을 고르면 열지 않고(불일치), 이미 열린 파일도 다시 잠가 결과를 지운다', async () => {
    read.mockImplementation(lockedFor19920408);
    signedIn();
    fakeApi(CUSTOMERS);
    renderApp('/tools/disclosure');
    await pick('최', /최손해/);
    upload('기본진료정보.pdf');
    const list = await screen.findByRole('list', { name: '올린 PDF' });
    await within(list).findByText('읽음');
    await screen.findByLabelText('판정 결과');
    // 다른 고객(1985-01-01 생)으로 바꾸면 같은 파일이 열리지 않는다 — 다른 사람 결과가 섞이지 않게
    await pick('박', /박다른/);
    await within(list).findByText('생년월일 불일치');
    expect(read).toHaveBeenLastCalledWith(expect.any(Uint8Array), '19850101');
    expect(within(list).getByText(/이 고객의 PDF가 맞는지 확인/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByLabelText('판정 결과')).toBeNull());
  });

  it('고객 칸을 지우면 열린 파일을 잠가 결과를 지운다', async () => {
    read.mockImplementation(lockedFor19920408);
    signedIn();
    fakeApi(CUSTOMERS);
    renderApp('/tools/disclosure');
    await pick('최', /최손해/);
    upload('기본진료정보.pdf');
    const list = await screen.findByRole('list', { name: '올린 PDF' });
    await within(list).findByText('읽음');
    fireEvent.change(screen.getByLabelText(/^고객/), { target: { value: '' } });
    await within(list).findByText('고객 선택 필요');
    expect(screen.queryByLabelText('판정 결과')).toBeNull();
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

  it('링크 결과가 있어도 PDF 를 올리면 PDF 기록으로 판정한다(기준일 = PDF 출력일)', async () => {
    read.mockImplementation(lockedFor19920408);
    linkHira.mockResolvedValue({ ...LINK_OK, range: { from: '2021-01-01', to: '2026-01-01' } });
    signedIn();
    fakeApi(CUSTOMERS);
    renderApp('/tools/disclosure');
    await pick('최', /최손해/);
    fireEvent.click(screen.getByRole('button', { name: '고객 링크 조회 결과로 보기' }));
    expect(within(await screen.findByLabelText('판정 결과')).getByText('결과(기준일 2026-01-01)')).toBeTruthy();
    upload('기본진료정보.pdf');
    await within(await screen.findByRole('list', { name: '올린 PDF' })).findByText('읽음');
    await waitFor(() =>
      expect(within(screen.getByLabelText('판정 결과')).getByText('결과(기준일 2025-11-20)')).toBeTruthy(),
    );
  });
});

describe('고지의무 판정 — 고객 링크 조회 결과(spec §10)', () => {
  it('고객을 고르고 [고객 링크 조회 결과로 보기]를 누르면 PDF 없이 판정(기준일을 비우면 조회한 날)', async () => {
    linkHira.mockResolvedValue(LINK_OK);
    signedIn();
    fakeApi(CUSTOMERS);
    renderApp('/tools/disclosure');
    expect(screen.queryByRole('button', { name: '고객 링크 조회 결과로 보기' })).toBeNull();
    await pick('최', /최손해/);
    fireEvent.click(screen.getByRole('button', { name: '고객 링크 조회 결과로 보기' }));
    const result = await screen.findByLabelText('판정 결과');
    expect(linkHira).toHaveBeenCalledWith('c1');
    expect(within(result).getByText('결과(기준일 2025-11-20)')).toBeTruthy();
    expect(within(within(result).getByLabelText(/^S1 /)).getByText('예')).toBeTruthy();
    // 링크 결과로 판정하는 동안 직접 입력은 섞지 않는다
    expect(screen.queryByLabelText('상병코드 1')).toBeNull();
    // 다른 고객을 고르면 이전 고객의 링크 결과를 지운다
    await pick('박', /박다른/);
    await waitFor(() => expect(screen.queryByLabelText('판정 결과')).toBeNull());
  });

  it('링크 결과 키가 최근 2단계 인증을 요구하면(mfa_required) 본인 확인 뒤 다시 연다', async () => {
    const now = () => Math.floor(Date.now() / 1000);
    const base = ME(T1);
    const sec = (mfaAt: number) => ({ ...base, security: { ...base.security, totpEnabled: true, mfaAt } });
    linkHira
      .mockRejectedValueOnce({ status: 403, data: { error: { code: 'mfa_required', message: '2단계 인증을 다시 확인해 주세요.' } } })
      .mockResolvedValueOnce(LINK_OK);
    signedIn(sec(now() - 600));
    fakeApi({
      ...CUSTOMERS,
      'POST /v1/auth/totp/verify': () => [200, { accessToken: 'f1', expiresIn: 900 }],
      'GET /v1/me': () => [200, sec(now())],
    });
    renderApp('/tools/disclosure');
    await pick('최', /최손해/);
    fireEvent.click(screen.getByRole('button', { name: '고객 링크 조회 결과로 보기' }));
    await screen.findByRole('dialog', { name: '본인 확인' });
    fireEvent.change(screen.getByLabelText('인증 코드'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    expect(await screen.findByLabelText('판정 결과')).toBeTruthy();
    expect(linkHira).toHaveBeenCalledTimes(2);
  });

  it('제출본이 없거나 옛 형식이면 안내만 하고 판정하지 않는다', async () => {
    linkHira.mockResolvedValueOnce({ kind: 'old' }).mockResolvedValueOnce({ kind: 'none' });
    signedIn();
    fakeApi(CUSTOMERS);
    renderApp('/tools/disclosure');
    await pick('최', /최손해/);
    fireEvent.click(screen.getByRole('button', { name: '고객 링크 조회 결과로 보기' }));
    await screen.findByText(/예전 형식/);
    fireEvent.click(screen.getByRole('button', { name: '고객 링크 조회 결과로 보기' }));
    await screen.findByText(/링크로 제출한 조회 결과가 없습니다/);
    expect(screen.queryByLabelText('판정 결과')).toBeNull();
  });

  it('미청구 화면에서 ?customer=<id> 로 오면 그 고객을 고르고 링크 결과를 바로 연다', async () => {
    linkHira.mockResolvedValue(LINK_OK);
    signedIn();
    fakeApi({ 'GET /v1/customers/c1': () => [200, { id: 'c1', name: '최손해', rrnMasked: '920408-1******' }] });
    renderApp('/tools/disclosure?customer=c1');
    const result = await screen.findByLabelText('판정 결과');
    expect(within(result).getByText('결과(기준일 2025-11-20)')).toBeTruthy();
    expect((screen.getByLabelText(/^고객/) as HTMLInputElement).value).toBe('최손해');
  });
});
