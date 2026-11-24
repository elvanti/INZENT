// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { TEMPLATES, nonSensitiveValues } from '../src/features/claims';
import { decryptWithDevice, keystore, sha256Hex } from '../src/platform/keystore';
import { ME, T1, fakeApi, renderApp, signedIn } from './app-harness';

// TASK-063/067(웹): 청구 작성(엔진 렌더·조건부 항목·저장), 목록 탭, 상세(보험사 선택·비대면 서명 링크·취소)
const CL = '77777777-7777-4777-8777-777777777777';
const emptyParties = (editable = true): [number, unknown] => [200, { roles: [], items: [], revision: 'r0', editable }];
const claim = (over = {}) => ({
  id: CL, claimNo: 12, line: 'non_life', status: 'draft', tab: 'drafting', insuredName: '홍길동', insuredCustomerId: null, ownerUserId: 'u', targetCount: 0,
  updatedAt: '2026-11-19T00:00:00Z', templateId: 't', signMode: 'untact', source: 'manual', reclaimOfId: null, accidentType: 'disease', accidentDate: null,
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
    expect(TEMPLATES.map((t) => t.id)).toEqual(['liability/v0', 'liability/v1', 'life/v1', 'life/v2', 'non_life/v1', 'pet/v1', 'pet/v2']);
    const pet = TEMPLATES.find((t) => t.id === 'pet/v1')!.template;
    expect(nonSensitiveValues(pet, { diagnosis: '골절', treatment_detail: 'x', pet_name: '초코' })).toEqual({ pet_name: '초코' });
  });
});

describe('청구 작성', () => {
  it('미성년·교통사고에 따라 항목이 나타나고, 필수 누락은 저장 전에 막고, 저장하면 상세로', async () => {
    const api = fakeApi({
      'POST /v1/claims': () => [201, claim({ signMode: 'in_person' })],
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
      [`GET /v1/claims/${CL}/parties`]: () => emptyParties(),
    });
    renderApp('/claims/new');
    expect(screen.queryByTestId('field-guardian_mode')).toBeNull();
    fireEvent.click(screen.getByText('피보험자가 미성년자입니다'));
    expect(screen.getByTestId('field-guardian_mode')).toBeTruthy();
    fireEvent.click(screen.getByText('피보험자가 미성년자입니다'));
    fireEvent.click(screen.getByText('교통사고'));
    expect(screen.getByTestId('field-auto_insurance_processed')).toBeTruthy();
    fireEvent.click(screen.getByText('질병'));
    fireEvent.change(screen.getByLabelText(/^피보험자 이름/), { target: { value: '홍길동' } });
    fireEvent.click(screen.getByRole('button', { name: '작성 중으로 저장' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/확인이 필요한 항목이 \d+개/);
    expect(api.calls).toHaveLength(0);
    fireEvent.click(screen.getByText('첨부서류로 대체'));
    fireEvent.click(screen.getByRole('button', { name: '작성 중으로 저장' }));
    expect(await screen.findByRole('heading', { name: '청구 12번 · 홍길동' })).toBeTruthy();
    expect(api.calls[0]!.body).toEqual({
      line: 'non_life', signMode: 'in_person', insuredCustomerId: null, insuredName: '홍길동', accidentType: 'disease', accidentDate: null, insuredIsMinor: false,
      values: { accident_detail_mode: 'attached' },
    });
  });
});

describe('청구 목록·상세', () => {
  it('탭을 바꾸면 그 탭으로 다시 조회', async () => {
    const api = fakeApi({
      'GET /v1/claims?tab=all&limit=20&offset=0': () => [200, { items: [claim()], total: 1 }],
      'GET /v1/claims?tab=failed&limit=20&offset=0': () => [200, { items: [], total: 0 }],
    });
    renderApp('/claims');
    const list = await screen.findByRole('list', { name: '청구 목록' });
    expect(within(list).getByText('12번 · 홍길동')).toBeTruthy();
    expect(within(list).getByText('작성 중')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '실패' }));
    expect(await screen.findByText('실패 청구가 없습니다.')).toBeTruthy();
    expect(api.calls.map((c) => c.key)).toContain('GET /v1/claims?tab=failed&limit=20&offset=0');
  });

  it('보험사 고르기(최대 3곳) → 저장, 비대면 링크 만들기 → 링크 표시·목록·회수, 청구 취소', async () => {
    let cur = claim();
    let links: object[] = [];
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, cur],
      [`GET /v1/claims/${CL}/parties`]: () => emptyParties(cur.status === 'draft'),
      'GET /v1/insurers?line=non_life': () => [200, { items: [1, 2, 3, 4].map((id) => ({ id, code: `c${id}`, name: `보험${id}`, shortName: `보${id}`, faxAvailable: id !== 4, supportsGroupInsurance: false })) }],
      [`PUT /v1/claims/${CL}/targets`]: (b) => ((cur = claim({ targets: (b as { targets: { insurerId: number }[] }).targets.map((t, i) => ({ seq: i + 1, insurerId: t.insurerId, insurerName: `보험${t.insurerId}`, status: 'pending', isGroupInsurance: false })) })), [200, cur]),
      [`GET /v1/claims/${CL}/signing-links`]: () => [200, { items: links }],
      [`POST /v1/claims/${CL}/signing-links`]: () => (
        (links = [{ id: 'l1', roles: ['insured'], status: 'pending', attempts: 0, maxAttempts: 5, expiresAt: '2026-11-22T00:00:00Z', openedAt: null, submittedAt: null }]),
        (cur = claim({ status: 'awaiting_signature' })),
        [201, { requestId: 'l1', link: 'http://localhost/sign#t=' + 'x'.repeat(43), expiresAt: '2026-11-22T00:00:00Z' }]
      ),
      'POST /v1/signing-links/l1/revoke': () => ((links = [{ ...(links[0] as object), status: 'revoked' }]), [204, null]),
      [`POST /v1/claims/${CL}/status`]: (b) => ((cur = claim({ status: (b as { to: string }).to })), [200, cur]),
    });
    renderApp(`/claims/${CL}`);
    fireEvent.click(await screen.findByRole('button', { name: '보험사 고르기' }));
    for (const n of [1, 2, 3]) fireEvent.click(await screen.findByText(`보험${n}`));
    expect((screen.getByRole('checkbox', { name: /보험4/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(await screen.findByText('보험2')).toBeTruthy();
    expect(api.calls.find((c) => c.key.startsWith('PUT'))!.body).toEqual({ targets: [{ insurerId: 1 }, { insurerId: 2 }, { insurerId: 3 }] });
    fireEvent.click(screen.getByRole('button', { name: '서명 링크 만들기' }));
    expect((await screen.findByLabelText('서명 링크')).textContent).toContain('/sign#t=');
    expect(await screen.findByRole('list', { name: '발급한 링크' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '회수' }));
    await waitFor(() => expect(api.calls.some((c) => c.key === 'POST /v1/signing-links/l1/revoke')).toBe(true));
    fireEvent.click(await screen.findByRole('button', { name: '청구 취소' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '청구 취소' }));
    await waitFor(() => expect(api.calls.find((c) => c.key === `POST /v1/claims/${CL}/status`)?.body).toEqual({ to: 'canceled', version: 1 }));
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
    let cur = claim({ signMode: 'in_person' });
    let sigs: object[] = [];
    let uploaded: Uint8Array | null = null;
    const api = fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, cur],
      [`GET /v1/claims/${CL}/parties`]: () => emptyParties(cur.status === 'draft'),
      [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: sigs }],
      'GET /v1/recipient-keys?ownerUserId=u': () => [200, { ownerUserId: 'u', generation: 1, keys: [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm', publicKey }] }],
      'POST /v1/files': () => [201, { fileId: '88888888-8888-4888-8888-888888888888', uploadPath: '/v1/files/x/content' }],
      'PUT /v1/files/88888888-8888-4888-8888-888888888888/content': (_b, init) => ((uploaded = new Uint8Array(init.body as ArrayBuffer)), [204, null]),
      [`POST /v1/claims/${CL}/signatures`]: (b) => ((sigs = [{ id: 's1', method: 'in_person', imageFileId: 'f', signedAt: 'x', invalidatedAt: null, ...(b as object) }]), [201, sigs[0]]),
      [`POST /v1/claims/${CL}/status`]: (b) => ((cur = claim({ signMode: 'in_person', status: (b as { to: string }).to })), [200, cur]),
    });
    renderApp(`/claims/${CL}`);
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
    renderApp(`/claims/${CL}`);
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
  const orig = { clipboard: Object.getOwnPropertyDescriptor(navigator, 'clipboard'), share: Object.getOwnPropertyDescriptor(navigator, 'share') };
  afterEach(() => {
    for (const k of ['clipboard', 'share'] as const) {
      const d = orig[k];
      if (d) Object.defineProperty(navigator, k, d);
      else delete nav[k];
    }
  });
  const LINK = 'http://localhost/sign#t=' + 'y'.repeat(43);
  const setup = () =>
    fakeApi({
      [`GET /v1/claims/${CL}`]: () => [200, claim()],
      [`GET /v1/claims/${CL}/parties`]: () => emptyParties(),
      [`GET /v1/claims/${CL}/signing-links`]: () => [200, { items: [] }],
      [`POST /v1/claims/${CL}/signing-links`]: () => [201, { requestId: 'l1', link: LINK, expiresAt: '2026-11-22T00:00:00Z' }],
    });
  const issue = async () => {
    renderApp(`/claims/${CL}`);
    fireEvent.click(await screen.findByRole('button', { name: '서명 링크 만들기' }));
    await screen.findByLabelText('서명 링크');
  };

  it('복사: Clipboard API 로 링크를 쓰고, RTK store 에 토큰이 남지 않는다', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    setup();
    await issue();
    fireEvent.click(screen.getByRole('button', { name: '링크 복사' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(LINK));
    expect(screen.queryByLabelText('복사용 서명 링크')).toBeNull();
    const { store } = await import('../src/state/store');
    expect(JSON.stringify(store.getState())).not.toContain('y'.repeat(43));
  });

  it('복사 실패 시 선택 가능한 텍스트로 폴백', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockRejectedValue(new Error('no')) }, configurable: true });
    setup();
    await issue();
    fireEvent.click(screen.getByRole('button', { name: '링크 복사' }));
    expect(((await screen.findByLabelText('복사용 서명 링크')) as HTMLTextAreaElement).value).toBe(LINK);
  });

  it('Web Share: navigator.share 가 있을 때만 공유 버튼, 취소(AbortError)는 폴백 없음, 다른 실패는 폴백', async () => {
    const share = vi.fn().mockRejectedValueOnce(new DOMException('x', 'AbortError')).mockRejectedValueOnce(new Error('fail'));
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    setup();
    await issue();
    fireEvent.click(screen.getByRole('button', { name: '공유' }));
    await waitFor(() => expect(share).toHaveBeenCalledWith({ title: '서명 요청', url: LINK }));
    expect(screen.queryByLabelText('복사용 서명 링크')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '공유' }));
    expect(await screen.findByLabelText('복사용 서명 링크')).toBeTruthy();
  });

  it('navigator.share 가 없으면 공유 버튼 없음', async () => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    setup();
    await issue();
    expect(screen.queryByRole('button', { name: '공유' })).toBeNull();
  });
});
