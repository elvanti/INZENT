import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDataKey, encryptField, uuidV7, wrapDek } from '@inzent/crypto-core';
import { FakeObjectStore } from '@inzent/shared/fakes';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { b64, bearer, mailToken, orgWithKeyedPlanner, PW, setSelfParties, startTestApp, unb64, type KeyedUser, type TestApp } from '../support';

// R02b 특성화(A 묶음): issueSigningLink·listSigningLinks·revokeSigningLink·publicSign{Open,Verify,Keys,Submit}. 현재 동작을 고정한다.
// 테스트마다 자기 청구·링크를 만든다(순서 의존 없음, -t 단독 실행 가능).
// 공개 서명 audit은 DB 함수가 남긴다(0015: sigreq_open :49, sigreq_locked :82, sigreq_submit :137).
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let P: KeyedUser;
let ownerToken: string;
let tenantId: string;
let assistantToken: string;
// 객체 저장소 쓰기 관찰(하네스의 FakeObjectStore 인스턴스는 노출되지 않으므로 프로토타입을 감싼다)
const putSpy = vi.spyOn(FakeObjectStore.prototype, 'put');

const call = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown, token: string | null = P.fresh) =>
  t.app.inject({ method, url: `/v1${url}`, headers: token ? bearer(token) : {}, payload: payload as object | undefined });
const pub = (url: string, payload: unknown) => t.app.inject({ method: 'POST', url: `/v1/public/sign/${url}`, payload: payload as object });
const tokenOf = (link: string) => /#t=([A-Za-z0-9_-]{43})$/.exec(link)![1]!;
const unknownToken = () => randomBytes(32).toString('base64url'); // 형식은 맞고 DB에 없는 토큰(43자)
const n = async (q: string, p: unknown[] = []) => (await t.pg.query<{ n: number }>(q, p)).rows[0]!.n;
const auditActions = async (entityId: string) =>
  (await t.pg.query<{ action: string; entity_type: string }>(`select action, entity_type from audit.audit_log where entity_id = $1 order by id`, [entityId])).rows;
const auditCount = () => n(`select count(*)::int n from audit.audit_log`);
const claimStatus = async (id: string) => (await t.pg.query<{ s: string }>(`select status::text s from app.claim where id = $1`, [id])).rows[0]!.s;
const linkOf = async (claimId: string) =>
  (await t.pg.query<{ id: string; status: string; attempts: number }>(`select id, status::text status, attempts from app.signature_request where claim_id = $1 order by created_at`, [claimId])).rows;
/** 공개 쓰기로 바뀔 수 있는 행 수 전부 */
const counts = async () => ({
  dataKey: await n(`select count(*)::int n from app.data_key`),
  wrap: await n(`select count(*)::int n from app.data_key_wrap`),
  file: await n(`select count(*)::int n from app.file_object`),
  signature: await n(`select count(*)::int n from app.signature`),
  audit: await auditCount(),
});

const newClaim = async (customerId: string, self = true) => {
  const id = (await call('POST', '/claims', { line: 'non_life', signMode: 'untact', insuredName: '홍길동', insuredCustomerId: customerId, accidentType: 'disease', values: { accident_detail_mode: 'attached' } })).json().id as string;
  await call('PUT', `/claims/${id}/targets`, { targets: [{ insurerId: 1 }] });
  if (self) await setSelfParties(t, P.fresh, id);
  return id;
};
/** 새 청구 + 발급한 링크(pending) */
async function issued(roles: string[] = ['insured']) {
  const claimId = await newClaim(custWithBirth);
  const r = (await call('POST', `/claims/${claimId}/signing-links`, { roles })).json();
  return { claimId, linkId: r.requestId as string, token: tokenOf(r.link) };
}
/** 열람·생년월일 확인까지 마친 링크 + 수신 키 */
async function verified() {
  const l = await issued();
  await pub('open', { token: l.token });
  expect((await pub('verify', { token: l.token, birthDate: '1990-01-01' })).json().ok).toBe(true);
  return { ...l, keys: (await pub('keys', { token: l.token })).json() as KeysOut };
}
type KeysOut = { tenantId: string; generation: number; keys: { deviceKeyId: string; alg: string; publicKey: string }[] };
const SIG = Uint8Array.from([137, 80, 78, 71, ...new Array<number>(60).fill(3)]);
async function submitBody(token: string, keys: KeysOut, roles: string[] = ['insured']) {
  const dek = await createDataKey(uuidV7());
  const wraps = [];
  for (const x of keys.keys) {
    const w = await wrapDek(dek, { deviceKeyId: x.deviceKeyId, alg: x.alg, publicKey: unb64(x.publicKey) }, { tenantId: keys.tenantId });
    wraps.push({ deviceKeyId: x.deviceKeyId, alg: w.alg, enc: b64(w.enc), wrappedDek: b64(w.wrappedDek) });
  }
  const img = b64(await encryptField(dek, { tenantId: keys.tenantId, fieldTypeId: 7 }, SIG));
  return { token, dataKey: { id: dek.id, generation: keys.generation, wraps }, signatures: roles.map((role) => ({ role, signerName: '홍길동', previewSha256: 'a'.repeat(64), image: img, sizeBytes: SIG.length })) };
}

let custWithBirth: string;
let custNoBirth: string;
beforeAll(async () => {
  t = await startTestApp();
  ({ planner: P, ownerToken, tenantId } = await orgWithKeyedPlanner(t, 'chsg'));
  const tpl = readFileSync(fileURLToPath(new URL('../../../../data/claim-templates/non_life/v1.json', import.meta.url)), 'utf8');
  await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 1, 'published', $1::jsonb, now())`, [tpl]);
  await t.pg.exec(`insert into ref.insurer (id, code, name, short_name) values (1, 'ga', '가나손해보험', '가나')`);
  custWithBirth = (await call('POST', '/customers', { fields: { name: '홍길동', birthDate: '1990-01-01' } })).json().id;
  custNoBirth = (await call('POST', '/customers', { fields: { name: '김무생' } })).json().id;
  // assistant(서명 링크 권한 없음)
  await call('POST', '/tenant/invitations', { email: 'a@ch-sg.com', role: 'assistant' }, ownerToken);
  const inv = mailToken(t.mails.at(-1)!);
  await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email: 'a@ch-sg.com', password: PW, name: 'a' } });
  const at = (await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'a@ch-sg.com', password: PW } })).json().accessToken;
  await call('POST', '/auth/invitations/accept', { token: inv }, at);
  assistantToken = (await call('POST', '/me/active-tenant', { tenantId }, at)).json().accessToken;
}, 180_000);
afterAll(async () => {
  putSpy.mockRestore();
  await t?.close();
});

describe('issueSigningLink', () => {
  it('계약자와 수익자가 피보험자와 같은지 확인하지 않은 청구는 링크 발급 전에 거절한다', async () => {
    const claimId = await newClaim(custWithBirth, false);
    const before = await auditCount();
    const r = await call('POST', '/claims/' + claimId + '/signing-links', { roles: ['insured'] });
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe('in_person_required');
    expect(await claimStatus(claimId)).toBe('draft');
    expect(await linkOf(claimId)).toEqual([]);
    expect(await auditCount()).toBe(before);
  });

  it('피보험자와 계약자·수익자가 같으면 201로 링크를 발급하고 awaiting_signature와 감사 1행을 남긴다', async () => {
    const claimId = await newClaim(custWithBirth);
    const r = await call('POST', `/claims/${claimId}/signing-links`, { roles: ['insured'] });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toEqual({ requestId: expect.any(String), link: expect.stringMatching(/^https:\/\/app\.example\.com\/sign#t=[A-Za-z0-9_-]{43}$/), expiresAt: expect.any(String) });
    expect(await claimStatus(claimId)).toBe('awaiting_signature');
    expect(await auditActions(r.json().requestId)).toEqual([{ action: 'sigreq_create', entity_type: 'signature_request' }]);
  });

  it('오류·원자성(tx 중간 롤백형): 열린 링크가 있으면 409 link_open — 앞선 expired/locked 갱신·insert 모두 롤백, 링크 1개·audit 불변', async () => {
    const { claimId } = await issued();
    const before = await auditCount();
    const r = await call('POST', `/claims/${claimId}/signing-links`, { roles: ['insured'] });
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe('link_open');
    expect(await linkOf(claimId)).toEqual([{ id: expect.any(String), status: 'pending', attempts: 0 }]);
    expect(await auditCount()).toBe(before);
  });

  it('오류·원자성(사전 검사형): 피보험자 생년월일 없으면 400 insured_birth_date_required, 청구 draft 유지·링크 0', async () => {
    const id = await newClaim(custNoBirth);
    const r = await call('POST', `/claims/${id}/signing-links`, { roles: ['insured'] });
    expect(r.statusCode).toBe(400);
    expect(r.json().error.code).toBe('insured_birth_date_required');
    expect(await claimStatus(id)).toBe('draft');
    expect(await linkOf(id)).toEqual([]);
  });

  it('오류: 없는 청구 404 not_found, assistant 403 forbidden', async () => {
    const r = await call('POST', `/claims/${randomUUID()}/signing-links`, { roles: ['insured'] });
    expect(r.statusCode).toBe(404);
    expect(r.json().error.code).toBe('not_found');
    const claimId = await newClaim(custWithBirth);
    const a = await call('POST', `/claims/${claimId}/signing-links`, { roles: ['insured'] }, assistantToken);
    expect(a.statusCode).toBe(403);
    expect(a.json().error.code).toBe('forbidden');
    expect(await linkOf(claimId)).toEqual([]);
  });
});

describe('listSigningLinks', () => {
  it('성공: 200 { items: LinkOut[] }', async () => {
    const { claimId, linkId } = await issued();
    const r = await call('GET', `/claims/${claimId}/signing-links`);
    expect(r.statusCode).toBe(200);
    expect(r.json().items).toEqual([{ id: linkId, roles: ['insured'], status: 'pending', attempts: 0, maxAttempts: 5, expiresAt: expect.any(String), openedAt: null, submittedAt: null }]);
  });

  it('현재 동작: 없는 청구도 404가 아니라 200 빈 목록(결함 후보 A-2)', async () => {
    const r = await call('GET', `/claims/${randomUUID()}/signing-links`);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ items: [] });
  });

  it('오류: 토큰 없으면 401 unauthorized', async () => {
    const { claimId } = await issued();
    const r = await call('GET', `/claims/${claimId}/signing-links`, undefined, null);
    expect(r.statusCode).toBe(401);
    expect(r.json().error.code).toBe('unauthorized');
  });
});

describe('revokeSigningLink', () => {
  it('성공: 204, status revoked, audit 기록 없음(현재 동작 — A-3), 청구는 awaiting_signature 유지(A-4)', async () => {
    const { claimId, linkId } = await issued();
    const before = await auditCount();
    const r = await call('POST', `/signing-links/${linkId}/revoke`);
    expect(r.statusCode).toBe(204);
    expect((await linkOf(claimId))[0]!.status).toBe('revoked');
    expect(await auditCount()).toBe(before);
    expect(await claimStatus(claimId)).toBe('awaiting_signature');
  });

  it('오류: assistant는 403 forbidden, 링크 상태 그대로', async () => {
    const { claimId, linkId } = await issued();
    const r = await call('POST', `/signing-links/${linkId}/revoke`, undefined, assistantToken);
    expect(r.statusCode).toBe(403);
    expect(r.json().error.code).toBe('forbidden');
    expect((await linkOf(claimId))[0]!.status).toBe('pending');
  });

  it('오류: 이미 회수했거나 없는 링크는 404 not_found', async () => {
    const { linkId } = await issued();
    await call('POST', `/signing-links/${linkId}/revoke`);
    for (const id of [linkId, randomUUID()]) {
      const r = await call('POST', `/signing-links/${id}/revoke`);
      expect(r.statusCode).toBe(404);
      expect(r.json().error.code).toBe('not_found');
    }
  });
});

describe('publicSignOpen', () => {
  it('성공: 200, 가린 이름·보험사·남은 시도, pending→opened, audit sigreq_open 1행(두 번째 열람은 기록 안 함)', async () => {
    const { claimId, linkId, token } = await issued();
    const r = await pub('open', { token });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ status: 'opened', roles: ['insured'], insuredName: '홍**', insurers: ['가나'], expiresAt: expect.any(String), remainingAttempts: 5, verified: false });
    expect((await linkOf(claimId))[0]!.status).toBe('opened');
    expect((await pub('open', { token })).statusCode).toBe(200);
    expect(await auditActions(linkId)).toEqual([
      { action: 'sigreq_create', entity_type: 'signature_request' },
      { action: 'sigreq_open', entity_type: 'signature_request' },
    ]);
  });

  it('오류: 형식이 틀린 토큰 400 validation_failed, 없는 토큰 400 link_unusable(audit 불변)', async () => {
    const before = await auditCount();
    const bad = await pub('open', { token: 'short' });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.code).toBe('validation_failed');
    const unk = await pub('open', { token: unknownToken() });
    expect(unk.statusCode).toBe(400);
    expect(unk.json().error.code).toBe('link_unusable');
    expect(await auditCount()).toBe(before);
  });
});

describe('publicSignVerify', () => {
  it('성공: 틀리면 ok=false·시도 차감(행 attempts=1), 맞으면 ok=true·남은 시도 4', async () => {
    const { claimId, token } = await issued();
    await pub('open', { token });
    const wrong = await pub('verify', { token, birthDate: '1991-01-01' });
    expect(wrong.statusCode).toBe(200);
    expect(wrong.json()).toEqual({ ok: false, status: 'opened', remainingAttempts: 4 });
    expect((await linkOf(claimId))[0]!.attempts).toBe(1);
    const ok = await pub('verify', { token, birthDate: '1990-01-01' });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ ok: true, status: 'opened', remainingAttempts: 4 });
  });

  it('locked 전이: 5회 틀리면 status locked·남은 0, audit sigreq_locked 1행, 이후 맞는 값도 ok=false·keys 거부', async () => {
    const { claimId, linkId, token } = await issued();
    await pub('open', { token });
    for (let i = 1; i <= 4; i++) expect((await pub('verify', { token, birthDate: '1991-01-01' })).json()).toEqual({ ok: false, status: 'opened', remainingAttempts: 5 - i });
    expect((await pub('verify', { token, birthDate: '1991-01-01' })).json()).toEqual({ ok: false, status: 'locked', remainingAttempts: 0 });
    expect(await linkOf(claimId)).toEqual([{ id: linkId, status: 'locked', attempts: 5 }]);
    expect((await auditActions(linkId)).map((a) => a.action)).toEqual(['sigreq_create', 'sigreq_open', 'sigreq_locked']);
    expect((await pub('verify', { token, birthDate: '1990-01-01' })).json()).toEqual({ ok: false, status: 'locked', remainingAttempts: 0 });
    expect((await pub('keys', { token })).json().error.code).toBe('link_unusable');
    expect((await auditActions(linkId)).map((a) => a.action)).toEqual(['sigreq_create', 'sigreq_open', 'sigreq_locked']);
  });

  it('오류: 날짜 형식 400 validation_failed, 없는 토큰 400 link_unusable', async () => {
    const { token } = await issued();
    const bad = await pub('verify', { token, birthDate: '19900101' });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.code).toBe('validation_failed');
    const unk = await pub('verify', { token: unknownToken(), birthDate: '1990-01-01' });
    expect(unk.statusCode).toBe(400);
    expect(unk.json().error.code).toBe('link_unusable');
  });
});

describe('publicSignKeys', () => {
  it('성공: 200, { tenantId, generation, keys: 설계사 기기 공개키 }', async () => {
    const { keys } = await verified();
    expect(keys).toEqual({ tenantId, generation: expect.any(Number), keys: [{ deviceKeyId: P.deviceId, alg: 'hpke-p256-sha256-aes256gcm', publicKey: expect.any(String) }] });
  });

  it('오류: 생년월일 확인 전에는 400 link_unusable', async () => {
    const { token } = await issued();
    await pub('open', { token });
    const r = await pub('keys', { token });
    expect(r.statusCode).toBe(400);
    expect(r.json().error.code).toBe('link_unusable');
  });
});

describe('publicSignSubmit', () => {
  it('성공: 200 { claimStatus: signed, signedRoles }, 저장소 키 = 파일 행 storage_key, audit sigreq_submit 1행', async () => {
    const { claimId, linkId, token, keys } = await verified();
    const before = await counts();
    putSpy.mockClear();
    const r = await pub('submit', await submitBody(token, keys));
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ claimStatus: 'signed', signedRoles: ['insured'] });
    expect(await claimStatus(claimId)).toBe('signed');
    expect((await linkOf(claimId))[0]!.status).toBe('submitted');
    expect(putSpy).toHaveBeenCalledTimes(1);
    expect((await t.pg.query(`select 1 from app.file_object where storage_key = $1`, [putSpy.mock.calls[0]![0]])).rows).toHaveLength(1);
    expect(await counts()).toEqual({ dataKey: before.dataKey + 1, wrap: before.wrap + keys.keys.length, file: before.file + 1, signature: before.signature + 1, audit: before.audit + 1 });
    expect((await auditActions(linkId)).map((a) => a.action)).toEqual(['sigreq_create', 'sigreq_open', 'sigreq_submit']);
  });

  it('오류·원자성(tx 중간 롤백형): 요청 안 한 역할(contractor)을 섞으면 400 link_unusable — data_key·wrap·첫 서명 insert 뒤 raise(0015:121), 전부 롤백. 저장소 객체 2개는 고아로 남음(현재 동작)', async () => {
    const { claimId, linkId, token, keys } = await verified();
    const before = await counts();
    putSpy.mockClear();
    const r = await pub('submit', await submitBody(token, keys, ['insured', 'contractor']));
    expect(r.statusCode).toBe(400);
    expect(r.json().error.code).toBe('link_unusable');
    expect(await counts()).toEqual(before);
    expect((await linkOf(claimId))[0]!.status).toBe('opened');
    expect(await claimStatus(claimId)).toBe('awaiting_signature');
    expect((await auditActions(linkId)).map((a) => a.action)).toEqual(['sigreq_create', 'sigreq_open']);
    // 저장소는 tx 전에 썼다(signing/routes.ts:338) → 파일 행 없는 객체가 남는다
    expect(putSpy).toHaveBeenCalledTimes(2);
    for (const [key] of putSpy.mock.calls) expect((await t.pg.query(`select 1 from app.file_object where storage_key = $1`, [key])).rows).toHaveLength(0);
  });

  it('오류: 봉투 형식이 틀리면 400 bad_envelope, 저장소 쓰기 없음·행 불변', async () => {
    const { token, keys } = await verified();
    const body = await submitBody(token, keys);
    const before = await counts();
    putSpy.mockClear();
    const r = await pub('submit', { ...body, signatures: [{ ...body.signatures[0]!, image: b64(new Uint8Array(40)) }] });
    expect(r.statusCode).toBe(400);
    expect(r.json().error.code).toBe('bad_envelope');
    expect(putSpy).not.toHaveBeenCalled();
    expect(await counts()).toEqual(before);
  });

  // R03d 수정(A-5): put 전에 링크(opened·verified, 만료·잠금 아님)를 확인한다. 이전에는 없는 토큰으로도 put 1회 후 400이었다.
  it('오류(R03d 수정 — A-5): DB에 없는 토큰은 저장소에 쓰지 않고 400 link_unusable, 행 불변', async () => {
    const { keys } = await verified();
    const before = await counts();
    putSpy.mockClear();
    const r = await pub('submit', await submitBody(unknownToken(), keys));
    expect(r.statusCode).toBe(400);
    expect(r.json().error.code).toBe('link_unusable');
    expect(putSpy).not.toHaveBeenCalled();
    expect(await counts()).toEqual(before);
  });

  it('오류(R03d 수정 — A-5): 확인 뒤 잠긴 링크(5회 오답)는 저장소에 쓰지 않고 400 link_unusable, 행 불변', async () => {
    const { claimId, token, keys } = await verified();
    for (let i = 0; i < 5; i++) await pub('verify', { token, birthDate: '1991-01-01' });
    expect((await linkOf(claimId))[0]!.status).toBe('locked');
    const before = await counts();
    putSpy.mockClear();
    const r = await pub('submit', await submitBody(token, keys));
    expect([r.statusCode, r.json().error.code]).toEqual([400, 'link_unusable']);
    expect(putSpy).not.toHaveBeenCalled();
    expect(await counts()).toEqual(before);
  });

  it('오류(R03d 수정 — A-5): 만료된 링크는 저장소에 쓰지 않고 400 link_unusable, 행 불변', async () => {
    const { claimId, linkId, token, keys } = await verified();
    await t.pg.query(`update app.signature_request set expires_at = created_at + interval '1 millisecond' where id = $1`, [linkId]);
    const before = await counts();
    putSpy.mockClear();
    const r = await pub('submit', await submitBody(token, keys));
    expect([r.statusCode, r.json().error.code]).toEqual([400, 'link_unusable']);
    expect(putSpy).not.toHaveBeenCalled();
    expect(await counts()).toEqual(before);
    expect(await claimStatus(claimId)).toBe('awaiting_signature');
  });

  it('오류·원자성(사전 검사형): 이미 제출한 링크 재제출은 400 link_unusable, 행 불변·저장소 쓰기 없음(R03d 수정 전에는 고아 객체 1개)', async () => {
    const { token, keys } = await verified();
    await pub('submit', await submitBody(token, keys));
    const before = await counts();
    putSpy.mockClear();
    const r = await pub('submit', await submitBody(token, keys));
    expect(r.statusCode).toBe(400);
    expect(r.json().error.code).toBe('link_unusable');
    expect(await counts()).toEqual(before);
    expect(putSpy).not.toHaveBeenCalled();
  });
});
