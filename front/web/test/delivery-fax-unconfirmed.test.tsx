// @vitest-environment jsdom
// 다른 창에서 보낸 팩스가 수신 확인 필요(506·517)로 끝났는데 이 화면이 모르면 새로 보내지 않는다(같은 팩스 두 번 발송 방지)
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, configure, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { encryptBytesForRecipients, envelopeBytes, keystore } from '../src/platform/keystore';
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


it.each([506,517])('앞서 연 화면에서도 다른 창의 %i 미확정을 서버에서 다시 보고, 확인하기 전에는 보내지 않는다',async code=>{
  signedIn(fresh());
  const {s,api}=server({autoFax:true,status:'sending'});
  renderApp('/claims/'+CL);
  const a=await card('가나손해보험');
  const button=await a.findByRole('button',{name:'팩스로 보내기'});
  const t=s.targets[0]!;
  // 다른 탭에서 첫 요청을 보낸 뒤 작업자가 확인한 상태를 설정한다. 서버의 코드별 실제 처리 결과는 review-fax.test.ts에서 대조한다.
  const prior='00000000-0000-4000-8000-000000000003';
  t.status='failed';
  t.tx.push({id:'f0',claimTargetId:TG[0]!,channel:'popbill_fax',requestNo:prior,status:'failed',attempt:1,receiverNumber:'0212345678',note:null,evidenceFileId:null,vendorResultCode:code,recordedAt:'2026-12-17T00:00:00Z'});
  const offset=api.calls.length;
  expect(a.queryByRole('button',{name:'보험사에 미수신 확인함'})).toBeNull();
  fireEvent.click(button);
  expect(await a.findByRole('button',{name:'보험사에 미수신 확인함'})).toBeTruthy();
  expect(await screen.findByText(/먼저 보낸 팩스의 수신 여부/)).toBeTruthy();
  const keys=api.calls.slice(offset).map(c=>c.key);
  expect(keys).toContain('GET /v1/claims/'+CL+'/delivery');
  expect(keys.some(k=>k.includes('/fax?'))).toBe(false);
  expect(s.faxBytes).toHaveLength(0);
  // 보험사에 미수신을 확인하면 새 요청으로 보낸다
  fireEvent.click(a.getByRole('button',{name:'보험사에 미수신 확인함'}));
  fireEvent.click(await a.findByRole('button',{name:'팩스로 보내기'}));
  await waitFor(()=>expect(s.faxBytes).toHaveLength(1));
  const sent=api.calls.find(c=>c.key.includes('/fax?'))!.key;
  expect(new URLSearchParams(sent.split('?')[1]).get('requestNo')).not.toBe(prior);
  expect(t.tx.at(-1)!.attempt).toBe(2);
});
