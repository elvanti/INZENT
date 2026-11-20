import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, encryptFor, orgWithKeyedPlanner, startTestApp, type KeyedUser, type TestApp } from '../support';

// R02b 특성화(B 묶음): downloadFileContent. 현재 동작을 고정한다(리팩터 전후 비교용).
// 순서(baseline §4): tenant tx(파일 조회 + download audit, 커밋) → tx 밖 objectStore.get.
// 그래서 본문이 없어 404가 나도 download audit은 남는다 — 결함 B-2로 refactor/R02b-B.md에 기록했다.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let tenantId: string;
let P: KeyedUser;
const hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const q = async <T>(text: string, params: unknown[] = []) => (await t.pg.query<T>(text, params)).rows;
const downloads = (id: string) => q(`select 1 from audit.audit_log where action = 'download' and entity_type = 'file_object' and entity_id = $1`, [id]);
const get = (id: string, token = P.fresh) => t.app.inject({ method: 'GET', url: `/v1/files/${id}/content`, headers: bearer(token) });
async function register(upload: boolean) {
  const bytes = new Uint8Array(64).fill(9);
  const e = await encryptFor(t, P.fresh, tenantId, P.userId, bytes, 7);
  const id = (await t.app.inject({ method: 'POST', url: '/v1/files', headers: bearer(P.fresh), payload: { purpose: 'claim_attachment', mime: 'image/png', sizeBytes: 64, cipherBytes: e.envelope.length, sha256Cipher: hex(e.envelope), dataKey: e.dataKey } })).json().fileId as string;
  if (upload) await t.app.inject({ method: 'PUT', url: `/v1/files/${id}/content`, headers: { ...bearer(P.fresh), 'content-type': 'application/octet-stream' }, payload: Buffer.from(e.envelope) });
  return { id, envelope: e.envelope };
}

beforeAll(async () => {
  t = await startTestApp();
  ({ tenantId, planner: P } = await orgWithKeyedPlanner(t, 'ch-fi'));
}, 180_000);
afterAll(async () => {
  await t?.close();
});

describe('downloadFileContent', () => {
  it('성공: 200 application/octet-stream, 본문 = 올린 암호문, audit download(file_object) 1행', async () => {
    const f = await register(true);
    const r = await get(f.id);
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('application/octet-stream');
    expect(new Uint8Array(r.rawPayload)).toEqual(f.envelope);
    expect(await downloads(f.id)).toHaveLength(1);
  });

  it('오류: 없는 파일은 404 not_found, audit 없음', async () => {
    const id = randomUUID();
    const r = await get(id);
    expect([r.statusCode, r.json().error.code]).toEqual([404, 'not_found']);
    expect(await downloads(id)).toHaveLength(0);
  });

  it('오류(결함 B-2 고정): 등록만 하고 본문이 없으면 404 not_found — 그래도 download audit 1행이 남는다', async () => {
    const f = await register(false);
    const r = await get(f.id);
    expect([r.statusCode, r.json().error.code]).toEqual([404, 'not_found']);
    expect(await downloads(f.id)).toHaveLength(1);
  });

  it('오류: 토큰 없으면 401 unauthorized', async () => {
    const r = await t.app.inject({ method: 'GET', url: `/v1/files/${randomUUID()}/content` });
    expect([r.statusCode, r.json().error.code]).toEqual([401, 'unauthorized']);
  });
});
