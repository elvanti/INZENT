// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter, useNavigate } from 'react-router';
import { ToastProvider } from '@yuzu/ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { templatesRoute } from './claim-templates';
import { AppRoutes } from '../src/app/routes';
import { TEMPLATES, claimsApi, findTemplate, latestTemplateOf, loadTemplates, nonSensitiveValues } from '../src/features/claims';
import { PARTY_ROLE_LABELS } from '../src/features/sign';
import { StepUpProvider } from '../src/features/security';
import { baseApi } from '../src/platform/api/baseApi';
import { decryptWithDevice, keystore, sha256Hex } from '../src/platform/keystore';
import { store } from '../src/state/store';
import { ME, T1, fakeApi, renderApp, signedIn } from './app-harness';

// TASK-063/067(웹): 청구 작성(엔진 렌더·조건부 항목·저장), 목록 탭, 상세(보험사 선택·비대면 서명 링크·취소)
configure({ asyncUtilTimeout: 15_000 });
vi.setConfig({ testTimeout: 60_000 });
const CL = '77777777-7777-4777-8777-777777777777';
const CL2 = '77777777-7777-4777-8777-777777777778';
// 서명 완료는 대상 보험사가 있어야 한다(0086)
const ONE_TARGET = [{ seq: 1, insurerId: 1, insurerName: '보험1', status: 'pending', isGroupInsurance: false }];
const emptyParties = (editable = true): [number, unknown] => [200, { roles: [], items: [], revision: 'r0', editable }];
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
  id: CL, claimNo: 12, line: 'non_life', status: 'draft', tab: 'drafting', insuredName: '홍길동', insuredCustomerId: '0190c0de-0000-7000-8000-000000000001', ownerUserId: 'u', targetCount: 0,
  insurerNames: [], channel: null, createdAt: '2026-11-19T00:00:00Z', updatedAt: '2026-11-19T00:00:00Z', templateId: 't', templateVersion: 1, signMode: 'untact', source: 'manual', reclaimOfId: null, accidentType: 'disease', accidentDate: null,
  values: { accident_detail_mode: 'attached' }, memo: null, version: 1, targets: [], ...over,
});
beforeEach(() => {
  signedIn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('템플릿', () => {
  it('data/claim-templates를 전부 로드, 민감 항목은 저장 값에서 뺀다', () => {
    expect(TEMPLATES.map((t) => t.id)).toEqual(['dental/v1', 'liability/v0', 'liability/v1', 'life/v1', 'life/v2', 'non_life/v1', 'pet/v1', 'pet/v2']);
    const pet = TEMPLATES.find((t) => t.id === 'pet/v1')!.template;
    expect(nonSensitiveValues(pet, { diagnosis: '골절', treatment_detail: 'x', pet_name: '초코' })).toEqual({ pet_name: '초코' });
  });

  it('findTemplate·latestTemplateOf는 숫자 버전으로 정렬하고 published 우선 및 정확 버전 매칭을 수행한다', () => {
    const lifeV1 = TEMPLATES.find((t) => t.id === 'life/v1')!.template;
    const custom = loadTemplates({
      'life/v10.json': { ...lifeV1, version: 10, status: 'draft' },
      'life/v2.json': { ...lifeV1, version: 2, status: 'published' },
      'life/v1.json': { ...lifeV1, version: 1, status: 'retired' },
    });
    expect(custom.map((t) => t.id)).toEqual(['life/v1', 'life/v2', 'life/v10']);
    expect(latestTemplateOf('life', custom)?.id).toBe('life/v2');
    const allDraft = loadTemplates({
      'life/v10.json': { ...lifeV1, version: 10, status: 'draft' },
      'life/v2.json': { ...lifeV1, version: 2, status: 'draft' },
    });
    expect(latestTemplateOf('life', allDraft)?.id).toBe('life/v10');
    expect(findTemplate('life', 1)?.id).toBe('life/v1');
    expect(findTemplate('life', 2)?.id).toBe('life/v2');
    expect(findTemplate('life', null)?.id).toBe('life/v2');
    expect(findTemplate('life', 99)?.id).toBe('life/v2');
    expect(findTemplate('life', 99, { exact: true })).toBeUndefined();
  });
});

describe('청구 작성', () => {
  it('미청구 찾기에서 넘어온 쿼리(보험사·사고일)는 아는 값만 미리 채운다', async () => {
    fakeApi(templatesRoute);
    renderApp('/claims/new?insurer=가나손해보험&accidentDate=2024-05-15');
    await screen.findByLabelText(/^보험 종류/);
    expect((screen.getByLabelText(/^사고일/) as HTMLInputElement).value).toBe('2024-05-15');
    expect((screen.getByLabelText(/^보험 종류/) as HTMLSelectElement).value).toBe('non_life');
    cleanup();
    renderApp('/claims/new?insurer=카카오손해&accidentDate=2024-02-30');
    await screen.findByLabelText(/^보험 종류/);
    expect((screen.getByLabelText(/^사고일/) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/^보험 종류/) as HTMLSelectElement).value).toBe('other');
    expect((screen.getByLabelText(/^보험사/) as HTMLSelectElement).value).toBe('kakaopay_insurance');
  });
  it('미성년·교통사고에 따라 항목이 나타나고, 필수 누락은 저장 전에 막고, 사고정보는 직접입력으로 펼치고, 저장하면 상세로', async () => {
    const api = fakeApi({
      ...templatesRoute,
      'POST /v1/claims': () => [201, claim({ signMode: 'in_person' })],
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
      [`GET /v1/claims/${CL}/parties`]: () => emptyParties(),
    });
    renderApp('/claims/new');
    await screen.findByLabelText(/^보험 종류/);
    expect(screen.queryByTestId('field-guardian_mode')).toBeNull();
    fireEvent.click(screen.getByText('피보험자가 미성년자입니다'));
    expect(screen.getByTestId('field-guardian_mode')).toBeTruthy();
    fireEvent.click(screen.getByText('피보험자가 미성년자입니다'));
    fireEvent.click(screen.getByText('교통사고'));
    expect(screen.getByTestId('field-auto_insurance_processed')).toBeTruthy();
    fireEvent.click(screen.getByText('질병'));
    fireEvent.click(screen.getByRole('button', { name: '작성 중으로 저장' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/피보험자/);
    expect(api.calls.map((c) => c.key)).toEqual(['GET /v1/claim-templates']);
    // 사고정보는 접혀 있다가 직접입력을 누르면 펼쳐지고, 다시 누르면 첨부서류로 대체
    expect(screen.queryByLabelText(/^사고 장소/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '직접입력' }));
    expect(screen.getByLabelText(/^사고 장소/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '직접입력' }));
    expect(screen.queryByLabelText(/^사고 장소/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/^피보험자 이름/), { target: { value: '홍길동' } });
    fireEvent.click(screen.getByRole('button', { name: '작성 중으로 저장' }));
    expect(await screen.findByRole('heading', { name: '홍길동 #12' })).toBeTruthy();
    // 이름 입력은 고객 자동완성 조회(GET)도 부른다
    expect(api.calls.find((c) => c.key === 'POST /v1/claims')!.body).toEqual({
      line: 'non_life', templateVersion:1, signMode: 'in_person', insuredCustomerId: null, insuredName: '홍길동', accidentType: 'disease', accidentDate: null, insuredIsMinor: false,
      values: { accident_detail_mode: 'attached' },
    });
  });
});

describe('비대면 서명 링크 — 고객 연결·서명 대상(2026-11-28 재현: 이름만 적은 청구는 링크 발급 400)', () => {
  it('새 비대면 청구는 등록 고객을 고르지 않으면 저장 전에 막는다', async () => {
    const api = fakeApi(templatesRoute);
    renderApp('/claims/new');
    await screen.findByLabelText(/^보험 종류/);
    fireEvent.click(screen.getByText('비대면 서명(고객에게 링크)'));
    fireEvent.change(screen.getByLabelText(/^피보험자 이름/), { target: { value: '홍길동' } });
    fireEvent.click(screen.getByRole('button', { name: '작성 중으로 저장' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/등록된 고객을 골라/);
    expect(api.calls.some((c) => c.key === 'POST /v1/claims')).toBe(false);
  });
  it('상세: 담당 설계사 기기 키가 없으면 링크 대신 안내(고객이 제출 단계에서 막히지 않게)', async () => {
    fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim({ signMode: 'untact' })],
      [`GET /v1/claims/${CL}/parties`]: () => emptyParties(),
      [`GET /v1/claims/${CL}/signing-links`]: () => [200, { items: [] }],
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [] }],
      'GET /v1/recipient-keys?ownerUserId=u': () => [200, { ownerUserId: 'u', generation: null, keys: [] }],
    });
    renderApp(`/claims/${CL}?open=signing`);
    expect(await screen.findByText(/기기 암호 키가 없어 고객이 서명을 제출할 수 없습니다/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: '서명 링크 만들기' })).toBeNull();
  });
  it('상세: 고객 미연결이면 링크 대신 안내, 서명 칸 없는 양식(치과)은 링크가 필요 없다고 안내', async () => {
    fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim({ signMode: 'untact', insuredCustomerId: null })],
      [`GET /v1/claims/${CL}/parties`]: () => emptyParties(),
      [`GET /v1/claims/${CL}/signing-links`]: () => [200, { items: [] }],
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [] }],
    });
    renderApp(`/claims/${CL}?open=signing`);
    expect(await screen.findByText(/등록 고객과 연결되지 않아 링크를 만들 수 없습니다/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: '서명 링크 만들기' })).toBeNull();
    cleanup();
    fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim({ line: 'dental', templateVersion: 1, signMode: 'untact' })],
      [`GET /v1/claims/${CL}/parties`]: () => emptyParties(),
      [`GET /v1/claims/${CL}/signing-links`]: () => [200, { items: [] }],
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [] }],
    });
    renderApp(`/claims/${CL}?open=signing`);
    expect(await screen.findByText(/서명할 칸이 없어 서명 링크가 필요 없습니다/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: '서명 링크 만들기' })).toBeNull();
  });
});

describe('주민번호 13자리 미저장 안내(보험사 원본 청구서)', () => {
  it('피보험자 고객에 주민번호 13자리가 없으면 준비 확인에 입력 필요와 고객 수정 바로가기, 있으면 준비됨', async () => {
    const routes = (stored: boolean) => ({
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
      [`GET /v1/claims/${CL}/parties`]: () => emptyParties(),
      ['GET /v1/customers/0190c0de-0000-7000-8000-000000000001']: () => [200, { id: '0190c0de-0000-7000-8000-000000000001', name: '홍길동', rrnStored: stored }],
    }) as Record<string, () => [number, unknown]>;
    fakeApi(routes(false));
    renderApp(`/claims/${CL}`);
    const rrn = await screen.findByRole('link', { name: /주민번호 13자리\s*입력 필요/ });
    expect(rrn.getAttribute('href')).toBe('/customers/0190c0de-0000-7000-8000-000000000001/edit');
    cleanup();
    fakeApi(routes(true));
    renderApp(`/claims/${CL}`);
    expect(await screen.findByRole('heading', { name: '홍길동 #12' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('입력 필요')).toBeNull());
    expect(screen.getByText('주민번호 13자리')).toBeTruthy();
  });
});

describe('청구 작성 — 치아보험(치과치료확인서)', () => {
  it('세부 치료 내역은 행을 추가해 칸별로 입력하고, 행 배열로 저장한다', async () => {
    const api = fakeApi({
      ...templatesRoute,
      'POST /v1/claims': () => [201, claim({ line: 'dental', templateVersion: 1 })],
      [`GET /v1/claims/${CL}`]: () => [200, claim({ line: 'dental', templateVersion: 1 })],
      [`GET /v1/claims/${CL}/parties`]: () => emptyParties(),
    });
    renderApp('/claims/new');
    await screen.findByLabelText(/^보험 종류/);
    fireEvent.click(screen.getByText('비대면 서명(고객에게 링크)'));
    fireEvent.change(screen.getByLabelText(/^보험 종류/), { target: { value: 'dental' } });
    expect(screen.queryByText('비대면 서명(고객에게 링크)')).toBeNull();
    fireEvent.change(screen.getByLabelText(/^피보험자 이름/), { target: { value: '홍길동' } });
    fireEvent.change(await screen.findByLabelText(/^초진일자/), { target: { value: '2026-11-01' } });
    fireEvent.click(within(screen.getByTestId('field-onset_cause')).getByText('질병'));
    fireEvent.click(screen.getByRole('button', { name: '행 추가' }));
    const row = screen.getByRole('group', { name: '치료 내역 1행' });
    fireEvent.change(within(row).getByLabelText(/^치료 대분류/), { target: { value: 'crown' } });
    fireEvent.change(within(row).getByLabelText(/^치아번호/), { target: { value: '16' } });
    // 빈 행은 필수 칸(치료 대분류)이 없어 저장 전에 막힌다 → 지우면 저장
    fireEvent.click(screen.getByRole('button', { name: '행 추가' }));
    fireEvent.click(screen.getByRole('button', { name: '작성 중으로 저장' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/확인이 필요한 항목/);
    fireEvent.click(screen.getByRole('button', { name: '2행 삭제' }));
    fireEvent.click(screen.getByRole('button', { name: '작성 중으로 저장' }));
    await waitFor(() => expect(api.calls.some((c) => c.key === 'POST /v1/claims')).toBe(true));
    expect(api.calls.find((c) => c.key === 'POST /v1/claims')!.body).toMatchObject({ signMode: 'in_person' });
    expect((api.calls.find((c) => c.key === 'POST /v1/claims')!.body as { values: unknown }).values).toEqual({
      first_visit_date: '2026-11-01',
      onset_cause: 'disease',
      treatments: [{ category: 'crown', tooth_no: '16' }],
    });
  });
});

describe('청구 작성 — 공제·기타', () => {
  it('공제를 고르면 그 묶음의 보험사를 고르고, 그 보험사 양식 업권으로 저장한 뒤 청구 보험사로 지정한다', async () => {
    const api = fakeApi({
      ...templatesRoute,
      'GET /v1/insurers?line=life': () => [200, { items: [{ id: 41, code: 'mg_saemaeul', name: '새마을금고', shortName: '새마을금고', faxAvailable: true, supportsGroupInsurance: false }] }],
      'POST /v1/claims': () => [201, claim({ line: 'life', templateVersion: 2 })],
      [`PUT /v1/claims/${CL}/targets`]: () => [200, claim({ line: 'life', templateVersion: 2 })],
      [`GET /v1/claims/${CL}`]: () => [200, claim({ line: 'life', templateVersion: 2 })],
      [`GET /v1/claims/${CL}/parties`]: () => emptyParties(),
    });
    renderApp('/claims/new');
    await screen.findByLabelText(/^보험 종류/);
    fireEvent.change(screen.getByLabelText(/^보험 종류/), { target: { value: 'mutual' } });
    fireEvent.change(screen.getByLabelText(/^피보험자 이름/), { target: { value: '홍길동' } });
    fireEvent.click(screen.getByRole('button', { name: '작성 중으로 저장' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/보험사를 골라/);
    fireEvent.change(screen.getByLabelText(/^보험사/), { target: { value: 'mg_saemaeul' } });
    // 새마을금고는 생명 양식 → 생명 v2 항목(청구 사유)
    fireEvent.click(within(await screen.findByTestId('field-claim_reasons')).getByText('입원'));
    await waitFor(() => expect(api.calls.some((c) => c.key === 'GET /v1/insurers?line=life')).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: '작성 중으로 저장' }));
    await waitFor(() => expect(api.calls.some((c) => c.key === `PUT /v1/claims/${CL}/targets`)).toBe(true));
    expect((api.calls.find((c) => c.key === 'POST /v1/claims')!.body as { line: string }).line).toBe('life');
    expect(api.calls.find((c) => c.key === `PUT /v1/claims/${CL}/targets`)!.body).toEqual({ targets: [{ insurerId: 41 }] });
  });
});

describe('청구 목록·상세', () => {
  const listRow = (over = {}) => ({ ...claim(over), attachmentCount: 0, signExpiresAt: null, failedInsurerNames: [], faxResultCode: null, failedAt: null, ...over });
  const statusCounts = (over = {}) => ({ draft: 0, awaiting_signature: 0, signed: 0, document_ready: 0, sending: 0, sent: 0, partially_failed: 0, failed: 0, canceled: 0, ...over });

  it('탭을 바꾸면 그 탭으로 다시 조회, 탭마다 건수를 보인다', async () => {
    const counts = { all: 1, drafting: 1, untact: 0, failed: 0, completed: 0 };
    const api = fakeApi({
      'GET /v1/claims?tab=all&limit=20&offset=0': () => [200, { items: [listRow({ insurerNames: ['가나', '다라'], targetCount: 2, channel: 'popbill_fax' })], total: 1, tabCounts: counts, statusCounts: statusCounts({ draft: 1 }) }],
      'GET /v1/claims?tab=failed&limit=20&offset=0': () => [200, { items: [], total: 0, tabCounts: counts, statusCounts: statusCounts({ draft: 1 }) }],
    });
    renderApp('/claims');
    const table = await screen.findByRole('table', { name: '청구 목록' });
    const row = within(table).getAllByRole('row')[1]!;
    expect(within(row).getByRole('link', { name: '홍길동' })).toBeTruthy();
    expect(row.textContent).toContain('#12');
    expect(row.textContent).toContain('작성 중');
    expect(row.textContent).toContain('손해보험 · 가나 외 1곳');
    expect(screen.getByRole('tab', { name: /^전체/ }).textContent).toBe('전체1');
    fireEvent.click(screen.getByRole('tab', { name: /^실패/ }));
    expect(await screen.findByText('실패 청구가 없습니다.')).toBeTruthy();
    expect(api.calls.map((c) => c.key)).toContain('GET /v1/claims?tab=failed&limit=20&offset=0');
  });

  it('검색·보험 종류·보험사·청구일 거르기와 표 머리 정렬은 서버에 조건으로 보낸다', async () => {
    const counts = { all: 1, drafting: 1, untact: 0, failed: 0, completed: 0 };
    const list = () => [200, { items: [listRow()], total: 1, tabCounts: counts, statusCounts: statusCounts({ draft: 1 }) }] as [number, unknown];
    const insurers: Record<string, () => [number, unknown]> = {
      'GET /v1/insurers?line=life': () => [200, { items: [{ id: 7, code: 'c7', name: '가나생명', shortName: '가나', faxAvailable: true, supportsGroupInsurance: false }] }],
      'GET /v1/insurers?line=non_life': () => [200, { items: [] }],
      'GET /v1/insurers?line=dental': () => [200, { items: [] }],
    };
    // 목록 조회는 조건이 붙은 어떤 주소든 같은 응답을 준다
    const api = fakeApi(new Proxy(insurers, { get: (t, k: string) => t[k] ?? (k.startsWith('GET /v1/claims?') ? list : undefined) }));
    renderApp('/claims');
    await screen.findByRole('table', { name: '청구 목록' });
    fireEvent.change(screen.getByLabelText('고객 이름 검색'), { target: { value: 'ㅎㄱ' } });
    fireEvent.click(screen.getByRole('button', { name: '검색' }));
    fireEvent.change(screen.getByLabelText('보험 종류'), { target: { value: 'life' } });
    fireEvent.change(await screen.findByLabelText('보험사'), { target: { value: '7' } });
    fireEvent.change(screen.getByLabelText('청구일'), { target: { value: '30' } });
    fireEvent.click(await screen.findByRole('button', { name: '상태순 정렬' }));
    await waitFor(() =>
      expect(api.calls.map((c) => c.key)).toContain(
        `GET /v1/claims?tab=all&limit=20&offset=0&q=${encodeURIComponent('ㅎㄱ')}&line=life&insurerId=7&days=30&sort=status&dir=asc`,
      ),
    );
    fireEvent.click(await screen.findByRole('button', { name: '상태순 정렬' }));
    await waitFor(() => expect(api.calls.at(-1)!.key).toMatch(/sort=status&dir=desc$/));
  });

  it('진행 상황 문구와 다음 할 일 단추(상세의 그 구역으로), 전체 청구 건수, 급한 일 넘기기', async () => {
    const soon = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const rows = [
      listRow({ id: 'c1', claimNo: 1, insuredName: '가고객', status: 'draft' }),
      listRow({ id: 'c2', claimNo: 2, insuredName: '나고객', status: 'draft', targetCount: 1, insurerNames: ['가나'] }),
      listRow({ id: 'c3', claimNo: 3, insuredName: '다고객', status: 'awaiting_signature', targetCount: 1, insurerNames: ['가나'], attachmentCount: 1, signExpiresAt: '2099-12-27T03:00:00Z' }),
      listRow({ id: 'c4', claimNo: 4, insuredName: '라고객', status: 'failed', targetCount: 1, insurerNames: ['삼성화재'], failedInsurerNames: ['삼성화재'], faxResultCode: 505, failedAt: soon }),
      listRow({ id: 'c5', claimNo: 5, insuredName: '마고객', status: 'partially_failed', targetCount: 2, insurerNames: ['가나', '현대해상'], failedInsurerNames: ['현대해상'], faxResultCode: 505 }),
      listRow({ id: 'c6', claimNo: 6, insuredName: '바고객', status: 'signed', targetCount: 1, insurerNames: ['가나'] }),
    ];
    const counts = { all: 8, drafting: 3, untact: 1, failed: 2, completed: 0 };
    const api = fakeApi({
      'GET /v1/claims?tab=all&limit=20&offset=0': () => [200, { items: rows, total: 6, tabCounts: counts, statusCounts: statusCounts({ draft: 2, signed: 1, awaiting_signature: 1, failed: 1, partially_failed: 1, sending: 1, canceled: 1 }) }],
      'GET /v1/claims/urgent': () => [200, { items: [rows[3], rows[4]], max: 10 }],
      'GET /v1/claims/c4': () => [404, { error: { code: 'not_found', message: '없음' } }],
    });
    renderApp('/claims');
    const table = await screen.findByRole('table', { name: '청구 목록' });
    const rowOf = (name: string) => within(table).getByRole('link', { name }).closest('tr')!;
    expect(rowOf('가고객').textContent).toContain('보험사를 골라 주세요');
    expect(rowOf('가고객').textContent).toContain('손해보험 · 보험사 고르기 전');
    expect(rowOf('나고객').textContent).toContain('첨부 서류가 필요해요');
    expect(rowOf('다고객').textContent).toContain('비대면 서명 대기');
    expect(rowOf('다고객').textContent).toMatch(/서명 링크 12\.27 만료/);
    expect(rowOf('라고객').textContent).toContain('팩스가 응답하지 않았어요');
    // 일부 실패는 팩스 이유 대신 도착하지 않은 보험사를 알린다
    expect(rowOf('마고객').textContent).toContain('현대해상에 도착하지 않았어요');
    expect(rowOf('바고객').textContent).toContain('청구서를 만들 차례예요');

    // 전체 청구: 탭별 칸과 탭에 없는 전송 중·취소
    const summary = screen.getByRole('region', { name: /전체 청구/ });
    expect(summary.textContent).toContain('8건');
    expect(summary.textContent).toContain('전송 중 1 · 취소 1');
    expect(within(summary).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['작성 중3건', '비대면 대기1건', '실패2건', '청구 완료0건']);

    // 급한 일: 실패한 보험사 + 이유, 넘기면 다음 건
    const urgent = await screen.findByRole('region', { name: '급한 일' });
    expect(urgent.textContent).toContain('라고객 #4');
    expect(urgent.textContent).toContain('삼성화재 팩스가 응답하지 않았어요');
    expect(urgent.textContent).toContain('급한 일 1 / 2');
    expect(within(urgent).getByRole('listitem', { current: 'step' }).textContent).toBe('보내기');
    fireEvent.click(within(urgent).getByRole('button', { name: '다음 급한 일' }));
    expect(urgent.textContent).toContain('마고객 #5');
    expect(urgent.textContent).toContain('현대해상에 도착하지 않았어요');

    // 줄 단추는 창 없이 상세의 그 구역으로 간다
    fireEvent.click(within(rowOf('라고객')).getByRole('button', { name: '라고객 다시 보내기' }));
    await waitFor(() => expect(api.calls.map((c) => c.key)).toContain('GET /v1/claims/c4'));
  });

  it('보험사 고르기(최대 3곳, 다른 보험사 찾기) → 저장, 서명 화면에서 비대면 링크 만들기 → 링크 표시·목록·회수, 더 보기에서 청구 취소', async () => {
    let cur = claim();
    let links: object[] = [];
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, cur],
      [`GET /v1/claims/${CL}/parties`]: () => selfParties(cur.status === 'draft'),
      'GET /v1/insurers?line=non_life': () => [200, { items: [1, 2, 3, 4].map((id) => ({ id, code: `c${id}`, name: `보험${id}`, shortName: `보${id}`, faxAvailable: id !== 4, supportsGroupInsurance: false })) }],
      [`PUT /v1/claims/${CL}/targets`]: (b) => ((cur = claim({ targets: (b as { targets: { insurerId: number }[] }).targets.map((t, i) => ({ seq: i + 1, insurerId: t.insurerId, insurerName: `보험${t.insurerId}`, status: 'pending', isGroupInsurance: false })) })), [200, cur]),
      [`GET /v1/claims/${CL}/signing-links`]: () => [200, { items: links }],
      [`POST /v1/claims/${CL}/signing-links`]: () => (
        (links = [{ id: 'l1', roles: ['insured'], status: 'pending', attempts: 0, maxAttempts: 5, expiresAt: '2099-11-22T00:00:00Z', openedAt: null, submittedAt: null }]),
        (cur = claim({ status: 'awaiting_signature' })),
        [201, { requestId: 'l1', link: 'http://localhost/sign#t=' + 'x'.repeat(43), expiresAt: '2099-11-22T00:00:00Z' }]
      ),
      'POST /v1/signing-links/l1/revoke': () => ((links = [{ ...(links[0] as object), status: 'revoked' }]), [204, null]),
      [`POST /v1/claims/${CL}/status`]: (b) => ((cur = claim({ status: (b as { to: string }).to })), [200, cur]),
    });
    renderApp(`/claims/${CL}`);
    expect(await screen.findByRole('heading', { name: '청구할 보험사를 골라 주세요' })).toBeTruthy();
    expect((screen.getByRole('button', { name: '서명 화면 열기' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '다른 보험사 찾기' }));
    const finder = await screen.findByRole('dialog');
    for (const n of [1, 2, 3]) fireEvent.click(await within(finder).findByText(`보험${n}`));
    expect((within(finder).getByRole('checkbox', { name: /보험4/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(finder).getByRole('button', { name: '다 골랐어요' }));
    // 찾기로 고른 곳은 카드로 남고, 카드를 눌러 풀고 다시 고를 수 있다
    const card = screen.getByRole('checkbox', { name: /보험2/ });
    fireEvent.click(card);
    expect(card.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(card);
    fireEvent.click(screen.getByRole('button', { name: '보험1·보험3·보험2 3곳 저장' }));
    expect(await screen.findByText('보험1 외 2곳')).toBeTruthy();
    expect(api.calls.find((c) => c.key.startsWith('PUT'))!.body).toEqual({ targets: [{ insurerId: 1 }, { insurerId: 3 }, { insurerId: 2 }] });
    fireEvent.click(screen.getByRole('button', { name: '서명 화면 열기' }));
    fireEvent.click(await screen.findByRole('button', { name: '서명 링크 만들기' }));
    expect((await screen.findByLabelText('보낼 링크')).textContent).toContain('/sign#t=');
    expect(await screen.findByRole('list', { name: '발급한 링크' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '회수' }));
    await waitFor(() => expect(api.calls.some((c) => c.key === 'POST /v1/signing-links/l1/revoke')).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: '더 보기' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: '청구 취소' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '청구 취소' }));
    await waitFor(() => expect(api.calls.find((c) => c.key === `POST /v1/claims/${CL}/status`)?.body).toEqual({ to: 'canceled', version: 1 }));
  });
});

describe('청구 상세(시안 08 청구 상세-03)', () => {
  const CUST = '0190c0de-0000-7000-8000-000000000001';
  it('가입내역 보험사 카드로 고르기, 준비 확인 n/5, 서명 방식만 바꿔 저장, 담당이 아니면 민감 항목은 가려 둔다, 기록 요약', async () => {
    let cur: Record<string, unknown> = claim({
      signMode: 'in_person',
      hasSensitiveValues: true,
      values: { accident_detail_mode: 'attached', payout_account_mode: 'direct' },
    });
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, cur],
      [`GET /v1/claims/${CL}/parties`]: () => selfParties(),
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [] }],
      [`GET /v1/claims/${CL}/signing-links`]: () => [200, { items: [] }],
      [`GET /v1/claims/${CL}/attachments`]: () => [
        200,
        { items: [{ id: 'a1', fileId: 'f', kind: 'document', pageOrder: 1, imageMode: 'original', pageCount: 2, uploadedBy: 'u', createdAt: '2026-12-20T01:00:00Z' }], totalPages: 2 },
      ],
      [`GET /v1/customers/${CUST}`]: () => [200, { id: CUST, name: '홍길동', rrnStored: true }],
      [`GET /v1/customers/${CUST}/policies`]: () => [
        200,
        {
          items: [
            { id: 'p1', insurerId: 2, keepStatus: 'in_force' },
            { id: 'p2', insurerId: 9, keepStatus: 'in_force' },
            { id: 'p3', insurerId: null, keepStatus: 'in_force' },
          ],
          monthlyPremiumKrw: 0,
          unknownCount: 0,
        },
      ],
      'GET /v1/insurers?line=non_life': () => [200, { items: [1, 2, 3].map((id) => ({ id, code: `c${id}`, name: `보험${id}`, shortName: `보${id}`, faxAvailable: true, supportsGroupInsurance: false })) }],
      [`PATCH /v1/claims/${CL}`]: (b) => [200, (cur = { ...cur, signMode: (b as { signMode: string }).signMode, version: 2 })],
      [`PUT /v1/claims/${CL}/targets`]: () => [200, (cur = { ...cur, targets: [{ seq: 1, insurerId: 2, insurerName: '보험2', status: 'pending', isGroupInsurance: false }] })],
    });
    renderApp(`/claims/${CL}`);
    expect(await screen.findByRole('heading', { name: '홍길동 #12' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /홍길동님 고객 화면/ }).getAttribute('href')).toBe(`/customers/${CUST}`);
    // 가입내역에 있고 이 보험 종류 목록에도 있는 보험사만 카드로
    const cards = await screen.findByRole('list', { name: '청구할 보험사' });
    await waitFor(() => expect(within(cards).getAllByRole('checkbox').map((c) => c.textContent)).toEqual(['보2보험2팩스로 접수해요']));
    expect(screen.getByText('가입내역에 있는 보험사예요 · 최대 3곳')).toBeTruthy();
    // 준비 확인: 내용·당사자·주민번호·첨부(2장)는 준비, 보험사는 저장 전
    expect(await screen.findByText('5개 중 4개 준비')).toBeTruthy();
    expect(screen.getByText('2장')).toBeTruthy();
    expect(screen.getByText('저장 전')).toBeTruthy();
    // 청구 내용: 민감 항목은 가려 두고, 담당 설계사가 아니면 [보기]가 없다. 당사자는 한 줄로
    expect(screen.getByText('가려 두었어요')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '계좌번호 보기' })).toBeNull();
    expect(screen.getByText('모두 홍길동')).toBeTruthy();
    expect(screen.getByText('마지막: 12.20 첨부 서류 2장 올림')).toBeTruthy();
    // 서명 방식만 바꿔 저장(민감 값은 보내지 않아 그대로)
    fireEvent.click(screen.getByRole('radio', { name: '비대면 서명' }));
    await waitFor(() => expect(api.calls.some((c) => c.key === `PATCH /v1/claims/${CL}`)).toBe(true));
    const patch = api.calls.find((c) => c.key === `PATCH /v1/claims/${CL}`)!.body as Record<string, unknown>;
    expect(patch).toEqual({
      signMode: 'untact',
      insuredCustomerId: CUST,
      insuredName: '홍길동',
      accidentType: 'disease',
      accidentDate: null,
      values: { accident_detail_mode: 'attached', payout_account_mode: 'direct' },
      version: 1,
    });
    await waitFor(() => expect(screen.getByRole('radio', { name: '비대면 서명' }).getAttribute('aria-checked')).toBe('true'));
    // 카드를 눌러 고르고 저장하면 고르기가 닫히고 준비 확인이 5/5
    fireEvent.click(within(cards).getByRole('checkbox', { name: /보험2/ }));
    fireEvent.click(screen.getByRole('button', { name: '보험2 1곳 저장' }));
    await waitFor(() => expect(api.calls.find((c) => c.key === `PUT /v1/claims/${CL}/targets`)?.body).toEqual({ targets: [{ insurerId: 2 }] }));
    expect(await screen.findByText('5개 중 5개 준비')).toBeTruthy();
    expect(screen.queryByRole('list', { name: '청구할 보험사' })).toBeNull();
    expect(screen.getByRole('heading', { name: '서명을 받아 주세요' })).toBeTruthy();
  });
});

describe('대면 서명', () => {
  const PNG = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 9, 9, 9]);
  const DEV = '44444444-4444-4444-8444-444444444444';
  it('서명 PNG를 담당 설계사 기기 키로 암호화 → 파일 등록·업로드(해시 일치) → 서명 행 → 서명 완료 전이', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, clearRect() {} } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) {
      cb(new Blob([PNG], { type: 'image/png' }));
    });
    const { keyPair, publicKey } = await keystore.generate();
    await keystore.save({ userId: 'planner', deviceId: DEV, alg: 'hpke-p256-sha256-aes256gcm', keyPair });
    signedIn(ME(T1));
    let cur = claim({ targets: ONE_TARGET, signMode: 'in_person' });
    let sigs: object[] = [];
    let uploaded: Uint8Array | null = null;
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, cur],
      [`GET /v1/claims/${CL}/parties`]: () => selfParties(cur.status === 'draft'),
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: sigs }],
      'GET /v1/recipient-keys?ownerUserId=u': () => [200, { ownerUserId: 'u', generation: 1, keys: [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm', publicKey }] }],
      'POST /v1/files': () => [201, { fileId: '88888888-8888-4888-8888-888888888888', uploadPath: '/v1/files/x/content' }],
      'PUT /v1/files/88888888-8888-4888-8888-888888888888/content': (_b, init) => ((uploaded = new Uint8Array(init.body as ArrayBuffer)), [204, null]),
      [`POST /v1/claims/${CL}/signatures`]: (b) => ((sigs = [{ id: 's1', method: 'in_person', imageFileId: 'f', signedAt: 'x', invalidatedAt: null, ...(b as object) }]), [201, sigs[0]]),
      [`POST /v1/claims/${CL}/status`]: (b) => ((cur = claim({ targets: ONE_TARGET, signMode: 'in_person', status: (b as { to: string }).to })), [200, cur]),
    });
    renderApp(`/claims/${CL}?open=signing`);
    const pad = await screen.findByRole('img', { name: /피보험자 서명 칸/ });
    fireEvent.pointerDown(pad, { clientX: 5, clientY: 5 });
    for (let i = 0; i < 8; i++) fireEvent.pointerMove(pad, { clientX: 10 + i * 5, clientY: 10 });
    fireEvent.pointerUp(pad);
    const save = screen.getByRole('button', { name: '서명 저장(암호화)' }) as HTMLButtonElement;
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.click(save);
    expect(await screen.findByRole('list', { name: '받은 서명' })).toBeTruthy();
    const reg = api.calls.find((c) => c.key === 'POST /v1/files')!.body as { purpose: string; sizeBytes: number; cipherBytes: number; sha256Cipher: string; dataKey: { id: string; wraps: { alg: string; enc: string; wrappedDek: string }[] } };
    expect(reg).toMatchObject({ purpose: 'signature_image', mime: 'image/png', sizeBytes: PNG.length, ownerUserId: 'u' });
    expect(uploaded!.length).toBe(reg.cipherBytes);
    expect(await sha256Hex(uploaded!)).toBe(reg.sha256Cipher);
    let s = '';
    for (const x of uploaded!) s += String.fromCharCode(x);
    const env = btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const [plain] = await decryptWithDevice('planner', T1, { dataKeyId: reg.dataKey.id, ...reg.dataKey.wraps[0]! }, [{ fieldTypeId: 7, envelope: env }]);
    expect(plain).toBe(new TextDecoder().decode(PNG));
    expect(api.calls.find((c) => c.key === `POST /v1/claims/${CL}/signatures`)!.body).toMatchObject({ partyRole: 'insured', signerName: '홍길동', imageFileId: '88888888-8888-4888-8888-888888888888' });
    fireEvent.click(screen.getByRole('button', { name: '서명 완료로 표시' }));
    expect(await screen.findByText('서명 완료')).toBeTruthy();
    expect(api.calls.find((c) => c.key === `POST /v1/claims/${CL}/status`)!.body).toEqual({ to: 'signed', version: 1 });
  });
});

describe('첨부', () => {
  const DEV = '44444444-4444-4444-8444-444444444444';
  it('사진을 이 기기에서 암호화해 올리고(파일 이름은 안 보냄) 순서 바꾸기·삭제, 허용 안 된 형식은 안내', async () => {
    const { publicKey } = await keystore.generate();
    signedIn(ME(T1));
    let items: { id: string; fileId: string; kind: string; pageOrder: number; imageMode: string; pageCount: number; uploadedBy: string }[] = [];
    let n = 0;
    const out = () => [200, { items, totalPages: items.reduce((a, b) => a + b.pageCount, 0) }] as [number, unknown];
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim({ signMode: 'in_person' })],
      [`GET /v1/claims/${CL}/parties`]: () => emptyParties(),
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [] }],
      [`GET /v1/claims/${CL}/attachments`]: out,
      'GET /v1/recipient-keys?ownerUserId=u': () => [200, { ownerUserId: 'u', generation: 1, keys: [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm', publicKey }] }],
      'POST /v1/files': () => [201, { fileId: `9999999${++n}-9999-4999-8999-999999999999`, uploadPath: 'x' }],
      'PUT /v1/files/99999991-9999-4999-8999-999999999999/content': () => [204, null],
      'PUT /v1/files/99999992-9999-4999-8999-999999999999/content': () => [204, null],
      [`POST /v1/claims/${CL}/attachments`]: (b) => {
        const x = b as { fileId: string; kind: string; imageMode: string; pageCount: number };
        items = [...items, { id: `a${items.length + 1}`, pageOrder: items.length + 1, uploadedBy: 'u', ...x }];
        return out();
      },
      [`PUT /v1/claims/${CL}/attachments/order`]: (b) => ((items = (b as { ids: string[] }).ids.map((id) => items.find((i) => i.id === id)!)), out()),
      [`DELETE /v1/claims/${CL}/attachments/a1`]: () => ((items = items.filter((i) => i.id !== 'a1')), out()),
    });
    renderApp(`/claims/${CL}?open=attachments`);
    const input = (await screen.findByLabelText(/사진·PDF 올리기/)) as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File([Uint8Array.from([137, 80, 78, 71, 1])], '홍길동_진단서.png', { type: 'image/png' })] } });
    await screen.findByText('1. 청구 서류 · 1장');
    fireEvent.click(screen.getByText('신분증'));
    fireEvent.change(screen.getByLabelText(/^첨부 종류/), { target: { value: 'id_card' } });
    fireEvent.change(input, { target: { files: [new File([Uint8Array.from([255, 216, 255, 1])], 'id.jpg', { type: 'image/jpeg' })] } });
    await screen.findByText('2. 신분증 · 1장');
    expect(screen.getByText('2/50장')).toBeTruthy();
    const reg = api.calls.filter((c) => c.key === 'POST /v1/files').map((c) => c.body as Record<string, unknown>);
    expect(reg[0]).toMatchObject({ purpose: 'claim_attachment', mime: 'image/png', sizeBytes: 5 });
    expect(JSON.stringify(reg)).not.toContain('진단서');
    fireEvent.click(screen.getByRole('button', { name: '2번 위로' }));
    await screen.findByText('1. 신분증 · 1장');
    expect(api.calls.find((c) => c.key.endsWith('/attachments/order'))!.body).toEqual({ ids: ['a2', 'a1'] });
    fireEvent.click(screen.getByRole('button', { name: '2번 삭제' }));
    await waitFor(() => expect(screen.queryByText(/청구 서류 · 1장/)).toBeNull());
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.txt', { type: 'text/plain' })] } });
    expect((await screen.findByRole('alert')).textContent).toContain('JPG·PNG 사진 또는 PDF만');
  });
});

describe('서명 링크 복사·공유 (D-053 T2-6)', () => {
  const nav = navigator as unknown as Record<string, unknown>;
  const orig = { clipboard: Object.getOwnPropertyDescriptor(navigator, 'clipboard'), share: Object.getOwnPropertyDescriptor(navigator, 'share'), userAgentData: Object.getOwnPropertyDescriptor(navigator, 'userAgentData') };
  afterEach(() => {
    for (const k of ['clipboard', 'share', 'userAgentData'] as const) {
      const d = orig[k];
      if (d) Object.defineProperty(navigator, k, d);
      else delete nav[k];
    }
  });
  const LINK = 'http://localhost/sign#t=' + 'y'.repeat(43);
  const setup = () => {
    let links: object[] = [];
    return fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
      [`GET /v1/claims/${CL}/parties`]: () => selfParties(),
      [`GET /v1/claims/${CL}/signing-links`]: () => [200, { items: links }],
      [`POST /v1/claims/${CL}/signing-links`]: () => {
        links = [
          {
            id: 'l1',
            roles: ['insured'],
            status: 'pending',
            attempts: 0,
            maxAttempts: 5,
            expiresAt: '2099-11-22T00:00:00Z',
          },
        ];
        return [201, { requestId: 'l1', link: LINK, expiresAt: '2099-11-22T00:00:00Z' }];
      },
    });
  };
  const issue = async () => {
    renderApp(`/claims/${CL}?open=signing`);
    fireEvent.click(await screen.findByRole('button', { name: '서명 링크 만들기' }));
    await screen.findByLabelText('보낼 링크');
  };

  it('링크만 복사: Clipboard API 로 링크를 쓰고, RTK store 에 토큰이 남지 않는다', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    setup();
    await issue();
    fireEvent.click(screen.getByRole('button', { name: '링크만 복사' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(LINK));
    const { store } = await import('../src/state/store');
    expect(JSON.stringify(store.getState())).not.toContain('y'.repeat(43));
  });

  it('복사 실패 시 링크를 길게 눌러 복사하라고 안내한다', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockRejectedValue(new Error('no')) }, configurable: true });
    setup();
    await issue();
    fireEvent.click(screen.getByRole('button', { name: '링크만 복사' }));
    expect((await screen.findByRole('alert')).textContent).toContain('길게 눌러 복사');
  });

  // 2026-12-15 사용자 요청: 고객에게 카카오톡·문자로 보낸다
  it('카카오톡(휴대폰): 공유 창이 있으면 안내문+링크를 공유하고, 닫으면(AbortError) 아무것도 하지 않는다', async () => {
    const share = vi.fn().mockRejectedValueOnce(new DOMException('x', 'AbortError')).mockResolvedValueOnce(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    Object.defineProperty(navigator, 'userAgentData', { value: { mobile: true }, configurable: true });
    setup();
    await issue();
    fireEvent.click(screen.getByRole('button', { name: '카카오톡으로 보내기' }));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(share.mock.calls[0]![0].text).toMatch(/서명 링크입니다[\s\S]*\n/);
    expect(share.mock.calls[0]![0].text.endsWith(LINK)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '카카오톡으로 보내기' }));
    expect((await screen.findByRole('status')).textContent).toContain('공유 창에서 카카오톡을 골라');
  });

  // 2026-12-15 사용자 제보: PC 크롬에서 누르면 Windows 공유 창(카카오톡 없음)이 떠서 카톡이 안 열렸다
  it('카카오톡(PC): 카카오 공유 키가 없으면 Windows 공유 창을 띄우지 않고 안내문을 복사한다', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    Object.defineProperty(navigator, 'userAgentData', { value: { mobile: false }, configurable: true });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    setup();
    await issue();
    fireEvent.click(screen.getByRole('button', { name: '카카오톡으로 보내기' }));
    expect((await screen.findByRole('status')).textContent).toContain('카카오톡에서 고객 채팅방을 열고 붙여 넣어');
    expect(share).not.toHaveBeenCalled();
    expect(writeText.mock.calls[0]![0].endsWith(LINK)).toBe(true);
  });

  it('문자: 피보험 고객 번호와 안내문을 채운 문자 앱 주소를 연다', async () => {
    const { smsHref } = await import('@yuzu/ui');
    const href = smsHref('010-1234-5678', `안내\n${LINK}`);
    expect(href.startsWith('sms:01012345678?&body=')).toBe(true);
    expect(decodeURIComponent(href.split('body=')[1]!)).toBe(`안내\n${LINK}`);
    expect(smsHref(null, 'x')).toBe('sms:?&body=x');
    setup();
    await issue();
    expect(screen.getByRole('button', { name: '문자로 보내기' })).toBeTruthy();
  });
});

describe('회귀: 템플릿 버전·캐시 무효화·409 복구·화면 전환', () => {
  it('ClaimDetail에서 life templateVersion 2 청구는 v2 한글 라벨을 표시한다', async () => {
    fakeApi({
      [`GET /v1/claims/${CL}`]: () => [
        200,
        claim({
          line: 'life',
          templateVersion: 2,
          values: { claim_reasons: ['hospitalization'], claim_scope: 'all_policies', accident_detail_mode: 'attached' },
        }),
      ],
      [`GET /v1/claims/${CL}/parties`]: () => emptyParties(),
    });
    renderApp(`/claims/${CL}`);
    expect(await screen.findByText('청구 사유')).toBeTruthy();
    expect(screen.getByText('사고 장소·원인 입력')).toBeTruthy();
    // 코드값 대신 선택지 이름, 템플릿에서 지운 청구 범위는 숨김
    expect(screen.getByText('입원')).toBeTruthy();
    expect(screen.getByText('첨부서류로 대체')).toBeTruthy();
    expect(screen.queryByText('청구 범위')).toBeNull();
    expect(screen.queryByText('attached')).toBeNull();
    expect(screen.queryByText('claim_reasons')).toBeNull();
    expect(screen.queryByText('claim_scope')).toBeNull();
  });

  it('ClaimEdit에서 life templateVersion 1 구버전 청구는 v1 템플릿으로 열리고 저장된다', async () => {
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [
        200,
        claim({ line: 'life', templateVersion: 1, values: { accident_detail_mode: 'attached' } }),
      ],
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [] }],
      [`GET /v1/claims/${CL}/signing-links`]: () => [200, { items: [] }],
      [`PATCH /v1/claims/${CL}`]: () => [200, claim({ line: 'life', templateVersion: 1, insuredName: '김구버전', version: 2 })],
    });
    renderApp(`/claims/${CL}/edit`);
    expect(await screen.findByTestId('field-accident_detail_mode')).toBeTruthy();
    expect(screen.queryByTestId('field-claim_reasons')).toBeNull();
    fireEvent.change(screen.getByLabelText(/^피보험자 이름/), { target: { value: '김구버전' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(api.calls.some((c) => c.key === `PATCH /v1/claims/${CL}`)).toBe(true));
  });

  it('ClaimEdit에서 백그라운드 재조회로 입력이 덮이지 않고 409 시 입력 유지 후 최신 값 불러오기로 재저장한다', async () => {
    let cur = claim({ version: 3, insuredName: '홍길동' });
    let conflict = true;
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, cur],
      [`GET /v1/claims/${CL}/parties`]: () => emptyParties(),
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [] }],
      [`GET /v1/claims/${CL}/signing-links`]: () => [200, { items: [] }],
      [`PATCH /v1/claims/${CL}`]: () => {
        if (conflict) {
          conflict = false;
          cur = claim({ version: 4, insuredName: '외부변경' });
          return [409, { error: { code: 'version_conflict', message: '다른 곳에서 먼저 수정했습니다.' } }];
        }
        return [200, claim({ version: 5, insuredName: '외부변경' })];
      },
    });
    renderApp(`/claims/${CL}/edit`);
    const nameInput = (await screen.findByLabelText(/^피보험자 이름/)) as HTMLInputElement;
    expect(nameInput.value).toBe('홍길동');
    fireEvent.change(nameInput, { target: { value: '내입력' } });
    cur = claim({ version: 4, insuredName: '외부변경' });
    await act(async () => void (await store.dispatch(claimsApi.endpoints.getClaim.initiate({ id: CL }, { subscribe: false, forceRefetch: true }))));
    expect(nameInput.value).toBe('내입력');
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('다른 곳에서 먼저 수정했습니다.');
    expect(nameInput.value).toBe('내입력');
    expect(api.calls.find((c) => c.key === `PATCH /v1/claims/${CL}`)!.body).toMatchObject({ version: 3 });
    fireEvent.click(within(alert).getByRole('button', { name: '최신 값 불러오기' }));
    await waitFor(() => expect(nameInput.value).toBe('외부변경'));
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() =>
      expect(api.calls.filter((c) => c.key === `PATCH /v1/claims/${CL}`).at(-1)?.body).toMatchObject({ version: 4 }),
    );
  });

  it('setClaimTargets·첨부 변경 시 Signature·SigningLink를 재조회하고, transitionClaim 409 시 Claim을 재조회한다', async () => {
    const DEV = '44444444-4444-4444-8444-444444444444';
    const { publicKey } = await keystore.generate();
    signedIn(ME(T1));
    let cur: Record<string, unknown> = claim({ signMode: 'untact', status: 'draft', version: 1 });
    let items: { id: string; fileId: string; kind: string; pageOrder: number; imageMode: string; pageCount: number; uploadedBy: string }[] = [];
    let n = 0;
    const out = () => [200, { items, totalPages: items.reduce((a, b) => a + b.pageCount, 0) }] as [number, unknown];
    let firstTransition = true;
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, cur],
      [`GET /v1/claims/${CL}/parties`]: () => emptyParties(),
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [] }],
      [`GET /v1/claims/${CL}/signing-links`]: () => [200, { items: [] }],
      [`GET /v1/claims/${CL}/attachments`]: out,
      'GET /v1/insurers?line=non_life': () => [200, { items: [{ id: 1, code: 'c1', name: '보험1', shortName: '보1', faxAvailable: true, supportsGroupInsurance: false }] }],
      [`PUT /v1/claims/${CL}/targets`]: () => [200, (cur = { ...cur, targets: [{ seq: 1, insurerId: 1, insurerName: '보험1', status: 'pending', isGroupInsurance: false }] })],
      'GET /v1/recipient-keys?ownerUserId=u': () => [200, { ownerUserId: 'u', generation: 1, keys: [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm', publicKey }] }],
      'POST /v1/files': () => [201, { fileId: `9999999${++n}-9999-4999-8999-999999999999`, uploadPath: 'x' }],
      'PUT /v1/files/99999991-9999-4999-8999-999999999999/content': () => [204, null],
      'PUT /v1/files/99999992-9999-4999-8999-999999999999/content': () => [204, null],
      [`POST /v1/claims/${CL}/attachments`]: (b) => {
        const x = b as { fileId: string; kind: string; imageMode: string; pageCount: number };
        items = [...items, { id: `a${items.length + 1}`, pageOrder: items.length + 1, uploadedBy: 'u', ...x }];
        return out();
      },
      [`PUT /v1/claims/${CL}/attachments/order`]: (b) => ((items = (b as { ids: string[] }).ids.map((id) => items.find((i) => i.id === id)!)), out()),
      [`DELETE /v1/claims/${CL}/attachments/a1`]: () => ((items = items.filter((i) => i.id !== 'a1')), out()),
      [`POST /v1/claims/${CL}/status`]: () => {
        if (firstTransition) {
          firstTransition = false;
          cur = { ...cur, version: 2, insuredName: '갱신됨' };
          return [409, { error: { code: 'version_conflict', message: '다른 곳에서 먼저 수정했습니다.' } }];
        }
        return [200, (cur = { ...cur, status: 'canceled', version: 3 })];
      },
    });
    renderApp(`/claims/${CL}`);
    await screen.findByRole('button', { name: '다른 보험사 찾기' });
    const count = (k: string) => api.calls.filter((c) => c.key === k).length;
    await waitFor(() => expect(count(`GET /v1/claims/${CL}/signing-links`)).toBeGreaterThanOrEqual(1));
    let sigN = count(`GET /v1/claims/${CL}/signatures`);
    let linkN = count(`GET /v1/claims/${CL}/signing-links`);

    fireEvent.click(screen.getByRole('button', { name: '다른 보험사 찾기' }));
    fireEvent.click(await within(await screen.findByRole('dialog')).findByText('보험1'));
    fireEvent.click(screen.getByRole('button', { name: '다 골랐어요' }));
    fireEvent.click(screen.getByRole('button', { name: '보험1 1곳 저장' }));
    await waitFor(() => {
      expect(count(`GET /v1/claims/${CL}/signatures`)).toBeGreaterThan(sigN);
      expect(count(`GET /v1/claims/${CL}/signing-links`)).toBeGreaterThan(linkN);
    });
    sigN = count(`GET /v1/claims/${CL}/signatures`);
    linkN = count(`GET /v1/claims/${CL}/signing-links`);

    fireEvent.click(await screen.findByRole('button', { name: '서류 추가하기' }));
    const input = (await screen.findByLabelText(/사진·PDF 올리기/)) as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File([Uint8Array.from([137, 80, 78, 71, 1])], 'a.png', { type: 'image/png' })] } });
    await screen.findByText('1. 청구 서류 · 1장');
    await waitFor(() => {
      expect(count(`GET /v1/claims/${CL}/signatures`)).toBeGreaterThan(sigN);
      expect(count(`GET /v1/claims/${CL}/signing-links`)).toBeGreaterThan(linkN);
    });
    sigN = count(`GET /v1/claims/${CL}/signatures`);
    linkN = count(`GET /v1/claims/${CL}/signing-links`);

    fireEvent.change(input, { target: { files: [new File([Uint8Array.from([255, 216, 255, 1])], 'b.jpg', { type: 'image/jpeg' })] } });
    await screen.findByText('2. 청구 서류 · 1장');
    sigN = count(`GET /v1/claims/${CL}/signatures`);
    linkN = count(`GET /v1/claims/${CL}/signing-links`);

    fireEvent.click(screen.getByRole('button', { name: '2번 위로' }));
    await waitFor(() => {
      expect(count(`GET /v1/claims/${CL}/signatures`)).toBeGreaterThan(sigN);
      expect(count(`GET /v1/claims/${CL}/signing-links`)).toBeGreaterThan(linkN);
    });
    sigN = count(`GET /v1/claims/${CL}/signatures`);
    linkN = count(`GET /v1/claims/${CL}/signing-links`);

    fireEvent.click(screen.getByRole('button', { name: '2번 삭제' }));
    await waitFor(() => {
      expect(count(`GET /v1/claims/${CL}/signatures`)).toBeGreaterThan(sigN);
      expect(count(`GET /v1/claims/${CL}/signing-links`)).toBeGreaterThan(linkN);
    });

    sigN = count(`GET /v1/claims/${CL}/signatures`);
    linkN = count(`GET /v1/claims/${CL}/signing-links`);
    fireEvent.click(screen.getByRole('button', { name: '더 보기' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: '청구 취소' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '청구 취소' }));
    expect(await screen.findByRole('heading', { name: '갱신됨 #12' })).toBeTruthy();
    expect(count(`GET /v1/claims/${CL}/signatures`)).toBe(sigN);
    expect(count(`GET /v1/claims/${CL}/signing-links`)).toBe(linkN);
    fireEvent.click(screen.getByRole('button', { name: '더 보기' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: '청구 취소' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '청구 취소' }));
    await waitFor(() => expect(api.calls.filter((c) => c.key === `POST /v1/claims/${CL}/status`).at(-1)?.body).toEqual({ to: 'canceled', version: 2 }));
    await waitFor(() => {
      expect(count(`GET /v1/claims/${CL}/signatures`)).toBeGreaterThan(sigN);
      expect(count(`GET /v1/claims/${CL}/signing-links`)).toBeGreaterThan(linkN);
    });
  });

  it('ClaimDetailPage 전환 시 상태를 초기화하고 SignaturesPanel은 역할·서명자 이름을 동기화한다', async () => {
    const PNG = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 9, 9, 9]);
    const DEV = '44444444-4444-4444-8444-444444444444';
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, clearRect() {} } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) {
      cb(new Blob([PNG], { type: 'image/png' }));
    });
    const { publicKey } = await keystore.generate();
    signedIn(ME(T1));
    let cur1 = claim({ id: CL, claimNo: 12, insuredName: '홍길동', signMode: 'in_person' });
    const cur2 = claim({ id: CL2, claimNo: 99, insuredName: '김이번', signMode: 'in_person' });
    let sigs1: object[] = [];
    fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, cur1],
      [`GET /v1/claims/${CL}/parties`]: () => emptyParties(),
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: sigs1 }],
      [`GET /v1/claims/${CL}/attachments`]: () => [200, { items: [], totalPages: 0 }],
      [`GET /v1/claims/${CL2}`]: () => [200, cur2],
      [`GET /v1/claims/${CL2}/parties`]: () => emptyParties(),
      [`GET /v1/claims/${CL2}/signatures`]: () => [200, { items: [] }],
      [`GET /v1/claims/${CL2}/attachments`]: () => [200, { items: [], totalPages: 0 }],
      'GET /v1/insurers?line=non_life': () => [200, { items: [] }],
      'GET /v1/recipient-keys?ownerUserId=u': () => [200, { ownerUserId: 'u', generation: 1, keys: [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm', publicKey }] }],
      'POST /v1/files': () => [201, { fileId: '88888888-8888-4888-8888-888888888888', uploadPath: 'x' }],
      'PUT /v1/files/88888888-8888-4888-8888-888888888888/content': () => [204, null],
      [`POST /v1/claims/${CL}/signatures`]: (b) => {
        sigs1 = Object.keys(PARTY_ROLE_LABELS).map((r, i) => ({
          id: `s${i}`, partyRole: r, signerName: (b as { signerName: string }).signerName, method: 'in_person', imageFileId: 'f', signedAt: 'x', invalidatedAt: null,
        }));
        return [201, sigs1[0]];
      },
    });
    function Nav() {
      const navigate = useNavigate();
      return <button type="button" onClick={() => navigate(`/claims/${CL2}?open=signing`)}>다른 청구로</button>;
    }
    store.dispatch(baseApi.util.resetApiState());
    render(
      <Provider store={store}>
        <ToastProvider>
          <StepUpProvider>
            <MemoryRouter initialEntries={[`/claims/${CL}?open=signing`]}>
              <Nav />
              <AppRoutes />
            </MemoryRouter>
          </StepUpProvider>
        </ToastProvider>
      </Provider>,
    );
    const signerInput = (await screen.findByLabelText(/^서명자 이름/)) as HTMLInputElement;
    expect(signerInput.value).toBe('홍길동');
    cur1 = { ...cur1, insuredName: '홍변경', version: 2 };
    await act(async () => void (await store.dispatch(claimsApi.endpoints.getClaim.initiate({ id: CL }, { subscribe: false, forceRefetch: true }))));
    await waitFor(() => expect(signerInput.value).toBe('홍변경'));
    fireEvent.change(signerInput, { target: { value: '직접입력' } });
    cur1 = { ...cur1, insuredName: '홍무시', version: 3 };
    await act(async () => void (await store.dispatch(claimsApi.endpoints.getClaim.initiate({ id: CL }, { subscribe: false, forceRefetch: true }))));
    expect(signerInput.value).toBe('직접입력');

    // 취소 확인 다이얼로그를 연 상태에서 다른 청구로 직접 전환
    fireEvent.click(screen.getByRole('button', { name: '더 보기' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: '청구 취소' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '다른 청구로' }));
    expect(await screen.findByRole('heading', { name: '김이번 #99' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: '다른 보험사 찾기' })).toBeTruthy();
    expect(((await screen.findByLabelText(/^서명자 이름/)) as HTMLInputElement).value).toBe('김이번');
  });

  it('SignaturesPanel은 이미 서명된 역할을 건너뛰고 모든 역할 완료 시 안내를 표시한다', async () => {
    const PNG = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 9, 9, 9]);
    const DEV = '44444444-4444-4444-8444-444444444444';
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, clearRect() {} } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) {
      cb(new Blob([PNG], { type: 'image/png' }));
    });
    const { publicKey } = await keystore.generate();
    signedIn(ME(T1));
    let sigs: object[] = [];
    const roles = ['insured','contractor','beneficiary'];
    fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim({ targets: ONE_TARGET, signMode: 'in_person' })],
      [`GET /v1/claims/${CL}/parties`]: () => emptyParties(),
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: sigs }],
      [`GET /v1/claims/${CL}/attachments`]: () => [200, { items: [], totalPages: 0 }],
      'GET /v1/recipient-keys?ownerUserId=u': () => [200, { ownerUserId: 'u', generation: 1, keys: [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm', publicKey }] }],
      'POST /v1/files': () => [201, { fileId: '88888888-8888-4888-8888-888888888888', uploadPath: 'x' }],
      'PUT /v1/files/88888888-8888-4888-8888-888888888888/content': () => [204, null],
      [`POST /v1/claims/${CL}/signatures`]: (b) => {
        const r = (b as { partyRole: string; signerName: string }).partyRole;
        sigs = sigs.length === 0
          ? [{ id: 's1', partyRole: r, signerName: '홍길동', method: 'in_person', imageFileId: 'f', signedAt: 'x', invalidatedAt: null }]
          : roles.map((x, i) => ({ id: `s${i}`, partyRole: x, signerName: '홍길동', method: 'in_person', imageFileId: 'f', signedAt: 'x', invalidatedAt: null }));
        return [201, sigs[0]];
      },
    });
    renderApp(`/claims/${CL}?open=signing`);
    const drawAndSave = async () => {
      const pad = await screen.findByRole('img', { name: /서명 칸/ });
      fireEvent.pointerDown(pad, { clientX: 5, clientY: 5 });
      for (let i = 0; i < 8; i++) fireEvent.pointerMove(pad, { clientX: 10 + i * 5, clientY: 10 });
      fireEvent.pointerUp(pad);
      const saveBtn = screen.getByRole('button', { name: '서명 저장(암호화)' }) as HTMLButtonElement;
      await waitFor(() => expect(saveBtn.disabled).toBe(false));
      fireEvent.click(saveBtn);
    };
    const signerField = (await screen.findByLabelText(/^서명자 이름/)) as HTMLInputElement;
    fireEvent.change(signerField, { target: { value: '임시서명자' } });
    await drawAndSave();
    const roleSelect = (await screen.findByLabelText('서명하는 사람')) as HTMLSelectElement;
    await waitFor(() => expect(roleSelect.value).toBe(roles[1]));
    await waitFor(() => expect(signerField.value).toBe(''));
    expect(screen.queryByRole('button', { name: '서명 완료로 표시' })).toBeNull();
    fireEvent.change(signerField, { target: { value: '가상계약자' } });
    await drawAndSave();
    expect(await screen.findByText('모든 역할의 서명을 받았습니다.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '서명 저장(암호화)' })).toBeNull();
    expect(screen.getByRole('button', { name: '서명 완료로 표시' })).toBeTruthy();
  });

  it('ClaimEdit에서 저장된 정의가 없고 번들에도 없는 버전이면 작성을 막는다', async () => {
    fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim({ line: 'life', templateVersion: 99 })],
    });
    renderApp(`/claims/${CL}/edit`);
    expect((await screen.findByRole('alert')).textContent).toContain('저장한 청구 양식을 읽을 수 없습니다. 양식 버전을 확인해 주세요.');
    expect(screen.queryByRole('button', { name: '저장' })).toBeNull();
  });
});

it('DB에서만 게시한 버전으로 새로 작성하고 상세와 수정에서도 저장한 양식을 표시한다', async () => {
  const original = latestTemplateOf('non_life')!.template;
  const schema = {
    ...original,
    version: 19,
    fields: [...original.fields, { key: 'new_note', label: '게시본 전용 입력', type: 'text', section: 'notice' }],
  };
  const c = claim({
    signMode: 'in_person',
    templateVersion: 19,
    templateSchema: schema,
    values: { accident_detail_mode: 'attached', new_note: '검토 완료' },
  });
  const api = fakeApi({
    'GET /v1/claim-templates': () => [200, { items: [{ line: 'non_life', version: 19, schema }] }],
    'POST /v1/claims': () => [201, c],
    ['GET /v1/claims/' + CL]: () => [200, c],
    ['GET /v1/claims/' + CL + '/parties']: () => emptyParties(),
  });
  renderApp('/claims/new');
  fireEvent.change(await screen.findByLabelText(/^게시본 전용 입력/), { target: { value: '검토 완료' } });
  fireEvent.change(screen.getByLabelText(/^피보험자 이름/), { target: { value: '홍길동' } });
  fireEvent.click(screen.getByText('질병'));
  fireEvent.click(screen.getByRole('button', { name: '작성 중으로 저장' }));
  expect(await screen.findByText('검토 완료')).toBeTruthy();
  expect(api.calls.find((c) => c.key === 'POST /v1/claims')?.body).toMatchObject({
    templateVersion: 19,
    values: { new_note: '검토 완료' },
  });
  fireEvent.click(screen.getByRole('link', { name: '내용 수정' }));
  expect(((await screen.findByLabelText(/^게시본 전용 입력/)) as HTMLInputElement).value).toBe('검토 완료');
});

it('별도 수익자의 서명이 필요하면 피보험자용 링크 대신 대면 서명을 안내한다', async () => {
  const parties = [
    { role: 'insured', name: '가상피보험', sameAsRole: null },
    { role: 'beneficiary', name: '가상수익자', sameAsRole: null },
    { role: 'claimant', sameAsRole: 'insured' },
  ];
  const path = '/v1/claims/' + CL;
  fakeApi({
    ['GET ' + path]: () => [
      200,
      claim({
        line: 'life',
        templateVersion: 2,
        values: { beneficiary_relation: 'spouse', accident_detail_mode: 'attached' },
        signMode: 'untact',
      }),
    ],
    ['GET ' + path + '/parties']: () => [200, { ...(emptyParties()[1] as object), items: parties }],
    ['GET ' + path + '/signatures']: () => [200, { items: [] }],
    ['GET ' + path + '/signing-links']: () => [200, { items: [] }],
    'GET /v1/recipient-keys?ownerUserId=u': () => [200, { keys: [{}], generation: 1 }],
  });
  renderApp('/claims/' + CL + '?open=signing');
  expect(await screen.findByText(/피보험자 외에 서명이 필요한 당사자/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: '서명 링크 만들기' })).toBeNull();
});

it('기존 치과 비대면 초안은 서명·링크 없이 문서 생성 단계로 넘어간다', async () => {
  const path = '/v1/claims/' + CL;
  let cur = claim({
    line: 'dental',
    templateVersion: 1,
    signMode: 'untact',
    targets: [{ seq: 1, insurerId: 1, insurerName: '가상보험', status: 'pending' }],
  });
  const api = fakeApi({
    ['GET ' + path]: () => [200, cur],
    ['GET ' + path + '/parties']: () => emptyParties(),
    ['POST ' + path + '/status']: () => {
      cur = { ...cur, status: 'signed', signMode: 'in_person' };
      return [200, cur];
    },
  });
  renderApp('/claims/' + CL + '?open=signing');
  const button = await screen.findByRole('button', { name: '문서 생성 단계로' });
  expect(screen.queryByRole('img', { name: /서명 칸/ })).toBeNull();
  fireEvent.click(button);
  expect(await screen.findByText('청구서 PDF')).toBeTruthy();
  expect(api.calls.filter((c) => c.key.startsWith('POST ')).map((c) => [c.key, c.body])).toEqual([
    ['POST ' + path + '/status', { to: 'signed', version: 1 }],
  ]);
});
