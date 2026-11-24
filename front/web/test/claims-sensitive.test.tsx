// @vitest-environment jsdom
// D-053 T2-1(FN-058): 청구 민감 템플릿 값. 위자드가 sensitive 필드를 이 기기에서 암호화(valuesEnc)해 보내고, 다시 열면 이 기기 키로 복호화한다.
// 서버가 받는 본문·store(RTK 캐시·mutations)에 평문이 없고, 바꾸지 않은 민감 값은 다시 보내지 않는다(서명 유지, 0023).
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, configure, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { TEMPLATES } from '../src/features/claims';
import {
  decodeSensitiveValues,
  encodeSensitiveValues,
  sensitiveChange,
} from '../src/features/claims/model/sensitiveValues';
import { decryptWithDevice, keystore } from '../src/platform/keystore';
import { store } from '../src/state/store';
import { ME, T1, fakeApi, renderApp, signedIn } from './app-harness';

// WebCrypto(HPKE 래핑·복호화) + 전체 테스트 부하에서 findBy*/waitFor 기본 1000ms·테스트 5초가 모자라다(enroll-flow와 같은 조치, 단언 불변)
configure({ asyncUtilTimeout: 15_000 });
vi.setConfig({ testTimeout: 60_000 });

const USER = '33333333-3333-4333-8333-333333333333';
const DEV = '44444444-4444-4444-8444-444444444444';
const CL = '77777777-7777-4777-8777-777777777777';
const DIAG = '슬개골탈구삼기';
const DIAG2 = '십자인대파열';
const NOTE = '좌측무릎수술진행';
const FT = 5; // claim_values
const PLAIN = { claim_type: 'new', pet_name: '초코', pet_accident_type: 'disease', claim_collateral: ['medical_expense'] };
const pet = TEMPLATES.find((t) => t.id === 'pet/v2')!.template;
const fresh = (over: Partial<ReturnType<typeof ME>['security']> = {}) => ({
  ...ME(T1),
  security: { totpEnabled: true, keySetupDoneAt: 'x', sessionDeviceId: DEV, mfaAt: Math.floor(Date.now() / 1000), ...over },
});
const claim = (over = {}) => ({
  id: CL, claimNo: 7, line: 'pet', status: 'draft', tab: 'drafting', insuredName: '홍길동', insuredCustomerId: null, ownerUserId: USER, targetCount: 0,
  updatedAt: '2026-11-23T00:00:00Z', templateId: 't', signMode: 'in_person', source: 'planner', reclaimOfId: null, accidentType: 'disease', accidentDate: null,
  values: PLAIN, hasSensitiveValues: true, memo: null, version: 3, targets: [], ...over,
});
type Body = { valuesEnc?: string | null; dataKey?: { id: string; wraps: { alg: string; enc: string; wrappedDek: string }[] }; values: Record<string, unknown> };
/** 서버 역할: 받은 봉투·래핑본을 그대로 돌려줄 저장소 */
const asStored = (b: Body) => ({
  valuesEnc: b.valuesEnc!,
  wraps: b.dataKey!.wraps.map((w) => ({ dataKeyId: b.dataKey!.id, alg: w.alg, enc: w.enc, wrappedDek: w.wrappedDek })),
});
const open = async (b: Body) => {
  const [plain] = await decryptWithDevice(USER, T1, { dataKeyId: b.dataKey!.id, ...b.dataKey!.wraps[0]! }, [{ fieldTypeId: FT, envelope: b.valuesEnc! }]);
  return JSON.parse(plain!);
};
const noPlainInStore = (...secrets: string[]) => {
  const s = store.getState().api;
  expect(Object.keys(s.mutations)).toEqual([]);
  for (const x of secrets) expect(JSON.stringify(store.getState())).not.toContain(x);
};
let publicKey: string;

beforeEach(async () => {
  const k = await keystore.generate();
  publicKey = k.publicKey;
  await keystore.save({ userId: USER, deviceId: DEV, alg: 'hpke-p256-sha256-aes256gcm', keyPair: k.keyPair });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const keys = () => [200, { ownerUserId: USER, generation: 1, keys: [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm', publicKey }] }] as [number, unknown];

describe('민감 값 모델', () => {
  it('JSON은 key 순서를 고정, 복호화 값은 템플릿 민감 필드만, 같은 값이면 보내지 않고 비우면 지움(null)', () => {
    expect(encodeSensitiveValues({ treatment_detail: 'b', diagnosis: 'a' })).toBe('{"diagnosis":"a","treatment_detail":"b"}');
    expect(decodeSensitiveValues(pet, '{"diagnosis":"a","pet_name":"x","nope":1}')).toEqual({ diagnosis: 'a' });
    expect(decodeSensitiveValues(pet, 'not json')).toEqual({});
    expect(sensitiveChange({ diagnosis: 'a' }, { diagnosis: 'a' })).toBeUndefined();
    expect(sensitiveChange({}, {})).toBeUndefined();
    expect(sensitiveChange({}, { diagnosis: 'a' })).toBeNull();
    expect(sensitiveChange({ diagnosis: 'b' }, { diagnosis: 'a' })).toEqual({ diagnosis: 'b' });
  });
});

describe('청구 작성(민감 필드 포함 템플릿)', () => {
  it('민감 항목은 이 기기에서 암호화한 봉투로만 서버에 가고(평문 0), store·mutations에도 평문이 없다', async () => {
    signedIn(fresh());
    const api = fakeApi({
      [`GET /v1/recipient-keys?ownerUserId=${USER}`]: keys,
      'POST /v1/claims': () => [201, claim()],
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
    });
    renderApp('/claims/new');
    fireEvent.change(screen.getByLabelText(/^보험 종류/), { target: { value: 'pet' } });
    fireEvent.change(await screen.findByLabelText(/^피보험자 이름/), { target: { value: '홍길동' } });
    fireEvent.click(within(screen.getByTestId('field-claim_type')).getByText('신규'));
    fireEvent.change(screen.getByLabelText(/^이름/), { target: { value: '초코' } });
    fireEvent.click(within(screen.getByTestId('field-pet_accident_type')).getByText('질병'));
    fireEvent.click(within(screen.getByTestId('field-claim_collateral')).getByText('의료비'));
    fireEvent.change(screen.getByLabelText(/^진단명/), { target: { value: DIAG } });
    fireEvent.change(screen.getByLabelText(/^진료 내용/), { target: { value: NOTE } });
    fireEvent.click(screen.getByRole('button', { name: '작성 중으로 저장' }));
    expect(await screen.findByRole('heading', { name: '청구 7번 · 홍길동' })).toBeTruthy();
    const post = api.calls.find((c) => c.key === 'POST /v1/claims')!.body as Body;
    expect(post.values).toEqual(PLAIN);
    expect(post.dataKey!.wraps).toHaveLength(1);
    for (const x of [DIAG, NOTE]) expect(JSON.stringify(api.calls.map((c) => c.body))).not.toContain(x);
    expect(await open(post)).toEqual({ diagnosis: DIAG, treatment_detail: NOTE });
    noPlainInStore(DIAG, NOTE);
  });
});

describe('위자드 편집 왕복', () => {
  /** 서버에 이미 저장된 봉투(작성 흐름으로 만든다) */
  async function seeded() {
    signedIn(fresh());
    const { saveClaim } = await import('../src/features/claims/flows');
    let posted: Body | null = null;
    fakeApi({
      [`GET /v1/recipient-keys?ownerUserId=${USER}`]: keys,
      'POST /v1/claims': (b) => ((posted = b as Body), [201, claim()]),
    });
    await store.dispatch(
      saveClaim({
        line: 'pet',
        ownerUserId: USER,
        content: { signMode: 'in_person', insuredName: '홍길동', values: PLAIN },
        sensitive: { current: { diagnosis: DIAG, treatment_detail: NOTE }, original: {} },
      }),
    );
    vi.unstubAllGlobals();
    return asStored(posted!);
  }

  it('불러오기 → 이 기기 복호화 → 수정 → 새 DEK로 재암호화 → 다시 열면 새 값(서버 본문·store에 평문 0)', async () => {
    let stored = await seeded();
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
      [`GET /v1/claims/${CL}/sensitive-values`]: () => [200, stored],
      [`GET /v1/recipient-keys?ownerUserId=${USER}`]: keys,
      [`PATCH /v1/claims/${CL}`]: (b) => ((stored = asStored(b as Body)), [200, claim({ version: 4 })]),
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [] }],
      [`GET /v1/claims/${CL}/attachments`]: () => [200, { items: [], totalPages: 0 }],
    });
    renderApp(`/claims/${CL}/edit`);
    // 열기 전: 민감 항목은 잠김(입력 없음)
    expect(await screen.findByRole('heading', { name: '청구 7번 수정' })).toBeTruthy();
    expect(within(screen.getByTestId('field-diagnosis')).queryByRole('textbox')).toBeNull();
    expect(screen.queryByLabelText(/^진단명/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '민감 항목 열기(이 기기에서 복호화)' }));
    const diag = (await screen.findByLabelText(/^진단명/)) as HTMLInputElement;
    expect(diag.value).toBe(DIAG);
    expect(((await screen.findByLabelText(/^진료 내용/)) as HTMLTextAreaElement).value).toBe(NOTE);
    fireEvent.change(diag, { target: { value: DIAG2 } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(api.calls.some((c) => c.key === `PATCH /v1/claims/${CL}`)).toBe(true));
    const patch = api.calls.find((c) => c.key === `PATCH /v1/claims/${CL}`)!.body as Body & { version: number };
    expect(patch.version).toBe(3);
    expect(patch.values).toEqual(PLAIN);
    expect(await open(patch)).toEqual({ diagnosis: DIAG2, treatment_detail: NOTE });
    for (const x of [DIAG, DIAG2, NOTE]) expect(JSON.stringify(api.calls.map((c) => c.body))).not.toContain(x);
    await waitFor(() => expect(api.calls.some((c) => c.key === `GET /v1/claims/${CL}/sensitive-values`)).toBe(true));
    noPlainInStore(DIAG, DIAG2, NOTE);
    // 다시 열면 새 값
    cleanup();
    renderApp(`/claims/${CL}/edit`);
    fireEvent.click(await screen.findByRole('button', { name: '민감 항목 열기(이 기기에서 복호화)' }));
    expect(((await screen.findByLabelText(/^진단명/)) as HTMLInputElement).value).toBe(DIAG2);
  });

  it('열었지만 민감 값을 바꾸지 않으면 valuesEnc를 보내지 않는다(같은 값 재암호화로 서명이 무효가 되지 않게)', async () => {
    const stored = await seeded();
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
      [`GET /v1/claims/${CL}/sensitive-values`]: () => [200, stored],
      [`PATCH /v1/claims/${CL}`]: () => [200, claim({ version: 4 })],
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [] }],
      [`GET /v1/claims/${CL}/attachments`]: () => [200, { items: [], totalPages: 0 }],
    });
    renderApp(`/claims/${CL}/edit`);
    fireEvent.click(await screen.findByRole('button', { name: '민감 항목 열기(이 기기에서 복호화)' }));
    await screen.findByLabelText(/^진단명/);
    fireEvent.change(screen.getByLabelText(/^이름/), { target: { value: '초코2' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(api.calls.some((c) => c.key === `PATCH /v1/claims/${CL}`)).toBe(true));
    const patch = api.calls.find((c) => c.key === `PATCH /v1/claims/${CL}`)!.body as Record<string, unknown>;
    expect(patch).not.toHaveProperty('valuesEnc');
    expect(patch).not.toHaveProperty('dataKey');
    expect(patch.values).toEqual({ ...PLAIN, pet_name: '초코2' });
    expect(api.calls.some((c) => c.key.startsWith('GET /v1/recipient-keys'))).toBe(false);
  });

  it('2단계 인증·기기 키가 없으면 민감 항목은 잠긴 채 안내만, 저장해도 민감 값은 건드리지 않는다', async () => {
    signedIn(ME(T1));
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
      [`PATCH /v1/claims/${CL}`]: () => [200, claim({ version: 4 })],
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [] }],
      [`GET /v1/claims/${CL}/attachments`]: () => [200, { items: [], totalPages: 0 }],
    });
    renderApp(`/claims/${CL}/edit`);
    expect((await screen.findByText(/민감 항목을 보거나 고치려면 2단계 인증/)).textContent).toContain('보안 설정');
    expect(screen.queryByRole('button', { name: /민감 항목 열기/ })).toBeNull();
    expect(screen.queryByLabelText(/^진단명/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(api.calls.some((c) => c.key === `PATCH /v1/claims/${CL}`)).toBe(true));
    expect(api.calls.find((c) => c.key === `PATCH /v1/claims/${CL}`)!.body).not.toHaveProperty('valuesEnc');
    expect(api.calls.some((c) => c.key.includes('sensitive-values'))).toBe(false);
  });

  it('저장된 민감 값이 없는 기존 청구(hasSensitiveValues false)는 열기·2단계 인증 없이 바로 입력해 암호화 저장(검토 L1)', async () => {
    signedIn(ME(T1)); // TOTP·기기 없음(N25: 저장은 가능)
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim({ hasSensitiveValues: false })],
      [`GET /v1/recipient-keys?ownerUserId=${USER}`]: keys,
      [`PATCH /v1/claims/${CL}`]: () => [200, claim({ version: 4 })],
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [] }],
      [`GET /v1/claims/${CL}/attachments`]: () => [200, { items: [], totalPages: 0 }],
    });
    renderApp(`/claims/${CL}/edit`);
    fireEvent.change(await screen.findByLabelText(/^진단명/), { target: { value: DIAG } });
    expect(screen.queryByRole('button', { name: /민감 항목 열기/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(api.calls.some((c) => c.key === `PATCH /v1/claims/${CL}`)).toBe(true));
    const patch = api.calls.find((c) => c.key === `PATCH /v1/claims/${CL}`)!.body as Body;
    expect(await open(patch)).toEqual({ diagnosis: DIAG });
    expect(api.calls.some((c) => c.key.includes('sensitive-values'))).toBe(false);
    for (const x of [DIAG]) expect(JSON.stringify(api.calls.map((c) => c.body))).not.toContain(x);
  });

  it('담당 설계사가 아니면(대리 작성 assistant 등) 열기 대신 "담당 설계사만 열람" 안내, 서버 404도 같은 안내(검토 L2)', async () => {
    signedIn(fresh());
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim({ ownerUserId: '99999999-9999-4999-8999-999999999999' })],
    });
    renderApp(`/claims/${CL}/edit`);
    expect((await screen.findByText(/담당 설계사만 열람할 수 있습니다/)).textContent).toContain('담당 설계사의 기기');
    expect(screen.queryByRole('button', { name: /민감 항목 열기/ })).toBeNull();
    expect(api.calls.some((c) => c.key.includes('sensitive-values'))).toBe(false);
    cleanup();
    fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
      [`GET /v1/claims/${CL}/sensitive-values`]: () => [404, { error: { code: 'not_found', message: '청구를 찾을 수 없습니다.' } }],
    });
    renderApp(`/claims/${CL}/edit`);
    fireEvent.click(await screen.findByRole('button', { name: '민감 항목 열기(이 기기에서 복호화)' }));
    expect((await screen.findByRole('alert')).textContent).toContain('담당 설계사만 열람할 수 있습니다');
  });

  it('열기에서 서버가 mfa_required면 그 안내를 보이고 민감 항목은 잠긴 채', async () => {
    signedIn(fresh());
    fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
      [`GET /v1/claims/${CL}/sensitive-values`]: () => [403, { error: { code: 'mfa_required', message: '2단계 인증을 다시 확인해 주세요.' } }],
    });
    renderApp(`/claims/${CL}/edit`);
    fireEvent.click(await screen.findByRole('button', { name: '민감 항목 열기(이 기기에서 복호화)' }));
    expect((await screen.findByRole('alert')).textContent).toContain('2단계 인증을 다시 확인해 주세요.');
    expect(screen.queryByLabelText(/^진단명/)).toBeNull();
  });
});

// FN-058 청구 작성 화면 연결: 복호화 불가 안내·재입력, 서명 무효 확인(D-054), 화면 이탈 시 평문 제거
describe('청구 작성 화면 — 민감 항목 연결(FN-058)', () => {
  const SIG = (over = {}) => ({
    id: '88888888-8888-4888-8888-888888888888', partyRole: 'insured', signerName: '홍길동', method: 'in_person',
    imageFileId: '99999999-9999-4999-8999-999999999990', signedAt: '2026-11-24T00:00:00Z', invalidatedAt: null, ...over,
  });
  async function seeded() {
    signedIn(fresh());
    const { saveClaim } = await import('../src/features/claims/flows');
    let posted: Body | null = null;
    fakeApi({
      [`GET /v1/recipient-keys?ownerUserId=${USER}`]: keys,
      'POST /v1/claims': (b) => ((posted = b as Body), [201, claim()]),
    });
    await store.dispatch(
      saveClaim({
        line: 'pet',
        ownerUserId: USER,
        content: { signMode: 'in_person', insuredName: '홍길동', values: PLAIN },
        sensitive: { current: { diagnosis: DIAG, treatment_detail: NOTE }, original: {} },
      }),
    );
    vi.unstubAllGlobals();
    return asStored(posted!);
  }

  it('이 기기에서 풀 수 없으면(래핑본 없음) 안내 → 새로 입력해 통째로 대체 암호화 저장(평문 0)', async () => {
    const stored = await seeded();
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
      [`GET /v1/claims/${CL}/sensitive-values`]: () => [200, { ...stored, wraps: [], signatures: [] }],
      [`GET /v1/recipient-keys?ownerUserId=${USER}`]: keys,
      [`PATCH /v1/claims/${CL}`]: () => [200, claim({ version: 4 })],
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [] }],
      [`GET /v1/claims/${CL}/attachments`]: () => [200, { items: [], totalPages: 0 }],
    });
    renderApp(`/claims/${CL}/edit`);
    fireEvent.click(await screen.findByRole('button', { name: '민감 항목 열기(이 기기에서 복호화)' }));
    expect((await screen.findByRole('alert')).textContent).toContain('이 기기에서 저장된 민감 항목을 열 수 없습니다');
    expect(screen.queryByLabelText(/^진단명/)).toBeNull();
    // 아무것도 하지 않고 저장하면 저장된 암호문은 그대로(valuesEnc 없음)
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(api.calls.filter((c) => c.key === `PATCH /v1/claims/${CL}`)).toHaveLength(1));
    expect(api.calls.find((c) => c.key === `PATCH /v1/claims/${CL}`)!.body).not.toHaveProperty('valuesEnc');
    cleanup();
    api.calls.length = 0;
    renderApp(`/claims/${CL}/edit`);
    fireEvent.click(await screen.findByRole('button', { name: '민감 항목 열기(이 기기에서 복호화)' }));
    fireEvent.click(await screen.findByRole('button', { name: '민감 항목 새로 입력하기' }));
    expect(screen.getByText(/새로 입력한 값이 저장된 민감 항목 전체를 대체합니다/)).toBeTruthy();
    const diag = (await screen.findByLabelText(/^진단명/)) as HTMLInputElement;
    expect(diag.value).toBe('');
    fireEvent.change(diag, { target: { value: DIAG2 } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(api.calls.some((c) => c.key === `PATCH /v1/claims/${CL}`)).toBe(true));
    const patch = api.calls.find((c) => c.key === `PATCH /v1/claims/${CL}`)!.body as Body;
    expect(await open(patch)).toEqual({ diagnosis: DIAG2 });
    for (const x of [DIAG, DIAG2, NOTE]) expect(JSON.stringify(api.calls.map((c) => c.body))).not.toContain(x);
    noPlainInStore(DIAG, DIAG2, NOTE);
  });

  it('살아 있는 서명이 있으면 민감 값을 바꾼 저장 전에 "서명 N건 무효" 확인, 취소하면 요청 0, 확인하면 암호화 저장', async () => {
    const stored = await seeded();
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
      [`GET /v1/claims/${CL}/sensitive-values`]: () => [200, stored],
      [`GET /v1/recipient-keys?ownerUserId=${USER}`]: keys,
      [`PATCH /v1/claims/${CL}`]: () => [200, claim({ version: 4 })],
      [`GET /v1/claims/${CL}/signatures`]: () => [
        200,
        { items: [SIG(), SIG({ id: '88888888-8888-4888-8888-888888888889', invalidatedAt: '2026-11-24T01:00:00Z' })] },
      ],
      [`GET /v1/claims/${CL}/attachments`]: () => [200, { items: [], totalPages: 0 }],
    });
    renderApp(`/claims/${CL}/edit`);
    await waitFor(() => expect(api.calls.some((c) => c.key === `GET /v1/claims/${CL}/signatures`)).toBe(true));
    fireEvent.click(await screen.findByRole('button', { name: '민감 항목 열기(이 기기에서 복호화)' }));
    fireEvent.change(await screen.findByLabelText(/^진단명/), { target: { value: DIAG2 } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    const dlg = await screen.findByRole('dialog', { name: '받은 서명 1건이 무효가 됩니다' });
    expect(dlg.textContent).toContain('이미 받은 서명은 무효가 되어 다시 받아야 합니다');
    fireEvent.click(within(dlg).getByRole('button', { name: '취소' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.calls.some((c) => c.key === `PATCH /v1/claims/${CL}`)).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '저장하고 서명 다시 받기' }));
    await waitFor(() => expect(api.calls.some((c) => c.key === `PATCH /v1/claims/${CL}`)).toBe(true));
    const patch = api.calls.find((c) => c.key === `PATCH /v1/claims/${CL}`)!.body as Body;
    expect(await open(patch)).toEqual({ diagnosis: DIAG2, treatment_detail: NOTE });
    for (const x of [DIAG, DIAG2, NOTE]) expect(JSON.stringify(api.calls.map((c) => c.body))).not.toContain(x);
  });

  it('살아 있는 서명이 있어도 아무것도 바꾸지 않으면 확인 없이 저장하고 민감 값은 재전송하지 않는다', async () => {
    const stored = await seeded();
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
      [`GET /v1/claims/${CL}/sensitive-values`]: () => [200, stored],
      [`PATCH /v1/claims/${CL}`]: () => [200, claim({ version: 4 })],
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [SIG()] }],
      [`GET /v1/claims/${CL}/attachments`]: () => [200, { items: [], totalPages: 0 }],
    });
    renderApp(`/claims/${CL}/edit`);
    await waitFor(() => expect(api.calls.some((c) => c.key === `GET /v1/claims/${CL}/signatures`)).toBe(true));
    fireEvent.click(await screen.findByRole('button', { name: '민감 항목 열기(이 기기에서 복호화)' }));
    await screen.findByLabelText(/^진단명/);
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(api.calls.some((c) => c.key === `PATCH /v1/claims/${CL}`)).toBe(true));
    expect(screen.queryByRole('dialog')).toBeNull();
    const patch = api.calls.find((c) => c.key === `PATCH /v1/claims/${CL}`)!.body as Record<string, unknown>;
    expect(patch).not.toHaveProperty('valuesEnc');
    expect(api.calls.some((c) => c.key.startsWith('GET /v1/recipient-keys'))).toBe(false);
  });

  it('살아 있는 서명이 있고 비민감 내용만 바꿔도 확인을 받는다(D-054)', async () => {
    signedIn(fresh());
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
      [`PATCH /v1/claims/${CL}`]: () => [200, claim({ version: 4 })],
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [SIG()] }],
      [`GET /v1/claims/${CL}/attachments`]: () => [200, { items: [], totalPages: 0 }],
    });
    renderApp(`/claims/${CL}/edit`);
    await waitFor(() => expect(api.calls.some((c) => c.key === `GET /v1/claims/${CL}/signatures`)).toBe(true));
    fireEvent.change(await screen.findByLabelText(/^이름/), { target: { value: '초코2' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(await screen.findByRole('dialog', { name: '받은 서명 1건이 무효가 됩니다' })).toBeTruthy();
    expect(api.calls.some((c) => c.key === `PATCH /v1/claims/${CL}`)).toBe(false);
  });

  it('화면을 떠나면 복호화한 값은 화면(DOM)·store에 남지 않는다', async () => {
    const stored = await seeded();
    fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
      [`GET /v1/claims/${CL}/sensitive-values`]: () => [200, stored],
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [] }],
      'GET /v1/claims?tab=all&limit=20&offset=0': () => [200, { items: [], total: 0 }],
    });
    renderApp(`/claims/${CL}/edit`);
    fireEvent.click(await screen.findByRole('button', { name: '민감 항목 열기(이 기기에서 복호화)' }));
    expect(((await screen.findByLabelText(/^진단명/)) as HTMLInputElement).value).toBe(DIAG);
    fireEvent.click(screen.getAllByRole('link', { name: '청구' })[0]!);
    await waitFor(() => expect(screen.queryByRole('heading', { name: '청구 7번 수정' })).toBeNull());
    expect(document.body.innerHTML).not.toContain(DIAG);
    noPlainInStore(DIAG, NOTE);
  });
});
