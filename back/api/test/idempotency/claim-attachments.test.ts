import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, encryptFor, orgWithKeyedPlanner, startTestApp, type KeyedUser, type TestApp } from '../support';

// 멱등성 리뷰(refactor/idempotency-review.md I-1): addAttachment를 같은 본문으로 다시 보내면 어떻게 되는가.
// PGlite는 연결이 하나라 Promise.all도 트랜잭션 단위로 직렬 실행된다(실 PG의 동시 경쟁은 재현되지 않는다).
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let tenantId: string;
let P: KeyedUser;
const hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const call = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(P.fresh), payload: payload as object | undefined });

async function uploadFile(): Promise<string> {
  const e = await encryptFor(t, P.fresh, tenantId, P.userId, new Uint8Array(100).fill(1), 7);
  const id = (await call('POST', '/files', { purpose: 'claim_attachment', mime: 'image/jpeg', sizeBytes: 100, cipherBytes: e.envelope.length, sha256Cipher: hex(e.envelope), pageCount: 1, dataKey: e.dataKey })).json().fileId;
  await t.app.inject({ method: 'PUT', url: `/v1/files/${id}/content`, headers: { ...bearer(P.fresh), 'content-type': 'application/octet-stream' }, payload: Buffer.from(e.envelope) });
  return id;
}
const newClaim = async () =>
  (await call('POST', '/claims', { line: 'non_life', signMode: 'in_person', insuredName: '홍길동', accidentType: 'disease', values: { accident_detail_mode: 'attached' } })).json().id as string;

beforeAll(async () => {
  t = await startTestApp();
  ({ tenantId, planner: P } = await orgWithKeyedPlanner(t, 'idem-att'));
  const tpl = readFileSync(fileURLToPath(new URL('../../../../data/claim-templates/non_life/v1.json', import.meta.url)), 'utf8');
  await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 1, 'published', $1::jsonb, now())`, [tpl]);
}, 180_000);
afterAll(async () => {
  await t?.close();
});

describe('addAttachment 재전송(I-1 수정: 같은 청구·같은 파일은 살아 있는 첨부 1개)', () => {
  it('같은 fileId를 순차로 두 번 보내면 둘 다 201이고 응답이 같다. 첨부는 1건(순서 1), 장수 1', async () => {
    const claimId = await newClaim();
    const fileId = await uploadFile();
    const body = { fileId, pageCount: 1 };
    const r1 = await call('POST', `/claims/${claimId}/attachments`, body);
    const r2 = await call('POST', `/claims/${claimId}/attachments`, body);
    expect([r1.statusCode, r2.statusCode]).toEqual([201, 201]);
    expect(r2.json()).toEqual(r1.json());
    expect((r2.json().items as { fileId: string; pageOrder: number }[]).map((i) => [i.fileId, i.pageOrder])).toEqual([[fileId, 1]]);
    expect(r2.json().totalPages).toBe(1);
  });

  it('Promise.all 동시 2건도 둘 다 201, 첨부 1건(청구 단위 잠금 뒤 중복 확인)', async () => {
    const claimId = await newClaim();
    const fileId = await uploadFile();
    const rs = await Promise.all([1, 2].map(() => call('POST', `/claims/${claimId}/attachments`, { fileId, pageCount: 1 })));
    expect(rs.map((r) => r.statusCode)).toEqual([201, 201]);
    const list = (await call('GET', `/claims/${claimId}/attachments`)).json().items as { fileId: string }[];
    expect(list.filter((i) => i.fileId === fileId)).toHaveLength(1);
  });

  it('같은 파일을 다른 설정(장수)으로 다시 붙이면 재전송이 아니므로 409 already_attached, 첨부는 그대로 1건', async () => {
    const claimId = await newClaim();
    const fileId = await uploadFile();
    expect((await call('POST', `/claims/${claimId}/attachments`, { fileId, pageCount: 1 })).statusCode).toBe(201);
    const r = await call('POST', `/claims/${claimId}/attachments`, { fileId, pageCount: 2 });
    expect([r.statusCode, r.json().error.code]).toEqual([409, 'already_attached']);
    expect((await call('GET', `/claims/${claimId}/attachments`)).json().totalPages).toBe(1);
  });

  it('삭제한 뒤 같은 파일을 다시 붙이는 것은 허용(살아 있는 첨부 기준)', async () => {
    const claimId = await newClaim();
    const fileId = await uploadFile();
    const a = (await call('POST', `/claims/${claimId}/attachments`, { fileId, pageCount: 1 })).json().items[0].id as string;
    expect((await t.app.inject({ method: 'DELETE', url: `/v1/claims/${claimId}/attachments/${a}`, headers: bearer(P.fresh) })).statusCode).toBe(200);
    const again = await call('POST', `/claims/${claimId}/attachments`, { fileId, pageCount: 1 });
    expect(again.statusCode).toBe(201);
    expect(again.json().items).toHaveLength(1);
  });
});
