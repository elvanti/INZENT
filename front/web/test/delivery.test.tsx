// @vitest-environment jsdom
// D-053 T2-5(FN-065·041): 수동 발송 화면. document_ready 청구에서 보험사별로 PDF 받기(이 기기 복호화·Blob URL), claimFaxMode별 안내,
// 결과 기록(transitionClaim(sending) → recordDeliveryOutcome, requestNo 형식·재시도 멱등), 오류 처리.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, configure, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { encryptBytesForRecipients, envelopeBytes, keystore } from '../src/platform/keystore';
import { downloadPdf } from '../src/features/delivery/browser';
import { faxGuideOf, faxKeyMissingText, newRequestNo, receiverNumberError } from '../src/features/delivery/model';
import { ME, T1, fakeApi, renderApp, signedIn } from './app-harness';

configure({ asyncUtilTimeout: 20_000 });
vi.setConfig({ testTimeout: 60_000 });

const USER = '33333333-3333-4333-8333-333333333333';
const DEV = '44444444-4444-4444-8444-444444444444';
const CL = '77777777-7777-4777-8777-777777777777';
const TG = ['a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000003'];
const FILE = ['f0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000002', 'f0000000-0000-4000-8000-000000000003'];
const PDF = new TextEncoder().encode('%PDF-1.7 테스트 청구서 평문');
const wrapOf = (k: { id: string; wraps: { alg: string; enc: string; wrappedDek: string }[] }) => ({
  dataKeyId: k.id,
  alg: k.wraps[0]!.alg,
  enc: k.wraps[0]!.enc,
  wrappedDek: k.wraps[0]!.wrappedDek,
});

const fresh = () => ({
  ...ME(T1),
  security: { totpEnabled: true, keySetupDoneAt: 'x', sessionDeviceId: DEV, mfaAt: Math.floor(Date.now() / 1000) },
});
const INSURERS = [
  { id: 1, code: 'a', name: '가나손해보험', shortName: '가나손보', faxAvailable: true, supportsGroupInsurance: false, claimFaxMode: 'fixed', callCenterPhone: '1588-0001' },
  { id: 2, code: 'b', name: '다라생명', shortName: '다라생명', faxAvailable: false, supportsGroupInsurance: false, claimFaxMode: 'customer_issued', callCenterPhone: '1599-0002' },
  { id: 3, code: 'c', name: '마바화재', shortName: '마바화재', faxAvailable: false, supportsGroupInsurance: false, claimFaxMode: 'online_only', callCenterPhone: '1577-0003' },
];
type Tx = { id: string; claimTargetId: string; channel: 'self_manual' | 'popbill_fax'; vendorResultCode?: number|null; requestNo: string; status: string; attempt: number; receiverNumber: string | null; note: string | null; evidenceFileId: string | null; recordedAt: string };

let cipher: Uint8Array;
let key: ReturnType<typeof wrapOf>;
let pub: string;

beforeEach(async () => {
  const k = await keystore.generate();
  await keystore.save({ userId: USER, deviceId: DEV, alg: 'hpke-p256-sha256-aes256gcm', keyPair: k.keyPair });
  const e = await encryptBytesForRecipients(
    { tenantId: T1, generation: 1, recipients: [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm', publicKey: k.publicKey }] },
    [{ fieldTypeId: 7, bytes: PDF }],
  );
  pub = k.publicKey;
  cipher = envelopeBytes(e.envelopes[0]!);
  key = wrapOf(e.dataKey);
});
// 테스트가 URL 객체 자체에 가짜 함수를 붙인다(stubGlobal 은 같은 객체라 되돌리지 못한다) — 원래 것을 기억해 매번 되돌린다
const ORIGINAL_URL = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL };
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Object.assign(URL, ORIGINAL_URL);
  // 단언이 실패해도 가짜 시계·spy 가 다음 테스트로 새지 않게
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** 서버 역할(상태 보유). claim 상태는 transitionClaim·recordDeliveryOutcome 호출로 바뀐다 */
function server(o: { status?: string; fail?: [number, string] | null; owner?: string; onUpload?: () => void; autoFax?: boolean; replay?:number|null } = {}) {
  const s = {
    status: o.status ?? 'document_ready',
    version: 8,
    targets: [
      { status: 'document_ready', tx: [] as Tx[] },
      { status: 'document_ready', tx: [] as Tx[] },
      { status: 'document_ready', tx: [] as Tx[] },
    ],
    fail: o.fail ?? null,
    uploads: 0,
    order: [] as string[],
    requestNos: [] as string[],
    faxBytes: [] as Uint8Array[],
  };
  const claim = () => ({
    id: CL, claimNo: 7, line: 'non_life', status: s.status, tab: null, insuredName: '홍길동', insuredCustomerId: null, ownerUserId: o.owner ?? USER, targetCount: 3,
    updatedAt: '2026-11-24T00:00:00Z', templateId: 't', templateVersion: 1, signMode: 'in_person', source: 'planner', reclaimOfId: null, accidentType: 'disease', accidentDate: null,
    values: {}, hasSensitiveValues: false, memo: null, version: s.version,
    targets: [
      { seq: 1, insurerId: 1, insurerName: '가나손해보험', faxNumber: '02-1234-5678', isGroupInsurance: false, status: s.targets[0]!.status },
      { seq: 2, insurerId: 2, insurerName: '다라생명', faxNumber: null, isGroupInsurance: false, status: s.targets[1]!.status },
      { seq: 3, insurerId: 3, insurerName: '마바화재', faxNumber: null, isGroupInsurance: false, status: s.targets[2]!.status },
    ],
  });
  const routes: Record<string, (b: unknown, init: RequestInit) => [number, unknown]> = {
    [`GET /v1/claims/${CL}`]: () => [200, claim()],
    [`GET /v1/claims/${CL}/attachments`]: () => [200, { items: [], totalPages: 0 }],
    [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [] }],
    [`GET /v1/insurers?line=non_life`]: () => [200, { items: INSURERS }],
    [`GET /v1/claims/${CL}/delivery`]: () => [200, {
      claimId: CL, claimStatus: s.status, faxAutoSend: o.autoFax === true,
      summary: { total: 3, delivered: 0, failed: 0, canceled: 0, inProgress: 3 },
      targets: s.targets.map((t, i) => ({ claimTargetId: TG[i], seq: i + 1, insurerId: i + 1, status: t.status, documentFileId: FILE[i], transmissions: t.tx })),
    }],
    [`POST /v1/claims/${CL}/status`]: (b: unknown) => {
      s.order.push(`status:${(b as { to: string }).to}`);
      s.status = 'sending';
      s.version += 1;
      return [200, claim()];
    },
    [`GET /v1/recipient-keys?ownerUserId=${USER}`]: () => [200, { ownerUserId: USER, generation: 1, keys: [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm', publicKey: pub }] }],
    'POST /v1/files': () => (o.onUpload?.(), [201, { fileId: `e0000000-0000-4000-8000-00000000000${++s.uploads}`, uploadPath: 'x' }]),
    ...Object.fromEntries(
      [1, 2, 3].map((n) => [`PUT /v1/files/e0000000-0000-4000-8000-00000000000${n}/content`, () => [204, null]]),
    ),
    ...Object.fromEntries(FILE.flatMap((id) => [[`GET /v1/files/${id}/key`, () => [200, key]], [`GET /v1/files/${id}/content`, () => [200, cipher]]])),
  } as never;
  TG.forEach((id, i) => {
    routes[`POST /v1/claim-targets/${id}/transmissions`] = (b) => {
      const body = b as { requestNo: string; outcome: 'delivered' | 'failed'; receiverNumber: string | null };
      s.order.push(`record:${i + 1}`);
      s.requestNos.push(body.requestNo);
      if (s.fail) return [s.fail[0], { error: { code: s.fail[1], message: '서버 메시지' } }];
      const t = s.targets[i]!;
      // 실제 서버처럼: 같은 requestNo 는 상태 검사 전에 재생, 처음 기록은 청구가 sending 이어야 한다
      const prev = t.tx.find((x) => x.requestNo === body.requestNo);
      if (prev) return [200, { transmission: prev, replayed: true, targetStatus: prev.status, claimStatus: s.status }];
      if (s.status !== 'sending') return [409, { error: { code: 'claim_not_sending', message: '서버 메시지' } }];
      t.tx.push({ id: `x${t.tx.length}`, claimTargetId: id, channel: 'self_manual', requestNo: body.requestNo, status: body.outcome, attempt: t.tx.length + 1, receiverNumber: body.receiverNumber, note: null, evidenceFileId: null, recordedAt: 'now' });
      t.status = body.outcome;
      s.status = s.targets.every((x) => x.status === 'delivered') ? 'sent' : s.targets.some((x) => x.status === 'document_ready' || x.status === 'sending') ? 'sending' : 'partially_failed';
      return [201, { transmission: t.tx.at(-1), replayed: false, targetStatus: body.outcome, claimStatus: s.status }];
    };
  });
  TG.forEach((id, i) => {
    // 팩스 자동 전송(쿼리 requestNo 는 매번 달라 아래 Proxy 가 '?*' 키로 찾는다)
    routes[`POST /v1/claim-targets/${id}/fax?*`] = (_b, init) => {
      s.order.push(`fax:${i + 1}`);
      s.faxBytes.push(new Uint8Array(init.body as ArrayBuffer));
      if (s.status !== 'sending') return [409, { error: { code: 'claim_not_sending', message: '서버 메시지' } }];
      const t = s.targets[i]!;
      const status = o.replay === undefined ? 'sending' : 'failed';
      t.tx.push({
        id: `f${t.tx.length}`,
        claimTargetId: id,
        channel: 'popbill_fax',
        requestNo: 'x',
        status,
        attempt: t.tx.length + 1,
        receiverNumber: '0212345678',
        note: null,
        evidenceFileId: null,
        vendorResultCode: o.replay ?? null,
        recordedAt: 'now',
      });
      t.status = status;
      return [
        o.replay === undefined ? 201 : 200,
        { transmission: t.tx.at(-1), replayed: o.replay !== undefined, targetStatus: status, claimStatus: s.status },
      ];
    };
  });
  const api = fakeApi(new Proxy(routes, { get: (r, k: string) => r[k] ?? r[`${k.split('?')[0]}?*`] }) as never);
  return { s, api };
}
const card = async (name: string) => within(await screen.findByRole('article', { name: `${name} 발송` }));

describe('팩스 안내 분기(순수)', () => {
  it('customer_issued는 faxAvailable=false여도 안내 분기, fixed는 번호, 그 밖은 불가', () => {
    expect(faxGuideOf(INSURERS[0] as never, '02-1')).toEqual({ kind: 'fixed', number: '02-1' });
    expect(faxGuideOf(INSURERS[1] as never, null).kind).toBe('customer_issued');
    expect(faxGuideOf(INSURERS[2] as never, null)).toMatchObject({ kind: 'unavailable', online: true });
    expect(faxGuideOf({ ...INSURERS[0], faxAvailable: false } as never, '02-1').kind).toBe('unavailable');
    expect(faxGuideOf(undefined, null).kind).toBe('unavailable');
  });
  it('번호 형식·requestNo 형식', () => {
    expect(receiverNumberError('02-1234-5678')).toBeNull();
    expect(receiverNumberError('abc')).not.toBeNull();
    expect(receiverNumberError('12-34')).not.toBeNull();
    const a = newRequestNo();
    expect(a).toMatch(/^[A-Za-z0-9_-]{36}$/);
    expect(newRequestNo()).not.toBe(a);
  });
});

describe('downloadPdf', () => {
  it('Blob URL을 만들고 일정 시간 뒤 revoke한다(저장소 쓰기 0)', () => {
    vi.useFakeTimers();
    const create = vi.fn(() => 'blob:x');
    const revoke = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    downloadPdf(PDF, 'a.pdf');
    expect(create).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
    expect(revoke).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10_001);
    expect(revoke).toHaveBeenCalledWith('blob:x');
    expect(localStorage.length).toBe(0);
    click.mockRestore();
    vi.useRealTimers();
  });
});

describe('수동 발송 화면', () => {
  it('fixed는 번호 자동 표시, customer_issued는 안내·입력란, 팩스 불가는 콜센터 안내', async () => {
    signedIn(fresh());
    server();
    renderApp(`/claims/${CL}`);
    const a = await card('가나손해보험');
    expect((await a.findByLabelText('보험사 팩스 번호')).textContent).toBe('02-1234-5678');
    expect(a.getByRole('button', { name: '번호 복사' })).toBeTruthy();
    expect((a.getByLabelText('보낸 곳 번호(선택)') as HTMLInputElement).value).toBe('02-1234-5678');

    const b = await card('다라생명');
    expect(await b.findByText(/1회용 가상 팩스 번호를 받아야/)).toBeTruthy();
    expect(b.getByText(/콜센터 1599-0002/)).toBeTruthy();
    expect(b.getByLabelText(/받은 팩스 번호/)).toBeTruthy();
    expect(b.queryByLabelText('보험사 팩스 번호')).toBeNull();

    const c = await card('마바화재');
    expect(await c.findByText(/온라인 접수만 받습니다/)).toBeTruthy();
    expect(c.getByText(/콜센터 1577-0003/)).toBeTruthy();
  });

  it('PDF 받기: 이 기기에서 복호화한 평문이 Blob으로만 나가고 서버·저장소·store에는 없다', async () => {
    signedIn(fresh());
    const { api } = server();
    const create = vi.fn<(b: Blob) => string>(() => 'blob:pdf');
    const revoke = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    renderApp(`/claims/${CL}`);
    const a = await card('가나손해보험');
    fireEvent.click(await a.findByRole('button', { name: '청구서 PDF 받기' }));
    await waitFor(() => expect(create).toHaveBeenCalledOnce());
    const blob = create.mock.calls[0]![0];
    expect(blob.type).toBe('application/pdf');
    expect(Array.from(new Uint8Array(await blob.arrayBuffer()))).toEqual(Array.from(PDF));
    expect(click).toHaveBeenCalledOnce();
    expect(localStorage.length + sessionStorage.length).toBe(0);
    const { store } = await import('../src/state/store');
    expect(JSON.stringify(store.getState())).not.toContain('테스트 청구서 평문');
    expect(Object.keys(store.getState().api.mutations)).toEqual([]);
    expect(api.calls.filter((c) => /^(POST|PUT|PATCH|DELETE) /.test(c.key))).toEqual([]);
    click.mockRestore();
  });

  it('조직 팩스 키가 없으면 미등록 안내와 함께 자동 전송 버튼은 없고, 팩스 앱으로 보내기는 남는다', async () => {
    signedIn(fresh());
    server();
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { share: vi.fn(), canShare: () => true }));
    renderApp(`/claims/${CL}`);
    const a = await card('가나손해보험');
    // 개인 사용자는 본인이 등록한다(등록 화면 링크)
    expect(await screen.findByText(/본인의 팝빌 키를 등록하면/)).toBeTruthy();
    expect(screen.getByRole('link', { name: '팩스 키 등록하러 가기' })).toBeTruthy();
    expect(a.queryByRole('button', { name: '팩스로 보내기' })).toBeNull();
    expect(a.getByRole('button', { name: '팩스 앱으로 보내기' })).toBeTruthy();
  });

  it('팩스 키 미등록 안내: 개인은 본인, 조직 대표·관리자는 조직 키 등록, 조직 설계사는 조직장에게 요청', () => {
    expect(faxKeyMissingText('solo', true)).toMatch(/본인의 팝빌 키/);
    expect(faxKeyMissingText('org', true)).toMatch(/구성원 모두가/);
    expect(faxKeyMissingText('org', false)).toMatch(/조직장\(대표·관리자\)에게 등록을 요청/);
    for (const k of ['solo', 'org'])
      for (const c of [true, false]) expect(faxKeyMissingText(k, c)).toMatch(/팩스 앱\(모바일팩스 등\)으로 보내거나/);
  });

  it('팩스 앱으로 보내기: 접수 팩스 번호를 복사하고 PDF를 공유한다(모바일팩스 등은 API가 없어 공유 창으로 넘긴다)', async () => {
    signedIn(fresh());
    server();
    const share = vi.fn(async () => undefined);
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal(
      'navigator',
      Object.assign(Object.create(navigator), { share, canShare: () => true, clipboard: { writeText } }),
    );
    renderApp(`/claims/${CL}`);
    const a = await card('가나손해보험');
    fireEvent.click(await a.findByRole('button', { name: '팩스 앱으로 보내기' }));
    await waitFor(() => expect(share).toHaveBeenCalledOnce());
    expect(writeText).toHaveBeenCalledWith('02-1234-5678');
    const arg = (share.mock.calls[0] as unknown as [{ files: File[]; text?: string }])[0];
    expect(arg.files[0]!.type).toBe('application/pdf');
    expect(arg.text).toBe('02-1234-5678'); // 번호를 공유 본문으로 같이 넘긴다(받는 앱이 번호 칸에 채울 수 있게)
    expect(await screen.findByText(/팩스 앱에서 붙여 넣어 보낸 뒤/)).toBeTruthy();
  });

  it('결과 기록: 먼저 기록 → claim_not_sending 이면 transitionClaim(sending) → 다시 기록, requestNo 형식, 다음 대상은 전이 없이 기록', async () => {
    signedIn(fresh());
    const { s } = server();
    renderApp(`/claims/${CL}`);
    const a = await card('가나손해보험');
    fireEvent.click(await a.findByRole('button', { name: '결과 기록' }));
    expect(await a.findByText(/발송 기록됨 · 보낸 곳 02-1234-5678/)).toBeTruthy();
    expect(s.order).toEqual(['record:1', 'status:sending', 'record:1']);
    expect(s.requestNos[1]).toBe(s.requestNos[0]);
    expect(s.requestNos[0]).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(a.queryByRole('button', { name: '결과 기록' })).toBeNull();

    // 두 번째 대상(customer_issued): 번호 형식 검증, 이미 sending이라 전이 호출 없음
    const b = await card('다라생명');
    fireEvent.click(await b.findByRole('button', { name: '결과 기록' }));
    expect(await b.findByText(/번호는 숫자와|전화·팩스 번호 자릿수/)).toBeTruthy();
    expect(s.order).toEqual(['record:1', 'status:sending', 'record:1']);
    fireEvent.change(b.getByLabelText(/받은 팩스 번호/), { target: { value: '02-555-0000' } });
    fireEvent.click(b.getByRole('button', { name: '결과 기록' }));
    expect(await b.findByText(/발송 기록됨 · 보낸 곳 02-555-0000/)).toBeTruthy();
    expect(s.order).toEqual(['record:1', 'status:sending', 'record:1', 'record:2']);
    expect(s.requestNos[2]).not.toBe(s.requestNos[0]);
  });

  it('실패 기록 → 재시도 안내, 다시 기록할 수 있다', async () => {
    signedIn(fresh());
    const { s } = server({ status: 'sending' });
    renderApp(`/claims/${CL}`);
    const c = await card('마바화재');
    fireEvent.click(await c.findByLabelText('보내지 못했습니다(실패)'));
    fireEvent.click(c.getByRole('button', { name: '결과 기록' }));
    expect(await c.findByText(/실패로 기록했습니다\. 다시 보낸 뒤/)).toBeTruthy();
    expect(s.order).toEqual(['record:3']);
    expect(await c.findByText('발송 실패 기록')).toBeTruthy();
    expect(c.getByRole('button', { name: '결과 기록' })).toBeTruthy();
  });

  it('409 오류는 안내 문구로 보이고, 같은 내용으로 다시 누르면 같은 requestNo(멱등 재시도)', async () => {
    signedIn(fresh());
    const { s } = server({ fail: [409, 'claim_not_sending'] });
    renderApp(`/claims/${CL}`);
    const a = await card('가나손해보험');
    fireEvent.click(await a.findByRole('button', { name: '결과 기록' }));
    expect(await a.findByText(/청구 상태가 바뀌어 기록하지 못했습니다/)).toBeTruthy();
    // 첫 누름: 기록 → (claim_not_sending) 전이 → 기록 = 2건. 다시 누르면 이미 sending 이라 1건, 같은 requestNo
    expect(s.requestNos).toHaveLength(2);
    fireEvent.click(a.getByRole('button', { name: '결과 기록' }));
    await waitFor(() => expect(s.requestNos).toHaveLength(3));
    expect(s.requestNos[2]).toBe(s.requestNos[0]);
    // 내용이 바뀌면 새 키
    fireEvent.change(a.getByLabelText('메모(선택)'), { target: { value: '메모' } });
    fireEvent.click(a.getByRole('button', { name: '결과 기록' }));
    await waitFor(() => expect(s.requestNos).toHaveLength(4));
    expect(s.requestNos[3]).not.toBe(s.requestNos[0]);
  });

  it('L1: 같은 이름·크기의 다른 증빙 파일로 바꾸고 재시도하면 새로 업로드한다', async () => {
    signedIn(fresh());
    const { s } = server({ fail: [409, 'claim_not_sending'] });
    renderApp(`/claims/${CL}`);
    const a = await card('가나손해보험');
    const input = (await a.findByLabelText(/발송 증빙/)) as HTMLInputElement;
    const f = (c: string, t: number) => new File([c], 'proof.png', { type: 'image/png', lastModified: t });
    fireEvent.change(input, { target: { files: [f('aaaa', 1)] } });
    fireEvent.click(a.getByRole('button', { name: '결과 기록' }));
    await waitFor(() => expect(s.requestNos).toHaveLength(2)); // 기록 → 전이 → 기록
    expect(s.uploads).toBe(1);
    fireEvent.change(input, { target: { files: [f('bbbb', 2)] } });
    fireEvent.click(a.getByRole('button', { name: '결과 기록' }));
    await waitFor(() => expect(s.requestNos).toHaveLength(3));
    expect(s.uploads).toBe(2);
    expect(s.requestNos[2]).not.toBe(s.requestNos[0]); // 다른 증빙 선택은 새 요청 번호
  });

  it('올리는 사이 다른 증빙을 골라도 진행 중인 기록은 시작 때의 요청 번호로 끝난다', async () => {
    signedIn(fresh());
    const el = {} as { input: HTMLInputElement };
    const f = (c: string) => new File([c], 'proof.png', { type: 'image/png' });
    const { s } = server({ status: 'sending', onUpload: () => fireEvent.change(el.input, { target: { files: [f('bbbb')] } }) });
    renderApp(`/claims/${CL}`);
    const a = await card('가나손해보험');
    el.input = (await a.findByLabelText(/발송 증빙/)) as HTMLInputElement;
    fireEvent.change(el.input, { target: { files: [f('aaaa')] } });
    fireEvent.click(a.getByRole('button', { name: '결과 기록' }));
    await waitFor(() => expect(s.requestNos).toHaveLength(1));
    expect(s.requestNos[0]).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });

  it('팩스 자동 전송: 이 기기에서 푼 PDF 를 서버로(저장소·store 0), claim_not_sending 이면 전이 뒤 다시, 전송 중 안내', async () => {
    signedIn(fresh());
    const { s,api } = server({ autoFax: true });
    renderApp(`/claims/${CL}`);
    const a = await card('가나손해보험');
    fireEvent.click(await a.findByRole('button', { name: '팩스로 보내기' }));
    expect(await a.findByText(/팩스를 보내는 중입니다/)).toBeTruthy();
    expect(s.order).toEqual(['fax:1', 'status:sending', 'fax:1']);
    const requests = api.calls
      .filter((c) => c.key.includes('/fax?'))
      .map((c) => new URLSearchParams(c.key.split('?')[1]).get('requestNo'));
    expect(requests).toHaveLength(2);
    expect(requests[0]).toMatch(/^[A-Za-z0-9_-]{36}$/);
    expect(requests[1]).toBe(requests[0]);
    expect(Array.from(s.faxBytes[1]!)).toEqual(Array.from(PDF));
    expect(a.queryByRole('button', { name: '팩스로 보내기' })).toBeNull();
    expect(a.getByText('팩스 전송 중')).toBeTruthy();
    const { store } = await import('../src/state/store');
    expect(JSON.stringify(store.getState())).not.toContain('테스트 청구서 평문');
    expect(Object.keys(store.getState().api.mutations)).toEqual([]);
    expect(localStorage.length + sessionStorage.length).toBe(0);
    // 고정 팩스가 없는 보험사(customer_issued)에는 자동 전송 버튼이 없다
    expect((await card('다라생명')).queryByRole('button', { name: '팩스로 보내기' })).toBeNull();
  });

  it('팩스 자동 전송이 꺼져 있으면 버튼이 없다(직접 발송·결과 기록만)', async () => {
    signedIn(fresh());
    server();
    renderApp(`/claims/${CL}`);
    const a = await card('가나손해보험');
    expect(await a.findByRole('button', { name: '결과 기록' })).toBeTruthy();
    expect(a.queryByRole('button', { name: '팩스로 보내기' })).toBeNull();
  });

  it('담당 설계사가 아니면 PDF·기록 없이 안내만', async () => {
    signedIn(fresh());
    server({ owner: '99999999-9999-4999-8999-999999999999' });
    renderApp(`/claims/${CL}`);
    expect(await screen.findByText(/담당 설계사의 기기에서만/)).toBeTruthy();
    const a = await card('가나손해보험');
    expect(a.queryByRole('button', { name: '청구서 PDF 받기' })).toBeNull();
    expect(a.queryByRole('button', { name: '결과 기록' })).toBeNull();
  });
});

it('거절 응답을 받지 못해 재시도했을 때 실패로 끝난 팩스를 보냈다고 표시하지 않는다', async () => {
  signedIn(fresh());
  const { s } = server({ autoFax: true, replay: null, status: 'sending' });
  renderApp(`/claims/${CL}`);
  const a = await card('가나손해보험');
  fireEvent.click(await a.findByRole('button', { name: '팩스로 보내기' }));
  await waitFor(() => expect(s.targets[0]!.status).toBe('failed'));
  expect(await a.findByText('발송 실패 기록')).toBeTruthy();
  expect(screen.queryAllByText(/팩스 업체가 접수했습니다|팩스를 보냈습니다|팩스 전송이 완료됐습니다/)).toHaveLength(0);
});

it.each([506, 517])('결과 %i는 수신 확인 전까지 다시 전송하지 않는다', async (code) => {
  signedIn(fresh());
  server({ autoFax: true, replay: code, status: 'sending' });
  renderApp(`/claims/${CL}`);
  const a = await card('가나손해보험');
  fireEvent.click(await a.findByRole('button', { name: '팩스로 보내기' }));
  await a.findByText('수신 확인 필요');
  expect(a.queryByText(/팩스 전송 완료/)).toBeNull();
  expect(a.queryByRole('button', { name: '팩스로 보내기' })).toBeNull();
  fireEvent.click(a.getByRole('button', { name: '보험사에 미수신 확인함' }));
  expect(a.getByRole('button', { name: '팩스로 보내기' })).toBeTruthy();
});

it('이미 완료로 분류했던 수신 미확정 팩스는 성공이나 다시 기록할 수 있다는 안내를 보이지 않는다', async () => {
  signedIn(fresh());
  const { s } = server({ autoFax: true, status: 'sent' });
  const first = s.targets[0]!;
  first.status = 'delivered';
  first.tx.push({
    id: 'old',
    claimTargetId: TG[0]!,
    channel: 'popbill_fax',
    vendorResultCode: 506,
    requestNo: 'x',
    status: 'delivered',
    attempt: 1,
    receiverNumber: '0212345678',
    note: null,
    evidenceFileId: null,
    recordedAt: '2026-12-01T12:00:00Z',
  });
  renderApp('/claims/' + CL);
  const a = await card('가나손해보험');
  expect(await a.findByText('수신 확인 필요')).toBeTruthy();
  expect(a.queryByText(/팩스 전송 완료|성공으로 기록/)).toBeNull();
  expect(a.queryByRole('button', { name: '팩스로 보내기' })).toBeNull();
});
