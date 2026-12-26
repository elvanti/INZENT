// @vitest-environment jsdom
// 청구 화면 보강(2026-12-20 리뷰 재확인): 등록 고객 생년월일로 미성년 판정, 작성 중으로 되돌리기, 대상 없는 서명 완료 막기
import 'fake-indexeddb/auto';
import { cleanup, configure, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { templatesRoute } from './claim-templates';
import { fakeApi, renderApp, signedIn } from './app-harness';

configure({ asyncUtilTimeout: 15_000 });
vi.setConfig({ testTimeout: 60_000 });
const CL = '77777777-7777-4777-8777-777777777777';
const CHILD = '0190c0de-0000-7000-8000-000000000009';
const selfParties = (editable = true): [number, unknown] => [
  200,
  {
    roles: [],
    items: [
      { role: 'insured', sameAsRole: null, name: '홍길동' },
      { role: 'contractor', sameAsRole: 'insured' },
      { role: 'beneficiary', sameAsRole: 'insured' },
    ],
    revision: 'r0',
    editable,
  },
];
const claim = (over = {}) => ({
  id: CL,
  claimNo: 12,
  line: 'non_life',
  status: 'draft',
  tab: 'drafting',
  insuredName: '홍길동',
  insuredCustomerId: '0190c0de-0000-7000-8000-000000000001',
  ownerUserId: 'u',
  targetCount: 0,
  updatedAt: '2026-11-19T00:00:00Z',
  templateId: 't',
  templateVersion: 1,
  signMode: 'in_person',
  source: 'manual',
  reclaimOfId: null,
  accidentType: 'disease',
  accidentDate: null,
  values: { accident_detail_mode: 'attached' },
  memo: null,
  version: 3,
  targets: [],
  ...over,
});
const signature = {
  id: 's1',
  partyRole: 'insured',
  signerName: '홍길동',
  method: 'in_person',
  imageFileId: 'f1',
  signedAt: '2026-11-19T00:00:00Z',
  invalidatedAt: null,
};
beforeEach(() => {
  signedIn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('등록 고객의 생년월일·사고일로 미성년이면 체크를 그 값으로 고정하고 친권 항목을 보인다', async () => {
  fakeApi({
    ...templatesRoute,
    [`GET /v1/customers/${CHILD}`]: () => [200, { id: CHILD, name: '가상아동', birthDate: '2016-05-06' }],
  });
  renderApp(`/claims/new?customerId=${CHILD}&accidentDate=2026-11-01`);
  await screen.findByDisplayValue('가상아동');
  const box = (await screen.findByRole('checkbox', { name: /피보험자가 미성년자입니다/ })) as HTMLButtonElement;
  await waitFor(() => expect(box.getAttribute('data-state')).toBe('checked'));
  expect(box.disabled).toBe(true);
  expect(await screen.findByTestId('field-guardian_mode')).toBeTruthy();
});

it('서명 완료 청구는 더 보기에서 작성 중으로 되돌릴 수 있고, 그 전에는 보험사를 고를 수 없다고 안내한다', async () => {
  let cur = claim({ status: 'signed', tab: 'signed' });
  const api = fakeApi({
    [`GET /v1/claims/${CL}`]: () => [200, cur],
    [`GET /v1/claims/${CL}/parties`]: () => selfParties(cur.status === 'draft'),
    [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [signature] }],
    [`POST /v1/claims/${CL}/status`]: (b) => ((cur = claim({ status: (b as { to: string }).to, version: 4 })), [200, cur]),
  });
  renderApp(`/claims/${CL}`);
  expect(await screen.findByText(/바꾸려면 더 보기에서 ‘작성 중으로 되돌리기’를 먼저/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: '다른 보험사 찾기' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '더 보기' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: '작성 중으로 되돌리기' }));
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '작성 중으로 되돌리기' }));
  await waitFor(() =>
    expect(api.calls.find((c) => c.key === `POST /v1/claims/${CL}/status`)?.body).toEqual({ to: 'draft', version: 3 }),
  );
  expect(await screen.findByRole('button', { name: '다른 보험사 찾기' })).toBeTruthy();
});

it('보험사를 고르지 않은 청구는 서명을 다 받아도 서명 완료로 표시할 수 없다', async () => {
  fakeApi({
    [`GET /v1/claims/${CL}`]: () => [200, claim()],
    [`GET /v1/claims/${CL}/parties`]: () => selfParties(),
    [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [signature] }],
  });
  renderApp(`/claims/${CL}?open=signing`);
  expect(await screen.findByText('청구할 보험사를 고른 뒤 서명 완료로 표시할 수 있습니다.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: '서명 완료로 표시' })).toBeNull();
});
