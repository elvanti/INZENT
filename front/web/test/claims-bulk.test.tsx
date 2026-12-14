// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { fakeApi, renderApp, signedIn } from './app-harness';

// A05 청구내역 엑셀(서버가 가린 표 → CSV), A08 일괄 전송 점검
const A = '11111111-aaaa-4aaa-8aaa-111111111111';
const B = '22222222-bbbb-4bbb-8bbb-222222222222';
const item = (id: string, claimNo: number, status: string) => ({
  id,
  claimNo,
  line: 'non_life',
  status,
  tab: null,
  insuredName: '홍길동',
  insuredCustomerId: null,
  ownerUserId: '33333333-3333-4333-8333-333333333333',
  targetCount: 1,
  updatedAt: '2026-12-01T00:00:00Z',
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('청구 목록 엑셀·일괄 점검', () => {
  it('[엑셀 내보내기]는 서버가 가린 표를 CSV(BOM·수식 막기)로 내려받는다', async () => {
    signedIn();
    fakeApi({
      'GET /v1/claims?tab=all&limit=20&offset=0': () => [200, { items: [item(A, 1, 'draft')], total: 1 }],
      'GET /v1/claims/export?tab=all': () => [200, { rows: [['청구번호', '피보험자'], [1, '=홍*동']] }],
    });
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => (blobs.push(b as Blob), 'blob:x'));
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderApp('/claims');
    await screen.findByRole('list', { name: '청구 목록' });
    fireEvent.click(screen.getByRole('button', { name: '엑셀 내보내기' }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    // text() 는 BOM 을 떼고 읽는다: 앞 3바이트로 BOM 을 본다
    const bytes = new Uint8Array(await blobs[0]!.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(await blobs[0]!.text()).toBe("청구번호,피보험자\r\n1,'=홍*동\r\n");
  });

  it('고른 청구를 점검해 보낼 수 있는 것·못 보내는 이유를 보인다', async () => {
    signedIn();
    const api = fakeApi({
      'GET /v1/claims?tab=all&limit=20&offset=0': () => [200, { items: [item(A, 1, 'document_ready'), item(B, 2, 'draft')], total: 2 }],
      'POST /v1/claims/bulk-check': () => [
        200,
        {
          send: [{ id: A, claimNo: 1, insuredName: '홍길동', status: 'document_ready', targetCount: 1 }],
          retry: [],
          skipped: [{ id: B, claimNo: 2, insuredName: '홍길동', status: 'draft', targetCount: 1, reason: 'not_ready' }],
          targetCount: 1,
          max: 20,
        },
      ],
    });
    renderApp('/claims');
    await screen.findByRole('list', { name: '청구 목록' });
    fireEvent.click(screen.getByRole('checkbox', { name: '1번 고르기' }));
    fireEvent.click(screen.getByRole('checkbox', { name: '2번 고르기' }));
    fireEvent.click(screen.getByRole('button', { name: '일괄 전송 점검' }));
    const ok = await screen.findByRole('list', { name: '보낼 수 있음' });
    expect(within(ok).getByRole('link', { name: '1번 · 홍길동' })).toBeTruthy();
    expect(screen.getByRole('list', { name: '못 보냄' }).textContent).toContain('보낼 수 있는 상태가 아님');
    expect(api.calls.find((c) => c.key === 'POST /v1/claims/bulk-check')!.body).toEqual({ ids: [A, B] });
  });
});
