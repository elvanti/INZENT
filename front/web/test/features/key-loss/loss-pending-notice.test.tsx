// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ME, T1, fakeApi, renderApp, signedIn } from '../../app-harness';
import { operationError } from '../../../src/features/key-loss';

// FN-057: 유예 중 거부(423 keys_loss_pending)는 어느 화면에서든 서버 문구 + 분실 화면 링크로 안내한다
const MSG = '키 분실 선언이 진행 중이라 민감정보 저장·서명 링크 발급을 할 수 없습니다.';
const rtk = (status: number, code: string, message = MSG) => ({ status, data: { error: { code, message } } });
const show = (e: unknown, over?: Record<string, string>) => render(<MemoryRouter>{operationError(e, over)}</MemoryRouter>);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('operationError', () => {
  it('keys_loss_pending: 서버 문구와 키 분실 화면 링크', () => {
    show(rtk(423, 'keys_loss_pending'));
    expect(document.body.textContent).toContain(MSG);
    expect(screen.getByRole('link', { name: '내 키 분실 상태 보기' }).getAttribute('href')).toBe('/security/key-loss');
  });
  it('다른 오류(다른 423 포함)는 문구만, 링크 없음', () => {
    for (const e of [rtk(423, 'other'), rtk(409, 'bad_data_key'), new Error('파일 형식 오류')]) {
      show(e);
      expect(screen.queryByRole('link')).toBeNull();
      expect(document.body.textContent).not.toBe('');
      cleanup();
    }
  });
  it('코드별 문구 덮어쓰기를 쓴다', () => {
    show(rtk(409, 'x'), { x: '다시 시도' });
    expect(document.body.textContent).toBe('다시 시도');
  });
});

describe('청구 상세 화면', () => {
  it('서명 링크 발급이 423이면 링크가 그 자리에 보이고, 다시 성공하면 사라진다', async () => {
    const c = {
      id: '77777777-7777-4777-8777-777777777777', claimNo: 12, line: 'non_life', status: 'draft', tab: 'drafting', insuredName: '홍길동', insuredCustomerId: null,
      ownerUserId: 'u', targetCount: 1, updatedAt: '2026-11-19T00:00:00Z', templateId: 't', templateVersion: 1, signMode: 'untact', source: 'manual', reclaimOfId: null,
      accidentType: 'disease', accidentDate: null, values: {}, memo: null, version: 1, targets: [],
    };
    let blocked = true;
    signedIn(ME(T1));
    fakeApi({
      [`GET /v1/claims/${c.id}`]: () => [200, c],
      [`GET /v1/claims/${c.id}/signing-links`]: () => [200, { items: [] }],
      [`GET /v1/claims/${c.id}/signatures`]: () => [200, { items: [] }],
      [`GET /v1/claims/${c.id}/attachments`]: () => [200, { items: [] }],
      [`POST /v1/claims/${c.id}/signing-links`]: () => (blocked ? [423, rtk(423, 'keys_loss_pending').data] : [201, { requestId: 'l1', link: 'https://x/sign#t', expiresAt: '2026-11-22T00:00:00Z' }]),
    });
    renderApp(`/claims/${c.id}`);
    const btn = await screen.findByRole('button', { name: '서명 링크 만들기' });
    fireEvent.click(btn);
    expect((await screen.findByRole('link', { name: '내 키 분실 상태 보기' })).closest('[role=alert]')).toBeTruthy();
    blocked = false;
    fireEvent.click(btn);
    await waitFor(() => expect(screen.queryByRole('link', { name: '내 키 분실 상태 보기' })).toBeNull());
  });
});
