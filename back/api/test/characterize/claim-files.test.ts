import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, encryptFor, addTestTarget, orgWithKeyedPlanner, previewSha, setSelfParties, startTestApp, type KeyedUser, type TestApp } from '../support';

// R02b 특성화(A 묶음): listAttachments·reorderAttachments·removeAttachment·listSignatures. 현재 동작을 고정한다.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let tenantId: string;
let P: KeyedUser;
const hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown, token: string | null = P.fresh) =>
  t.app.inject({ method, url: `/v1${url}`, headers: token ? bearer(token) : {}, payload: payload as object | undefined });

async function uploadFile(purpose: string, pages = 1): Promise<string> {
  const bytes = new Uint8Array(100).fill(pages);
  const e = await encryptFor(t, P.fresh, tenantId, P.userId, bytes, 7);
  const id = (await call('POST', '/files', { purpose, mime: 'image/jpeg', sizeBytes: 100, cipherBytes: e.envelope.length, sha256Cipher: hex(e.envelope), pageCount: pages, dataKey: e.dataKey })).json().fileId;
  await t.app.inject({ method: 'PUT', url: `/v1/files/${id}/content`, headers: { ...bearer(P.fresh), 'content-type': 'application/octet-stream' }, payload: Buffer.from(e.envelope) });
  return id;
}
const orders = async (claimId: string) =>
  (await t.pg.query<{ id: string; o: number; d: boolean }>(`select id, page_order o, deleted_at is not null d from app.claim_attachment where claim_id = $1 order by id`, [claimId])).rows;
const auditCount = async () => (await t.pg.query<{ n: number }>(`select count(*)::int n from audit.audit_log`)).rows[0]!.n;

/** 새 draft 청구 + 첨부 3개(1·2·3장) */
async function freshClaim() {
  const claimId = (await call('POST', '/claims', { line: 'non_life', signMode: 'in_person', insuredName: '홍길동', accidentType: 'disease', values: { accident_detail_mode: 'attached' } })).json().id as string;
  for (const pages of [1, 2, 3]) await call('POST', `/claims/${claimId}/attachments`, { fileId: await uploadFile('claim_attachment', pages), pageCount: pages });
  const [a1, a2, a3] = (await call('GET', `/claims/${claimId}/attachments`)).json().items.map((x: { id: string }) => x.id) as string[];
  return { claimId, a1: a1!, a2: a2!, a3: a3! };
}
/** 대면 서명 후 signed로 전이한 청구(첨부 잠금) */
async function signedClaim() {
  const c = await freshClaim();
  await setSelfParties(t,P.fresh,c.claimId);
  await addTestTarget(t, c.claimId);
  await call('POST', `/claims/${c.claimId}/signatures`, { partyRole: 'insured', signerName: '홍길동', imageFileId: await uploadFile('signature_image'), previewSha256: await previewSha(t, c.claimId) });
  const version = (await call('GET', `/claims/${c.claimId}`)).json().version;
  expect((await call('POST', `/claims/${c.claimId}/status`, { to: 'signed', version })).json().status).toBe('signed');
  return c;
}

beforeAll(async () => {
  t = await startTestApp();
  ({ tenantId, planner: P } = await orgWithKeyedPlanner(t, 'chcf'));
  const tpl = readFileSync(fileURLToPath(new URL('../../../../data/claim-templates/non_life/v1.json', import.meta.url)), 'utf8');
  await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 1, 'published', $1::jsonb, now())`, [tpl]);
}, 180_000);
afterAll(async () => {
  await t?.close();
});

describe('draft 청구(테스트마다 새 청구)', () => {
  it('listAttachments 성공: 200, { items(pageOrder 순), totalPages }', async () => {
    const { claimId, a1, a2, a3 } = await freshClaim();
    const r = await call('GET', `/claims/${claimId}/attachments`);
    expect(r.statusCode).toBe(200);
    expect(r.json().totalPages).toBe(6);
    expect(r.json().items.map((x: { id: string; pageOrder: number; pageCount: number }) => [x.id, x.pageOrder, x.pageCount])).toEqual([[a1, 1, 1], [a2, 2, 2], [a3, 3, 3]]);
    expect(r.json().items[0]).toMatchObject({ kind: 'document', imageMode: 'original', uploadedBy: 'planner', fileId: expect.any(String) });
  });

  it('listAttachments 오류: 없는 청구는 404 not_found', async () => {
    const r = await call('GET', `/claims/${randomUUID()}/attachments`);
    expect(r.statusCode).toBe(404);
    expect(r.json().error.code).toBe('not_found');
  });

  it('reorderAttachments 성공: 200, 보낸 순서대로 1..n, audit 기록 없음(현재 동작)', async () => {
    const { claimId, a1, a2, a3 } = await freshClaim();
    const before = await auditCount();
    const r = await call('PUT', `/claims/${claimId}/attachments/order`, { ids: [a3, a1, a2] });
    expect(r.statusCode).toBe(200);
    expect(r.json().items.map((x: { id: string; pageOrder: number }) => [x.id, x.pageOrder])).toEqual([[a3, 1], [a1, 2], [a2, 3]]);
    expect(r.json().totalPages).toBe(6);
    expect(await auditCount()).toBe(before);
  });

  it('reorderAttachments 오류·원자성(사전 검사형): 일부·중복 id는 400 bad_order, 순서 그대로', async () => {
    const { claimId, a1, a3 } = await freshClaim();
    const before = await orders(claimId);
    for (const ids of [[a3, a1], [a3, a1, a1]]) {
      const r = await call('PUT', `/claims/${claimId}/attachments/order`, { ids });
      expect(r.statusCode).toBe(400);
      expect(r.json().error.code).toBe('bad_order');
    }
    expect(await orders(claimId)).toEqual(before);
  });

  it('removeAttachment 성공: 200, 남은 첨부를 1..n으로 당긴 목록 반환, 소프트 삭제, audit 기록 없음(현재 동작)', async () => {
    const { claimId, a1, a2, a3 } = await freshClaim();
    const before = await auditCount();
    const r = await call('DELETE', `/claims/${claimId}/attachments/${a1}`);
    expect(r.statusCode).toBe(200);
    expect(r.json().items.map((x: { id: string; pageOrder: number }) => [x.id, x.pageOrder])).toEqual([[a2, 1], [a3, 2]]);
    expect(r.json().totalPages).toBe(5);
    expect((await orders(claimId)).find((x) => x.id === a1)).toMatchObject({ d: true }); // 행은 남음
    expect(await auditCount()).toBe(before);
  });

  it('removeAttachment 오류: 이미 지운·없는 첨부는 404 not_found', async () => {
    const { claimId, a1 } = await freshClaim();
    await call('DELETE', `/claims/${claimId}/attachments/${a1}`);
    for (const id of [a1, randomUUID()]) {
      const r = await call('DELETE', `/claims/${claimId}/attachments/${id}`);
      expect(r.statusCode).toBe(404);
      expect(r.json().error.code).toBe('not_found');
    }
  });

  it('listSignatures 성공: 200, 서명 전에는 빈 목록', async () => {
    const { claimId } = await freshClaim();
    const r = await call('GET', `/claims/${claimId}/signatures`);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ items: [] });
  });

  it('listSignatures 현재 동작: 없는 청구도 404가 아니라 200 빈 목록(결함 후보 A-1)', async () => {
    const r = await call('GET', `/claims/${randomUUID()}/signatures`);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ items: [] });
  });

  it('listSignatures 오류: 토큰 없으면 401 unauthorized', async () => {
    const { claimId } = await freshClaim();
    const r = await call('GET', `/claims/${claimId}/signatures`, undefined, null);
    expect(r.statusCode).toBe(401);
    expect(r.json().error.code).toBe('unauthorized');
  });
});

describe('signed 청구(첨부 잠금, 테스트마다 새 청구)', () => {
  it('listSignatures 성공: 200, 서명 행 형태', async () => {
    const { claimId } = await signedClaim();
    const r = await call('GET', `/claims/${claimId}/signatures`);
    expect(r.statusCode).toBe(200);
    expect(r.json().items).toEqual([
      { id: expect.any(String), partyRole: 'insured', signerName: '홍길동', method: 'in_person', imageFileId: expect.any(String), signedAt: expect.any(String), invalidatedAt: null },
    ]);
  });

  it('reorderAttachments 오류·원자성(tx 중간 롤백형): signed면 첨부 갱신에서 DB 트리거가 거부 → 409 claim_locked, 순서 그대로', async () => {
    const { claimId, a1, a2, a3 } = await signedClaim();
    const before = await orders(claimId);
    const r = await call('PUT', `/claims/${claimId}/attachments/order`, { ids: [a3, a2, a1] });
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe('claim_locked');
    expect(await orders(claimId)).toEqual(before);
  });

  it('removeAttachment 오류·원자성(tx 중간 롤백형): signed면 409 claim_locked, 삭제·순서 변화 없음', async () => {
    const { claimId, a3 } = await signedClaim();
    const before = await orders(claimId);
    const r = await call('DELETE', `/claims/${claimId}/attachments/${a3}`);
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe('claim_locked');
    expect(await orders(claimId)).toEqual(before);
  });

  it('listAttachments 성공: signed여도 읽기는 된다', async () => {
    const { claimId, a1, a2, a3 } = await signedClaim();
    const r = await call('GET', `/claims/${claimId}/attachments`);
    expect(r.statusCode).toBe(200);
    expect(r.json().items.map((x: { id: string }) => x.id)).toEqual([a1, a2, a3]);
  });
});
