// @vitest-environment jsdom
// D-053 T2-4(FN-040): 브라우저 청구 PDF 조립. 상세 화면 "청구서 PDF 만들기" → 이 기기에서 복호화(민감 값·서명·첨부) → front/pdf 조립
// → 새 DEK 암호화 → 문서 등록·업로드 → document_ready. 서버로 간 모든 요청 본문(JSON·바이너리)에 평문 값·평문 PDF가 0이고,
// 올라간 암호문은 이 기기 키로 풀면 보험사별 PDF(해시·쪽 수 일치)다. store(RTK 캐시·mutations)에도 평문이 없다.
import 'fake-indexeddb/auto';
import { blankForm } from '@bozone/pdf';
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
import { store } from '../src/state/store';
import { ME, T1, fakeApi, renderApp, signedIn } from './app-harness';
import { readFileSync } from 'node:fs';

configure({ asyncUtilTimeout: 30_000 });
vi.setConfig({ testTimeout: 90_000 });

const USER = '33333333-3333-4333-8333-333333333333';
const DEV = '44444444-4444-4444-8444-444444444444';
const CL = '77777777-7777-4777-8777-777777777777';
const SIG = '88888888-8888-4888-8888-888888888888';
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
  updatedAt: '2026-11-23T00:00:00Z', templateId: 't', signMode: 'in_person', source: 'planner', reclaimOfId: null, accidentType: 'disease', accidentDate: null,
  values: PLAIN, hasSensitiveValues: true, memo: null, version: 5,
  targets: [
    { seq: 1, insurerId: 1, insurerName: '가나손해보험', faxNumber: null, isGroupInsurance: false, status: 'pending' },
    { seq: 2, insurerId: 2, insurerName: '다라손해보험', faxNumber: null, isGroupInsurance: true, status: 'pending' },
  ],
  ...over,
});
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

type DocsBody = { dataKey: DataKeyBundle; documents: { targetSeq: number; kind: string; cipherBytes: number; sizeBytes: number; sha256Cipher: string; pdfSha256: string; pageCount: number; commitmentVerified?: boolean }[] };

/** 서버 역할 + 모든 요청 본문(바이너리 포함) 원문 수집 */
function server(opts: { claim?: object; commitment?: string | null; readyStatus?: [number, unknown] } = {}) {
  let ready = false;
  const uploads: Record<string, Uint8Array> = {};
  let docs: DocsBody | null = null;
  const routes = {
    [`GET /v1/claims/${CL}`]: () => [200, claim({ ...opts.claim, ...(ready ? { status: 'document_ready' } : {}) })],
    [`GET /v1/claims/${CL}/signatures`]: () => [200, { items: [{ id: SIG, partyRole: 'insured', signerName: '홍길동', method: 'in_person', imageFileId: F.sig, signedAt: '2026-11-23T00:00:00Z', invalidatedAt: null }] }],
    [`GET /v1/claims/${CL}/attachments`]: () => [200, {
      items: [
        { id: 'a2', fileId: F.pdf, kind: 'document', pageOrder: 2, imageMode: 'original', pageCount: 2, uploadedBy: USER },
        { id: 'a1', fileId: F.png, kind: 'document', pageOrder: 1, imageMode: 'original', pageCount: 1, uploadedBy: USER },
      ],
      totalPages: 3,
    }],
    [`GET /v1/claims/${CL}/sensitive-values`]: () => [200, { valuesEnc: seed.values.valuesEnc, wraps: seed.values.wraps, signatures: [{ id: SIG, commitmentSha256: opts.commitment === undefined ? seed.values.hash : opts.commitment }] }],
    ...Object.fromEntries(Object.entries(seed.files).flatMap(([id, f]) => [
      [`GET /v1/files/${id}/key`, () => [200, f.key]],
      [`GET /v1/files/${id}/content`, () => [200, f.cipher]],
    ])),
    'GET /fonts/claim-ko.ttf': () => [200, FONT],
    [`GET /v1/recipient-keys?ownerUserId=${USER}`]: () => [200, { ownerUserId: USER, generation: 1, keys: [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm', publicKey }] }],
    [`POST /v1/claims/${CL}/documents`]: (b: unknown) => ((docs = b as DocsBody), [201, { items: docs.documents.map((d, i) => ({ documentId: `doc${i}`, fileId: D[i]!, targetSeq: d.targetSeq, uploadPath: `/v1/files/${D[i]}/content` })) }]),
    ...Object.fromEntries(D.map((id) => [`PUT /v1/files/${id}/content`, (_b: unknown, init: RequestInit) => ((uploads[id] = new Uint8Array(init.body as ArrayBuffer)), [204, null])])),
    [`POST /v1/claims/${CL}/document-ready`]: () => opts.readyStatus ?? ((ready = true), [200, { status: 'document_ready' }]),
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
  return { api, raw, uploads, docs: () => docs };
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

    // 서버로 간 것: 문서 등록(JSON) 1 + 암호문 업로드 2 + document-ready 1
    expect(s.raw.map((r) => r.key.replace(/^(\w+) https?:\/\/[^/]+/, '$1 '))).toEqual([
      `POST /v1/claims/${CL}/documents`,
      `PUT /v1/files/${D[0]}/content`,
      `PUT /v1/files/${D[1]}/content`,
      `POST /v1/claims/${CL}/document-ready`,
    ]);
    const secrets = [DIAG, NOTE, '%PDF', latin1(PNG1.subarray(0, 8))];
    for (const r of s.raw) {
      const text = `${latin1(r.bytes)}\n${new TextDecoder().decode(r.bytes)}`;
      for (const x of secrets) expect(text).not.toContain(x);
    }
    // 올라간 암호문 = 등록한 크기·해시, 이 기기 키로 풀면 PDF(평문 해시·쪽 수 일치: 청구서 1 + PNG 1 + PDF 2)
    const docs = s.docs()!;
    expect(docs.documents.map((d) => [d.targetSeq, d.kind, d.commitmentVerified])).toEqual([
      [1, 'fax_bundle', true],
      [2, 'fax_bundle', true],
    ]);
    expect(docs.dataKey.wraps).toHaveLength(1);
    for (const [i, d] of docs.documents.entries()) {
      const cipher = s.uploads[D[i]!]!;
      expect(cipher.length).toBe(d.cipherBytes);
      expect(await sha256Hex(cipher)).toBe(d.sha256Cipher);
      const plain = await decrypt(cipher, docs.dataKey);
      expect(latin1(plain.subarray(0, 5))).toBe('%PDF-');
      expect(plain.length).toBe(d.sizeBytes);
      expect(await sha256Hex(plain)).toBe(d.pdfSha256);
      expect(d.pageCount).toBe(4);
    }
    // 보험사마다 다른 문서(수신처 표시)
    expect(docs.documents[0]!.pdfSha256).not.toBe(docs.documents[1]!.pdfSha256);
    // store: 평문 0, mutations 0
    const st = store.getState();
    expect(Object.keys(st.api.mutations)).toEqual([]);
    const dump = JSON.stringify(st);
    for (const x of [DIAG, NOTE, 'JVBERi0']) expect(dump).not.toContain(x); // JVBERi0 = base64('%PDF-')
    // 상태 반영(document_ready 다시 받기)
    expect(await screen.findByText('문서 준비')).toBeTruthy();
    // 스냅숏만 읽는다(0024 검토 M1): 청구·서명·첨부·민감 값(values_enc)·그 파일들과 키 수신자뿐. 고객·계약 등 원본 레코드 조회 0.
    // 첨부 행은 쓰지 않는다(추가·삭제·순서 변경 0 → 0024의 첨부 변경 서명 무효화와 무관)
    const ALLOWED = [
      new RegExp(`^GET /v1/claims/${CL}(/(signatures|attachments|sensitive-values))?$`),
      /^GET \/v1\/files\/[0-9a-f-]+\/(key|content)$/,
      /^GET \/fonts\/claim-ko\.ttf$/,
      new RegExp(`^GET /v1/recipient-keys\\?ownerUserId=${USER}$`),
      new RegExp(`^POST /v1/claims/${CL}/(documents|document-ready)$`),
      /^PUT \/v1\/files\/d0000000-[0-9a-f-]+\/content$/,
    ];
    const keys = s.api.calls.map((c) => c.key);
    expect(keys.filter((k) => !ALLOWED.some((r) => r.test(k)))).toEqual([]);
    expect(keys.some((k) => /customers|policies|relations|consents/.test(k))).toBe(false);
  });

  it('비대면 청구에서 서명 commitment가 지금 암호문과 다르면 만들지 않는다(서버 요청 0)', async () => {
    signedIn(fresh());
    const s = server({ claim: { signMode: 'untact' }, commitment: 'ab'.repeat(32) });
    renderApp(`/claims/${CL}`);
    fireEvent.click(await screen.findByRole('button', { name: '청구서 PDF 만들기' }));
    expect(await screen.findByText(/서명한 뒤 청구 내용이 바뀌어/)).toBeTruthy();
    expect(s.raw).toEqual([]);
  });

  it('서버가 document_ready를 거부하면(대상 묶음 문서 없음 409) 안내하고 상태는 그대로', async () => {
    signedIn(fresh());
    server({ readyStatus: [409, { error: { code: 'documents_missing', message: '모든 보험사에 전송 묶음 문서가 있어야 합니다.' } }] });
    renderApp(`/claims/${CL}`);
    fireEvent.click(await screen.findByRole('button', { name: '청구서 PDF 만들기' }));
    expect(await screen.findByText('모든 보험사에 전송 묶음 문서가 있어야 합니다.')).toBeTruthy();
    expect(screen.getByRole('button', { name: '청구서 PDF 만들기' })).toBeTruthy();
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
    expect(await screen.findByRole('heading', { name: '청구 7번 · 홍길동' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: '청구서 PDF' })).toBeNull();
  });
});
