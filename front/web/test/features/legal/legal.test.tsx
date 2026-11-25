// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ME, T1, fakeApi, renderApp, signedIn, signedOut } from '../../app-harness';
import { bodyBlocks } from '../../../src/features/legal/model';

// FN-070 약관·처리방침·위탁: 공개 화면(로그인 없음), 필수 대외 표기 안내, 동의 게이트(전부 체크해야 동의, 동의 후 해제)
vi.setConfig({ testTimeout: 60_000 });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const D = (n: number) => `0000000${n}-0000-4000-8000-000000000000`;
const doc = (n: number, consentType: string, title: string, body: string) => ({
  id: D(n),
  consentType,
  title,
  version: 'v0',
  effectiveAt: '2026-11-24T15:00:00.000Z',
  retiredAt: null,
  requiresReconsent: false,
  body,
  bodySha256: 'a'.repeat(64),
});
const DOCS = [
  doc(1, 'planner_terms', '서비스 이용약관', '## 제1조 (목적)\n이 약관은 목적을 정합니다.'),
  doc(2, 'privacy_policy', '개인정보 처리방침', '처리방침 본문'),
  doc(3, 'processing_entrustment', '개인정보 처리 위탁', '위탁 본문'),
];
const list = () => [200, { items: DOCS, versions: DOCS.map((d) => ({ id: d.id, consentType: d.consentType, title: d.title, version: d.version, effectiveAt: d.effectiveAt, retiredAt: null, requiresReconsent: false })) }] as [number, unknown];

describe('bodyBlocks', () => {
  it('"## " 줄은 제목, 빈 줄은 버린다', () => {
    expect(bodyBlocks('## 가\n\n나 \n')).toEqual([
      { kind: 'heading', text: '가' },
      { kind: 'paragraph', text: '나' },
    ]);
  });
});

describe('공개 약관 화면', () => {
  it('로그인 없이 /legal은 서비스 이용약관 본문과 필수 안내 2가지를 보인다', async () => {
    signedOut();
    fakeApi({ 'GET /v1/legal/documents': list });
    renderApp('/legal');
    expect(await screen.findByRole('heading', { name: '제1조 (목적)' })).toBeTruthy();
    expect(screen.getByText('이 약관은 목적을 정합니다.')).toBeTruthy();
    expect(screen.getByText('키 분실 시 민감정보 복구 불가')).toBeTruthy();
    expect(screen.getByText('웹 코드 공급망 한계')).toBeTruthy();
    expect(screen.getByText(/v0 · 2026년 11월 25일 시행/)).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: '개인정보 처리방침' }));
    expect(await screen.findByText('처리방침 본문')).toBeTruthy();
  });
});

describe('동의 게이트', () => {
  it('legalPending이면 앱 대신 동의 화면, 모두 체크해야 동의, 동의 후 내 정보를 다시 받아 해제', async () => {
    signedIn({ ...ME(T1), legalPending: true });
    const api = fakeApi({
      'GET /v1/legal/documents': list,
      'POST /v1/me/legal/acceptances': () => [200, { pending: false, items: [] }],
      'GET /v1/me': () => [200, { ...ME(T1), legalPending: false }],
    });
    renderApp('/');
    expect(await screen.findByRole('heading', { name: '약관 동의' })).toBeTruthy();
    expect(screen.getByText('키 분실 시 민감정보 복구 불가')).toBeTruthy();
    const go = await screen.findByRole('button', { name: '동의하고 시작하기' });
    expect((go as HTMLButtonElement).disabled).toBe(true);
    // 버튼은 문서 로딩 중에도 먼저 그려진다(LegalConsentGate :57·:92) — 체크박스는 문서가 온 뒤라 기다려서 찾는다
    fireEvent.click(await screen.findByRole('checkbox', { name: '서비스 이용약관에 동의합니다(필수)' }));
    expect((go as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: '모두 동의합니다' }));
    await waitFor(() => expect((go as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(go);
    await waitFor(() => expect(screen.queryByRole('heading', { name: '약관 동의' })).toBeNull());
    expect(api.calls.find((c) => c.key === 'POST /v1/me/legal/acceptances')!.body).toEqual({ consentDocumentIds: [D(1), D(2), D(3)] });
  });

  it('시행 문서가 바뀌어 거부(not_current)되면 오류를 보이고 문서를 다시 받는다', async () => {
    signedIn({ ...ME(T1), legalPending: true });
    const api = fakeApi({
      'GET /v1/legal/documents': list,
      'POST /v1/me/legal/acceptances': () => [400, { error: { code: 'not_current', message: '지금 시행 중인 문서에만 동의할 수 있습니다.' } }],
    });
    renderApp('/');
    fireEvent.click(await screen.findByRole('checkbox', { name: '모두 동의합니다' }));
    fireEvent.click(screen.getByRole('button', { name: '동의하고 시작하기' }));
    expect(await screen.findByText('지금 시행 중인 문서에만 동의할 수 있습니다.')).toBeTruthy();
    await waitFor(() => expect(api.calls.filter((c) => c.key === 'GET /v1/legal/documents').length).toBe(2));
  });
});

describe('열린 세션의 재동의(검토 M1)', () => {
  it('업무 API가 403 legal_pending이면 /me를 다시 받아 동의 화면을 띄운다', async () => {
    signedIn(ME(T1));
    const pending = () => [403, { error: { code: 'legal_pending', message: '동의가 필요합니다.' } }] as [number, unknown];
    const routes: Record<string, () => [number, unknown]> = {
      'GET /v1/legal/documents': list,
      'GET /v1/me': () => [200, { ...ME(T1), legalPending: true }],
    };
    // 청구 목록 쿼리 문자열과 무관하게 /v1/claims 조회는 모두 막힌 것으로 답한다
    const api = fakeApi(
      new Proxy(routes, { get: (o, k: string) => o[k] ?? (k.startsWith('GET /v1/claims') || k.startsWith('GET /v1/insurers') ? pending : undefined) }),
    );
    renderApp('/claims');
    expect(await screen.findByRole('heading', { name: '약관 동의' })).toBeTruthy();
    expect(api.calls.some((c) => c.key === 'GET /v1/me')).toBe(true);
  });
});
