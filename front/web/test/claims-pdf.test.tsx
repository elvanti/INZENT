// @vitest-environment jsdom
// D-053 T2-4(FN-040): 브라우저 청구 PDF 조립. 상세 화면 "청구서 PDF 만들기" → 이 기기에서 복호화(민감 값·서명·첨부) → front/pdf 조립
// → 새 DEK 암호화 → 문서 등록·업로드 → document_ready. 서버로 간 모든 요청 본문(JSON·바이너리)에 평문 값·평문 PDF가 0이고,
// 올라간 암호문은 이 기기 키로 풀면 보험사별 PDF(해시·쪽 수 일치)다. store(RTK 캐시·mutations)에도 평문이 없다.
import 'fake-indexeddb/auto';
import { findTemplate } from '../src/features/claims/model/templates';
import { blankForm, countPdfPages } from '@yuzu/pdf';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, configure, fireEvent, screen } from '@testing-library/react';
import {
  createFieldCrypto,
  encryptBytesForRecipients,
  encryptFieldsForRecipients,
  envelopeBytes,
  keystore,
  sha256Hex,
  type DataKeyBundle,
} from '../src/platform/keystore';
import type { ClaimDetail } from '../src/features/claims/model/types';
import { store } from '../src/state/store';
import { ME, T1, fakeApi, renderApp, signedIn } from './app-harness';
import { readFileSync } from 'node:fs';
import * as baseOverlay from '../src/features/claims/pdf/baseOverlay';

// 원본 양식 오버레이 입력을 확인하려고 감싼다(동작은 그대로)
vi.mock('../src/features/claims/pdf/baseOverlay', async (orig) => {
  const m = await orig<typeof import('../src/features/claims/pdf/baseOverlay')>();
  return { ...m, buildBaseOverlay: vi.fn(m.buildBaseOverlay) };
});

configure({ asyncUtilTimeout: 30_000 });
vi.setConfig({ testTimeout: 90_000 });

const USER = '33333333-3333-4333-8333-333333333333';
const DEV = '44444444-4444-4444-8444-444444444444';
const CL = '77777777-7777-4777-8777-777777777777';
const SIG = '88888888-8888-4888-8888-888888888888';
const SIG2 = '88888888-8888-4888-8888-888888888889';
const F = { sig: 'f0000000-0000-4000-8000-000000000001', png: 'f0000000-0000-4000-8000-000000000002', pdf: 'f0000000-0000-4000-8000-000000000003' };
const D = ['d0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002'];
const DIAG = '슬개골탈구삼기';
const NOTE = '좌측무릎수술진행';
const FONT = new Uint8Array(readFileSync('front/pdf/test/fixtures/NotoSansKR-fixture.ttf'));
const PNG1 = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
);
const PLAIN = { claim_type: 'new', pet_name: '초코', pet_accident_type: 'disease', claim_collateral: ['medical_expense'] };
const fresh = () => ({
  ...ME(T1),
  security: { totpEnabled: true, keySetupDoneAt: 'x', sessionDeviceId: DEV, mfaAt: Math.floor(Date.now() / 1000) },
});
const claim = (over = {}) => ({
  id: CL, claimNo: 7, line: 'pet', status: 'signed', tab: null, insuredName: '홍길동', insuredCustomerId: null, ownerUserId: USER, targetCount: 2,
  updatedAt: '2026-11-23T00:00:00Z', templateId: 't', templateVersion: 2, signMode: 'in_person', source: 'planner', reclaimOfId: null, accidentType: 'disease', accidentDate: null,
  values: PLAIN, hasSensitiveValues: true, memo: null, version: 5,
  targets: [
    { seq: 1, insurerId: 1, insurerName: '가나손해보험', faxNumber: null, isGroupInsurance: false, status: 'pending' },
    { seq: 2, insurerId: 2, insurerName: '다라손해보험', faxNumber: null, isGroupInsurance: true, status: 'pending' },
  ],
  ...over,
});
/** flow에 직접 넘길 화면 청구(테스트 픽스처 → 생성 타입) */
const asClaim = () => claim() as unknown as ClaimDetail;
const wrapOf = (k: DataKeyBundle) => ({ dataKeyId: k.id, alg: k.wraps[0]!.alg, enc: k.wraps[0]!.enc, wrappedDek: k.wraps[0]!.wrappedDek });
const latin1 = (b: Uint8Array) => Array.from(b, (x) => String.fromCharCode(x)).join('');

let publicKey: string;
let seed: {
  values: { valuesEnc: string; wraps: ReturnType<typeof wrapOf>[]; hash: string };
  files: Record<string, { cipher: Uint8Array; key: ReturnType<typeof wrapOf> }>;
  attPdf: Uint8Array;
};

beforeEach(async () => {
  const k = await keystore.generate();
  publicKey = k.publicKey;
  await keystore.save({ userId: USER, deviceId: DEV, alg: 'hpke-p256-sha256-aes256gcm', keyPair: k.keyPair });
  const ctx = { tenantId: T1, generation: 1, recipients: [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm', publicKey }] };
  const v = await encryptFieldsForRecipients(ctx, [{ fieldTypeId: 5, plaintext: JSON.stringify({ diagnosis: DIAG, treatment_detail: NOTE }) }]);
  const attPdf = await blankForm(2);
  const files: typeof seed.files = {};
  for (const [id, bytes] of [[F.sig, PNG1], [F.png, PNG1], [F.pdf, attPdf]] as const) {
    const e = await encryptBytesForRecipients(ctx, [{ fieldTypeId: 7, bytes }]);
    files[id] = { cipher: envelopeBytes(e.envelopes[0]!), key: wrapOf(e.dataKey) };
  }
  seed = { values: { valuesEnc: v.envelopes[0]!, wraps: [wrapOf(v.dataKey)], hash: await sha256Hex(envelopeBytes(v.envelopes[0]!)) }, files, attPdf };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type DocsBody = { dataKey: DataKeyBundle; expectedVersion?: number; documents: { targetSeq: number; kind: string; cipherBytes: number; sizeBytes: number; sha256Cipher: string; pdfSha256: string; pageCount: number; commitmentVerified?: boolean }[] };

type Sig = { id: string; commitmentSha256?: string | null };
/** 서버 역할 + 모든 요청 본문(바이너리 포함) 원문 수집. state.claim을 바꾸면 이후 GET 청구 응답이 바뀐다(다른 기기의 변경 흉내) */
function server(
  opts: {
    claim?: object;
    commitment?: string | null;
    /** sensitive-values의 서명(commitment 생략 = 지금 암호문 해시) */
    sensSigs?: Sig[];
    /** listSignatures의 살아 있는 서명 id */
    listSigs?: string[];
    totalPages?: number;
    readyStatus?: [number, unknown];
    /** 추가 서버 경로(원본 양식 배치·PDF·당사자 등) */
    extra?: Record<string, (b: unknown, init: RequestInit) => [number, unknown]>;
  } = {},
) {
  let ready = false;
  const state = { claim: { ...opts.claim } as object };
  const uploads: Record<string, Uint8Array> = {};
  const docs: DocsBody[] = [];
  const readyBodies: unknown[] = [];
  const sensSigs = opts.sensSigs ?? [{ id: SIG, commitmentSha256: opts.commitment }];
  const routes = {
    ['GET /v1/claims/' + CL + '/parties']: () => [200, { roles: [], items: [], revision: 'r', editable: false }],
    [`GET /v1/claims/${CL}`]: () => [200, claim({ ...state.claim, ...(ready ? { status: 'document_ready' } : {}) })],
    [`GET /v1/claims/${CL}/signatures`]: () => [200, {
      items: (opts.listSigs ?? [SIG]).map((id) => ({ id, partyRole: 'insured', signerName: '홍길동', method: 'in_person', imageFileId: F.sig, signedAt: '2026-11-23T00:00:00Z', invalidatedAt: null })),
    }],
    [`GET /v1/claims/${CL}/attachments`]: () => [200, {
      items: [
        { id: 'a2', fileId: F.pdf, kind: 'document', pageOrder: 2, imageMode: 'original', pageCount: 2, uploadedBy: USER },
        { id: 'a1', fileId: F.png, kind: 'document', pageOrder: 1, imageMode: 'original', pageCount: 1, uploadedBy: USER },
      ],
      totalPages: opts.totalPages ?? 3,
    }],
    [`GET /v1/claims/${CL}/sensitive-values`]: () => [200, {
      valuesEnc: seed.values.valuesEnc,
      wraps: seed.values.wraps,
      signatures: sensSigs.map((x) => ({ id: x.id, commitmentSha256: x.commitmentSha256 === undefined ? seed.values.hash : x.commitmentSha256 })),
    }],
    ...Object.fromEntries(Object.entries(seed.files).flatMap(([id, f]) => [
      [`GET /v1/files/${id}/key`, () => [200, f.key]],
      [`GET /v1/files/${id}/content`, () => [200, f.cipher]],
    ])),
    'GET /fonts/claim-ko.ttf': () => [200, FONT],
    [`GET /v1/recipient-keys?ownerUserId=${USER}`]: () => [200, { ownerUserId: USER, generation: 1, keys: [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm', publicKey }] }],
    [`POST /v1/claims/${CL}/documents`]: (b: unknown) => {
      docs.push(b as DocsBody);
      const n = docs.length - 1;
      return [201, { items: [{ documentId: `doc${n}`, fileId: D[n]!, targetSeq: docs[n]!.documents[0]!.targetSeq, uploadPath: `/v1/files/${D[n]}/content` }] }];
    },
    ...Object.fromEntries(D.map((id) => [`PUT /v1/files/${id}/content`, (_b: unknown, init: RequestInit) => ((uploads[id] = new Uint8Array(init.body as ArrayBuffer)), [204, null])])),
    [`POST /v1/claims/${CL}/document-ready`]: (b: unknown) => (readyBodies.push(b), opts.readyStatus ?? ((ready = true), [200, { status: 'document_ready' }])),
    ...opts.extra,
  } as Record<string, (b: unknown, init: RequestInit) => [number, unknown]>;
  const api = fakeApi(routes);
  // 원문 수집: fakeApi 앞에서 모든 요청 본문을 바이트로 남긴다
  const raw: { key: string; bytes: Uint8Array }[] = [];
  const inner = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    if (input instanceof Request && !['GET', 'HEAD'].includes(input.method))
      raw.push({ key: `${input.method} ${input.url}`, bytes: new Uint8Array(await input.clone().arrayBuffer()) });
    return inner(input, init);
  });
  return { api, raw, uploads, docs, readyBodies, state };
}
const path = (k: string) => k.replace(/^(\w+) https?:\/\/[^/]+/, '$1 ');
const click = async () => fireEvent.click(await screen.findByRole('button', { name: '청구서 PDF 만들기' }));

/** 파일 하나를 다른 평문으로 다시 봉인(서버 저장본 교체) */
async function reseal(id: string, bytes: Uint8Array) {
  const e = await encryptBytesForRecipients({ tenantId: T1, generation: 1, recipients: [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm', publicKey }] }, [{ fieldTypeId: 7, bytes }]);
  seed.files[id] = { cipher: envelopeBytes(e.envelopes[0]!), key: wrapOf(e.dataKey) };
}

const decrypt = (cipher: Uint8Array, k: DataKeyBundle) =>
  createFieldCrypto(keystore.forUser(USER)).decryptField({
    tenantId: T1,
    fieldType: 'file',
    envelope: cipher,
    wrap: { dataKeyId: k.id, deviceKeyId: DEV, alg: k.wraps[0]!.alg, enc: envelopeBytes(k.wraps[0]!.enc), wrappedDek: envelopeBytes(k.wraps[0]!.wrappedDek) },
  });

describe('청구서 PDF 만들기(서명 완료 청구)', () => {
  it('보험사별 PDF를 이 기기에서 조립·암호화해 올리고 document_ready — 요청 본문 전부에 평문 값·평문 PDF 0, store에도 0', async () => {
    signedIn(fresh());
    const s = server();
    renderApp(`/claims/${CL}`);
    fireEvent.click(await screen.findByRole('button', { name: '청구서 PDF 만들기' }));
    expect(await screen.findByText(/청구서 2부를 만들어 암호화해 저장했습니다/)).toBeTruthy();

    // 서버로 간 것: 보험사마다 문서 등록(JSON, 새 DEK) + 암호문 업로드, 마지막에 document-ready(모두 version 대조)
    expect(s.raw.map((r) => path(r.key))).toEqual([
      `POST /v1/claims/${CL}/documents`,
      `PUT /v1/files/${D[0]}/content`,
      `POST /v1/claims/${CL}/documents`,
      `PUT /v1/files/${D[1]}/content`,
      `POST /v1/claims/${CL}/document-ready`,
    ]);
    expect(s.docs.map((d) => d.expectedVersion)).toEqual([5, 5]);
    expect(s.readyBodies).toEqual([{ expectedVersion: 5 }]);
    const secrets = [DIAG, NOTE, '%PDF', latin1(PNG1.subarray(0, 8))];
    for (const r of s.raw) {
      const text = `${latin1(r.bytes)}\n${new TextDecoder().decode(r.bytes)}`;
      for (const x of secrets) expect(text).not.toContain(x);
    }
    // 올라간 암호문 = 등록한 크기·해시, 이 기기 키로 풀면 PDF(평문 해시·쪽 수 일치: 청구서 1 + PNG 1 + PDF 2)
    expect(s.docs.map((x) => x.documents.map((d) => [d.targetSeq, d.kind, d.commitmentVerified]))).toEqual([
      [[1, 'fax_bundle', true]],
      [[2, 'fax_bundle', true]],
    ]);
    expect(s.docs[0]!.dataKey.id).not.toBe(s.docs[1]!.dataKey.id);
    for (const [i, x] of s.docs.entries()) {
      const d = x.documents[0]!;
      expect(x.dataKey.wraps).toHaveLength(1);
      const cipher = s.uploads[D[i]!]!;
      expect(cipher.length).toBe(d.cipherBytes);
      expect(await sha256Hex(cipher)).toBe(d.sha256Cipher);
      const plain = await decrypt(cipher, x.dataKey);
      expect(latin1(plain.subarray(0, 5))).toBe('%PDF-');
      expect(plain.length).toBe(d.sizeBytes);
      expect(await sha256Hex(plain)).toBe(d.pdfSha256);
      expect(d.pageCount).toBe(4);
    }
    // 보험사마다 다른 문서(수신처 표시)
    expect(s.docs[0]!.documents[0]!.pdfSha256).not.toBe(s.docs[1]!.documents[0]!.pdfSha256);
    // store: 평문 0, mutations 0
    const st = store.getState();
    expect(Object.keys(st.api.mutations)).toEqual([]);
    const dump = JSON.stringify(st);
    for (const x of [DIAG, NOTE, 'JVBERi0']) expect(dump).not.toContain(x); // JVBERi0 = base64('%PDF-')
    // 상태 반영(document_ready 다시 받기)
    expect(await screen.findByText('청구서 준비')).toBeTruthy();
    // 스냅숏만 읽는다(0024 검토 M1): 청구·서명·첨부·민감 값(values_enc)·그 파일들과 키 수신자뿐. 고객·계약 등 원본 레코드 조회 0.
    // 첨부 행은 쓰지 않는다(추가·삭제·순서 변경 0 → 0024의 첨부 변경 서명 무효화와 무관)
    const ALLOWED = [
      new RegExp(`^GET /v1/claims/${CL}(/(signatures|attachments|sensitive-values))?$`),
      /^GET \/v1\/files\/[0-9a-f-]+\/(key|content)$/,
      /^GET \/fonts\/claim-ko\.ttf$/,
      new RegExp(`^GET /v1/recipient-keys\\?ownerUserId=${USER}$`),
      new RegExp(`^POST /v1/claims/${CL}/(documents|document-ready)$`),
      /^PUT \/v1\/files\/d0000000-[0-9a-f-]+\/content$/,
      // document_ready 뒤 나타나는 수동 발송 화면(T2-5)의 읽기(전달 현황·보험사 마스터). 조립 흐름의 요청이 아니다
      new RegExp(`^GET /v1/claims/${CL}/delivery$`),
      /^GET \/v1\/insurers\?line=pet$/,
      // 청구 상세의 서명 링크 목록(링크 만료·기록 표시). 조립 흐름의 요청이 아니다
      new RegExp(`^GET /v1/claims/${CL}/signing-links$`),
      // 필수 서명자와 동일인 지정을 확인하는 청구 당사자 스냅숏
      new RegExp(`^GET /v1/claims/${CL}/parties$`),
      // 청구 상세의 재입력 표시 읽기(FN-057 파일 재입력 배지). 조립 흐름의 요청이 아니다
      new RegExp(`^GET /v1/sensitive-reentries\\?entityType=claim&entityId=${CL}$`),
    ];
    const keys = s.api.calls.map((c) => c.key);
    expect(keys.filter((k) => !ALLOWED.some((r) => r.test(k)))).toEqual([]);
    expect(keys.some((k) => /customers|policies|relations|consents/.test(k))).toBe(false);
  });

  it.each([
    ['서명 0건', { sensSigs: [], listSigs: [] }],
    ['commitment null(값은 있음)', { commitment: null }],
    ['서명 2건 중 1건 불일치', { sensSigs: [{ id: SIG }, { id: SIG2, commitmentSha256: 'ab'.repeat(32) }], listSigs: [SIG, SIG2] }],
  ])('비대면: %s이면 만들지 않는다(서버 쓰기 0)', async (_n, o) => {
    signedIn(fresh());
    const s = server({ claim: { signMode: 'untact' }, ...o });
    renderApp(`/claims/${CL}`);
    await click();
    expect(await screen.findByText(/서명한 뒤 청구 내용이 바뀌어/)).toBeTruthy();
    expect(s.raw).toEqual([]);
  });

  it('M1: 화면을 연 뒤 서버의 청구가 바뀌면(version) 새로 받아 화면을 갱신하고 중단, signed가 아니면 중단', async () => {
    signedIn(fresh());
    const s = server();
    renderApp(`/claims/${CL}`);
    await screen.findByRole('heading', { name: '홍길동 #7' });
    s.state.claim = {
      version: 9,
      insuredName: '김새값',
      targets: [{ seq: 1, insurerId: 3, insurerName: '바뀐보험', faxNumber: null, isGroupInsurance: false, status: 'pending' }],
    };
    await click();
    expect(await screen.findByText(/청구가 바뀌었습니다/)).toBeTruthy();
    expect(await screen.findByRole('heading', { name: '김새값 #7' })).toBeTruthy(); // 새 스냅숏이 화면에도 반영
    expect(s.raw).toEqual([]);
    expect(s.api.calls.some((c) => c.key.includes('sensitive-values') || c.key.includes('/files/'))).toBe(false);
    cleanup();
    vi.unstubAllGlobals();
    signedIn(fresh());
    const s2 = server();
    renderApp(`/claims/${CL}`);
    await screen.findByRole('heading', { name: '홍길동 #7' });
    s2.state.claim = { status: 'draft' };
    await click();
    expect(await screen.findByText(/서명이 끝난 청구만/)).toBeTruthy();
    expect(s2.raw).toEqual([]);
  });

  it('L3: 대조한 서명(sensitive-values)과 넣을 서명(listSignatures) id가 다르면 중단', async () => {
    signedIn(fresh());
    const s = server({ listSigs: [SIG, SIG2] });
    renderApp(`/claims/${CL}`);
    await click();
    expect(await screen.findByText(/서명 목록이 바뀌었습니다/)).toBeTruthy();
    expect(s.raw).toEqual([]);
  });

  it('L2: 첨부 쪽 수가 상한을 넘으면 복호화 전에 중단(파일·민감 값 요청 0)', async () => {
    signedIn(fresh());
    const s = server({ totalPages: 200 });
    renderApp(`/claims/${CL}`);
    await click();
    expect(await screen.findByText(/첨부가 200쪽이라 청구서가 200쪽을 넘습니다/)).toBeTruthy();
    expect(s.api.calls.some((c) => c.key.includes('/files/') || c.key.includes('sensitive-values'))).toBe(false);
    expect(s.raw).toEqual([]);
  });

  it('L2: 서명 PNG 치수가 상한을 넘으면(IHDR 검사, 디코드 전) 중단', async () => {
    const big = new Uint8Array(33);
    big.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
    new DataView(big.buffer).setUint32(16, 30000);
    new DataView(big.buffer).setUint32(20, 30000);
    await reseal(F.sig, big);
    signedIn(fresh());
    const s = server();
    renderApp(`/claims/${CL}`);
    await click();
    expect(await screen.findByText(/서명 이미지가 너무 크거나 올바르지 않습니다/)).toBeTruthy();
    expect(s.raw).toEqual([]);
  });

  it('L4: 칸 넘침·쪽 상한·바이트 상한이면 중단하고 문서를 등록하지 않는다', async () => {
    const { generateClaimDocuments } = await import('../src/features/claims/pdf/flow');
    const loadFont = async () => FONT;
    signedIn(fresh());
    // 칸 넘침: 한 칸이 한 쪽을 넘는 값(서버 스냅숏의 값)
    let s = server({ claim: { values: { ...PLAIN, pet_name: '가나다라마바사아자차 '.repeat(1500) } } });
    await expect(store.dispatch(generateClaimDocuments(asClaim(), { loadFont }))).rejects.toThrow(/칸을 넘는 항목이 있어.*이름/);
    expect(s.raw).toEqual([]);
    vi.unstubAllGlobals();
    // 조립 뒤 쪽 상한(청구서 1 + 첨부 3 = 4쪽 > 3, 사전 판정은 신고 1쪽이라 통과)
    s = server({ totalPages: 1 });
    await expect(store.dispatch(generateClaimDocuments(asClaim(), { loadFont, maxPages: 3 }))).rejects.toThrow(/3쪽을 넘습니다\(4쪽\)/);
    expect(s.raw).toEqual([]);
    vi.unstubAllGlobals();
    // 암호문 바이트 상한
    s = server();
    await expect(store.dispatch(generateClaimDocuments(asClaim(), { loadFont, maxBytes: 1000 }))).rejects.toThrow(/MB를 넘습니다/);
    expect(s.raw).toEqual([]);
  });

  it('원본 양식(배치 + 서버의 원본 PDF)이 있는 대상은 원본 위에, 없는 대상은 자체 서식으로', async () => {
    const { generateClaimDocuments } = await import('../src/features/claims/pdf/flow');
    signedIn(fresh());
    const basePdf = await blankForm(3);
    const t1 = { seq: 1, insurerId: 1, insurerName: '가나손해보험', faxNumber: null, isGroupInsurance: false, status: 'pending', formLayoutId: 'L1' };
    const t2 = { seq: 2, insurerId: 2, insurerName: '다라손해보험', faxNumber: null, isGroupInsurance: true, status: 'pending', formLayoutId: null };
    const s = server({
      claim: { targets: [t1, t2] },
      extra: {
        'GET /v1/claim-form-layouts/L1': () => [200, {
          id: 'L1',
          basePdfAvailable: true,
          fieldMap: [
            { source: 'party.insured.name', kind: 'text', page: 1, x: 100, y: 700 },
            { source: 'field.pet_name', kind: 'text', page: 1, x: 100, y: 680 },
            { source: 'party.insured.signature', kind: 'signature', page: 3, x: 400, y: 100, w: 60 },
          ],
        }],
        'GET /v1/claim-form-layouts/L1/pdf': () => [200, basePdf],
        [`GET /v1/claims/${CL}/parties`]: () => [200, { roles: [], items: [{ role: 'insured', sameAsRole: null, customerId: null, name: '홍길동', phone: null, relationCode: null, jobText: null, workplace: null, address: null }], revision: 'r', editable: false }],
      },
    });
    await store.dispatch(generateClaimDocuments(asClaim(), { loadFont: async () => FONT }));
    // 원본 3쪽 + 첨부 3쪽 = 6, 자체 서식 1쪽 + 첨부 3쪽 = 4
    expect(s.docs.map((d) => [d.documents[0]!.targetSeq, d.documents[0]!.pageCount])).toEqual([[1, 6], [2, 4]]);
    // 청구의 사고 유형·사고일이 원본 양식 오버레이로 넘어간다(claim.accident_type 체크칸, 사고일 대체)
    expect(baseOverlay.buildBaseOverlay).toHaveBeenCalledWith(
      expect.objectContaining({ accidentType: 'disease', accidentDate: null }),
    );
  });

  it('서버가 document_ready를 거부하면(대상 묶음 문서 없음 409) 안내하고 상태는 그대로', async () => {
    signedIn(fresh());
    server({ readyStatus: [409, { error: { code: 'documents_missing', message: '모든 보험사에 전송 묶음 문서가 있어야 합니다.' } }] });
    renderApp(`/claims/${CL}`);
    fireEvent.click(await screen.findByRole('button', { name: '청구서 PDF 만들기' }));
    expect(await screen.findByText('모든 보험사에 전송 묶음 문서가 있어야 합니다.')).toBeTruthy();
    expect(screen.getByRole('button', { name: '청구서 PDF 만들기' })).toBeTruthy();
  });

  it('로그인한 지 5분이 지나도 본인 확인 창 없이 바로 만든다(2026-12-15 사용자 결정)', async () => {
    signedIn({ ...fresh(), security: { ...fresh().security, mfaAt: Math.floor(Date.now() / 1000) - 60 * 60 } });
    server();
    renderApp(`/claims/${CL}`);
    await click();
    expect(await screen.findByText(/청구서 2부를 만들어 암호화해 저장했습니다/)).toBeTruthy();
    expect(screen.queryByText(/인증 앱의 6자리 코드/)).toBeNull();
  });

  it('담당 설계사가 아니거나 기기 키가 없으면 버튼 대신 안내, 서명 전 청구에는 패널 없음', async () => {
    signedIn(fresh());
    server({ claim: { ownerUserId: '99999999-9999-4999-8999-999999999999' } });
    renderApp(`/claims/${CL}`);
    expect(await screen.findByText(/담당 설계사만 청구서를 만들 수 있습니다/)).toBeTruthy();
    cleanup();
    vi.unstubAllGlobals();
    signedIn({ ...fresh(), security: { ...fresh().security, sessionDeviceId: null } });
    server();
    renderApp(`/claims/${CL}`);
    expect(await screen.findByText(/이 기기의 암호 키 등록이 필요합니다/)).toBeTruthy();
    cleanup();
    vi.unstubAllGlobals();
    signedIn(fresh());
    server({ claim: { status: 'draft' } });
    renderApp(`/claims/${CL}`);
    expect(await screen.findByRole('heading', { name: '홍길동 #7' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: '청구서 PDF' })).toBeNull();
  });

  it('번들에 없는 templateVersion이면 폴백 없이 새로고침 안내로 중단한다', async () => {
    const { generateClaimDocuments } = await import('../src/features/claims/pdf/flow');
    signedIn(fresh());
    const s = server({ claim: { templateVersion: 99 } });
    await expect(store.dispatch(generateClaimDocuments(asClaim(), { loadFont: async () => FONT }))).rejects.toThrow(
      '새 버전 양식입니다. 화면을 새로고침해 주세요.',
    );
    expect(s.raw).toEqual([]);
  });
});

it('별도 수익자가 서명하지 않은 기존 완료 청구는 문서 등록 전에 막고 재서명을 안내한다', async () => {
  signedIn(fresh());
  const path = '/v1/claims/' + CL;
  const s = server({
    claim: {
      line: 'life',
      templateVersion: 2,
      values: { beneficiary_relation: 'spouse', accident_detail_mode: 'attached' },
      hasSensitiveValues: false,
    },
    extra: {
      ['GET ' + path + '/sensitive-values']: () => [
        200,
        { valuesEnc: null, wraps: [], signatures: [{ id: SIG, commitmentSha256: null }] },
      ],
      ['GET ' + path + '/parties']: () => [
        200,
        {
          roles: [],
          items: [
            { role: 'insured', name: '가상피보험', sameAsRole: null },
            { role: 'beneficiary', name: '가상수익자', sameAsRole: null },
            { role: 'claimant', sameAsRole: 'insured' },
          ],
          revision: 'r',
          editable: false,
        },
      ],
    },
  });
  renderApp('/claims/' + CL);
  await click();
  expect(await screen.findByText(/필수 당사자 서명을 확인할 수 없습니다/)).toBeTruthy();
  expect(screen.getByRole('button', { name: '작성 중으로 돌아가기' })).toBeTruthy();
  expect(s.raw).toEqual([]);
});

it('DB 전용 양식의 두 번째 보험사만 표가 부족하면 등록 전에 확인하고 해당 원본 뒤에만 별지를 더한다', async () => {
  signedIn(fresh());
  const pdf = await blankForm(1);
  const targets = claim().targets.map((target, i) => ({ ...target, formLayoutId: i === 1 ? 'L2' : null }));
  const templateSchema = { ...findTemplate('dental', 1)!.template, version: 19, title: '서버 전용 치과 확인서' };
  const s = server({
    claim: {
      line: 'dental',
      templateVersion: 19,
      templateSchema,
      values: {
        first_visit_date: '2026-11-01',
        onset_cause: 'injury',
        treatments: [
          { category: 'crown', tooth_no: '16' },
          { category: 'tmj', tooth_no: '17', detail: '가상치료' },
          { category: 'crown', tooth_no: '18' },
        ],
      },
      hasSensitiveValues: false,
      targets,
    },
    listSigs: [],
    extra: {
      ['GET /v1/claims/' + CL + '/sensitive-values']: () => [200, { valuesEnc: null, wraps: [], signatures: [] }],
      'GET /v1/claim-form-layouts/L2': () => [
        200,
        {
          id: 'L2',
          basePdfAvailable: true,
          fieldMap: [
            {
              kind: 'table',
              source: 'field.treatments',
              page: 1,
              rows: [600],
              match: { key: 'category', in: ['crown'] },
              columns: [{ key: 'tooth_no', x: 100 }],
            },
          ],
        },
      ],
      'GET /v1/claim-form-layouts/L2/pdf': () => [200, pdf],
    },
  });
  renderApp('/claims/' + CL);
  await click();
  expect(await screen.findByText(/다라손해보험 · 치료 내역 2번째 행 .*맞는 표 없음/)).toBeTruthy();
  expect(screen.getByText(/치료 내역 3번째 행 .*표에 빈 줄 부족/)).toBeTruthy();
  expect(s.raw).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: '별지를 추가해 PDF 만들기' }));
  expect(await screen.findByText(/청구서 2부를 만들어 암호화해 저장했습니다/)).toBeTruthy();
  expect(s.docs.map((d) => d.documents[0]!.pageCount)).toEqual([4, 5]);
  const plain = await decrypt(s.uploads[D[1]!]!, s.docs[1]!.dataKey);
  expect(await countPdfPages(plain)).toBe(5);
  expect(s.readyBodies).toEqual([{ expectedVersion: 5 }]);
});
