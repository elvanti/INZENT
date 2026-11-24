// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { fakeApi, renderApp, signedIn } from '../app-harness';

// FN-064: 청구 메모·지급액·삭제
const ID = '77777777-7777-4777-8777-777777777777';
const claim = (over = {}) => ({
  id: ID, claimNo: 12, line: 'non_life', status: 'draft', tab: 'drafting', insuredName: '홍길동', insuredCustomerId: null, ownerUserId: 'u', targetCount: 0,
  updatedAt: '2026-11-19T00:00:00Z', templateId: 't', signMode: 'in_person', source: 'manual', reclaimOfId: null, accidentType: null, accidentDate: null,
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
    'GET /v1/claims?tab=all&limit=20&offset=0': () => [200, { items: [], total: 0 }],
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
    expect((await screen.findByRole('alert')).textContent).toContain('지급액은');
    expect(puts(api)).toEqual([]);
    fireEvent.change(screen.getByLabelText(/^지급액/), { target: { value: '1,200,000' } });
    fireEvent.change(screen.getByLabelText(/^지급일/), { target: { value: '2026-11-24' } });
    fireEvent.click(screen.getByRole('button', { name: '메모·지급 저장' }));
    await waitFor(() => expect(puts(api)).toEqual([{ version: 3, memo: '', paidAmountKrw: 1_200_000, paidAt: '2026-11-24' }]));
  });
  it('삭제는 확인 뒤 목록으로, 실패하면 남아 있다', async () => {
    let ok = false;
    const api = setup(claim(), {
      [`DELETE /v1/claims/${ID}`]: () => (ok ? [204, null] : [403, { error: { code: 'forbidden', message: '권한이 없습니다.' } }]),
    });
    const go = async () => {
      fireEvent.click(await screen.findByRole('button', { name: '청구 삭제' }));
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '삭제' }));
    };
    await go();
    expect(await screen.findByText('권한이 없습니다.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    ok = true;
    await go();
    await waitFor(() => expect(screen.queryByRole('button', { name: '청구 삭제' })).toBeNull());
    expect(api.calls.filter((x) => x.key.startsWith('DELETE'))).toHaveLength(2);
  });
  it('전송 중이면 삭제 버튼이 없다', async () => {
    setup(claim({ status: 'sending' }));
    await screen.findByLabelText(/^청구 메모/);
    expect(screen.queryByRole('button', { name: '청구 삭제' })).toBeNull();
  });
});
