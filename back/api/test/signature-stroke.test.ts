import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { decryptField, encryptField, unwrapDek } from '@inzent/crypto-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { b64, bearer, encryptFor, orgWithKeyedPlanner, previewSha, startTestApp, unb64, type KeyedUser, type TestApp } from './support';

// 대면 서명 획(stroke_enc): 서명 이미지와 같은 DEK·항목 종류 6으로 브라우저가 암호화 → 서버는 헤더만 검사·저장,
// 읽기는 민감 경로(기기 + 최근 MFA, 소유 planner)로만. 서버·DB에는 평문 없음.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let tenantId: string;
let ownerToken: string;
let P: KeyedUser;
let claimId: string;
const STROKE = new TextEncoder().encode(JSON.stringify([[0, 0, 0.5, 0], [10, 4, 0.7, 16], [22, 9, 0.6, 33]]));
const hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const call = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown, token = P.fresh) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(token), payload: payload as object | undefined });

async function signatureImage() {
  const e = await encryptFor(t, P.fresh, tenantId, P.userId, new Uint8Array(80).fill(3), 7);
  const id = (await call('POST', '/files', { purpose: 'signature_image', mime: 'image/png', sizeBytes: 80, cipherBytes: e.envelope.length, sha256Cipher: hex(e.envelope), dataKey: e.dataKey })).json().fileId;
  await t.app.inject({ method: 'PUT', url: `/v1/files/${id}/content`, headers: { ...bearer(P.fresh), 'content-type': 'application/octet-stream' }, payload: Buffer.from(e.envelope) });
  return { id, dek: e.dek };
}

beforeAll(async () => {
  t = await startTestApp();
  ({ tenantId, ownerToken, planner: P } = await orgWithKeyedPlanner(t, 'st'));
  const tpl = readFileSync(fileURLToPath(new URL('../../../data/claim-templates/non_life/v1.json', import.meta.url)), 'utf8');
  await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 1, 'published', $1::jsonb, now())`, [tpl]);
  claimId = (await call('POST', '/claims', { line: 'non_life', signMode: 'in_person', insuredName: '홍길동', accidentType: 'disease', values: { accident_detail_mode: 'attached' } })).json().id;
}, 180_000);
afterAll(async () => {
  await t?.close();
});

describe('서명 획 암호화 저장·민감 읽기', () => {
  let sigId: string;
  it('다른 DEK·다른 항목 종류의 획은 400, 맞으면 저장(DB에는 암호문만)', async () => {
    const img = await signatureImage();
    const other = await signatureImage();
    const base = { partyRole: 'insured', signerName: '홍길동', imageFileId: img.id, previewSha256: await previewSha(t, claimId) };
    const wrongKey = await encryptField(other.dek, { tenantId, fieldTypeId: 6 }, STROKE);
    expect((await call('POST', `/claims/${claimId}/signatures`, { ...base, strokeEnc: b64(wrongKey) })).json().error.code).toBe('bad_envelope');
    const wrongType = await encryptField(img.dek, { tenantId, fieldTypeId: 7 }, STROKE);
    expect((await call('POST', `/claims/${claimId}/signatures`, { ...base, strokeEnc: b64(wrongType) })).json().error.code).toBe('bad_envelope');
    const ok = await encryptField(img.dek, { tenantId, fieldTypeId: 6 }, STROKE);
    const r = await call('POST', `/claims/${claimId}/signatures`, { ...base, strokeEnc: b64(ok) });
    expect(r.statusCode).toBe(201);
    sigId = r.json().id;
    const raw = await t.pg.query<{ s: Buffer }>(`select stroke_enc s from app.signature where id = $1`, [sigId]);
    expect(raw.rows[0]!.s.includes(Buffer.from(STROKE))).toBe(false);
  });

  it('읽기: 이 기기 래핑본으로 풀면 원래 획, 감사 sensitive_fetch, 기기 없거나 MFA 오래되면 403', async () => {
    const r = (await call('GET', `/claims/${claimId}/signatures/${sigId}/stroke`)).json();
    const dek = await unwrapDek({ alg: r.alg, enc: unb64(r.enc), wrappedDek: unb64(r.wrappedDek) }, { deviceKeyId: P.deviceId, keyPair: P.kp }, { tenantId, dataKeyId: r.dataKeyId });
    expect(await decryptField(dek, { tenantId, fieldTypeId: 6 }, unb64(r.strokeEnc))).toEqual(STROKE);
    expect((await t.pg.query(`select 1 from audit.audit_log where action = 'sensitive_fetch' and entity_type = 'signature' and entity_id = $1`, [sigId])).rows).toHaveLength(1);
    expect((await call('GET', `/claims/${claimId}/signatures/${sigId}/stroke`, undefined, ownerToken)).json().error.code).toBe('device_required');
    t.clock.now += 6 * 60_000;
    expect((await call('GET', `/claims/${claimId}/signatures/${sigId}/stroke`)).json().error.code).toBe('mfa_required');
  });
});
