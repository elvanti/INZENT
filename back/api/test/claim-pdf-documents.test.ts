import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { encryptField } from '@inzent/crypto-core';
import { ENC_FIELD_TYPE_IDS } from '@inzent/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { b64, bearer, encryptFor, orgWithKeyedPlanner, previewSha, setSelfParties, startTestApp, type KeyedUser, type TestApp } from './support';

// D-053 T2-4(FN-040) 서버 쪽 고정: 브라우저가 조립한 청구 PDF는 암호문으로만 저장된다.
// ① 대상 중 하나라도 살아 있는 fax_bundle이 없으면 document_ready 거부(409 documents_missing, 상태 유지)
// ② 평문 PDF를 본문으로 올리면(크기·해시를 평문 기준으로 등록해도) 봉투가 아니라서 거부(400 bad_envelope) — 저장소에 평문 0
// ③ 민감 값 열람 응답의 서명 commitment = 암호문 sha256(브라우저가 commitment_verified를 정하는 근거), 요청 본문·로그에 평문 0
vi.setConfig({ testTimeout: 60_000 });
const FILE = ENC_FIELD_TYPE_IDS.file;
const SECRET = { accident_detail: '좌측무릎인대파열PLAINTEXT' };
const PLAINS = ['좌측무릎인대파열', 'PLAINTEXT'];
const hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const logs: string[] = [];
const bodies: unknown[] = [];
let t: TestApp;
let tenantId: string;
let P: KeyedUser;
const call = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown, token = P.fresh) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(token), payload: payload as object | undefined });
const putContent = (fileId: string, bytes: Uint8Array) =>
  t.app.inject({ method: 'PUT', url: `/v1/files/${fileId}/content`, headers: { ...bearer(P.fresh), 'content-type': 'application/octet-stream' }, payload: Buffer.from(bytes) });

beforeAll(async () => {
  t = await startTestApp({
    logStream: new Writable({
      write(c: Buffer, _e, cb) {
        logs.push(c.toString('utf8'));
        cb();
      },
    }),
    bodies,
  });
  ({ tenantId, planner: P } = await orgWithKeyedPlanner(t, 'pdf'));
  const tpl = readFileSync(fileURLToPath(new URL('../../../data/claim-templates/non_life/v1.json', import.meta.url)), 'utf8');
  await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 1, 'published', $1::jsonb, now())`, [tpl]);
  await t.pg.exec(`insert into ref.insurer (id, code, name, short_name) values (1, 'ga', '가나', '가나'), (2, 'da', '다라', '다라')`);
}, 180_000);
afterAll(async () => {
  await t?.close();
});

/** 민감 값이 든 청구 + 보험사 2곳 + 대면 서명 → signed */
async function signedClaim() {
  const s = await encryptFor(t, P.token, tenantId, P.userId, new TextEncoder().encode(JSON.stringify(SECRET)), ENC_FIELD_TYPE_IDS.claim_values);
  const c = await call('POST', '/claims', { line: 'non_life', signMode: 'in_person', insuredName: '홍길동', accidentType: 'disease', values: { accident_detail_mode: 'attached' }, valuesEnc: b64(s.envelope), dataKey: s.dataKey }, P.token);
  expect(c.statusCode).toBe(201);
  const id = c.json().id as string;
  await call('PUT', `/claims/${id}/targets`, { targets: [{ insurerId: 1 }, { insurerId: 2 }] });
  await setSelfParties(t,P.fresh,id);
  const img = await encryptFor(t, P.fresh, tenantId, P.userId, new Uint8Array(32).fill(1), FILE);
  const imgId = (await call('POST', '/files', { purpose: 'signature_image', mime: 'image/png', sizeBytes: 32, cipherBytes: img.envelope.length, sha256Cipher: hex(img.envelope), dataKey: img.dataKey })).json().fileId;
  await putContent(imgId, img.envelope);
  expect((await call('POST', `/claims/${id}/signatures`, { partyRole: 'insured', signerName: '홍길동', imageFileId: imgId, previewSha256: await previewSha(t, id) })).statusCode).toBe(201);
  const v = (await call('GET', `/claims/${id}`)).json().version;
  expect((await call('POST', `/claims/${id}/status`, { to: 'signed', version: v })).json().status).toBe('signed');
  return { id, valuesEnc: s.envelope };
}

/** 브라우저 역할: 보험사별 PDF(평문)를 새 DEK 하나로 암호화 */
async function sealDocs(docs: { seq: number; kind: string; pdf: Uint8Array }[]) {
  // 문서들은 DEK 하나(registerClaimDocuments 1회 = dataKey 1개): 첫 문서의 DEK로 나머지도 봉인한다
  const first = await encryptFor(t, P.fresh, tenantId, P.userId, docs[0]!.pdf, FILE);
  const sealed = [first.envelope];
  for (const d of docs.slice(1)) sealed.push(await encryptField(first.dek, { tenantId, fieldTypeId: FILE }, d.pdf));
  return {
    body: {
      dataKey: first.dataKey,
      documents: docs.map((d, i) => ({ targetSeq: d.seq, kind: d.kind, cipherBytes: sealed[i]!.length, sizeBytes: d.pdf.length, sha256Cipher: hex(sealed[i]!), pdfSha256: hex(d.pdf), pageCount: 2, commitmentVerified: true })),
    },
    sealed,
  };
}
const pdf = (n: number) => new TextEncoder().encode(`%PDF-1.7 보험사 ${n} 청구서 ${SECRET.accident_detail}`);

describe('브라우저 청구 PDF 조립 — 서버 쪽 고정(D-053 T2-4)', () => {
  it('① 대상 2곳 중 1곳만 fax_bundle(다른 곳은 claim_form)이면 document_ready 거부, 청구·대상 상태 유지', async () => {
    const { id } = await signedClaim();
    const { body, sealed } = await sealDocs([
      { seq: 1, kind: 'fax_bundle', pdf: pdf(1) },
      { seq: 2, kind: 'claim_form', pdf: pdf(2) },
    ]);
    const reg = await call('POST', `/claims/${id}/documents`, body);
    expect(reg.statusCode).toBe(201);
    for (const [i, it] of (reg.json().items as { fileId: string }[]).entries()) expect((await putContent(it.fileId, sealed[i]!)).statusCode).toBe(204);
    const r = await call('POST', `/claims/${id}/document-ready`);
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe('documents_missing');
    const c = (await call('GET', `/claims/${id}`)).json();
    expect(c.status).toBe('signed');
    expect(c.targets.map((x: { status: string }) => x.status)).toEqual(['pending', 'pending']);
    // 빠진 대상의 fax_bundle을 채우면 통과
    const fix = await sealDocs([{ seq: 2, kind: 'fax_bundle', pdf: pdf(2) }]);
    const reg2 = await call('POST', `/claims/${id}/documents`, fix.body);
    expect((await putContent(reg2.json().items[0].fileId, fix.sealed[0]!)).statusCode).toBe(204);
    expect((await call('POST', `/claims/${id}/document-ready`)).json()).toEqual({ status: 'document_ready' });
  });

  it('② 평문 PDF 본문은 크기·해시를 평문 기준으로 등록해도 봉투가 아니라 400 bad_envelope(저장 안 됨 → document_ready 409)', async () => {
    const { id } = await signedClaim();
    const { body } = await sealDocs([
      { seq: 1, kind: 'fax_bundle', pdf: pdf(1) },
      { seq: 2, kind: 'fax_bundle', pdf: pdf(2) },
    ]);
    // 악성·버그 클라이언트: 암호문 칸에 평문 크기·해시를 적는다
    const plainBody = { ...body, documents: body.documents.map((d, i) => ({ ...d, cipherBytes: pdf(i + 1).length, sha256Cipher: hex(pdf(i + 1)) })) };
    const reg = await call('POST', `/claims/${id}/documents`, plainBody);
    expect(reg.statusCode).toBe(201);
    const items = reg.json().items as { fileId: string }[];
    const up = await putContent(items[0]!.fileId, pdf(1));
    expect(up.statusCode).toBe(400);
    expect(up.json().error.code).toBe('bad_envelope');
    expect((await call('POST', `/claims/${id}/document-ready`)).json().error.code).toBe('documents_not_uploaded');
  });

  it('③ 민감 값 열람 응답의 서명 commitment = 암호문 sha256, 서버가 받은 본문·로그에 민감 평문 0', async () => {
    bodies.length = 0;
    logs.length = 0;
    const { id, valuesEnc } = await signedClaim();
    const r = await call('GET', `/claims/${id}/sensitive-values`);
    expect(r.statusCode).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    const sigs = r.json().signatures as { id: string; commitmentSha256: string | null }[];
    expect(sigs).toHaveLength(1);
    expect(sigs[0]!.commitmentSha256).toBe(hex(valuesEnc));
    const all = JSON.stringify(bodies) + logs.join('');
    expect(bodies.length).toBeGreaterThan(3);
    for (const x of PLAINS) expect(all).not.toContain(x);
  });

  it('④ expectedVersion(조립 때 읽은 청구 version)이 지금과 다르면 문서 등록·document-ready 모두 409 version_conflict, 같으면 통과', async () => {
    const { id } = await signedClaim();
    const v = (await call('GET', `/claims/${id}`)).json().version as number;
    const { body, sealed } = await sealDocs([
      { seq: 1, kind: 'fax_bundle', pdf: pdf(1) },
      { seq: 2, kind: 'fax_bundle', pdf: pdf(2) },
    ]);
    const stale = await call('POST', `/claims/${id}/documents`, { ...body, expectedVersion: v - 1 });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.code).toBe('version_conflict');
    const docs = await t.pg.query(`select count(*)::int as n from app.claim_document d join app.claim_target t on t.id = d.claim_target_id where t.claim_id = $1`, [id]);
    expect(docs.rows[0]).toEqual({ n: 0 });
    const reg = await call('POST', `/claims/${id}/documents`, { ...body, expectedVersion: v });
    expect(reg.statusCode).toBe(201);
    for (const [i, it] of (reg.json().items as { fileId: string }[]).entries()) expect((await putContent(it.fileId, sealed[i]!)).statusCode).toBe(204);
    expect((await call('GET', `/claims/${id}`)).json().version).toBe(v); // 문서 등록은 청구 version을 올리지 않는다
    const r = await call('POST', `/claims/${id}/document-ready`, { expectedVersion: v + 1 });
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe('version_conflict');
    expect((await call('GET', `/claims/${id}`)).json().status).toBe('signed');
    expect((await call('POST', `/claims/${id}/document-ready`, { expectedVersion: v })).json()).toEqual({ status: 'document_ready' });
  });
});
