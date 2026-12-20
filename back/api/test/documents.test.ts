import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDataKey, encryptField, uuidV7, wrapDek } from '@inzent/crypto-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { b64, bearer, encryptFor, orgWithKeyedPlanner, previewSha, setSelfParties, startTestApp, unb64, type KeyedUser, type TestApp } from './support';

// TASK-072 저장 쪽: 브라우저가 만든(암호화한) 보험사별 문서를 민감 경로로 등록 → 본문 업로드 → document_ready → 전송 시작
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let tenantId: string;
let P: KeyedUser;
const hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: unknown, token = P.fresh) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(token), payload: payload as object | undefined });

let claimId: string;
beforeAll(async () => {
  t = await startTestApp();
  ({ tenantId, planner: P } = await orgWithKeyedPlanner(t, 'doc'));
  const tpl = readFileSync(fileURLToPath(new URL('../../../data/claim-templates/non_life/v1.json', import.meta.url)), 'utf8');
  await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 1, 'published', $1::jsonb, now())`, [tpl]);
  await t.pg.exec(`insert into ref.insurer (id, code, name, short_name) values (1, 'ga', '가나', '가나'), (2, 'da', '다라', '다라')`);
  claimId = (await call('POST', '/claims', { line: 'non_life', signMode: 'in_person', insuredName: '홍길동', accidentType: 'disease', values: { accident_detail_mode: 'attached' } })).json().id;
  await call('PUT', `/claims/${claimId}/targets`, { targets: [{ insurerId: 1 }, { insurerId: 2 }] });
  await setSelfParties(t,P.fresh,claimId);
}, 180_000);
afterAll(async () => {
  await t?.close();
});

/** 브라우저: 문서 2개(보험사별 전송 묶음)를 DEK 하나로 암호화 */
async function makeDocs() {
  const rk = (await call('GET', `/recipient-keys?ownerUserId=${P.userId}`)).json();
  const dek = await createDataKey(uuidV7());
  const wraps = [];
  for (const k of rk.keys) {
    const w = await wrapDek(dek, { deviceKeyId: k.deviceKeyId, alg: k.alg, publicKey: unb64(k.publicKey) }, { tenantId });
    wraps.push({ deviceKeyId: k.deviceKeyId, alg: w.alg, enc: b64(w.enc), wrappedDek: b64(w.wrappedDek) });
  }
  const pdfs = [1, 2].map((n) => new TextEncoder().encode(`%PDF-1.7 보험사 ${n} 청구서`));
  const envs = await Promise.all(pdfs.map((p) => encryptField(dek, { tenantId, fieldTypeId: 7 }, p)));
  return {
    body: {
      dataKey: { id: dek.id, generation: rk.generation, wraps },
      documents: envs.map((e, i) => ({ targetSeq: i + 1, kind: 'fax_bundle', cipherBytes: e.length, sizeBytes: pdfs[i]!.length, sha256Cipher: hex(e), pdfSha256: hex(pdfs[i]!), pageCount: 3 })),
    },
    envs,
  };
}

describe('청구 문서 → document_ready → 전송 시작', () => {
  let early: Awaited<ReturnType<typeof makeDocs>>;
  it('서명 전(draft)에는 문서 등록 불가(409), 키도 넣지 않는다', async () => {
    early = await makeDocs();
    expect((await call('POST', `/claims/${claimId}/documents`, early.body)).json().error.code).toBe('rule_violation');
    const keys = await t.pg.query('select 1 from app.data_key where id = $1', [early.body.dataKey.id]);
    expect(keys.rows).toHaveLength(0);
  });

  it('signed → 문서 등록 → 본문 업로드 전 document-ready는 409 → 업로드 후 document_ready, 대상도 document_ready', async () => {
    const img = await encryptFor(t, P.fresh, tenantId, P.userId, new Uint8Array(32).fill(1), 7);
    const imgId = (await call('POST', '/files', { purpose: 'signature_image', mime: 'image/png', sizeBytes: 32, cipherBytes: img.envelope.length, sha256Cipher: hex(img.envelope), dataKey: img.dataKey })).json().fileId;
    await t.app.inject({ method: 'PUT', url: `/v1/files/${imgId}/content`, headers: { ...bearer(P.fresh), 'content-type': 'application/octet-stream' }, payload: Buffer.from(img.envelope) });
    await call('POST', `/claims/${claimId}/signatures`, { partyRole: 'insured', signerName: '홍길동', imageFileId: imgId, previewSha256: await previewSha(t, claimId) });
    const v = (await call('GET', `/claims/${claimId}`)).json().version;
    expect((await call('POST', `/claims/${claimId}/status`, { to: 'signed', version: v })).json().status).toBe('signed');

    // 2)에서 실패한 요청(같은 암호문 두 개 — 유일성 위반)은 키만 남긴다: 같은 묶음의 재시도가 그 키를 다시 쓴다
    const dup = { ...early.body, documents: early.body.documents.map((d) => ({ ...d, sha256Cipher: early.body.documents[0]!.sha256Cipher })) };
    expect((await call('POST', `/claims/${claimId}/documents`, dup)).statusCode).toBeGreaterThanOrEqual(400);
    expect((await t.pg.query('select 1 from app.data_key where id = $1', [early.body.dataKey.id])).rows).toHaveLength(1);

    // 같은 DEK id 에 다른 키 묶음(다른 래핑)을 실으면 그 DEK 로 문서를 쓰지 않는다(문서를 열 수 없게 되므로)
    const other = await makeDocs();
    const forged = { ...other.body, dataKey: { ...other.body.dataKey, id: early.body.dataKey.id } };
    expect((await call('POST', `/claims/${claimId}/documents`, forged)).json().error.code).toBe('data_key_conflict');

    // 실패한 요청을 같은 묶음(같은 DEK)으로 다시 보낸다: DEK 는 앞 요청에서 이미 들어갔다
    const { body, envs } = early;
    const reg = await call('POST', `/claims/${claimId}/documents`, body);
    expect(reg.statusCode).toBe(201);
    const items = reg.json().items as { fileId: string; targetSeq: number }[];
    expect(items.map((x) => x.targetSeq)).toEqual([1, 2]);
    expect((await call('POST', `/claims/${claimId}/document-ready`)).json().error.code).toBe('documents_not_uploaded');
    for (const [i, it] of items.entries())
      expect((await t.app.inject({ method: 'PUT', url: `/v1/files/${it.fileId}/content`, headers: { ...bearer(P.fresh), 'content-type': 'application/octet-stream' }, payload: Buffer.from(envs[i]!) })).statusCode).toBe(204);
    const ready = await call('POST', `/claims/${claimId}/document-ready`);
    expect(ready.json()).toEqual({ status: 'document_ready' });
    const c = (await call('GET', `/claims/${claimId}`)).json();
    expect(c.status).toBe('document_ready');
    expect(c.targets.map((x: { status: string }) => x.status)).toEqual(['document_ready', 'document_ready']);
  });

  it('전송 시작은 claim.send + 최근 MFA: 오래된 토큰은 403, 신선하면 sending', async () => {
    const v = (await call('GET', `/claims/${claimId}`)).json().version;
    t.clock.now += 6 * 60_000;
    expect((await call('POST', `/claims/${claimId}/status`, { to: 'sending', version: v })).json().error.code).toBe('mfa_required');
    const { totpAt, totpStep } = await import('@inzent/server-core');
    t.clock.now += 30_000;
    const fresh = (await call('POST', '/auth/totp/verify', { code: totpAt(P.totp, totpStep(t.clock.now)) })).json().accessToken;
    const s = await call('POST', `/claims/${claimId}/status`, { to: 'sending', version: v }, fresh);
    expect(s.json().status).toBe('sending');
  });

  it('기기·최근 MFA 없이 문서 등록·document-ready는 403', async () => {
    expect((await call('POST', `/claims/${claimId}/document-ready`, undefined, P.token)).statusCode).toBe(403);
  });
});
