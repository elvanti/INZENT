import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, encryptFor, orgWithKeyedPlanner, previewSha, startTestApp, type KeyedUser, type TestApp } from './support';

// TASK-044 동의·위임 기록(F06): 근거(서명·증빙 파일) 규칙, 고객용 동의 5종 상태·청구 가능 여부, 철회
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let tenantId: string;
let P: KeyedUser;
const TYPES = ['collect_use', 'unique_id', 'sensitive', 'third_party', 'claim_delegation'];
const docs: Record<string, string> = {};
const hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const call = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(P.fresh), payload: payload as object | undefined });
async function upload(purpose: string): Promise<string> {
  const e = await encryptFor(t, P.fresh, tenantId, P.userId, new Uint8Array(64).fill(1), 7);
  const id = (await call('POST', '/files', { purpose, mime: 'image/jpeg', sizeBytes: 64, cipherBytes: e.envelope.length, sha256Cipher: hex(e.envelope), dataKey: e.dataKey })).json().fileId;
  await t.app.inject({ method: 'PUT', url: `/v1/files/${id}/content`, headers: { ...bearer(P.fresh), 'content-type': 'application/octet-stream' }, payload: Buffer.from(e.envelope) });
  return id;
}

let customerId: string;
let signatureId: string;
beforeAll(async () => {
  t = await startTestApp();
  ({ tenantId, planner: P } = await orgWithKeyedPlanner(t, 'cs'));
  for (const type of TYPES) {
    docs[type] = randomUUID();
    await t.pg.query(`insert into ref.consent_document (id, consent_type, version, body_sha256, body_object_key, effective_at) values ($1, $2, '2026-01', $3, 'k', '2026-01-01')`, [docs[type], type, Buffer.alloc(32, 1)]);
  }
  const tpl = readFileSync(fileURLToPath(new URL('../../../data/claim-templates/non_life/v1.json', import.meta.url)), 'utf8');
  await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 1, 'published', $1::jsonb, now())`, [tpl]);
  customerId = (await call('POST', '/customers', { fields: { name: '홍길동' } })).json().id;
  const claimId = (await call('POST', '/claims', { line: 'non_life', signMode: 'in_person', insuredName: '홍길동', insuredCustomerId: customerId, accidentType: 'disease', values: { accident_detail_mode: 'attached' } })).json().id;
  signatureId = (await call('POST', `/claims/${claimId}/signatures`, { partyRole: 'insured', signerName: '홍길동', imageFileId: await upload('signature_image'), previewSha256: await previewSha(t, claimId), consentDocumentIds: Object.values(docs) })).json().id;
}, 180_000);
afterAll(async () => {
  await t?.close();
});

const status = async () => (await call('GET', `/customers/${customerId}/consents`)).json();

describe('동의 기록·상태', () => {
  it('처음에는 5종 모두 missing, 청구 불가', async () => {
    const s = await status();
    expect(s.ready).toBe(false);
    expect(s.statuses.map((x: { state: string }) => x.state)).toEqual(Array(5).fill('missing'));
  });

  it('근거 없는 기록은 400(서명 방식은 서명, 종이는 증빙 파일), 다른 용도 파일은 400', async () => {
    const base = { consentDocumentId: docs.collect_use, granted: true };
    expect((await call('POST', `/customers/${customerId}/consents`, { ...base, method: 'in_person_signature' })).json().error.code).toBe('invalid_consent');
    expect((await call('POST', `/customers/${customerId}/consents`, { ...base, method: 'paper_upload' })).json().error.code).toBe('invalid_consent');
    const wrong = await upload('claim_attachment');
    expect((await call('POST', `/customers/${customerId}/consents`, { ...base, method: 'paper_upload', evidenceFileId: wrong })).json().error.code).toBe('bad_evidence');
  });

  it('서명·스캔 파일을 근거로 5종을 받으면 청구 가능, 하나 철회하면 불가', async () => {
    const ids: string[] = [];
    for (const type of TYPES.slice(0, 4))
      ids.push((await call('POST', `/customers/${customerId}/consents`, { consentDocumentId: docs[type], granted: true, method: 'in_person_signature', signatureId })).json().id);
    const scan = await upload('consent_evidence');
    const r = await call('POST', `/customers/${customerId}/consents`, { consentDocumentId: docs.claim_delegation, granted: true, method: 'paper_upload', evidenceFileId: scan });
    expect(r.statusCode).toBe(201);
    expect((await status()).ready).toBe(true);
    expect((await call('POST', `/consents/${ids[0]}/revoke`)).statusCode).toBe(204);
    const s = await status();
    expect(s.ready).toBe(false);
    expect(s.statuses.find((x: { consentType: string }) => x.consentType === 'collect_use').state).toBe('revoked');
    expect((await call('POST', `/consents/${ids[0]}/revoke`)).statusCode).toBe(404);
  });

  it('거부(granted=false)는 refused로 남는다', async () => {
    await call('POST', `/customers/${customerId}/consents`, { consentDocumentId: docs.third_party, granted: false, method: 'in_person_signature', signatureId });
    expect((await status()).statuses.find((x: { consentType: string }) => x.consentType === 'third_party').state).toBe('refused');
  });
});

describe('미래 시각 동의(R03a, #17 B1)', () => {
  it('granted_at이 지금보다 뒤인 기록은 유효로 보지 않는다(invalid, granted_in_future)', async () => {
    await t.pg.query(
      `insert into app.consent_record (tenant_id, customer_id, consent_document_id, granted, method, signature_id, collected_by_user_id, granted_at)
       values ($1, $2, $3, true, 'in_person_signature', $4, $5, $6::timestamptz + interval '30 days')`,
      // 벽시계(now())가 아니라 테스트 시계 기준으로 미래(환경마다 결과가 달라지지 않게)
      [tenantId, customerId, docs.collect_use, signatureId, P.userId, new Date(t.clock.now).toISOString()],
    );
    const s = await status();
    const cu = s.statuses.find((x: { consentType: string }) => x.consentType === 'collect_use');
    expect(cu.state).toBe('invalid');
    expect(cu.issues.map((i: { code: string }) => i.code)).toEqual(['granted_in_future']);
    expect(s.ready).toBe(false);
  });
});
