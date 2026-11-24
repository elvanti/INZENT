// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { fakeApi, renderApp, signedIn } from '../app-harness';
import { editText, emptyParty, mergePrefill, toInput } from '../../src/features/claims/model/parties';

const ID = '77777777-7777-4777-8777-777777777777';
const CU = '55555555-5555-4555-8555-555555555555';
const claim = { id: ID, claimNo: 12, line: 'life', status: 'draft', tab: 'drafting', insuredName: '홍길동', insuredCustomerId: CU, ownerUserId: 'u', targetCount: 0, updatedAt: '2026-11-19T00:00:00Z', templateId: 't', signMode: 'in_person', source: 'manual', reclaimOfId: null, accidentType: null, accidentDate: null, values: {}, hasSensitiveValues: false, memo: null, paidAmountKrw: null, paidAt: null, version: 3, targets: [] };
const roles = [{ role: 'insured', label: '피보험자', required: true, sameAs: [] }, { role: 'beneficiary', label: '수익자', required: true, sameAs: ['insured'] }];
const insured = { ...emptyParty('insured'), customerId: CU, name: '홍길동', phone: '01011112222', relationCode: '본인' };
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('당사자 모델', () => {
  it('빈 역할만 채우고, 이름을 바꾸면 고객 연결을 끊고, 빈 역할은 보내지 않는다', () => {
    const mine = { ...emptyParty('insured'), name: '직접' };
    expect(mergePrefill([mine, emptyParty('beneficiary')], [insured as never, { ...emptyParty('beneficiary'), sameAsRole: 'insured' }])).toEqual({ items: [mine, { ...emptyParty('beneficiary'), sameAsRole: 'insured' }], filled: 1 });
    expect(editText(insured as never, 'name', '김철수')).toMatchObject({ name: '김철수', customerId: null });
    expect(editText(insured as never, 'phone', '')).toMatchObject({ phone: null, customerId: CU });
    expect(toInput([mine, emptyParty('beneficiary')])).toEqual([mine]);
  });
});

describe('당사자 화면', () => {
  const setup = (over: Record<string, () => [number, unknown]> = {}, data: object = { roles, items: [], revision: 'r1', editable: true }) => {
    signedIn();
    const api = fakeApi({
      [`GET /v1/claims/${ID}`]: () => [200, claim],
      [`GET /v1/claims/${ID}/parties`]: () => [200, data],
      [`GET /v1/claims/${ID}/party-prefill`]: () => [200, { items: [insured, { ...emptyParty('beneficiary'), sameAsRole: 'insured' }], notices: [{ role: 'insured', code: 'x', message: '확인 필요' }] }],
      ...over,
    });
    renderApp(`/claims/${ID}`);
    return api;
  };
  it('필수 누락 안내 → 자동 채움 → 저장(편집 시작 시점 revision)', async () => {
    const api = setup({ [`PUT /v1/claims/${ID}/parties`]: () => [200, { roles, items: [insured], revision: 'r2', editable: true }] });
    expect(await screen.findByText('아직 적지 않은 필수 당사자: 피보험자, 수익자')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '당사자 입력·수정' }));
    fireEvent.click(await screen.findByRole('button', { name: '고객 정보로 빈 칸 채우기' }));
    await waitFor(() => expect((screen.getByLabelText('피보험자 이름') as HTMLInputElement).value).toBe('홍길동'));
    expect(screen.getByText('확인 필요')).toBeTruthy();
    expect(screen.queryByLabelText('수익자 이름')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '당사자 저장' }));
    await waitFor(() => expect(api.calls.find((c) => c.key.startsWith('PUT'))?.body).toEqual({ revision: 'r1', items: [insured, { ...emptyParty('beneficiary'), sameAsRole: 'insured' }] }));
    expect(await screen.findByRole('button', { name: '당사자 입력·수정' })).toBeTruthy();
  });
  it('충돌(409)이면 입력을 남기고 오류를 보인다, 작성 중이 아니면 수정 버튼이 없다', async () => {
    setup({ [`PUT /v1/claims/${ID}/parties`]: () => [409, { error: { code: 'version_conflict', message: '다른 곳에서 먼저 수정했습니다.' } }] });
    fireEvent.click(await screen.findByRole('button', { name: '당사자 입력·수정' }));
    fireEvent.change(screen.getByLabelText('피보험자 이름'), { target: { value: '홍길동' } });
    fireEvent.click(screen.getByRole('button', { name: '당사자 저장' }));
    expect(await screen.findByText('다른 곳에서 먼저 수정했습니다.')).toBeTruthy();
    expect((screen.getByLabelText('피보험자 이름') as HTMLInputElement).value).toBe('홍길동');
    cleanup();
    setup({}, { roles, items: [insured], revision: 'r', editable: false });
    expect(await screen.findByText('홍길동 · 본인 · 01011112222')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '당사자 입력·수정' })).toBeNull();
  });
});
