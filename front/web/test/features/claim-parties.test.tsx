// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { ToastProvider } from '@yuzu/ui';
import { fakeApi, renderApp, signedIn } from '../app-harness';
import { baseApi } from '../../src/platform/api/baseApi';
import { store } from '../../src/state/store';
import { PartiesPanel } from '../../src/features/claims/components/PartiesPanel';
import {
  editText,
  emptyParty,
  mergePrefill,
  toInput,
  validateParties,
  type PartyRoleInfo,
} from '../../src/features/claims/model/parties';

const ID = '77777777-7777-4777-8777-777777777777';
const CU = '55555555-5555-4555-8555-555555555555';
const claim = {
  id: ID,
  claimNo: 12,
  line: 'life',
  status: 'draft',
  tab: 'drafting',
  insuredName: '홍길동',
  insuredCustomerId: CU,
  ownerUserId: 'u',
  targetCount: 0,
  updatedAt: '2026-11-19T00:00:00Z',
  templateId: 't',
  templateVersion: 2,
  signMode: 'in_person',
  source: 'manual',
  reclaimOfId: null,
  accidentType: null,
  accidentDate: null,
  values: {},
  hasSensitiveValues: false,
  memo: null,
  paidAmountKrw: null,
  paidAt: null,
  version: 3,
  targets: [],
};
const roles: PartyRoleInfo[] = [
  { role: 'insured', label: '피보험자', required: true, sameAs: [] },
  { role: 'beneficiary', label: '수익자', required: true, sameAs: ['insured'] },
];
const lifeRoles: PartyRoleInfo[] = [
  ...roles,
  { role: 'claimant', label: '청구자', required: true, sameAs: ['insured', 'beneficiary'] },
];
const insured = { ...emptyParty('insured'), customerId: CU, name: '홍길동', phone: '01011112222', relationCode: '본인' };
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('당사자 모델', () => {
  it('빈 역할만 채우고, 이름을 바꾸면 고객 연결을 끊고, 빈 역할은 보내지 않는다', () => {
    const mine = { ...emptyParty('insured'), name: '직접' };
    expect(
      mergePrefill([mine, emptyParty('beneficiary')], [insured as never, { ...emptyParty('beneficiary'), sameAsRole: 'insured' }]),
    ).toEqual({ items: [mine, { ...emptyParty('beneficiary'), sameAsRole: 'insured' }], filled: 1 });
    expect(editText(insured as never, 'name', '김철수')).toMatchObject({ name: '김철수', customerId: null });
    expect(editText(insured as never, 'phone', '')).toMatchObject({ phone: null, customerId: CU });
    expect(toInput([mine, emptyParty('beneficiary')])).toEqual([mine]);
  });

  it('validateParties: 이름 누락·전화번호 형식·길이 상한·life 연쇄 sameAsRole을 검증한다', () => {
    expect(validateParties([insured, { ...emptyParty('beneficiary'), sameAsRole: 'insured' }], roles)).toBeNull();
    expect(validateParties([{ ...emptyParty('insured'), phone: '010-1234-5678' }], roles)).toContain('이름');
    expect(validateParties([{ ...emptyParty('insured'), name: '홍길동', phone: '010-1234-5678' }], roles)).toBeNull();
    expect(validateParties([{ ...emptyParty('insured'), name: '홍길동', phone: '010-123' }], roles)).toContain('전화번호');
    expect(validateParties([{ ...emptyParty('insured'), name: '홍길동', phone: '010-abcd-1234' }], roles)).toContain('전화번호');
    expect(validateParties([{ ...emptyParty('insured'), name: '홍길동', phone: '---' }], roles)).toContain('전화번호');
    expect(validateParties([{ ...emptyParty('insured'), name: '홍길동', phone: '0101234567890' }], roles)).toContain('전화번호');
    expect(validateParties([{ ...emptyParty('insured'), name: '가'.repeat(101) }], roles)).toContain('100자');
    expect(validateParties([{ ...emptyParty('insured'), name: '홍길동', relationCode: '가'.repeat(21) }], roles)).toContain('20자');
    expect(validateParties([{ ...emptyParty('insured'), name: '홍길동', address: '가'.repeat(301) }], roles)).toContain('300자');
    expect(validateParties([{ ...emptyParty('insured'), name: '홍\u0000길동' }], roles)).toContain('쓸 수 없는 문자');
    expect(
      validateParties(
        [
          insured,
          { ...emptyParty('beneficiary'), sameAsRole: 'insured' },
          { ...emptyParty('claimant'), sameAsRole: 'beneficiary' },
        ],
        lifeRoles,
      ),
    ).toContain('연쇄');
    expect(
      validateParties([emptyParty('insured'), { ...emptyParty('beneficiary'), sameAsRole: 'insured' }], roles),
    ).toContain('피보험자');
  });
});

describe('당사자 화면', () => {
  const setup = (
    over: Record<string, () => [number, unknown]> = {},
    data: object = { roles, items: [], revision: 'r1', editable: true },
  ) => {
    signedIn();
    const api = fakeApi({
      [`GET /v1/claims/${ID}`]: () => [200, claim],
      [`GET /v1/claims/${ID}/parties`]: () => [200, data],
      [`GET /v1/claims/${ID}/party-prefill`]: () => [
        200,
        {
          items: [insured, { ...emptyParty('beneficiary'), sameAsRole: 'insured' }],
          notices: [{ role: 'insured', code: 'x', message: '확인 필요' }],
        },
      ],
      ...over,
    });
    renderApp(`/claims/${ID}?open=parties`); // 상세는 준비 확인의 청구 당사자 줄로 당사자 화면을 연다
    return api;
  };
  it('필수 누락 안내 → 자동 채움 → 수정 시 역할 notice 제거 → 저장(편집 시작 시점 revision)', async () => {
    const api = setup({ [`PUT /v1/claims/${ID}/parties`]: () => [200, { roles, items: [insured], revision: 'r2', editable: true }] });
    expect(await screen.findByText('아직 적지 않은 필수 당사자: 피보험자, 수익자')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '당사자 입력·수정' }));
    expect(screen.getByLabelText('피보험자 관계')).toBeTruthy();
    const sel = screen.getByLabelText('수익자 입력 방법') as HTMLSelectElement;
    expect([...sel.options].map((o) => o.text)).toEqual(['직접 입력', '피보험자와(과) 동일']);
    fireEvent.click(await screen.findByRole('button', { name: '고객 정보로 빈 칸 채우기' }));
    await waitFor(() => expect((screen.getByLabelText('피보험자 이름') as HTMLInputElement).value).toBe('홍길동'));
    expect(screen.getByText('확인 필요')).toBeTruthy();
    expect(screen.queryByLabelText('수익자 이름')).toBeNull();
    fireEvent.change(screen.getByLabelText('피보험자 직업'), { target: { value: '회사원' } });
    expect(screen.queryByText('확인 필요')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '당사자 저장' }));
    await waitFor(() =>
      expect(api.calls.find((c) => c.key.startsWith('PUT'))?.body).toEqual({
        revision: 'r1',
        items: [{ ...insured, jobText: '회사원' }, { ...emptyParty('beneficiary'), sameAsRole: 'insured' }],
      }),
    );
    expect(await screen.findByRole('button', { name: '당사자 입력·수정' })).toBeTruthy();
  });

  it('life 업권에서는 sameAsRole이 있는 대상을 다른 역할의 선택지에서 제외하고 잘못된 전화번호는 저장 전에 막는다', async () => {
    const api = setup(
      {},
      {
        roles: lifeRoles,
        items: [insured, { ...emptyParty('beneficiary'), sameAsRole: 'insured' }],
        revision: 'r1',
        editable: true,
      },
    );
    fireEvent.click(await screen.findByRole('button', { name: '당사자 입력·수정' }));
    const claimantSelect = screen.getByLabelText('청구자 입력 방법') as HTMLSelectElement;
    expect([...claimantSelect.options].map((o) => o.value)).toEqual(['', 'insured']);
    fireEvent.change(screen.getByLabelText('피보험자 전화번호'), { target: { value: '010-12' } });
    fireEvent.click(screen.getByRole('button', { name: '당사자 저장' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('전화번호');
    expect(api.calls.filter((c) => c.key.startsWith('PUT'))).toHaveLength(0);
  });

  it('충돌(409 version_conflict)이면 입력을 남기고 최신 값 불러오기로 새 revision을 받아 재저장한다, 작성 중이 아니면 수정 버튼이 없다', async () => {
    let rev = 'r1';
    let serverItems: unknown[] = [];
    const api = setup({
      [`GET /v1/claims/${ID}/parties`]: () => [200, { roles, items: serverItems, revision: rev, editable: true }],
      [`PUT /v1/claims/${ID}/parties`]: () => {
        if (rev === 'r1') {
          rev = 'r2';
          serverItems = [insured];
          return [409, { error: { code: 'version_conflict', message: '다른 곳에서 먼저 수정했습니다.' } }];
        }
        return [200, { roles, items: [insured], revision: 'r3', editable: true }];
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: '당사자 입력·수정' }));
    fireEvent.change(screen.getByLabelText('피보험자 이름'), { target: { value: '김임시' } });
    fireEvent.click(screen.getByRole('button', { name: '당사자 저장' }));
    expect(await screen.findByText('다른 곳에서 먼저 수정했습니다.')).toBeTruthy();
    expect((screen.getByLabelText('피보험자 이름') as HTMLInputElement).value).toBe('김임시');
    const getsAtConflict = api.calls.filter((c) => c.key === `GET /v1/claims/${ID}/parties`).length;
    fireEvent.click(await screen.findByRole('button', { name: '최신 값 불러오기' }));
    await waitFor(() => expect((screen.getByLabelText('피보험자 이름') as HTMLInputElement).value).toBe('홍길동'));
    expect(api.calls.filter((c) => c.key === `GET /v1/claims/${ID}/parties`).length).toBe(getsAtConflict + 1);
    fireEvent.click(screen.getByRole('button', { name: '당사자 저장' }));
    await waitFor(() =>
      expect(api.calls.filter((c) => c.key.startsWith('PUT')).at(-1)?.body).toMatchObject({ revision: 'r2' }),
    );
    cleanup();
    setup({}, { roles, items: [insured], revision: 'r', editable: false });
    expect(await screen.findByText('홍길동 · 본인 · 01011112222')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '당사자 입력·수정' })).toBeNull();
  });

  it('409 claim_locked 시 오류 메시지와 사용자 입력을 유지하고 닫기 클릭 시 새로고침 후 편집 모드를 닫는다', async () => {
    let editable = true;
    let serverItems: unknown[] = [];
    const api = setup({
      [`GET /v1/claims/${ID}/parties`]: () => [200, { roles, items: serverItems, revision: 'r1', editable }],
      [`PUT /v1/claims/${ID}/parties`]: () => {
        editable = false;
        serverItems = [insured];
        return [409, { error: { code: 'claim_locked', message: '작성 중(draft) 상태에서만 수정할 수 있습니다.' } }];
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: '당사자 입력·수정' }));
    fireEvent.change(screen.getByLabelText('피보험자 이름'), { target: { value: '김잠금임시' } });
    fireEvent.click(screen.getByRole('button', { name: '당사자 저장' }));
    expect(await screen.findByText('작성 중(draft) 상태에서만 수정할 수 있습니다.')).toBeTruthy();
    expect((screen.getByLabelText('피보험자 이름') as HTMLInputElement).value).toBe('김잠금임시');
    expect((screen.getByRole('button', { name: '당사자 저장' }) as HTMLButtonElement).disabled).toBe(true);
    const getsBeforeClose = api.calls.filter((c) => c.key === `GET /v1/claims/${ID}/parties`).length;
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    await waitFor(() => expect(screen.queryByLabelText('피보험자 이름')).toBeNull());
    expect(api.calls.filter((c) => c.key === `GET /v1/claims/${ID}/parties`).length).toBeGreaterThan(getsBeforeClose);
    expect(await screen.findByText('홍길동 · 본인 · 01011112222')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '당사자 입력·수정' })).toBeNull();
  });

  it('외부 상태로 canEdit이 false가 되면 editing을 리셋하고, 초기 조회 오류 시 섹션 제목과 alert를 표시한다', async () => {
    signedIn();
    store.dispatch(baseApi.util.resetApiState());
    fakeApi({
      [`GET /v1/claims/${ID}/parties`]: () => [200, { roles, items: [insured], revision: 'r1', editable: true }],
    });
    const wrap = (status: string) => (
      <Provider store={store}>
        <ToastProvider>
          <PartiesPanel claimId={ID} claimStatus={status} />
        </ToastProvider>
      </Provider>
    );
    const { rerender } = render(wrap('draft'));
    fireEvent.click(await screen.findByRole('button', { name: '당사자 입력·수정' }));
    expect(screen.getByLabelText('피보험자 이름')).toBeTruthy();
    rerender(wrap('signed'));
    expect(screen.queryByLabelText('피보험자 이름')).toBeNull();
    rerender(wrap('draft'));
    expect(screen.queryByLabelText('피보험자 이름')).toBeNull();
    expect(screen.getByRole('button', { name: '당사자 입력·수정' })).toBeTruthy();

    cleanup();
    setup({
      [`GET /v1/claims/${ID}/parties`]: () => [500, { error: { code: 'internal_error', message: '서버 오류' } }],
    });
    expect(await screen.findByRole('heading', { name: '청구 당사자' })).toBeTruthy();
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
