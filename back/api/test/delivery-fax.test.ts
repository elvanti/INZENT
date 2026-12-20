import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FaxRejectedError, memoryFaxVendor, type FaxVendor } from '@inzent/server-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, encryptFor, orgWithKeyedPlanner, startTestApp, type KeyedUser, type TestApp } from './support';

// 팝빌 팩스 전송(sendClaimFax, N19): 브라우저가 복호화한 PDF를 저장 없이 업체로. 접수 → sending, 거절 → failed(재시도 가능),
// 응답 없음 → queued(202, 결과 확인 작업이 정리), 같은 requestNo 는 다시 보내지 않는다, 수신처는 대상의 접수 팩스(입력 아님)
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let P: KeyedUser;
let Q: KeyedUser;
let tenantId: string;
let owner: string;
const mem = memoryFaxVendor();
let down = false;
/** 업체가 접수한 뒤 API 가 기록하기 전에 할 일(결과 확인 작업이 먼저 정리한 경우 재현) */
let afterAccept: ((requestNo: string, receiptNo: string) => Promise<void>) | null = null;
const vendor: FaxVendor = {
  verify: () => mem.vendor.verify(),
  send: async (i) => {
    if (down) throw new Error('network');
    const r = await mem.vendor.send(i);
    await afterAccept?.(i.requestNo, r.receiptNo);
    return r;
  },
  result: (r) => mem.vendor.result(r),
};
const PDF = Buffer.from('%PDF-1.7\n테스트 청구서\n%%EOF');
const hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const q = async <T>(s: string, p: unknown[] = []) => (await t.pg.query<T>(s, p)).rows;
let n = 0;
const reqNo = () => `fax-${String(++n).padStart(6, '0')}`;
const send = (target: string, requestNo = reqNo(), body: Buffer | object = PDF, token = P.fresh) =>
  t.app.inject({
    method: 'POST',
    url: `/v1/claim-targets/${target}/fax?requestNo=${requestNo}`,
    headers: { ...bearer(token), 'content-type': Buffer.isBuffer(body) ? 'application/pdf' : 'application/json' },
    payload: body as Buffer,
  });

const SECRET = Buffer.from('fake-popbill-secret-0001').toString('base64');
const SETTING = { linkId: 'INZENT_TEST', secretKey: SECRET, corpNum: '123-45-67890', senderNumber: '02-1234-5678', testMode: true };
const putSetting = (body: object = SETTING, token = owner) =>
  t.app.inject({ method: 'PUT', url: '/v1/tenant/fax-setting', headers: bearer(token), payload: body });
const getSetting = (token = owner) => t.app.inject({ method: 'GET', url: '/v1/tenant/fax-setting', headers: bearer(token) });

async function mkFile(u: KeyedUser) {
  const x = await encryptFor(t, u.fresh, tenantId, u.userId, new Uint8Array(32).fill(3), 7);
  const r = await t.app.inject({
    method: 'POST',
    url: '/v1/files',
    headers: bearer(u.fresh),
    payload: { purpose: 'claim_attachment', mime: 'image/png', sizeBytes: 32, cipherBytes: x.envelope.length, sha256Cipher: hex(x.envelope), dataKey: x.dataKey },
  });
  expect(r.statusCode, r.body).toBe(201);
  return r.json().fileId as string;
}

/** sending 청구 + 대상 2개(문서·접수 팩스). 서명·문서 경로는 documents.test 가 검증하므로 시드로 건너뛴다 */
async function sendingClaim(fax: string | null = '0212345678') {
  const call = (method: 'POST' | 'PUT' | 'GET', url: string, payload?: object) =>
    t.app.inject({ method, url: `/v1${url}`, headers: bearer(P.fresh), payload });
  const id = (await call('POST', '/claims', { line: 'non_life', signMode: 'in_person', insuredName: '홍길동', accidentType: 'disease', values: { accident_detail_mode: 'attached' } })).json().id as string;
  await call('PUT', `/claims/${id}/targets`, { targets: [{ insurerId: 1 }, { insurerId: 2 }] });
  const files = [await mkFile(P), await mkFile(P)];
  await t.pg.exec(`set session_replication_role = replica;
    insert into app.claim_document (tenant_id, claim_target_id, kind, file_id, page_count, pdf_sha256, generated_by_user_id)
      select '${tenantId}', t.id, 'fax_bundle', (array['${files[0]}','${files[1]}']::uuid[])[t.seq], 3, decode('${hex(PDF)}', 'hex'), '${P.userId}'
        from app.claim_target t where t.claim_id = '${id}';
    update app.claim_target set status = 'document_ready', fax_number_snapshot = ${fax ? `'${fax}'` : 'null'} where claim_id = '${id}';
    update app.claim set status = 'sending' where id = '${id}';
    reset session_replication_role;`);
  const tg = await q<{ id: string }>(`select id from app.claim_target where claim_id = $1 order by seq`, [id]);
  return { id, t1: tg[0]!.id, t2: tg[1]!.id };
}

beforeAll(async () => {
  t = await startTestApp({ faxVendor: vendor });
  const o = await orgWithKeyedPlanner(t, 'fx');
  tenantId = o.tenantId;
  owner = o.ownerToken;
  P = o.planner;
  Q = (await orgWithKeyedPlanner(t, 'fq')).planner;
  const tpl = readFileSync(fileURLToPath(new URL('../../../data/claim-templates/non_life/v1.json', import.meta.url)), 'utf8');
  await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 1, 'published', $1::jsonb, now())`, [tpl]);
  await t.pg.exec(`insert into ref.insurer (id, code, name, short_name) values (1, 'ga', '가나', '가나'), (2, 'da', '다라', '다라')`);
  const s = await putSetting();
  expect(s.statusCode, s.body).toBe(200);
}, 240_000);
afterAll(async () => {
  await t?.close();
});

describe('팩스 전송(popbill_fax)', () => {
  it('접수: 201 sending, 수신처는 대상의 접수 팩스, 같은 requestNo 는 다시 보내지 않는다(200 replayed)', async () => {
    const c = await sendingClaim();
    const no = '01934be9-0000-7000-8000-000000000010';
    const r = await send(c.t1, no);
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json()).toMatchObject({
      replayed: false,
      targetStatus: 'sending',
      claimStatus: 'sending',
      transmission: { channel: 'popbill_fax', status: 'sending', receiverNumber: '0212345678', attempt: 1, vendorResultCode: null },
    });
    expect((await t.app.inject({ method: 'GET', url: `/v1/claims/${c.id}/delivery`, headers: bearer(P.token) })).json().faxAutoSend).toBe(true);
    expect(mem.sent.get(no)).toMatchObject({ receiver: '0212345678', bytes: PDF.length });
    const again = await send(c.t1, no);
    expect(again.statusCode).toBe(200);
    expect(again.json().replayed).toBe(true);
    expect([...mem.sent.keys()].filter((k) => k === no)).toHaveLength(1);
    // 감사 meta 는 코드값만(번호·파일 없음)
    const a = await q<{ meta: unknown }>(`select meta from audit.audit_log where entity_id = $1`, [r.json().transmission.id]);
    expect(a.map((x) => x.meta)).toEqual([{ outcome: 'queued', method: 'popbill_fax' }]);
  });

  it('PDF 가 아니면 400, 원시 PDF 본문이 아니면 415, 다른 조직 사용자는 404, 생성본과 다른 PDF 는 409', async () => {
    const c = await sendingClaim();
    const sentBefore = mem.sent.size;
    expect((await send(c.t1, reqNo(), Buffer.from('hello'))).json().error.code).toBe('pdf_required');
    expect((await send(c.t1, reqNo(), { pdf: 'x' })).statusCode).toBe(415);
    expect((await send(c.t1, reqNo(), PDF, Q.fresh)).statusCode).toBe(404);
    expect((await send(c.t1, 'short')).statusCode).toBe(400);
    // 생성한 묶음과 다른 PDF(해시 불일치)는 보내지 않는다
    const other = await send(c.t1, reqNo(), Buffer.from('%PDF-1.7 다른 문서'));
    expect(other.statusCode).toBe(409);
    expect(other.json().error.code).toBe('pdf_mismatch');
    expect(mem.sent.size).toBe(sentBefore);
  });

  it('업체 거절: 422, 대상 failed → 새 requestNo 로 다시 보내면 attempt 2', async () => {
    const c = await sendingClaim();
    mem.rejectNext(new FaxRejectedError(-99999999, '거절'));
    const no = reqNo();
    const r = await send(c.t1, no);
    mem.rejectNext(null);
    expect(r.statusCode).toBe(422);
    expect(r.json().error.code).toBe('fax_rejected');
    const repeated = await send(c.t1, no);
    expect(repeated.statusCode).toBe(200);
    expect(repeated.json()).toMatchObject({ replayed: true, transmission: { status: 'failed' } });
    expect((await q<{ status: string }>(`select status::text from app.claim_target where id = $1`, [c.t1]))[0]!.status).toBe('failed');
    const again = await send(c.t1);
    expect(again.statusCode, again.body).toBe(201);
    expect(again.json().transmission.attempt).toBe(2);
  });

  it('업체 응답 없음: 202 queued(결과 확인 작업이 정리), 그동안 같은 대상에 또 보낼 수 없다', async () => {
    const c = await sendingClaim();
    down = true;
    const r = await send(c.t1);
    down = false;
    expect(r.statusCode).toBe(202);
    expect(r.json().transmission.status).toBe('queued');
    const dup = await send(c.t1);
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe('target_not_sendable');
  });

  it('업체 응답 전에 결과 확인 작업이 먼저 종결했으면 409 가 아니라 그 결과(201 delivered), 보낸 팝빌 계정을 기록에 남긴다', async () => {
    const c = await sendingClaim();
    afterAccept = async (requestNo, receiptNo) => {
      await t.pg.query(`update app.claim_transmission set vendor_receipt_no = $2, status = 'sending' where request_no = $1`, [requestNo, receiptNo]);
      await t.pg.query(`update app.claim_transmission set status = 'delivered', vendor_result_code = 100 where request_no = $1`, [requestNo]);
    };
    const no = reqNo();
    const r = await send(c.t1, no).finally(() => (afterAccept = null));
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json()).toMatchObject({ replayed: false, transmission: { status: 'delivered', vendorResultCode: 100 } });
    expect(await q(`select vendor_corp_num, vendor_test_mode from app.claim_transmission where request_no = $1`, [no])).toEqual([
      { vendor_corp_num: '1234567890', vendor_test_mode: true },
    ]);
  });

  it('접수 팩스 번호가 없는 대상은 409(직접 발송 안내)', async () => {
    const c = await sendingClaim(null);
    const r = await send(c.t1);
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe('fax_number_missing');
  });
});

describe('조직 팩스 설정(0048)', () => {
  it('대표만(planner 403), 비밀 키는 응답·감사에 없다, 비우면 저장된 키를 그대로 쓴다', async () => {
    expect((await getSetting(P.token)).statusCode).toBe(403);
    expect((await putSetting(SETTING, P.token)).statusCode).toBe(403);
    const g = await getSetting();
    expect(g.headers['cache-control']).toBe('no-store');
    expect(g.json()).toMatchObject({
      available: true,
      configured: true,
      linkId: 'INZENT_TEST',
      corpNum: '1234567890',
      senderNumber: '0212345678',
      testMode: true,
    });
    expect(g.body).not.toContain(SECRET);
    const kept = await putSetting({ ...SETTING, secretKey: undefined, senderNumber: '0298765432' });
    expect(kept.statusCode, kept.body).toBe(200);
    expect(kept.json().senderNumber).toBe('0298765432');
    // DB 에는 감싼 값만
    const row = (await q<{ s: string }>(`select encode(secret_sealed, 'escape') s from app.tenant_fax_setting`))[0]!;
    expect(row.s).not.toContain(SECRET);
    const a = await q<{ meta: unknown }>(`select meta from audit.audit_log where action = 'fax_setting' and tenant_id = $1`, [tenantId]);
    expect(a.map((x) => x.meta)).toEqual([{ outcome: 'saved' }, { outcome: 'saved' }]);
  });

  it('팝빌이 키를 거절하면 422 이고 저장하지 않는다, 처음 저장에 키가 없으면 400', async () => {
    mem.rejectVerify(new FaxRejectedError(-99999993, '인증 실패'));
    const r = await putSetting({ ...SETTING, linkId: 'WRONG' });
    mem.rejectVerify(null);
    expect(r.statusCode).toBe(422);
    expect(r.json().error.code).toBe('fax_setting_rejected');
    expect((await getSetting()).json().linkId).toBe('INZENT_TEST');
    const o = await orgWithKeyedPlanner(t, 'fs');
    const first = await putSetting({ ...SETTING, secretKey: undefined }, o.ownerToken);
    expect(first.json().error.code).toBe('secret_key_required');
  });

  it('삭제하면 자동 전송이 꺼진다', async () => {
    const c = await sendingClaim();
    const d = await t.app.inject({ method: 'DELETE', url: '/v1/tenant/fax-setting', headers: bearer(owner) });
    expect(d.statusCode).toBe(204);
    expect((await getSetting()).json().configured).toBe(false);
    expect((await t.app.inject({ method: 'GET', url: `/v1/claims/${c.id}/delivery`, headers: bearer(P.token) })).json().faxAutoSend).toBe(false);
    expect((await send(c.t1)).json().error.code).toBe('fax_unavailable');
    expect((await putSetting()).statusCode).toBe(200);
  });
});

describe('팝빌 미설정', () => {
  it('409 fax_unavailable(5xx 는 internal_error 로 가려지므로 4xx)', async () => {
    const t2 = await startTestApp();
    try {
      const o = await orgWithKeyedPlanner(t2, 'nf');
      const r = await t2.app.inject({
        method: 'POST',
        url: `/v1/claim-targets/${crypto.randomUUID()}/fax?requestNo=${reqNo()}`,
        headers: { ...bearer(o.planner.fresh), 'content-type': 'application/pdf' },
        payload: PDF,
      });
      expect(r.statusCode).toBe(409);
      expect(r.json().error.code).toBe('fax_unavailable');
    } finally {
      await t2.close();
    }
  }, 240_000);
});
