// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { fakeApi, renderApp, signedIn } from '../app-harness';
import { claimsApi } from '../../src/features/claims/api';
import { store } from '../../src/state/store';

// FN-064: 청구 메모·지급액·삭제
const ID = '77777777-7777-4777-8777-777777777777';
const claim = (over = {}) => ({
  id: ID, claimNo: 12, line: 'non_life', status: 'draft', tab: 'drafting', insuredName: '홍길동', insuredCustomerId: null, ownerUserId: 'u', targetCount: 0,
  updatedAt: '2026-11-19T00:00:00Z', templateId: 't', templateVersion: 1, signMode: 'in_person', source: 'manual', reclaimOfId: null, accidentType: null, accidentDate: null,
  values: {}, hasSensitiveValues: false, memo: null, paidAmountKrw: null, paidAt: null, version: 3, targets: [], ...over,
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const setup = (c: object, extra: Record<string, () => [number, unknown]> = {}) => {
  signedIn();
  const api = fakeApi({
    [`GET /v1/claims/${ID}`]: () => [200, c],
    [`GET /v1/claims/${ID}/attachments`]: () => [200, { items: [], totalPages: 0 }],
    [`GET /v1/claims/${ID}/signatures`]: () => [200, { items: [] }],
    'GET /v1/claims?tab=all&limit=20&offset=0': () => [200, { items: [], total: 0, tabCounts: { all: 0, drafting: 0, untact: 0, failed: 0, completed: 0 }, statusCounts: { draft: 0, awaiting_signature: 0, signed: 0, document_ready: 0, sending: 0, sent: 0, partially_failed: 0, failed: 0, canceled: 0 } }],
    ...extra,
  });
  renderApp(`/claims/${ID}`);
  return api;
};
const puts = (api: ReturnType<typeof fakeApi>) => api.calls.filter((x) => x.key === `PUT /v1/claims/${ID}/notes`).map((x) => x.body);

describe('청구 메모·지급·삭제', () => {
  it('작성 중에는 메모만 보내고 지급 칸은 없다', async () => {
    const api = setup(claim(), { [`PUT /v1/claims/${ID}/notes`]: () => [200, claim({ memo: '통화함', version: 4 })] });
    fireEvent.change(await screen.findByLabelText(/^청구 메모/), { target: { value: '통화함' } });
    expect(screen.queryByLabelText(/^지급액/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '메모·지급 저장' }));
    await waitFor(() => expect(puts(api)).toEqual([{ version: 3, memo: '통화함' }]));
    expect(await screen.findByText('저장했습니다.')).toBeTruthy();
  });
  it('보낸 뒤에는 지급액·지급일을 보내고, 잘못된 금액은 보내지 않는다', async () => {
    const api = setup(claim({ status: 'sent', tab: 'completed' }), { [`PUT /v1/claims/${ID}/notes`]: () => [200, claim({ status: 'sent', version: 4 })] });
    fireEvent.change(await screen.findByLabelText(/^지급액/), { target: { value: '백만원쯤' } });
    fireEvent.click(screen.getByRole('button', { name: '메모·지급 저장' }));
    expect(await screen.findByText(/지급액은 0 이상의/)).toBeTruthy();
    expect(puts(api)).toEqual([]);
    fireEvent.change(screen.getByLabelText(/^지급액/), { target: { value: '1,200,000' } });
    fireEvent.change(screen.getByLabelText(/^지급일/), { target: { value: '2026-11-24' } });
    fireEvent.click(screen.getByRole('button', { name: '메모·지급 저장' }));
    await waitFor(() => expect(puts(api)).toEqual([{ version: 3, paidAmountKrw: 1_200_000, paidAt: '2026-11-24' }]));
  });
  it('H1: 고치지 않았으면 저장할 수 없고 최신 값으로 바뀌며, 편집 중 남이 바꾸면 덮지 않고 불러오게 한다', async () => {
    let cur = claim({ status: 'sent', memo: '처음' });
    const api = setup(cur, { [`GET /v1/claims/${ID}`]: () => [200, cur] });
    const memo = (await screen.findByLabelText(/^청구 메모/)) as HTMLTextAreaElement;
    const saveBtn = () => screen.getByRole('button', { name: '메모·지급 저장' }) as HTMLButtonElement;
    const refetch = () => act(async () => void (await store.dispatch(claimsApi.endpoints.getClaim.initiate({ id: ID }, { subscribe: false, forceRefetch: true }))));
    expect(saveBtn().disabled).toBe(true);
    cur = claim({ status: 'sent', memo: '남이 씀', paidAmountKrw: 500_000, version: 4 });
    await refetch();
    await waitFor(() => expect(memo.value).toBe('남이 씀'));
    fireEvent.change(memo, { target: { value: '내 메모' } });
    cur = claim({ status: 'sent', memo: '또 바꿈', paidAmountKrw: 500_000, version: 5 });
    await refetch();
    const reload = await screen.findByRole('button', { name: '최신 값 불러오기' });
    expect(memo.value).toBe('내 메모');
    expect(saveBtn().disabled).toBe(true);
    fireEvent.click(reload);
    expect(memo.value).toBe('또 바꿈');
    expect(puts(api)).toEqual([]);
  });
  it('H1: 다른 칸 때문에 version만 오르면 편집을 유지하고 새 version으로 바뀐 칸만 보낸다', async () => {
    let cur = claim({ memo: '처음' });
    const api = setup(cur, { [`GET /v1/claims/${ID}`]: () => [200, cur], [`PUT /v1/claims/${ID}/notes`]: () => [200, (cur = claim({ memo: '내 메모', version: 9 }))] });
    fireEvent.change(await screen.findByLabelText(/^청구 메모/), { target: { value: '내 메모' } });
    cur = claim({ memo: '처음', version: 8 });
    await act(async () => {
      await store.dispatch(claimsApi.endpoints.getClaim.initiate({ id: ID }, { subscribe: false, forceRefetch: true }));
      await new Promise((r) => setTimeout(r, 100)); // RTK autoBatch 알림을 기다린다
    });
    fireEvent.click(screen.getByRole('button', { name: '메모·지급 저장' }));
    await waitFor(() => expect(puts(api)).toEqual([{ version: 8, memo: '내 메모' }]));
  });
  it('L4·L5: 지급 칸이 숨으면 지급 변경만으로는 저장할 수 없고, 저장 중에는 입력을 잠근다', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let cur = claim({ status: 'sent' });
    setup(cur, { [`GET /v1/claims/${ID}`]: () => [200, cur], [`PUT /v1/claims/${ID}/notes`]: (async () => (await gate, [200, claim({ status: 'sending', memo: 'm', version: 5 })])) as never });
    fireEvent.change(await screen.findByLabelText(/^지급액/), { target: { value: '1000' } });
    cur = claim({ status: 'sending', version: 4 });
    await act(async () => void (await store.dispatch(claimsApi.endpoints.getClaim.initiate({ id: ID }, { subscribe: false, forceRefetch: true }))));
    await waitFor(() => expect(screen.queryByLabelText(/^지급액/)).toBeNull());
    const btn = screen.getByRole('button', { name: '메모·지급 저장' }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/^청구 메모/), { target: { value: 'm' } });
    expect(btn.disabled).toBe(false);
    fireEvent.click(btn);
    await waitFor(() => expect(screen.getByTestId('notes-inputs').hasAttribute('inert')).toBe(true));
    release();
    expect(await screen.findByText('저장했습니다.')).toBeTruthy();
  });
  it('삭제는 확인 뒤 목록으로, 실패하면 남아 있다', async () => {
    let ok = false;
    const api = setup(claim(), {
      [`DELETE /v1/claims/${ID}`]: () => (ok ? [204, null] : [403, { error: { code: 'forbidden', message: '권한이 없습니다.' } }]),
    });
    const go = async () => {
      fireEvent.click(await screen.findByRole('button', { name: '더 보기' }));
      fireEvent.click(await screen.findByRole('menuitem', { name: '청구 삭제' }));
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '삭제' }));
    };
    await go();
    expect(await screen.findByText('권한이 없습니다.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    ok = true;
    await go();
    await waitFor(() => expect(screen.queryByRole('button', { name: '더 보기' })).toBeNull());
    expect(api.calls.filter((x) => x.key.startsWith('DELETE'))).toHaveLength(2);
  });
  it('전송 중이면 삭제 버튼이 없다', async () => {
    setup(claim({ status: 'sending' }));
    await screen.findByLabelText(/^청구 메모/);
    expect(screen.queryByRole('button', { name: '청구 삭제' })).toBeNull();
  });
});
