import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDataKey, encryptField, uuidV7, wrapDek } from '@bozone/crypto-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { totpAt, totpStep } from '../../src/auth/totp';
import { b64, bearer, encryptFor, orgWithKeyedPlanner, startTestApp, unb64, type KeyedUser, type TestApp } from '../support';

// R02b 특성화(B 묶음): getFileKey·getSignatureStroke·registerClaimDocuments·claimDocumentReady.
// 핵심(baseline §4): registerClaimDocuments는 tenant tx(DEK 삽입·커밋) → crypto tx(파일·문서 행·audit)로 나뉜다.
// 두 번째 tx가 실패해도 DEK 행이 남는다 — 현재 동작으로 고정하고 refactor/R02b-B.md에 결함 B-1로 기록했다.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let tenantId: string;
let ownerToken: string;
let P: KeyedUser;
let tok: string; // 최근 MFA 토큰(시계를 돌린 뒤에는 stepUp()으로 다시 받는다)
let claimId: string;

const hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: unknown, token = tok) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(token), payload: payload as object | undefined });
const q = async <T>(text: string, params: unknown[] = []) => (await t.pg.query<T>(text, params)).rows;
const auditN = async (action: string) =>
  (await q<{ n: number }>(`select count(*)::int n from audit.audit_log where action = $1`, [action]))[0]!.n;
const dekExists = async (id: string) => (await q(`select 1 from app.data_key where id = $1`, [id])).length === 1;
const docCount = async () => (await q<{ n: number }>(`select count(*)::int n from app.claim_document`))[0]!.n;
async function stepUp() {
  t.clock.now += 30_000;
  tok = (await call('POST', '/auth/totp/verify', { code: totpAt(P.totp, totpStep(t.clock.now)) }, P.token)).json().accessToken;
}
async function fileOf(purpose: string, bytes: Uint8Array, upload = true) {
  const e = await encryptFor(t, tok, tenantId, P.userId, bytes, 7);
  const id = (await call('POST', '/files', { purpose, mime: 'image/png', sizeBytes: bytes.length, cipherBytes: e.envelope.length, sha256Cipher: hex(e.envelope), dataKey: e.dataKey })).json().fileId as string;
  if (upload) await t.app.inject({ method: 'PUT', url: `/v1/files/${id}/content`, headers: { ...bearer(tok), 'content-type': 'application/octet-stream' }, payload: Buffer.from(e.envelope) });
  return { id, dek: e.dek };
}
/** 브라우저: 대상별 전송 묶음 문서 n개를 DEK 하나로 암호화 */
async function makeDocs(seqs = [1, 2]) {
  const rk = (await call('GET', `/recipient-keys?ownerUserId=${P.userId}`)).json();
  const dek = await createDataKey(uuidV7());
  const wraps = [];
  for (const k of rk.keys) {
    const w = await wrapDek(dek, { deviceKeyId: k.deviceKeyId, alg: k.alg, publicKey: unb64(k.publicKey) }, { tenantId });
    wraps.push({ deviceKeyId: k.deviceKeyId, alg: w.alg, enc: b64(w.enc), wrappedDek: b64(w.wrappedDek) });
  }
  const pdfs = seqs.map((n) => new TextEncoder().encode(`%PDF-1.7 보험사 ${n} 청구서`));
  const envs = await Promise.all(pdfs.map((p) => encryptField(dek, { tenantId, fieldTypeId: 7 }, p)));
  return {
    dekId: dek.id,
    envs,
    body: {
      dataKey: { id: dek.id, generation: rk.generation, wraps },
      documents: envs.map((e, i) => ({ targetSeq: seqs[i]!, kind: 'fax_bundle', cipherBytes: e.length, sizeBytes: pdfs[i]!.length, sha256Cipher: hex(e), pdfSha256: hex(pdfs[i]!), pageCount: 3 })),
    },
  };
}

let fileId: string;
let sigId: string;
beforeAll(async () => {
  t = await startTestApp();
  ({ tenantId, ownerToken, planner: P } = await orgWithKeyedPlanner(t, 'ch-se'));
  tok = P.fresh;
  const tpl = readFileSync(fileURLToPath(new URL('../../../../data/claim-templates/non_life/v1.json', import.meta.url)), 'utf8');
  await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 1, 'published', $1::jsonb, now())`, [tpl]);
  await t.pg.exec(`insert into ref.insurer (id, code, name, short_name) values (1, 'ga', '가나', '가나'), (2, 'da', '다라', '다라')`);
  claimId = (await call('POST', '/claims', { line: 'non_life', signMode: 'in_person', insuredName: '홍길동', accidentType: 'disease', values: { accident_detail_mode: 'attached' } })).json().id;
  await call('PUT', `/claims/${claimId}/targets`, { targets: [{ insurerId: 1 }, { insurerId: 2 }] });
  fileId = (await fileOf('claim_attachment', new Uint8Array(64).fill(5))).id;
  const img = await fileOf('signature_image', new Uint8Array(80).fill(3));
  const stroke = await encryptField(img.dek, { tenantId, fieldTypeId: 6 }, new TextEncoder().encode('[[0,0,0.5,0]]'));
  sigId = (await call('POST', `/claims/${claimId}/signatures`, { partyRole: 'insured', signerName: '홍길동', imageFileId: img.id, previewSha256: 'a'.repeat(64), strokeEnc: b64(stroke) })).json().id;
}, 180_000);
afterAll(async () => {
  await t?.close();
});

describe('getFileKey', () => {
  it('성공: 200 { dataKeyId, alg, enc, wrappedDek }(이 기기 래핑본), audit sensitive_fetch(file_object) 1행', async () => {
    const n = await auditN('sensitive_fetch');
    const r = await call('GET', `/files/${fileId}/key`);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ dataKeyId: expect.any(String), alg: expect.any(String), enc: expect.any(String), wrappedDek: expect.any(String) });
    expect(await q(`select 1 from audit.audit_log where action = 'sensitive_fetch' and entity_type = 'file_object' and entity_id = $1`, [fileId])).toHaveLength(1);
    expect(await auditN('sensitive_fetch')).toBe(n + 1);
  });

  it('오류: 없는 파일 404 not_found(audit 없음), 기기 없는 owner 403 device_required, MFA 오래되면 403 mfa_required', async () => {
    const n = await auditN('sensitive_fetch');
    const r = await call('GET', `/files/${randomUUID()}/key`);
    expect([r.statusCode, r.json().error.code]).toEqual([404, 'not_found']);
    expect((await call('GET', `/files/${fileId}/key`, undefined, ownerToken)).json().error.code).toBe('device_required');
    t.clock.now += 6 * 60_000;
    const m = await call('GET', `/files/${fileId}/key`);
    expect([m.statusCode, m.json().error.code]).toEqual([403, 'mfa_required']);
    expect(await auditN('sensitive_fetch')).toBe(n);
    await stepUp();
  });
});

describe('getSignatureStroke', () => {
  it('성공: 200 { strokeEnc, dataKeyId, alg, enc, wrappedDek }, audit sensitive_fetch(signature) 1행', async () => {
    const r = await call('GET', `/claims/${claimId}/signatures/${sigId}/stroke`);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ strokeEnc: expect.any(String), dataKeyId: expect.any(String), alg: expect.any(String), enc: expect.any(String), wrappedDek: expect.any(String) });
    expect(await q(`select 1 from audit.audit_log where action = 'sensitive_fetch' and entity_type = 'signature' and entity_id = $1`, [sigId])).toHaveLength(1);
  });

  it('오류: 다른 청구 id로 묻거나 없는 서명은 404 not_found(audit 없음), 기기 없으면 403 device_required', async () => {
    const n = await auditN('sensitive_fetch');
    const r = await call('GET', `/claims/${randomUUID()}/signatures/${sigId}/stroke`);
    expect([r.statusCode, r.json().error.code]).toEqual([404, 'not_found']);
    expect((await call('GET', `/claims/${claimId}/signatures/${randomUUID()}/stroke`)).statusCode).toBe(404);
    expect((await call('GET', `/claims/${claimId}/signatures/${sigId}/stroke`, undefined, ownerToken)).json().error.code).toBe('device_required');
    expect(await auditN('sensitive_fetch')).toBe(n);
  });
});

describe('registerClaimDocuments', () => {
  // R03e(B-1 1차): 청구·대상 확인을 DEK 삽입 앞(tenant tx)으로 옮겼다. 404·400은 DEK 0행. 409(문서 행 트리거의 상태 규칙)는 그대로 남는다(현재 동작).
  it('오류(결함 B-1 잔존 고정): draft 청구는 409 rule_violation — 문서 행·doc_upload audit은 없지만, 첫 tx에서 커밋한 DEK 행은 남는다', async () => {
    const before = { d: await docCount(), a: await auditN('doc_upload') };
    const { body, dekId } = await makeDocs();
    const r = await call('POST', `/claims/${claimId}/documents`, body);
    expect([r.statusCode, r.json().error.code]).toEqual([409, 'rule_violation']);
    expect(await docCount()).toBe(before.d);
    expect(await auditN('doc_upload')).toBe(before.a);
    expect(await dekExists(dekId)).toBe(true); // 고아 DEK(파일·문서 없이 남음)
    expect(await q(`select 1 from app.file_object where data_key_id = $1`, [dekId])).toHaveLength(0);
  });

  it('오류(R03e 수정 — B-1): 없는 청구 404 not_found는 DEK 행을 남기지 않는다', async () => {
    const { body, dekId } = await makeDocs();
    const r = await call('POST', `/claims/${randomUUID()}/documents`, body);
    expect([r.statusCode, r.json().error.code]).toEqual([404, 'not_found']);
    expect(await dekExists(dekId)).toBe(false);
  });

  it('오류: 기기 없으면 403 device_required — 첫 tx 전이라 DEK 행도 없다', async () => {
    const { body, dekId } = await makeDocs();
    const r = await call('POST', `/claims/${claimId}/documents`, body, ownerToken);
    expect(r.statusCode).toBe(403);
    expect(await dekExists(dekId)).toBe(false);
  });

  it('성공(signed 뒤): 201 { items: [{ documentId, fileId, targetSeq, uploadPath }] }, 문서 2행, audit doc_upload(claim) 1행', async () => {
    const v = (await call('GET', `/claims/${claimId}`)).json().version;
    expect((await call('POST', `/claims/${claimId}/status`, { to: 'signed', version: v })).json().status).toBe('signed');
    // 대상 3번은 없다 → 400 bad_target(R03e: DEK 삽입 전 확인이라 DEK 행 없음)
    const bad = await makeDocs([3]);
    const b = await call('POST', `/claims/${claimId}/documents`, bad.body);
    expect([b.statusCode, b.json().error.code]).toEqual([400, 'bad_target']);
    expect(await dekExists(bad.dekId)).toBe(false);

    const n = { d: await docCount(), a: await auditN('doc_upload') };
    const { body, envs } = await makeDocs();
    const r = await call('POST', `/claims/${claimId}/documents`, body);
    expect(r.statusCode).toBe(201);
    const items = r.json().items as { documentId: string; fileId: string; targetSeq: number; uploadPath: string }[];
    expect(items.map((x) => [x.targetSeq, x.uploadPath])).toEqual(items.map((x, i) => [i + 1, `/v1/files/${x.fileId}/content`]));
    expect(await docCount()).toBe(n.d + 2);
    expect(await q(`select 1 from audit.audit_log where action = 'doc_upload' and entity_type = 'claim' and entity_id = $1`, [claimId])).toHaveLength(1);
    expect(await auditN('doc_upload')).toBe(n.a + 1);
    uploaded = { items, envs };
  });
});

let uploaded: { items: { fileId: string }[]; envs: Uint8Array[] };
describe('claimDocumentReady', () => {
  it('오류: 본문 업로드 전 409 documents_not_uploaded — 청구·대상 상태 불변(원자성), 없는 청구는 404 not_found', async () => {
    const r = await call('POST', `/claims/${claimId}/document-ready`);
    expect([r.statusCode, r.json().error.code]).toEqual([409, 'documents_not_uploaded']);
    const c = (await call('GET', `/claims/${claimId}`)).json();
    expect(c.status).toBe('signed');
    expect(c.targets.map((x: { status: string }) => x.status)).toEqual(['pending', 'pending']);
    const nf = await call('POST', `/claims/${randomUUID()}/document-ready`);
    expect([nf.statusCode, nf.json().error.code]).toEqual([404, 'not_found']);
  });

  it('성공: 본문을 다 올리면 200 { status: document_ready }, 대상도 document_ready', async () => {
    for (const [i, it] of uploaded.items.entries())
      await t.app.inject({ method: 'PUT', url: `/v1/files/${it.fileId}/content`, headers: { ...bearer(tok), 'content-type': 'application/octet-stream' }, payload: Buffer.from(uploaded.envs[i]!) });
    const r = await call('POST', `/claims/${claimId}/document-ready`);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ status: 'document_ready' });
    const c = (await call('GET', `/claims/${claimId}`)).json();
    expect(c.targets.map((x: { status: string }) => x.status)).toEqual(['document_ready', 'document_ready']);
  });
});
