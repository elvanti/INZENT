import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDataKey, encryptField, exportDevicePublicKey, generateDeviceKeyPair, uuidV7, wrapDek } from '@inzent/crypto-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { totpAt, totpStep } from '@inzent/server-core';
import { b64, bearer, encryptFor, mailToken, orgWithKeyedPlanner, previewSha, PW, setSelfParties, startTestApp, unb64, type KeyedUser, type TestApp } from '../support';

// R02b 특성화(B 묶음): getFileKey·getSignatureStroke·registerClaimDocuments·claimDocumentReady.
// 핵심(baseline §4): registerClaimDocuments는 tenant tx(DEK 삽입·커밋) → crypto tx(파일·문서 행·audit)로 나뉜다.
// 두 번째 tx가 실패해도 DEK 행이 남는다(결함 B-1, refactor/R02b-B.md). 청구가 없거나 서명 전이면 첫 tx 가 먼저 거부해 남기지 않고,
// 그 밖의 실패로 남은 키는 같은 묶음의 재시도가 다시 쓴다.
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
/** 요청자(기본: planner). 토큰은 기기·최근 MFA가 있어야 한다 */
type Who = { userId: string; token: string };
const me = (): Who => ({ userId: P.userId, token: tok });
async function fileOf(purpose: string, bytes: Uint8Array, upload = true, who: Who = me()) {
  const e = await encryptFor(t, who.token, tenantId, who.userId, bytes, 7);
  const id = (await call('POST', '/files', { purpose, mime: 'image/png', sizeBytes: bytes.length, cipherBytes: e.envelope.length, sha256Cipher: hex(e.envelope), dataKey: e.dataKey }, who.token)).json().fileId as string;
  if (upload) await t.app.inject({ method: 'PUT', url: `/v1/files/${id}/content`, headers: { ...bearer(who.token), 'content-type': 'application/octet-stream' }, payload: Buffer.from(e.envelope) });
  return { id, dek: e.dek };
}
/** 브라우저: 대상별 전송 묶음 문서 n개를 DEK 하나로 암호화 */
async function makeDocs(seqs = [1, 2], who: Who = me()) {
  const rk = (await call('GET', `/recipient-keys?ownerUserId=${who.userId}`, undefined, who.token)).json();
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

const dekCount = async () => (await q<{ n: number }>(`select count(*)::int n from app.data_key`))[0]!.n;
/** 새 청구(대상 2곳) → 대면 서명 → signed. 소유자 = who */
async function signedClaim(who: Who = me()) {
  const id = (await call('POST', '/claims', { line: 'non_life', signMode: 'in_person', insuredName: '홍길동', accidentType: 'disease', values: { accident_detail_mode: 'attached' } }, who.token)).json().id as string;
  await call('PUT', `/claims/${id}/targets`, { targets: [{ insurerId: 1 }, { insurerId: 2 }] }, who.token);
  await setSelfParties(t,who.token,id);
  const img = await fileOf('signature_image', new Uint8Array(80).fill(3), true, who);
  await call('POST', `/claims/${id}/signatures`, { partyRole: 'insured', signerName: '홍길동', imageFileId: img.id, previewSha256: await previewSha(t, id) }, who.token);
  const v = (await call('GET', `/claims/${id}`, undefined, who.token)).json().version;
  expect((await call('POST', `/claims/${id}/status`, { to: 'signed', version: v }, who.token)).json().status).toBe('signed');
  return id;
}
function b32decode(x: string): Buffer {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let v = 0;
  const out: number[] = [];
  for (const ch of x) {
    v = (v << 5) | A.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((v >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}
/** 조직 토큰(tid 있음)을 받아 첫 기기 등록 + TOTP 등록 + step-up → 기기·최근 MFA 토큰 */
async function keyed(orgToken: string): Promise<Who> {
  const kp = await generateDeviceKeyPair();
  const reg = await call('POST', '/devices/first', { publicKey: b64(await exportDevicePublicKey(kp)), alg: 'hpke-p256-sha256-aes256gcm', platform: 'browser' }, orgToken);
  const devTok = reg.json().accessToken as string;
  const secret = b32decode((await call('POST', '/auth/totp/setup', undefined, devTok)).json().secret);
  await call('POST', '/auth/totp/confirm', { code: totpAt(secret, totpStep(t.clock.now)) }, devTok);
  t.clock.now += 30_000;
  const fresh = (await call('POST', '/auth/totp/verify', { code: totpAt(secret, totpStep(t.clock.now)) }, devTok)).json().accessToken as string;
  const userId = (await call('GET', '/me', undefined, fresh)).json().user.id as string;
  await stepUp(); // planner 토큰도 다시 최근 MFA로
  return { userId, token: fresh };
}
/** owner가 admin을 초대 → 가입·수락·조직 전환 */
async function adminOrgToken(): Promise<string> {
  const email = `adm-${randomUUID().slice(0, 8)}@k.com`;
  await call('POST', '/tenant/invitations', { email, role: 'admin' }, ownerToken);
  const inv = mailToken(t.mails.at(-1)!);
  await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email, password: PW, name: 'adm' } });
  const lt = (await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: PW } })).json().accessToken as string;
  await call('POST', '/auth/invitations/accept', { token: inv }, lt);
  return (await call('POST', '/me/active-tenant', { tenantId }, lt)).json().accessToken as string;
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
  sigId = (await call('POST', `/claims/${claimId}/signatures`, { partyRole: 'insured', signerName: '홍길동', imageFileId: img.id, previewSha256: await previewSha(t, claimId), strokeEnc: b64(stroke) })).json().id;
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

  it('오류: 없는 파일 404 not_found(audit 없음), 기기 없는 owner 403 device_required, MFA 오래되면 증권은 403 mfa_required·청구 첨부는 200(2026-12-15)', async () => {
    const policy = (await fileOf('policy_certificate', new Uint8Array(32).fill(7))).id;
    const n = await auditN('sensitive_fetch');
    const r = await call('GET', `/files/${randomUUID()}/key`);
    expect([r.statusCode, r.json().error.code]).toEqual([404, 'not_found']);
    expect((await call('GET', `/files/${fileId}/key`, undefined, ownerToken)).json().error.code).toBe('device_required');
    t.clock.now += 6 * 60_000;
    const m = await call('GET', `/files/${policy}/key`);
    expect([m.statusCode, m.json().error.code]).toEqual([403, 'mfa_required']);
    expect(await auditN('sensitive_fetch')).toBe(n);
    // 청구서 PDF 재료(청구 첨부·서명 이미지)는 로그인 때 2단계 인증이면 된다(2026-12-15 사용자 결정)
    expect((await call('GET', `/files/${fileId}/key`)).statusCode).toBe(200);
    expect(await auditN('sensitive_fetch')).toBe(n + 1);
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
  it('오류(B-1 수정): draft 청구는 409 rule_violation — 문서 행·doc_upload audit·DEK 행 모두 없다', async () => {
    const before = { d: await docCount(), a: await auditN('doc_upload') };
    const { body, dekId } = await makeDocs();
    const r = await call('POST', `/claims/${claimId}/documents`, body);
    expect([r.statusCode, r.json().error.code]).toEqual([409, 'rule_violation']);
    expect(await docCount()).toBe(before.d);
    expect(await auditN('doc_upload')).toBe(before.a);
    expect(await dekExists(dekId)).toBe(false); // 첫 tx 가 청구 상태를 먼저 보고 DEK 를 넣지 않는다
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

  it('오류(R03e): signed 청구에 없는 대상(3번)은 400 bad_target — DEK 삽입 전 확인이라 DEK 행 없음', async () => {
    const id = await signedClaim();
    const bad = await makeDocs([3]);
    const n = await dekCount();
    const b = await call('POST', `/claims/${id}/documents`, bad.body);
    expect([b.statusCode, b.json().error.code]).toEqual([400, 'bad_target']);
    expect(await dekExists(bad.dekId)).toBe(false);
    expect(await dekCount()).toBe(n);
  });

  it('오류(R03e-T): owner·admin이 다른 설계사 소유 청구에 요청하면 404 not_found, DEK 행 수 불변 — 자기 청구면 201', async () => {
    const plannerClaim = await signedClaim();
    for (const [role, orgToken] of [['owner', ownerToken], ['admin', await adminOrgToken()]] as const) {
      const who = await keyed(orgToken);
      // 남의 청구: 요청자(owner·admin) 기기에 래핑한 DEK — owner_user_id 조건이 빠지면 이 DEK가 남는다
      const other = await makeDocs([1, 2], who);
      const n = await dekCount();
      const r = await call('POST', `/claims/${plannerClaim}/documents`, other.body, who.token);
      expect([role, r.statusCode, r.json().error.code]).toEqual([role, 404, 'not_found']);
      expect(await dekExists(other.dekId)).toBe(false);
      expect(await dekCount()).toBe(n);
      // 자기 청구: 정상
      const own = await signedClaim(who);
      const mine = await makeDocs([1, 2], who);
      const ok = await call('POST', `/claims/${own}/documents`, mine.body, who.token);
      expect([role, ok.statusCode]).toEqual([role, 201]);
      expect(await dekExists(mine.dekId)).toBe(true);
    }
  });

  it('성공(signed 청구): 201 { items: [{ documentId, fileId, targetSeq, uploadPath }] }, 문서 2행, audit doc_upload(claim) 1행', async () => {
    const id = await signedClaim();
    const n = { d: await docCount(), a: await auditN('doc_upload') };
    const { body } = await makeDocs();
    const r = await call('POST', `/claims/${id}/documents`, body);
    expect(r.statusCode).toBe(201);
    const items = r.json().items as { documentId: string; fileId: string; targetSeq: number; uploadPath: string }[];
    expect(items.map((x) => [x.targetSeq, x.uploadPath])).toEqual(items.map((x, i) => [i + 1, `/v1/files/${x.fileId}/content`]));
    expect(await docCount()).toBe(n.d + 2);
    expect(await q(`select 1 from audit.audit_log where action = 'doc_upload' and entity_type = 'claim' and entity_id = $1`, [id])).toHaveLength(1);
    expect(await auditN('doc_upload')).toBe(n.a + 1);
  });
});

/** signed 청구 + 문서 2개 등록(본문은 아직 안 올림) */
async function documentedClaim() {
  const id = await signedClaim();
  const { body, envs } = await makeDocs();
  const items = (await call('POST', `/claims/${id}/documents`, body)).json().items as { fileId: string }[];
  return { id, items, envs };
}
describe('청구서 PDF 경로의 2단계 인증(2026-12-15 사용자 결정)', () => {
  it('MFA가 5분 지나도 로그인 때 인증했으면 청구 민감값·문서 등록·문서 준비가 mfa_required 로 막히지 않는다', async () => {
    const id = await signedClaim();
    const { body } = await makeDocs();
    t.clock.now += 6 * 60_000;
    expect((await call('GET', `/claims/${id}/sensitive-values`)).statusCode).toBe(200);
    expect((await call('POST', `/claims/${id}/documents`, body)).statusCode).toBe(201);
    const ready = await call('POST', `/claims/${id}/document-ready`);
    expect([ready.statusCode, ready.json().error.code]).toEqual([409, 'documents_not_uploaded']);
    // 서명 획 읽기(대면 서명 증빙)는 그대로 최근 5분
    expect((await call('GET', `/claims/${claimId}/signatures/${sigId}/stroke`)).json().error.code).toBe('mfa_required');
    // 시계를 되돌린다(stepUp 으로 또 당기면 첫 로그인 토큰이 만료돼 뒤 테스트가 깨진다)
    t.clock.now -= 6 * 60_000;
  });
});

describe('claimDocumentReady', () => {
  it('오류: 본문 업로드 전 409 documents_not_uploaded — 청구·대상 상태 불변(원자성), 없는 청구는 404 not_found', async () => {
    const { id } = await documentedClaim();
    const r = await call('POST', `/claims/${id}/document-ready`);
    expect([r.statusCode, r.json().error.code]).toEqual([409, 'documents_not_uploaded']);
    const c = (await call('GET', `/claims/${id}`)).json();
    expect(c.status).toBe('signed');
    expect(c.targets.map((x: { status: string }) => x.status)).toEqual(['pending', 'pending']);
    const nf = await call('POST', `/claims/${randomUUID()}/document-ready`);
    expect([nf.statusCode, nf.json().error.code]).toEqual([404, 'not_found']);
  });

  // R02b-B 리뷰 권고: 중간 롤백 경로(대상 update 뒤 claim update가 illegal_transition) + 실패 시 audit 불변(현재 동작: document-ready는 성공·실패 모두 audit 없음)
  it('오류(중간 롤백): draft 청구는 409 illegal_transition — 대상 pending·청구 draft 유지, audit 행 수 불변', async () => {
    const id = (await call('POST', '/claims', { line: 'non_life', signMode: 'in_person', insuredName: '홍길동', accidentType: 'disease', values: { accident_detail_mode: 'attached' } })).json().id as string;
    await call('PUT', `/claims/${id}/targets`, { targets: [{ insurerId: 1 }, { insurerId: 2 }] });
    const before = (await q<{ n: number }>(`select count(*)::int n from audit.audit_log`))[0]!.n;
    const r = await call('POST', `/claims/${id}/document-ready`);
    expect([r.statusCode, r.json().error.code]).toEqual([409, 'illegal_transition']);
    const c = (await call('GET', `/claims/${id}`)).json();
    expect(c.status).toBe('draft');
    expect(c.targets.map((x: { status: string }) => x.status)).toEqual(['pending', 'pending']);
    expect(await q(`select 1 from app.claim_target where claim_id = $1 and status <> 'pending'`, [id])).toHaveLength(0);
    expect((await q<{ n: number }>(`select count(*)::int n from audit.audit_log`))[0]!.n).toBe(before);
  });

  it('성공: 본문을 다 올리면 200 { status: document_ready }, 대상도 document_ready', async () => {
    const { id, items, envs } = await documentedClaim();
    for (const [i, it] of items.entries())
      await t.app.inject({ method: 'PUT', url: `/v1/files/${it.fileId}/content`, headers: { ...bearer(tok), 'content-type': 'application/octet-stream' }, payload: Buffer.from(envs[i]!) });
    const r = await call('POST', `/claims/${id}/document-ready`);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ status: 'document_ready' });
    const c = (await call('GET', `/claims/${id}`)).json();
    expect(c.targets.map((x: { status: string }) => x.status)).toEqual(['document_ready', 'document_ready']);
  });
});
