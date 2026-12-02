import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, encryptFor, orgWithKeyedPlanner, startTestApp, type KeyedUser, type TestApp } from './support';

// TASK-065 첨부(F11)·TASK-064 대면 서명(F10): 암호문 파일을 청구에 연결, 50장·draft·불변·무효화 규칙은 DB
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let tenantId: string;
let P: KeyedUser;
const hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(P.fresh), payload: payload as object | undefined });

async function uploadFile(purpose: string, pages = 1, body = true): Promise<string> {
  const bytes = new Uint8Array(100).fill(pages);
  const e = await encryptFor(t, P.fresh, tenantId, P.userId, bytes, 7);
  const id = (await call('POST', '/files', { purpose, mime: 'image/jpeg', sizeBytes: 100, cipherBytes: e.envelope.length, sha256Cipher: hex(e.envelope), pageCount: pages, dataKey: e.dataKey })).json().fileId;
  if (body) await t.app.inject({ method: 'PUT', url: `/v1/files/${id}/content`, headers: { ...bearer(P.fresh), 'content-type': 'application/octet-stream' }, payload: Buffer.from(e.envelope) });
  return id;
}

let claimId: string;
beforeAll(async () => {
  t = await startTestApp();
  ({ tenantId, planner: P } = await orgWithKeyedPlanner(t, 'cf'));
  const tpl = readFileSync(fileURLToPath(new URL('../../../data/claim-templates/non_life/v1.json', import.meta.url)), 'utf8');
  await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 1, 'published', $1::jsonb, now())`, [tpl]);
  claimId = (await call('POST', '/claims', { line: 'non_life', signMode: 'in_person', insuredName: '홍길동', accidentType: 'disease', values: { accident_detail_mode: 'attached' } })).json().id;
}, 180_000);
afterAll(async () => {
  await t?.close();
});

describe('첨부(F11)', () => {
  let a1: string;
  let a2: string;
  it('끝에 붙이고, 합계 50장을 넘으면 409, 첨부용이 아닌 파일은 400', async () => {
    const f30 = await uploadFile('claim_attachment', 30);
    const f20 = await uploadFile('claim_attachment', 20);
    const r1 = await call('POST', `/claims/${claimId}/attachments`, { fileId: f30, pageCount: 30 });
    expect(r1.statusCode).toBe(201);
    const r2 = await call('POST', `/claims/${claimId}/attachments`, { fileId: f20, pageCount: 20, imageMode: 'scan' });
    expect(r2.json()).toMatchObject({ totalPages: 50 });
    [a1, a2] = r2.json().items.map((x: { id: string }) => x.id);
    const f1 = await uploadFile('claim_attachment', 1);
    expect((await call('POST', `/claims/${claimId}/attachments`, { fileId: f1 })).json().error.code).toBe('too_many_pages');
    const sig = await uploadFile('signature_image');
    expect((await call('POST', `/claims/${claimId}/attachments`, { fileId: sig })).json().error.code).toBe('bad_file');
  });

  it('순서 바꾸기(전부를 한 번씩), 삭제하면 빈 자리를 당긴다', async () => {
    const r = await call('PUT', `/claims/${claimId}/attachments/order`, { ids: [a2, a1] });
    expect(r.json().items.map((x: { id: string; pageOrder: number }) => [x.id, x.pageOrder])).toEqual([[a2, 1], [a1, 2]]);
    expect((await call('PUT', `/claims/${claimId}/attachments/order`, { ids: [a2] })).json().error.code).toBe('bad_order');
    const d = await call('DELETE', `/claims/${claimId}/attachments/${a2}`);
    expect(d.json().items.map((x: { id: string; pageOrder: number }) => [x.id, x.pageOrder])).toEqual([[a1, 1]]);
    expect(d.json().totalPages).toBe(30);
  });
});

describe('대면 서명(F10)', () => {
  let version: number;
  it('서명 이미지 파일로 역할별 1개, 같은 역할 두 번은 409, 이미지 용도가 아니면 400', async () => {
    // 본문을 아직 올리지 않은 이미지로는 서명을 남기지 않는다
    expect((await call('POST', `/claims/${claimId}/signatures`, { partyRole: 'insured', signerName: '홍길동', imageFileId: await uploadFile('signature_image', 1, false), previewSha256: 'f'.repeat(64) })).json().error.code).toBe('documents_not_uploaded');
    const img = await uploadFile('signature_image');
    const s = await call('POST', `/claims/${claimId}/signatures`, { partyRole: 'insured', signerName: '홍길동', imageFileId: img, previewSha256: 'a'.repeat(64) });
    expect(s.statusCode).toBe(201);
    expect(s.json()).toMatchObject({ partyRole: 'insured', method: 'in_person', invalidatedAt: null });
    expect((await call('POST', `/claims/${claimId}/signatures`, { partyRole: 'insured', signerName: '홍길동', imageFileId: await uploadFile('signature_image'), previewSha256: 'b'.repeat(64) })).json().error.code).toBe('already_signed');
    const att = await uploadFile('claim_attachment');
    expect((await call('POST', `/claims/${claimId}/signatures`, { partyRole: 'contractor', signerName: '홍길동', imageFileId: att, previewSha256: 'c'.repeat(64) })).json().error.code).toBe('bad_file');
    version = (await call('GET', `/claims/${claimId}`)).json().version;
  });

  it('signed가 되면 첨부 잠금(409), draft로 되돌리면 서명은 무효 표시(행은 남음)되고 다시 서명할 수 있다', async () => {
    const s = await call('POST', `/claims/${claimId}/status`, { to: 'signed', version });
    expect(s.json().status).toBe('signed');
    expect((await call('POST', `/claims/${claimId}/attachments`, { fileId: await uploadFile('claim_attachment') })).json().error.code).toBe('claim_locked');
    const back = await call('PATCH', `/claims/${claimId}`, { signMode: 'in_person', insuredName: '홍길동', accidentType: 'disease', values: { accident_detail_mode: 'attached' }, version: s.json().version, revertToDraft: true });
    expect(back.json().status).toBe('draft');
    const sigs = (await call('GET', `/claims/${claimId}/signatures`)).json().items;
    expect(sigs).toHaveLength(1);
    expect(sigs[0].invalidatedAt).not.toBeNull();
    expect((await call('POST', `/claims/${claimId}/signatures`, { partyRole: 'insured', signerName: '홍길동', imageFileId: await uploadFile('signature_image'), previewSha256: 'd'.repeat(64) })).statusCode).toBe(201);
  });
});

describe('서명 뒤 첨부 변경(D-054, 0024)', () => {
  const live = async (id: string) =>
    (await call('GET', `/claims/${id}/signatures`)).json().items.filter((x: { invalidatedAt: string | null }) => !x.invalidatedAt).length;
  const signIt = async (id: string) =>
    expect((await call('POST', `/claims/${id}/signatures`, { partyRole: 'insured', signerName: '홍길동', imageFileId: await uploadFile('signature_image'), previewSha256: 'e'.repeat(64) })).statusCode).toBe(201);

  it('같은 순서 PUT order는 쓰지 않아 서명 유지, 순서를 바꾸거나 추가·삭제하면 서명 무효 + 감사(source claim_attachment)', async () => {
    const id = (await call('POST', '/claims', { line: 'non_life', signMode: 'in_person', insuredName: '홍길동', accidentType: 'disease', values: { accident_detail_mode: 'attached' } })).json().id as string;
    await call('POST', `/claims/${id}/attachments`, { fileId: await uploadFile('claim_attachment') });
    const [b1, b2] = (await call('POST', `/claims/${id}/attachments`, { fileId: await uploadFile('claim_attachment') })).json().items.map((x: { id: string }) => x.id);
    await signIt(id);
    const same = await call('PUT', `/claims/${id}/attachments/order`, { ids: [b1, b2] });
    expect(same.statusCode).toBe(200);
    expect(await live(id)).toBe(1);
    expect((await call('PUT', `/claims/${id}/attachments/order`, { ids: [b2, b1] })).statusCode).toBe(200);
    expect(await live(id)).toBe(0);
    await signIt(id);
    expect((await call('POST', `/claims/${id}/attachments`, { fileId: await uploadFile('claim_attachment') })).statusCode).toBe(201);
    expect(await live(id)).toBe(0);
    await signIt(id);
    expect((await call('DELETE', `/claims/${id}/attachments/${b1}`)).statusCode).toBe(200);
    expect(await live(id)).toBe(0);
    const a = await t.pg.query<{ meta: { source: string; op: string; invalidated: number } }>(
      `select meta from audit.audit_log where action = 'claim_content_change' and entity_id = $1 order by id`,
      [id],
    );
    expect(a.rows.map((r) => [r.meta.source, r.meta.op, r.meta.invalidated])).toEqual([
      ['claim_attachment', 'update', 1],
      ['claim_attachment', 'insert', 1],
      ['claim_attachment', 'update', 1],
    ]);
  });
});
