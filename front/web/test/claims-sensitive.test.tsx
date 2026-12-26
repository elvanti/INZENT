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
import { ME, T1,T2, fakeApi, renderApp, signedIn } from './app-harness';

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
  updatedAt: '2026-11-23T00:00:00Z', templateId: 't', templateVersion: 2, signMode: 'in_person', source: 'planner', reclaimOfId: null, accidentType: 'disease', accidentDate: null,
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
  // 단언이 실패해도 spy(keystore.forUser 등)를 되돌린다 — 다음 테스트로 새지 않게
  vi.restoreAllMocks();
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
      'GET /v1/claim-templates': () => [
        200,
        {
          items: TEMPLATES.filter((t) => t.id === 'life/v2').map(({ template }) => ({
            line: template.line,
            version: template.version,
            schema: template,
          })),
        },
      ],
      'POST /v1/claims': () => [201, claim()],
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
    });
    renderApp('/claims/new');
    await screen.findByLabelText(/^보험 종류/);
    // 새 청구에서 고를 수 있는 업권은 생명·손해·치아(펫·배상책임 제외, 2026-11-27) — 생명 v2 의 병명이 민감 항목
    expect(screen.queryByRole('option', { name: '펫보험' })).toBeNull();
    fireEvent.change(screen.getByLabelText(/^보험 종류/), { target: { value: 'life' } });
    fireEvent.change(await screen.findByLabelText(/^피보험자 이름/), { target: { value: '홍길동' } });
    fireEvent.click(within(screen.getByTestId('field-claim_reasons')).getByText('입원'));
    fireEvent.change(screen.getByLabelText(/^병명/), { target: { value: DIAG } });
    fireEvent.click(screen.getByRole('button', { name: '작성 중으로 저장' }));
    expect(await screen.findByRole('heading', { name: '홍길동 #7' })).toBeTruthy();
    const post = api.calls.find((c) => c.key === 'POST /v1/claims')!.body as Body;
    expect((post as Body & { line?: string }).line).toBe('life');
    expect(post.values).toEqual({ claim_reasons: ['hospitalization'], accident_detail_mode: 'attached' });
    expect(post.dataKey!.wraps).toHaveLength(1);
    expect(JSON.stringify(api.calls.map((c) => c.body))).not.toContain(DIAG);
    expect(await open(post)).toEqual({ disease_name: DIAG });
    noPlainInStore(DIAG);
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
      // 비민감 내용을 바꾸므로 저장 직전에 서명·링크 수를 다시 받는다(FN-058 검토 M1·L1)
      [`GET /v1/claims/${CL}/signing-links`]: () => [200, { items: [] }],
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

// FN-058 청구 작성 화면 연결: 복호화 불가 안내·재입력, 서명 무효·링크 회수 확인(D-054), 화면 이탈 시 평문 제거(+ 반박 검토 M1·M2·L1·L2·I1·I6)
describe('청구 작성 화면 — 민감 항목 연결(FN-058)', () => {
  const SIG = (over = {}) => ({
    id: '88888888-8888-4888-8888-888888888888', partyRole: 'insured', signerName: '홍길동', method: 'in_person',
    imageFileId: '99999999-9999-4999-8999-999999999990', signedAt: '2026-11-24T00:00:00Z', invalidatedAt: null, ...over,
  });
  const LINK = (over = {}) => ({
    id: '66666666-6666-4666-8666-666666666666', roles: ['insured'], status: 'pending', attempts: 0, maxAttempts: 5,
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(), openedAt: null, submittedAt: null, ...over,
  });
  const OPEN = '민감 항목 열기(이 기기에서 복호화)';
  const patched = (api: ReturnType<typeof fakeApi>) => api.calls.filter((c) => c.key === `PATCH /v1/claims/${CL}`);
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

  it('래핑본 없음 → 안내(단정 문구 없음)·다시 열기 유지 → 새로 입력 → 대체 확인 → 암호화 저장(평문 0)', async () => {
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
    fireEvent.click(await screen.findByRole('button', { name: OPEN }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('이 기기에서 저장된 민감 항목을 열 수 없습니다');
    expect(alert.textContent).not.toContain('잃었습니다');
    expect(within(alert).getByRole('button', { name: '다시 열기' })).toBeTruthy();
    expect(screen.queryByLabelText(/^진단명/)).toBeNull();
    // 아무것도 하지 않고 저장하면 저장된 암호문은 그대로(valuesEnc 없음)
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(patched(api)).toHaveLength(1));
    expect(patched(api)[0]!.body).not.toHaveProperty('valuesEnc');
    cleanup();
    api.calls.length = 0;
    renderApp(`/claims/${CL}/edit`);
    fireEvent.click(await screen.findByRole('button', { name: OPEN }));
    fireEvent.click(await screen.findByRole('button', { name: '민감 항목 새로 입력하기' }));
    expect(screen.getByText(/새로 입력한 값이 저장된 민감 항목 전체를 대체합니다/)).toBeTruthy();
    const diag = (await screen.findByLabelText(/^진단명/)) as HTMLInputElement;
    expect(diag.value).toBe('');
    fireEvent.change(diag, { target: { value: DIAG2 } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    // 검토 M2(c): 재입력 저장 전 "기존 값 대체" 확인
    const dlg = await screen.findByRole('dialog', { name: '저장된 민감 항목을 대체합니다' });
    expect(dlg.textContent).toContain('다른 기기에서 열 수 있었던 기존 값도 사라지며');
    expect(patched(api)).toHaveLength(0);
    fireEvent.click(within(dlg).getByRole('button', { name: '저장' }));
    await waitFor(() => expect(patched(api)).toHaveLength(1));
    const patch = patched(api)[0]!.body as Body;
    expect(await open(patch)).toEqual({ diagnosis: DIAG2 });
    for (const x of [DIAG, DIAG2, NOTE]) expect(JSON.stringify(api.calls.map((c) => c.body))).not.toContain(x);
    noPlainInStore(DIAG, DIAG2, NOTE);
  });

  it('P5: 이 기기 키 저장소 일시 오류는 재입력 안내가 아니라 재시도 가능한 오류(분류 코드만) → 다시 열면 복호화', async () => {
    const stored = await seeded();
    fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
      [`GET /v1/claims/${CL}/sensitive-values`]: () => [200, stored],
    });
    const { keystore: ks } = await import('../src/platform/keystore');
    const spy = vi.spyOn(ks, 'forUser').mockReturnValue({
      loadDevice: () => Promise.reject(new Error('IDB transient 원문')),
    } as ReturnType<typeof ks.forUser>);
    renderApp(`/claims/${CL}/edit`);
    fireEvent.click(await screen.findByRole('button', { name: OPEN }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('잠시 뒤 다시 열어 주세요. [DECRYPT_FAILED]');
    expect(alert.textContent).not.toContain('IDB transient 원문');
    expect(screen.queryByRole('button', { name: '민감 항목 새로 입력하기' })).toBeNull();
    spy.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: OPEN }));
    expect(((await screen.findByLabelText(/^진단명/)) as HTMLInputElement).value).toBe(DIAG);
  });

  it('L4: 래핑본이 손상되면 첫 실패는 재시도 안내, 두 번째부터 새로 입력할 수 있다(대체 확인은 그대로)', async () => {
    const stored = await seeded();
    const w = stored.wraps[0]!;
    const bad = { ...w, wrappedDek: (w.wrappedDek[0] === 'A' ? 'B' : 'A') + w.wrappedDek.slice(1) };
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
      [`GET /v1/claims/${CL}/sensitive-values`]: () => [200, { ...stored, wraps: [bad], signatures: [] }],
      [`GET /v1/recipient-keys?ownerUserId=${USER}`]: keys,
      [`PATCH /v1/claims/${CL}`]: () => [200, claim({ version: 4 })],
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [] }],
    });
    renderApp(`/claims/${CL}/edit`);
    fireEvent.click(await screen.findByRole('button', { name: OPEN }));
    expect((await screen.findByRole('alert')).textContent).toContain('[DECRYPT_FAILED]');
    expect(screen.queryByRole('button', { name: '민감 항목 새로 입력하기' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: OPEN }));
    const reenter = await screen.findByRole('button', { name: '민감 항목 새로 입력하기' });
    expect(screen.getByRole('alert').textContent).toContain('암호 검증에 실패했습니다');
    fireEvent.click(reenter);
    fireEvent.change(await screen.findByLabelText(/^진단명/), { target: { value: DIAG2 } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    const dlg = await screen.findByRole('dialog', { name: '저장된 민감 항목을 대체합니다' });
    expect(patched(api)).toHaveLength(0);
    fireEvent.click(within(dlg).getByRole('button', { name: '저장' }));
    await waitFor(() => expect(patched(api)).toHaveLength(1));
    expect(await open(patched(api)[0]!.body as Body)).toEqual({ diagnosis: DIAG2 });
  });

  it('L4: 이 기기 키 저장소 오류는 반복돼도 새로 입력 안내를 열지 않는다', async () => {
    const stored = await seeded();
    const api = fakeApi({ [`GET /v1/claims/${CL}`]: () => [200, claim()], [`GET /v1/claims/${CL}/sensitive-values`]: () => [200, stored] });
    const { keystore: ks } = await import('../src/platform/keystore');
    const spy = vi.spyOn(ks, 'forUser').mockReturnValue({ loadDevice: () => Promise.reject(new Error('x')) } as ReturnType<typeof ks.forUser>);
    renderApp(`/claims/${CL}/edit`);
    for (let i = 1; i <= 3; i++) {
      fireEvent.click(await screen.findByRole('button', { name: OPEN }));
      await waitFor(() => expect(api.calls.filter((c) => c.key.endsWith('/sensitive-values'))).toHaveLength(i));
      await screen.findByRole('alert');
    }
    expect(screen.queryByRole('button', { name: '민감 항목 새로 입력하기' })).toBeNull();
    spy.mockRestore();
  });

  it.each([
    ['일시 오류가 끼면 처음부터 센다', 'mix'],
    ['이 브라우저 키가 세션 기기 것이 아니면 손상으로 보지 않는다', 'device'],
    ['봉투 형식 오류는 반복돼도 열지 않는다', 'envelope'],
  ])('L4 검토: %s', async (_n, kind) => {
    const stored = await seeded();
    const w = stored.wraps[0]!;
    const bad = { ...stored, wraps: [{ ...w, wrappedDek: (w.wrappedDek[0] === 'A' ? 'B' : 'A') + w.wrappedDek.slice(1) }], signatures: [] };
    let n = 0;
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
      [`GET /v1/claims/${CL}/sensitive-values`]: () => {
        n += 1;
        if (kind === 'envelope') return [200, { ...stored, valuesEnc: '!!!' }];
        if (kind === 'mix' && n === 2) return [503, { error: { code: 'retry', message: '잠시 뒤' } }];
        return [200, bad];
      },
    });
    if (kind === 'device') {
      const f = fresh();
      signedIn({ ...f, security: { ...f.security, sessionDeviceId: '44444444-4444-4444-8444-4444444444ff' } });
    }
    renderApp(`/claims/${CL}/edit`);
    for (let i = 1; i <= 3; i++) {
      const btn = (await screen.findByRole('button', { name: OPEN })) as HTMLButtonElement;
      await waitFor(() => expect(btn.disabled || btn.getAttribute('aria-busy') === 'true').toBe(false));
      fireEvent.click(btn);
      await waitFor(() => expect(api.calls.filter((c) => c.key.endsWith('/sensitive-values'))).toHaveLength(i));
      await screen.findByRole('alert');
    }
    if (kind === 'device') expect(screen.getByRole('alert').textContent).toContain('[DEVICE_MISMATCH]');
    expect(screen.queryByRole('button', { name: '민감 항목 새로 입력하기' })).toBeNull();
  });

  it('I7: base64url이 아닌 봉투는 원문 예외 대신 [BAD_ENVELOPE]', async () => {
    const stored = await seeded();
    fakeApi({ [`GET /v1/claims/${CL}`]: () => [200, claim()], [`GET /v1/claims/${CL}/sensitive-values`]: () => [200, { ...stored, valuesEnc: '!!!' }] });
    renderApp(`/claims/${CL}/edit`);
    fireEvent.click(await screen.findByRole('button', { name: OPEN }));
    expect((await screen.findByRole('alert')).textContent).toContain('[BAD_ENVELOPE]');
  });

  it('P6·I6: 새로 입력은 화면에 남은 민감 키 값을 비우고 시작, 취소하면 잠김 안내로 돌아간다', async () => {
    const stored = await seeded();
    const api = fakeApi({
      // 응답 values에 민감 키가 섞여 와도(변조·템플릿 진화) 재입력 칸에 미리 채우지 않는다
      [`GET /v1/claims/${CL}`]: () => [200, claim({ values: { ...PLAIN, diagnosis: '주입값' } })],
      [`GET /v1/claims/${CL}/sensitive-values`]: () => [200, { ...stored, wraps: [], signatures: [] }],
      [`PATCH /v1/claims/${CL}`]: () => [200, claim({ version: 4 })],
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [] }],
      [`GET /v1/claims/${CL}/signing-links`]: () => [200, { items: [] }],
    });
    renderApp(`/claims/${CL}/edit`);
    fireEvent.click(await screen.findByRole('button', { name: OPEN }));
    fireEvent.click(await screen.findByRole('button', { name: '민감 항목 새로 입력하기' }));
    expect(((await screen.findByLabelText(/^진단명/)) as HTMLInputElement).value).toBe('');
    fireEvent.change(screen.getByLabelText(/^진단명/), { target: { value: DIAG2 } });
    fireEvent.click(screen.getByRole('button', { name: '새로 입력 취소' }));
    expect(screen.queryByLabelText(/^진단명/)).toBeNull();
    expect(screen.getByRole('button', { name: '민감 항목 새로 입력하기' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '민감 항목 새로 입력하기' }));
    expect(((await screen.findByLabelText(/^진단명/)) as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(patched(api)).toHaveLength(1));
    expect(patched(api)[0]!.body).not.toHaveProperty('valuesEnc');
    expect(JSON.stringify(api.calls.map((c) => c.body))).not.toContain(DIAG2);
  });

  it('살아 있는 서명이 있으면 민감 값을 바꾼 저장 전에 "서명 N건 무효" 확인(링크 문구 없음), 취소하면 요청 0, 확인하면 암호화 저장', async () => {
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
      [`GET /v1/claims/${CL}/signing-links`]: () => [200, { items: [LINK()] }],
      [`GET /v1/claims/${CL}/attachments`]: () => [200, { items: [], totalPages: 0 }],
    });
    renderApp(`/claims/${CL}/edit`);
    fireEvent.click(await screen.findByRole('button', { name: OPEN }));
    fireEvent.change(await screen.findByLabelText(/^진단명/), { target: { value: DIAG2 } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    const dlg = await screen.findByRole('dialog', { name: '받은 서명 1건이 무효가 됩니다' });
    expect(dlg.textContent).toContain('받은 서명 1건이 무효가 되고 다시 받아야 합니다');
    // 민감 값만 바뀐 경로는 링크를 회수하지 않는다(0023) → 링크 문구·조회 없음
    expect(dlg.textContent).not.toContain('서명 링크');
    expect(api.calls.some((c) => c.key.endsWith('/signing-links'))).toBe(false);
    fireEvent.click(within(dlg).getByRole('button', { name: '취소' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(patched(api)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '저장하고 서명 다시 받기' }));
    await waitFor(() => expect(patched(api)).toHaveLength(1));
    const patch = patched(api)[0]!.body as Body;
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
    fireEvent.click(await screen.findByRole('button', { name: OPEN }));
    await screen.findByLabelText(/^진단명/);
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(patched(api)).toHaveLength(1));
    expect(screen.queryByRole('dialog')).toBeNull();
    const patch = patched(api)[0]!.body as Record<string, unknown>;
    expect(patch).not.toHaveProperty('valuesEnc');
    expect(api.calls.some((c) => c.key.startsWith('GET /v1/recipient-keys'))).toBe(false);
  });

  it('P3(M1): 서명 목록은 저장 직전에 다시 받는다 — 응답이 늦어도 기다렸다가, 화면을 연 뒤 생긴 서명까지 세서 확인', async () => {
    signedIn(fresh());
    let items: unknown[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
      [`PATCH /v1/claims/${CL}`]: () => [200, claim({ version: 4 })],
      [`GET /v1/claims/${CL}/signatures`]: async () => (await gate, [200, { items }]),
      [`GET /v1/claims/${CL}/signing-links`]: () => [200, { items: [] }],
    });
    renderApp(`/claims/${CL}/edit`);
    fireEvent.change(await screen.findByLabelText(/^이름/), { target: { value: '초코2' } });
    items = [SIG()]; // 화면을 연 뒤 비대면 서명 완료
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(api.calls.some((c) => c.key === `GET /v1/claims/${CL}/signatures`)).toBe(true));
    expect(patched(api)).toHaveLength(0);
    release();
    expect(await screen.findByRole('dialog', { name: '받은 서명 1건이 무효가 될 수 있습니다' })).toBeTruthy();
    expect(patched(api)).toHaveLength(0);
  });

  it('I9: 저장 결과로 실제 무효·회수 건수를 알리고, 저장 중에는 입력을 잠근다', async () => {
    signedIn(fresh());
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
      [`PATCH /v1/claims/${CL}`]: async () => (await gate, [200, { ...claim({ version: 4 }), effects: { invalidatedSignatures: 2, revokedLinks: 1 } }]),
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [] }],
      [`GET /v1/claims/${CL}/signing-links`]: () => [200, { items: [] }],
    });
    renderApp(`/claims/${CL}/edit`);
    fireEvent.change(await screen.findByLabelText(/^이름/), { target: { value: '초코2' } });
    expect(screen.getByTestId('claim-inputs').hasAttribute('inert')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(screen.getByTestId('claim-inputs').hasAttribute('inert')).toBe(true));
    expect(screen.getByRole('button', { name: /저장/ }).closest('[inert]')).toBeNull();
    release();
    expect(await screen.findByText(/서명 2건이 무효가 되었습니다\. 서명 링크 1건이 취소되었습니다\./)).toBeTruthy();
  });

  it('I8: 영향 조회가 응답하지 않으면 제한 시간 뒤 "확인하지 못함" 확인을 띄우고 저장할 수 있다', async () => {
    const { impactTimeout } = await import('../src/features/claims/flows');
    const before = impactTimeout.ms;
    impactTimeout.ms = 50;
    try {
      const stored = await seeded();
      const never = () => new Promise<[number, unknown]>(() => undefined);
      const api = fakeApi({
        [`GET /v1/claims/${CL}`]: () => [200, claim()],
        [`GET /v1/claims/${CL}/sensitive-values`]: () => [200, stored],
        [`GET /v1/claims/${CL}/signatures`]: never,
        [`GET /v1/claims/${CL}/signing-links`]: never,
        [`PATCH /v1/claims/${CL}`]: () => [200, claim({ version: 4 })],
      });
      renderApp(`/claims/${CL}/edit`);
      fireEvent.change(await screen.findByLabelText(/^피보험자 이름/), { target: { value: '김길동' } });
      fireEvent.click(screen.getByRole('button', { name: '저장' }));
      const dlg = await screen.findByRole('dialog', { name: '서명 상태를 확인하지 못했습니다' });
      expect(patched(api)).toHaveLength(0);
      fireEvent.click(within(dlg).getByRole('button', { name: /저장/ }));
      await waitFor(() => expect(patched(api)).toHaveLength(1));
    } finally {
      impactTimeout.ms = before;
    }
  });

  it('P4(M1): 서명·링크 목록을 받지 못하면 "있을 수 있음" 확인을 띄운다(요청 0)', async () => {
    signedIn(fresh());
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
      [`PATCH /v1/claims/${CL}`]: () => [200, claim({ version: 4 })],
      [`GET /v1/claims/${CL}/signatures`]: () => [500, { error: { code: 'internal_error', message: 'x' } }],
      [`GET /v1/claims/${CL}/signing-links`]: () => [500, { error: { code: 'internal_error', message: 'x' } }],
    });
    renderApp(`/claims/${CL}/edit`);
    fireEvent.change(await screen.findByLabelText(/^이름/), { target: { value: '초코2' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    const dlg = await screen.findByRole('dialog', { name: '서명 상태를 확인하지 못했습니다' });
    expect(dlg.textContent).toContain('이미 받은 서명이 있다면 무효가 되어');
    expect(dlg.textContent).toContain('보낸 서명 링크가 있다면 함께 취소됩니다');
    expect(patched(api)).toHaveLength(0);
  });

  it('L1: 서명이 없어도 비민감 내용을 바꾸면 열린 서명 링크 회수를 확인(제출 링크는 빼고, 만료 시각이 지난 열린 링크는 서버도 회수하므로 센다 — I10)', async () => {
    signedIn(fresh());
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim({ signMode: 'untact' })],
      [`PATCH /v1/claims/${CL}`]: () => [200, claim({ version: 4 })],
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [] }],
      [`GET /v1/claims/${CL}/signing-links`]: () => [
        200,
        {
          items: [
            LINK(),
            LINK({ id: '66666666-6666-4666-8666-666666666667', status: 'submitted' }),
            LINK({ id: '66666666-6666-4666-8666-666666666668', expiresAt: '2026-01-01T00:00:00Z' }),
          ],
        },
      ],
    });
    renderApp(`/claims/${CL}/edit`);
    fireEvent.change(await screen.findByLabelText(/^이름/), { target: { value: '초코2' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    const dlg = await screen.findByRole('dialog', { name: '보낸 서명 링크 2건이 취소됩니다' });
    expect(dlg.textContent).toContain('고객에게 보낸 서명 링크 2건도 취소됩니다');
    expect(dlg.textContent).not.toContain('받은 서명');
    fireEvent.click(within(dlg).getByRole('button', { name: '저장' }));
    await waitFor(() => expect(patched(api)).toHaveLength(1));
  });

  it('화면을 떠나면 복호화한 값은 화면(DOM)·store에 남지 않는다', async () => {
    const stored = await seeded();
    fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
      [`GET /v1/claims/${CL}/sensitive-values`]: () => [200, stored],
      'GET /v1/claims?tab=all&limit=20&offset=0': () => [200, { items: [], total: 0, tabCounts: { all: 0, drafting: 0, untact: 0, failed: 0, completed: 0 }, statusCounts: { draft: 0, awaiting_signature: 0, signed: 0, document_ready: 0, sending: 0, sent: 0, partially_failed: 0, failed: 0, canceled: 0 } }],
    });
    renderApp(`/claims/${CL}/edit`);
    fireEvent.click(await screen.findByRole('button', { name: OPEN }));
    expect(((await screen.findByLabelText(/^진단명/)) as HTMLInputElement).value).toBe(DIAG);
    fireEvent.click(screen.getAllByRole('link', { name: '청구서' })[0]!);
    await waitFor(() => expect(screen.queryByRole('heading', { name: '청구 7번 수정' })).toBeNull());
    expect(document.body.innerHTML).not.toContain(DIAG);
    noPlainInStore(DIAG, NOTE);
  });

  it('409 version_conflict 후 최신 값 불러오기를 누르면 최신 version·sensOriginal·안내를 재동기화한다', async () => {
    const stored = await seeded();
    let cur = claim({ version: 3, hasSensitiveValues: true });
    let conflict = true;
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, cur],
      [`GET /v1/claims/${CL}/sensitive-values`]: () => [200, { ...stored, wraps: [], signatures: [] }],
      [`GET /v1/recipient-keys?ownerUserId=${USER}`]: keys,
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [] }],
      [`GET /v1/claims/${CL}/attachments`]: () => [200, { items: [], totalPages: 0 }],
      [`PATCH /v1/claims/${CL}`]: () => {
        if (conflict) {
          conflict = false;
          cur = claim({ version: 4, insuredName: '새고객', hasSensitiveValues: false });
          return [409, { error: { code: 'version_conflict', message: '다른 곳에서 먼저 수정했습니다.' } }];
        }
        return [200, cur];
      },
    });
    renderApp(`/claims/${CL}/edit`);
    fireEvent.click(await screen.findByRole('button', { name: OPEN }));
    fireEvent.click(await screen.findByRole('button', { name: '민감 항목 새로 입력하기' }));
    fireEvent.change(await screen.findByLabelText(/^진단명/), { target: { value: DIAG2 } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: '저장된 민감 항목을 대체합니다' })).getByRole('button', { name: '저장' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('다른 곳에서 먼저 수정했습니다.');
    expect((screen.getByLabelText(/^진단명/) as HTMLInputElement).value).toBe(DIAG2);
    fireEvent.click(within(alert).getByRole('button', { name: '최신 값 불러오기' }));
    await waitFor(() => expect((screen.getByLabelText(/^피보험자 이름/) as HTMLInputElement).value).toBe('새고객'));
    expect(screen.queryByText(/새로 입력한 값이 저장된 민감 항목 전체를 대체합니다/)).toBeNull();
    expect((screen.getByLabelText(/^진단명/) as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() =>
      expect(patched(api).at(-1)?.body).toMatchObject({ version: 4, insuredName: '새고객' }),
    );
  });
});

it.each(['청구', '파일'])('암호화 수신자 조회 중 조직을 바꾸면 %s 등록을 중단한다', async (kind) => {
  const { saveClaim, uploadEncryptedFile } = await import('../src/features/claims/flows');
  signedIn(fresh());
  const api = fakeApi({
    ['GET /v1/recipient-keys?ownerUserId=' + USER]: () => {
      signedIn(ME(T2));
      return keys();
    },
  });
  const work =
    kind === '청구'
      ? store.dispatch(
          saveClaim({
            line: 'life',
            ownerUserId: USER,
            content: { signMode: 'in_person', insuredName: '가상고객', values: {} },
            sensitive: { current: { diagnosis: '가상 내용' }, original: {} },
          }),
        )
      : store.dispatch(uploadEncryptedFile(USER, 'claim_attachment', 'image/png', new Uint8Array([1, 2]), '키 없음'));
  // 조직 변경은 RTK Query에서 진행 중인 키 조회도 취소한다.
  await expect(work).rejects.toMatchObject({ name: 'AbortError' });
  expect(api.calls.map((c) => c.key)).toEqual(['GET /v1/recipient-keys?ownerUserId=' + USER]);
});

it.each(['청구', '파일'])('수신자 조회가 끝나고 암호화하는 동안 조직이 바뀌면 %s 저장을 중단한다', async (kind) => {
  const { saveClaim, uploadEncryptedFile } = await import('../src/features/claims/flows');
  const crypto = await import('../src/platform/keystore');
  const encryptField = crypto.encryptFieldsForRecipients;
  const encryptFile = crypto.encryptBytesForRecipients;
  if (kind === '청구')
    vi.spyOn(crypto, 'encryptFieldsForRecipients').mockImplementationOnce(async (...args) => {
      const out = await encryptField(...args);
      signedIn(ME(T2));
      return out;
    });
  else
    vi.spyOn(crypto, 'encryptBytesForRecipients').mockImplementationOnce(async (...args) => {
      const out = await encryptFile(...args);
      signedIn(ME(T2));
      return out;
    });
  signedIn(fresh());
  const api = fakeApi({ ['GET /v1/recipient-keys?ownerUserId=' + USER]: keys });
  const work =
    kind === '청구'
      ? store.dispatch(
          saveClaim({
            line: 'life',
            ownerUserId: USER,
            content: { signMode: 'in_person', insuredName: '가상고객', values: {} },
            sensitive: { current: { diagnosis: '가상 내용' }, original: {} },
          }),
        )
      : store.dispatch(uploadEncryptedFile(USER, 'claim_attachment', 'image/png', new Uint8Array([1, 2]), '키 없음'));
  await expect(work).rejects.toThrow(/계정 또는 조직이 변경/);
  expect(api.calls.map((c) => c.key)).toEqual(['GET /v1/recipient-keys?ownerUserId=' + USER]);
});
