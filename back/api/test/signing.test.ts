import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDataKey, decryptField, encryptField, unwrapDek, uuidV7, wrapDek } from '@inzent/crypto-core';
import { FakeObjectStore } from '@inzent/shared/fakes';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hashToken } from '@inzent/server-core';
import { b64, bearer, orgWithKeyedPlanner, setSelfParties, startTestApp, unb64, type KeyedUser, type TestApp } from './support';

// TASK-075 비대면 서명 링크 끝-끝: 설계사 발급 → 고객(로그인 없음) 열람·생년월일 확인·서명 이미지 암호화 제출 → 청구 signed →
// 설계사 기기로 고객 서명 이미지 복호화
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let P: KeyedUser;
let claimId: string;
const call = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(P.fresh), payload: payload as object | undefined });
const pub = (url: string, payload: unknown) => t.app.inject({ method: 'POST', url: `/v1/public/sign/${url}`, payload: payload as object });
const tokenOf = (link: string) => /#t=([A-Za-z0-9_-]{43})$/.exec(link)![1]!;

beforeAll(async () => {
  t = await startTestApp();
  ({ planner: P } = await orgWithKeyedPlanner(t, 'sg'));
  const tpl = readFileSync(fileURLToPath(new URL('../../../data/claim-templates/non_life/v1.json', import.meta.url)), 'utf8');
  await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 1, 'published', $1::jsonb, now())`, [tpl]);
  await t.pg.exec(`insert into ref.insurer (id, code, name, short_name) values (1, 'ga', '가나손해보험', '가나')`);
  const cust = (await call('POST', '/customers', { fields: { name: '홍길동', birthDate: '1990-01-01' } })).json().id;
  claimId = (await call('POST', '/claims', { line: 'non_life', signMode: 'untact', insuredName: '홍길동', insuredCustomerId: cust, accidentType: 'disease', values: { accident_detail_mode: 'attached' } })).json().id;
  await call('PUT', `/claims/${claimId}/targets`, { targets: [{ insurerId: 1 }] });
  await setSelfParties(t,P.fresh,claimId);
}, 180_000);
afterAll(async () => {
  await t?.close();
});

describe('비대면 서명 링크', () => {
  let token: string;
  const SIG = Uint8Array.from([137, 80, 78, 71, ...new Array<number>(60).fill(3)]);

  it('발급: 토큰은 링크 #fragment에만, 청구는 awaiting_signature, 열린 링크가 있으면 409', async () => {
    const r = await call('POST', `/claims/${claimId}/signing-links`, { roles: ['insured'] });
    expect(r.statusCode).toBe(201);
    token = tokenOf(r.json().link);
    expect(r.json().link.startsWith('https://app.example.com/sign#t=')).toBe(true);
    expect((await call('GET', `/claims/${claimId}`)).json().status).toBe('awaiting_signature');
    expect((await call('POST', `/claims/${claimId}/signing-links`, { roles: ['insured'] })).json().error.code).toBe('link_open');
    const raw = await t.pg.query<{ n: number }>(`select count(*)::int n from app.signature_request where encode(token_hash, 'hex') like $1`, [`%${Buffer.from(token).toString('hex').slice(0, 16)}%`]);
    expect(raw.rows[0]!.n).toBe(0); // 토큰 원문은 DB에 없다
    // 저장된 것은 토큰의 SHA-256(디코딩한 바이트를 그대로 넣은 것이 아님)
    const hashed = await t.pg.query<{ n: number }>(`select count(*)::int n from app.signature_request where token_hash = $1`, [hashToken(token)]);
    expect(hashed.rows[0]!.n).toBe(1);
  });

  it('고객: 열람(가린 이름) → 틀린 생년월일은 시도 차감 → 맞으면 통과 → 설계사 기기 공개키', async () => {
    expect((await pub('open', { token })).json()).toMatchObject({ status: 'opened', insuredName: '홍**', insurers: ['가나'], remainingAttempts: 5, verified: false });
    expect((await pub('keys', { token })).json().error.code).toBe('link_unusable'); // 확인 전
    expect((await pub('verify', { token, birthDate: '1991-01-01' })).json()).toEqual({ ok: false, status: 'opened', remainingAttempts: 4 });
    expect((await pub('verify', { token, birthDate: '1990-01-01' })).json()).toMatchObject({ ok: true });
    const k = (await pub('keys', { token })).json();
    expect(k.keys).toEqual([{ deviceKeyId: P.deviceId, alg: 'hpke-p256-sha256-aes256gcm', publicKey: expect.any(String) }]);
  });

  it('제출: 고객 브라우저가 새 DEK로 서명 이미지를 암호화·설계사 기기에 래핑 → 청구 signed, 설계사가 자기 기기로 복호화', async () => {
    const k = (await pub('keys', { token })).json();
    const dek = await createDataKey(uuidV7());
    const wraps = [];
    for (const x of k.keys) {
      const w = await wrapDek(dek, { deviceKeyId: x.deviceKeyId, alg: x.alg, publicKey: unb64(x.publicKey) }, { tenantId: k.tenantId });
      wraps.push({ deviceKeyId: x.deviceKeyId, alg: w.alg, enc: b64(w.enc), wrappedDek: b64(w.wrappedDek) });
    }
    const img = await encryptField(dek, { tenantId: k.tenantId, fieldTypeId: 7 }, SIG);
    const submission = { token, dataKey: { id: dek.id, generation: k.generation, wraps }, signatures: [{ role: 'insured', signerName: '홍길동', previewSha256: 'a'.repeat(64), image: b64(img), sizeBytes: SIG.length }] };
    const r = await pub('submit', submission);
    expect(r.json()).toEqual({ claimStatus: 'signed', signedRoles: ['insured'] });
    expect((await call('GET', `/claims/${claimId}`)).json().status).toBe('signed');

    const sig = (await call('GET', `/claims/${claimId}/signatures`)).json().items.find((s: { method: string }) => s.method === 'untact');
    const content = await t.app.inject({ method: 'GET', url: `/v1/files/${sig.imageFileId}/content`, headers: bearer(P.fresh) });
    const key = (await t.app.inject({ method: 'GET', url: `/v1/files/${sig.imageFileId}/key`, headers: bearer(P.fresh) })).json();
    const d = await unwrapDek({ alg: key.alg, enc: unb64(key.enc), wrappedDek: unb64(key.wrappedDek) }, { deviceKeyId: P.deviceId, keyPair: P.kp }, { tenantId: k.tenantId, dataKeyId: key.dataKeyId });
    expect(await decryptField(d, { tenantId: k.tenantId, fieldTypeId: 7 }, new Uint8Array(content.rawPayload))).toEqual(SIG);
    // 같은 제출을 그대로 다시 보내도(형식 검사는 통과) 링크는 한 번만 쓴다
    const again = await pub('submit', submission);
    expect([again.statusCode, again.json().error.code]).toEqual([400, 'link_unusable']);
  });

  it('회수한 링크·형식이 틀린 토큰은 열 수 없다', async () => {
    const v = (await call('GET', `/claims/${claimId}`)).json().version;
    await call('POST', `/claims/${claimId}/status`, { to: 'draft', version: v });
    const r = await call('POST', `/claims/${claimId}/signing-links`, { roles: ['insured'] });
    const id = r.json().requestId;
    expect((await call('POST', `/signing-links/${id}/revoke`)).statusCode).toBe(204);
    expect((await pub('open', { token: tokenOf(r.json().link) })).json()).toMatchObject({ status: 'revoked' });
    expect((await pub('verify', { token: tokenOf(r.json().link), birthDate: '1990-01-01' })).json()).toMatchObject({ ok: false, status: 'revoked' });
    expect((await pub('open', { token: 'short' })).statusCode).toBe(400);
  });

  it('기한이 지난 대기 링크는 목록에서 만료로 보이고 바로 다시 발급된다', async () => {
    const url = `/claims/${claimId}/signing-links`;
    const id = (await call('POST', url, { roles: ['insured'] })).json().requestId;
    await t.pg.query(
      "update app.signature_request set created_at = now()-interval '4 days', expires_at=now()-interval '1 second' where id=$1",
      [id],
    );
    expect((await call('GET', url)).json().items).toContainEqual(expect.objectContaining({ id, status: 'expired' }));
    const fresh = await call('POST', url, { roles: ['insured'] });
    expect(fresh.statusCode).toBe(201);
    await call('POST', '/signing-links/' + fresh.json().requestId + '/revoke');
  });

  it('제출이 DB 에서 거부되면 먼저 올린 서명 암호문 객체를 지운다(고아 객체 없음)', async () => {
    const r = await call('POST', `/claims/${claimId}/signing-links`, { roles: ['insured'] });
    const tok = tokenOf(r.json().link);
    await pub('open', { token: tok });
    await pub('verify', { token: tok, birthDate: '1990-01-01' });
    const k = (await pub('keys', { token: tok })).json();
    const dek = await createDataKey(uuidV7());
    const w = await wrapDek(dek, { deviceKeyId: k.keys[0].deviceKeyId, alg: k.keys[0].alg, publicKey: unb64(k.keys[0].publicKey) }, { tenantId: k.tenantId });
    // 설계사 기기가 아닌 기기 앞 래핑본 → sigreq_submit 이 거부
    const wraps = [{ deviceKeyId: uuidV7(), alg: w.alg, enc: b64(w.enc), wrappedDek: b64(w.wrappedDek) }];
    const img = await encryptField(dek, { tenantId: k.tenantId, fieldTypeId: 7 }, SIG);
    const put = vi.spyOn(FakeObjectStore.prototype, 'put');
    try {
      const s = await pub('submit', { token: tok, dataKey: { id: dek.id, generation: k.generation, wraps }, signatures: [{ role: 'insured', signerName: '홍길동', previewSha256: 'a'.repeat(64), image: b64(img), sizeBytes: SIG.length }] });
      expect(s.statusCode).toBeGreaterThanOrEqual(400);
      expect(put).toHaveBeenCalledTimes(1);
      const store = put.mock.contexts[0] as FakeObjectStore;
      expect(await store.exists(put.mock.calls[0]![0])).toBe(false);
    } finally {
      put.mockRestore();
    }
  });

  it('제출 결과를 모르면(연결 끊김 — Node code 만 있고 서버 오류 응답 아님) 커밋됐을 수 있어 올린 객체를 지우지 않는다', async () => {
    // 앞 테스트가 남긴 열린 링크를 회수하고 새로 발급
    for (const l of (await call('GET', `/claims/${claimId}/signing-links`)).json().items)
      if (['pending', 'opened'].includes(l.status)) await call('POST', `/signing-links/${l.id}/revoke`);
    const tok = tokenOf((await call('POST', `/claims/${claimId}/signing-links`, { roles: ['insured'] })).json().link);
    await pub('open', { token: tok });
    await pub('verify', { token: tok, birthDate: '1990-01-01' });
    const k = (await pub('keys', { token: tok })).json();
    const dek = await createDataKey(uuidV7());
    const w = await wrapDek(dek, { deviceKeyId: k.keys[0].deviceKeyId, alg: k.keys[0].alg, publicKey: unb64(k.keys[0].publicKey) }, { tenantId: k.tenantId });
    const wraps = [{ deviceKeyId: k.keys[0].deviceKeyId, alg: w.alg, enc: b64(w.enc), wrappedDek: b64(w.wrappedDek) }];
    const img = await encryptField(dek, { tenantId: k.tenantId, fieldTypeId: 7 }, SIG);
    const put = vi.spyOn(FakeObjectStore.prototype, 'put');
    const anon = t.deps.db.anon;
    let calls = 0;
    // 첫 anon(제출 전 링크 확인)은 그대로, 두 번째(sigreq_submit)는 연결이 끊긴 것처럼 실패
    t.deps.db.anon = ((fn: Parameters<typeof anon>[0]) => (++calls === 2 ? Promise.reject(Object.assign(new Error('Failed query'), { cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }) })) : anon(fn))) as typeof anon;
    try {
      const s = await pub('submit', { token: tok, dataKey: { id: dek.id, generation: k.generation, wraps }, signatures: [{ role: 'insured', signerName: '홍길동', previewSha256: 'a'.repeat(64), image: b64(img), sizeBytes: SIG.length }] });
      expect(s.statusCode).toBe(500);
      const store = put.mock.contexts[0] as FakeObjectStore;
      expect(await store.exists(put.mock.calls[0]![0])).toBe(true);
    } finally {
      t.deps.db.anon = anon;
      put.mockRestore();
    }
  });
});
