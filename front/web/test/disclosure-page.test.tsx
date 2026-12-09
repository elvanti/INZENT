// @vitest-environment jsdom
// 고지의무 판정 화면: 고객 링크 조회 결과(심평원 5년) 또는 직접 입력으로 판정한다. PDF 올리기는 없앴다(2026-12-09).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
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
  linkHira.mockReset();
});

const pick = async (q: string, name: RegExp) => {
  fireEvent.change(screen.getByLabelText(/^고객/), { target: { value: q } });
  fireEvent.click(await screen.findByRole('button', { name }));
};

describe('고지의무 판정 — PDF 없음', () => {
  it('심평원 PDF 올리기 칸이 없고, 고객 없이 직접 입력으로 판정한다', async () => {
    signedIn();
    fakeApi(CUSTOMERS);
    renderApp('/tools/disclosure');
    await screen.findByRole('heading', { name: '고지의무 판정' });
    expect(screen.queryByText(/PDF 올리기/)).toBeNull();
    expect(screen.getByLabelText('상병코드 1')).toBeTruthy();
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
