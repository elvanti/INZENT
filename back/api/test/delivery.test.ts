import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, encryptFor, mailToken, orgWithKeyedPlanner, startTestApp, type KeyedUser, type TestApp } from './support';

// D-053 T2-2(FN-065, N19): 청구서 전달 기록 — self_manual 수기 결과(recordDeliveryOutcome), 멱등 request_no, 증빙 파일, 대상 상태 집계,
// 감사 meta 개인정보 0, 다른 테넌트 거부, 유예(loss_pending) 중에도 기록 가능(암호문 쓰기가 아니므로 423 규칙과 충돌하지 않는다)
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let P: KeyedUser;
let Q: KeyedUser;
let tenantId: string;
let tenantQ: string;
let ownerToken: string;
const hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const call = (method: 'GET' | 'POST' | 'PUT', url: string, token: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(token), payload: payload as object | undefined });
const q = async <T>(s: string, p: unknown[] = []) => (await t.pg.query<T>(s, p)).rows;
let n = 0;
const reqNo = () => `req-${String(++n).padStart(6, '0')}-abc`;

async function mkFile(u: KeyedUser, tid: string, purpose: string) {
  const x = await encryptFor(t, u.fresh, tid, u.userId, new Uint8Array(32).fill(3), 7);
  const r = await call('POST', '/files', u.fresh, {
    purpose,
    mime: 'image/png',
    sizeBytes: 32,
    cipherBytes: x.envelope.length,
    sha256Cipher: hex(x.envelope),
    dataKey: x.dataKey,
  });
  expect(r.statusCode, r.body).toBe(201);
  return r.json().fileId as string;
}

/** 청구 + 대상 2개 + 문서, 지정 상태까지(서명·document-ready 경로는 documents.test가 검증하므로 여기서는 시드로 건너뛴다) */
async function claimAt(status: 'sending' | 'document_ready') {
  const id = (await call('POST', '/claims', P.fresh, { line: 'non_life', signMode: 'in_person', insuredName: '홍길동', accidentType: 'disease', values: { accident_detail_mode: 'attached' } })).json().id as string;
  await call('PUT', `/claims/${id}/targets`, P.fresh, { targets: [{ insurerId: 1 }, { insurerId: 2 }] });
  const tg = (await call('GET', `/claims/${id}`, P.fresh)).json().targets as unknown[];
  expect(tg).toHaveLength(2);
  const docFiles = [await mkFile(P, tenantId, 'claim_attachment'), await mkFile(P, tenantId, 'claim_attachment')];
  await t.pg.exec(`set session_replication_role = replica;
    insert into app.claim_document (tenant_id, claim_target_id, kind, file_id, page_count, pdf_sha256, generated_by_user_id)
      select '${tenantId}', t.id, 'fax_bundle', (array['${docFiles[0]}','${docFiles[1]}']::uuid[])[t.seq], 3, decode('${'ab'.repeat(32)}', 'hex'), '${P.userId}'
        from app.claim_target t where t.claim_id = '${id}';
    update app.claim_target set status = 'document_ready' where claim_id = '${id}';
    update app.claim set status = '${status}' where id = '${id}';
    reset session_replication_role;`);
  const targets = await q<{ id: string }>(`select id from app.claim_target where claim_id = $1 order by seq`, [id]);
  return { id, t1: targets[0]!.id, t2: targets[1]!.id };
}
const record = (target: string, body: Record<string, unknown>, token = P.fresh) =>
  call('POST', `/claim-targets/${target}/transmissions`, token, { requestNo: reqNo(), outcome: 'delivered', ...body });

beforeAll(async () => {
  t = await startTestApp();
  const o = await orgWithKeyedPlanner(t, 'dl');
  tenantId = o.tenantId;
  P = o.planner;
  ownerToken = o.ownerToken;
  const oq = await orgWithKeyedPlanner(t, 'dq');
  tenantQ = oq.tenantId;
  Q = oq.planner;
  const tpl = readFileSync(fileURLToPath(new URL('../../../data/claim-templates/non_life/v1.json', import.meta.url)), 'utf8');
  await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 1, 'published', $1::jsonb, now())`, [tpl]);
  await t.pg.exec(`insert into ref.insurer (id, code, name, short_name) values (1, 'ga', '가나', '가나'), (2, 'da', '다라', '다라')`);
}, 240_000);
afterAll(async () => {
  await t?.close();
});

describe('수기 결과 기록(self_manual)', () => {
  it('인증 필요(401), 잘못된 본문 400(requestNo·번호 형식)', async () => {
    const c = await claimAt('sending');
    expect((await t.app.inject({ method: 'POST', url: `/v1/claim-targets/${c.t1}/transmissions`, payload: { requestNo: reqNo(), outcome: 'delivered' } })).statusCode).toBe(401);
    expect((await record(c.t1, { requestNo: 'short' })).statusCode).toBe(400);
    const r = await record(c.t1, { receiverNumber: 'fax: 02-123' });
    expect(r.statusCode).toBe(400);
    expect(r.json().error.code).toBe('receiver_invalid');
    expect((await record(c.t1, { channel: 'vendor_fax' })).statusCode).toBe(400);
  });

  it('성공 기록: 201, 대상 delivered, 다른 대상이 남아 있으면 청구는 sending. 일부 실패(증빙 포함) → partially_failed', async () => {
    const c = await claimAt('sending');
    const a = await record(c.t1, { receiverNumber: '02-1234-5678', note: '팩스 전송 확인' });
    expect(a.statusCode).toBe(201);
    expect(a.json()).toMatchObject({
      replayed: false,
      targetStatus: 'delivered',
      claimStatus: 'sending',
      transmission: { claimTargetId: c.t1, channel: 'self_manual', status: 'delivered', attempt: 1, receiverNumber: '02-1234-5678', note: '팩스 전송 확인', evidenceFileId: null },
    });
    const ev = await mkFile(P, tenantId, 'claim_attachment');
    const b = await record(c.t2, { outcome: 'failed', evidenceFileId: ev });
    expect(b.statusCode).toBe(201);
    expect(b.json()).toMatchObject({ targetStatus: 'failed', claimStatus: 'partially_failed', transmission: { status: 'failed', evidenceFileId: ev } });
    const d = (await call('GET', `/claims/${c.id}/delivery`, P.token)).json();
    expect(d.claimStatus).toBe('partially_failed');
    expect(d.summary).toEqual({ total: 2, delivered: 1, failed: 1, canceled: 0, inProgress: 0 });
    expect(d.targets.map((x: { status: string; transmissions: unknown[] }) => [x.status, x.transmissions.length])).toEqual([['delivered', 1], ['failed', 1]]);

    // 재시도: 청구를 다시 sending으로(기존 전이 API, claim.send+MFA) → 실패 대상에 새 기록(attempt 2) → sent
    const v = (await call('GET', `/claims/${c.id}`, P.fresh)).json().version;
    expect((await call('POST', `/claims/${c.id}/status`, P.fresh, { to: 'sending', version: v })).json().status).toBe('sending');
    const r2 = await record(c.t2, {});
    expect(r2.statusCode).toBe(201);
    expect(r2.json()).toMatchObject({ targetStatus: 'delivered', claimStatus: 'sent', transmission: { attempt: 2 } });
    expect((await call('GET', `/claims/${c.id}/delivery`, P.token)).json().targets[1].transmissions.map((x: { attempt: number }) => x.attempt)).toEqual([1, 2]);
    // T2-5: 대상별 살아 있는 fax_bundle 파일 id(화면이 이 기기에서 복호화해 내려받는 데 쓴다)
    const docIds = await q<{ f: string }>(`select d.file_id as f from app.claim_document d join app.claim_target t on t.id = d.claim_target_id where t.claim_id = $1 order by t.seq`, [c.id]);
    expect((await call('GET', `/claims/${c.id}/delivery`, P.token)).json().targets.map((x: { documentFileId: string }) => x.documentFileId)).toEqual(docIds.map((x) => x.f));
  });

  it('멱등: 같은 requestNo + 같은 내용 → 200 같은 결과(새 행 없음), 다른 내용·다른 대상 → 409', async () => {
    const c = await claimAt('sending');
    const no = reqNo();
    const body = { requestNo: no, outcome: 'delivered', receiverNumber: '0212345678', note: '메모' };
    const a = await record(c.t1, body);
    expect(a.statusCode).toBe(201);
    const again = await record(c.t1, body);
    expect(again.statusCode).toBe(200);
    expect(again.json().replayed).toBe(true);
    expect(again.json().transmission).toEqual(a.json().transmission);
    expect(await q(`select 1 from app.claim_transmission where request_no = $1`, [no])).toHaveLength(1);
    expect((await record(c.t1, { ...body, outcome: 'failed' })).json().error.code).toBe('request_no_conflict');
    expect((await record(c.t1, { ...body, note: '다른 메모' })).statusCode).toBe(409);
    const other = await record(c.t2, body);
    expect(other.statusCode).toBe(409);
    expect(other.json().error.code).toBe('request_no_conflict');
    // 재생은 감사를 다시 남기지 않는다
    expect(await q(`select 1 from audit.audit_log where action = 'delivery_record' and entity_id = $1`, [a.json().transmission.id])).toHaveLength(1);
  });

  it('상태 규칙: 청구가 sending이 아니면 409 claim_not_sending, 끝난 대상에 다시 기록하면 409 target_not_sendable', async () => {
    const c = await claimAt('document_ready');
    const r = await record(c.t1, {});
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe('claim_not_sending');
    const d = await claimAt('sending');
    expect((await record(d.t1, {})).statusCode).toBe(201);
    expect((await record(d.t1, {})).json().error.code).toBe('target_not_sendable');
    expect((await record('00000000-0000-4000-8000-00000000dead', {})).statusCode).toBe(404);
  });

  it('증빙 파일: 다른 테넌트·다른 용도·없는 파일은 400 bad_evidence_file, 내 claim_attachment는 통과', async () => {
    const c = await claimAt('sending');
    const foreign = await mkFile(Q, tenantQ, 'claim_attachment');
    const wrong = await mkFile(P, tenantId, 'signature_image');
    for (const evidenceFileId of [foreign, wrong, '00000000-0000-4000-8000-00000000beef']) {
      const r = await record(c.t1, { evidenceFileId });
      expect(r.statusCode).toBe(400);
      expect(r.json().error.code).toBe('bad_evidence_file');
    }
    expect((await record(c.t1, { evidenceFileId: await mkFile(P, tenantId, 'claim_attachment') })).statusCode).toBe(201);
  });

  it('감사 delivery_record: meta는 outcome·method 코드값뿐(수신처·메모·파일 id 0)', async () => {
    const c = await claimAt('sending');
    const ev = await mkFile(P, tenantId, 'claim_attachment');
    const r = await record(c.t1, { receiverNumber: '02-9999-0000', note: '민감해 보이는 메모 홍길동', evidenceFileId: ev });
    const rows = await q<{ meta: Record<string, string>; actor_id: string; entity_type: string; tenant_id: string }>(
      `select meta, actor_id, entity_type, tenant_id from audit.audit_log where action = 'delivery_record' and entity_id = $1`,
      [r.json().transmission.id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ meta: { outcome: 'delivered', method: 'self_manual' }, actor_id: P.userId, entity_type: 'claim_transmission', tenant_id: tenantId });
    const all = JSON.stringify(rows[0]);
    for (const s of ['02-9999-0000', '홍길동', '메모', ev, 'p-dl@k.com']) expect(all).not.toContain(s);
  });
});

describe('반박 검토 반영(M2·VW)', () => {
  it('M2: 같은 requestNo 요청은 트랜잭션 첫머리의 advisory 잠금을 쥔 채 기록한다(PGlite는 연결 하나라 실제 대기는 실 PG에서만 재현)', async () => {
    const c = await claimAt('sending');
    const no = reqNo();
    await t.pg.exec(`
      create table public.dlv_lock_probe (held boolean);
      create function public.dlv_lock_probe() returns trigger language plpgsql security definer as $$
      declare h bigint := hashtextextended('bz:delivery-req:' || NEW.tenant_id::text || ':' || NEW.request_no, 0);
      begin
        insert into public.dlv_lock_probe select exists (select 1 from pg_locks l where l.locktype = 'advisory' and l.granted
          and l.pid = pg_backend_pid() and l.classid::bigint = ((h >> 32) & 4294967295) and l.objid::bigint = (h & 4294967295));
        return NEW;
      end $$;
      create trigger dlv_lock_probe before insert on app.claim_transmission for each row execute function public.dlv_lock_probe();`);
    const r = await record(c.t1, { requestNo: no });
    await t.pg.exec(`drop trigger dlv_lock_probe on app.claim_transmission; drop function public.dlv_lock_probe();`);
    expect(r.statusCode).toBe(201);
    expect(await q<{ held: boolean }>(`select held from public.dlv_lock_probe`)).toEqual([{ held: true }]);
    await t.pg.exec(`drop table public.dlv_lock_probe`);
    expect((await record(c.t1, { requestNo: no })).json().replayed).toBe(true);
  });

  it('VW: owner·admin도 청구 상세 targets·전달 현황을 본다(쓰기는 403)', async () => {
    const c = await claimAt('sending');
    expect((await record(c.t1, {})).statusCode).toBe(201);
    const d = await call('GET', `/claims/${c.id}`, ownerToken);
    expect(d.statusCode).toBe(200);
    expect(d.json().targets).toHaveLength(2);
    const dl = (await call('GET', `/claims/${c.id}/delivery`, ownerToken)).json();
    expect(dl.summary.total).toBe(2);
    expect(dl.targets[0].transmissions).toHaveLength(1);
    const w = await record(c.t2, {}, ownerToken);
    expect(w.statusCode).toBe(403);
    expect((await q(`select 1 from app.claim_transmission where claim_target_id = $1`, [c.t2])).length).toBe(0);
  });
});

describe('격리', () => {
  it('다른 테넌트는 대상·청구를 찾지 못한다(404)', async () => {
    const c = await claimAt('sending');
    expect((await record(c.t1, {}, Q.fresh)).statusCode).toBe(404);
    expect((await call('GET', `/claims/${c.id}/delivery`, Q.token)).statusCode).toBe(404);
    expect(await q(`select 1 from app.claim_transmission where claim_target_id = $1`, [c.t1])).toHaveLength(0);
    // 다른 테넌트가 같은 requestNo를 쓰는 것은 별개다(테넌트 안 유일)
    expect((await call('GET', `/claims/${c.id}/delivery`, P.token)).statusCode).toBe(200);
  });
});

describe('유예(loss_pending)와의 관계', () => {
  it('분실 유예 중에도 결과 기록은 된다(암호문 쓰기 아님), 증빙 파일 업로드는 기존 423 규칙 그대로', async () => {
    const c = await claimAt('sending');
    const ev = await mkFile(P, tenantId, 'claim_attachment'); // 선언 전에 올려 둔 증빙
    await call('POST', '/key-loss/request', P.fresh);
    const d = await t.app.inject({ method: 'POST', url: '/v1/key-loss/declare', payload: { token: mailToken(t.mails.at(-1)!) } });
    expect(d.json().status).toBe('loss_pending');
    const dek = (await q<{ id: string }>(`select id from app.data_key where owner_user_id = $1 limit 1`, [P.userId]))[0]!.id;
    const up = await call('POST', '/files', P.fresh, { purpose: 'claim_attachment', mime: 'image/png', sizeBytes: 32, cipherBytes: 80, sha256Cipher: 'a'.repeat(64), dataKeyId: dek });
    expect(up.statusCode).toBe(423); // 새 파일 등록은 막힌다
    expect(up.json().error.code).toBe('keys_loss_pending');
    const r = await record(c.t1, { evidenceFileId: ev });
    expect(r.statusCode).toBe(201);
    expect(r.json().targetStatus).toBe('delivered');
  });
});
