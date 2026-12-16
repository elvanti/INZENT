import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { AA, ctx, inTenant, KA, KB, OA, OB, PA, SA, SEED_M2, TA, TB } from './fixtures-m2';
import { FA, SEED_M3 } from './fixtures-m3';
import { INS_LIFE, INS_NL, SEED_M4 } from './fixtures-m4';
import { SEED_M5, TPL_NL } from './fixtures-m5';
import { SEED_M6 } from './fixtures-m6';

// D-053 T2-2(FN-065, N19): claim_transmission — 상태 전이 표, 대상·청구 상태 집계, 문서·증빙 파일 검사, 격리, 멱등 키 유일성
let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  for (const s of [SEED_M2, SEED_M3, SEED_M4, SEED_M5, SEED_M6]) await t.pg.exec(s);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const planner = ctx(TA, PA, 'planner');
const assistant = ctx(TA, SA, 'assistant');
const owner = ctx(TA, OA, 'owner');
const otherTenant = ctx(TB, OB, 'owner');
type Role = 'bz_app' | 'bz_crypto' | 'bz_jobs';
const h32 = (b: number) => new Uint8Array(32).fill(b);
let n = 0;
const reqNo = () => `req-${Date.now()}-${++n}`;

const run = <T>(c: typeof planner, fn: Parameters<typeof inTenant<T>>[2], role: Role = 'bz_app') => inTenant(t.db, c, fn, role);
// 0019 file_once: 같은 DEK·같은 암호문 해시의 살아 있는 파일은 1개라, 파일마다 다른 해시를 쓴다
const file = (purpose: string, c = planner, role: Role = 'bz_app') =>
  run(
    c,
    async (tx) =>
      (
        await tx.execute<{ id: string }>(sql`insert into app.file_object (tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, sha256_cipher)
          values (${TA}, ${c.userId}, ${purpose}::app.file_purpose, ${'f/' + crypto.randomUUID()}, 'application/pdf', 1, 50, ${KA}, ${crypto.getRandomValues(new Uint8Array(32))}::bytea) returning id`)
      ).rows[0]!.id,
    role,
  );

/** sending 청구 + 대상 2개(각각 fax_bundle 문서). 전송 시작까지(전이 표·document_ready 경로 그대로) */
async function sendingClaim(targets = 2) {
  const claimId = await run(planner, async (tx) => {
    const id = (
      await tx.execute<{ id: string }>(sql`insert into app.claim (tenant_id, owner_user_id, created_by_user_id, line, template_id, sign_mode, insured_name)
        values (${TA}, ${PA}, ${PA}, 'non_life', ${TPL_NL}, 'in_person', '김고객') returning id`)
    ).rows[0]!.id;
    for (let i = 0; i < targets; i++)
      await tx.execute(sql`insert into app.claim_target (tenant_id, claim_id, seq, insurer_id) values (${TA}, ${id}, ${i + 1}, ${i === 0 ? INS_NL : INS_LIFE})`);
    return id;
  });
  const setClaim = (status: string, role: Role = 'bz_app') =>
    run(planner, (tx) => tx.execute(sql`update app.claim set status = ${status}::app.claim_status where id = ${claimId}`), role);
  await setClaim('signed');
  const tg = (await t.pg.query<{ id: string }>(`select id from app.claim_target where claim_id = $1 order by seq`, [claimId])).rows.map((r) => r.id);
  const docs: string[] = [];
  for (const target of tg) {
    const f = await file('claim_document', planner, 'bz_crypto');
    docs.push(
      await run(
        planner,
        async (tx) =>
          (
            await tx.execute<{ id: string }>(sql`insert into app.claim_document (tenant_id, claim_target_id, kind, file_id, page_count, pdf_sha256, generated_by_user_id)
              values (${TA}, ${target}, 'fax_bundle', ${f}, 2, ${h32(5)}::bytea, ${PA}) returning id`)
          ).rows[0]!.id,
        'bz_crypto',
      ),
    );
  }
  await run(planner, (tx) => tx.execute(sql`update app.claim_target set status = 'document_ready' where claim_id = ${claimId}`), 'bz_crypto');
  await setClaim('document_ready', 'bz_crypto');
  await setClaim('sending');
  return { claimId, tg, docs, setClaim };
}
type Cl = Awaited<ReturnType<typeof sendingClaim>>;

const start = (cl: Cl, i: number, o: { c?: typeof planner; requestNo?: string; evidence?: string | null; doc?: string; note?: string } = {}) =>
  run(
    o.c ?? planner,
    async (tx) =>
      (
        await tx.execute<{ id: string }>(sql`insert into app.claim_transmission (tenant_id, claim_target_id, claim_document_id, channel, request_no, receiver_number, result_note, evidence_file_id, recorded_by_user_id)
          values (${TA}, ${cl.tg[i]}, ${o.doc ?? cl.docs[i]}, 'self_manual', ${o.requestNo ?? reqNo()}, '0212345678', ${o.note ?? null}, ${o.evidence ?? null}, ${(o.c ?? planner).userId}) returning id`)
      ).rows[0]!.id,
  );
const setTx = (id: string, status: string, c = planner) =>
  run(c, (tx) => tx.execute(sql`update app.claim_transmission set status = ${status}::app.delivery_status where id = ${id}`));
/** queued → sending → 종결 */
const finish = async (id: string, to: 'delivered' | 'failed') => {
  await setTx(id, 'sending');
  await setTx(id, to);
};
const statuses = async (cl: Cl) => ({
  claim: (await t.pg.query<{ status: string }>(`select status::text from app.claim where id = $1`, [cl.claimId])).rows[0]!.status,
  targets: (await t.pg.query<{ status: string }>(`select status::text from app.claim_target where claim_id = $1 order by seq`, [cl.claimId])).rows.map((r) => r.status),
});

describe('상태 전이 표', () => {
  it('허용 5건뿐이다(queued→sending|canceled|failed, sending→delivered|failed — queued→failed 는 업체 거절, 0047)', async () => {
    const r = await t.pg.query<{ f: string; t: string }>(`select from_status::text f, to_status::text t from ref.delivery_status_transition order by 1, 2`);
    expect(r.rows.map((x) => `${x.f}>${x.t}`)).toEqual(['queued>canceled', 'queued>failed', 'queued>sending', 'sending>delivered', 'sending>failed']);
  });

  it('허용 전이는 통과하고 거부 전이·종결 기록 변경은 막힌다(대상 상태가 따라 움직인다)', SLOW, async () => {
    const cl = await sendingClaim();
    const a = await start(cl, 0);
    expect((await statuses(cl)).targets).toEqual(['queued', 'document_ready']);
    await expectPgError(setTx(a, 'delivered'), 'BZD07'); // queued → delivered ✗
    await setTx(a, 'sending');
    expect((await statuses(cl)).targets).toEqual(['sending', 'document_ready']);
    await expectPgError(setTx(a, 'queued'), 'BZD07'); // sending → queued ✗
    await expectPgError(setTx(a, 'canceled'), 'BZD07'); // sending → canceled ✗
    await setTx(a, 'delivered');
    for (const to of ['queued', 'sending', 'failed', 'canceled', 'delivered']) await expectPgError(setTx(a, to), 'BZD06'); // 종결 고정
    const b = await start(cl, 1);
    await setTx(b, 'canceled'); // queued → canceled ✓
    expect(await statuses(cl)).toEqual({ claim: 'sent', targets: ['delivered', 'canceled'] }); // 성공만 + 취소 → sent
    const row = (await t.pg.query<{ c: boolean }>(`select completed_at is not null c from app.claim_transmission where id = $1`, [a])).rows[0]!;
    expect(row.c).toBe(true);
  });

  it('내용 열은 바꿀 수 없다(bz_app UPDATE는 status만)', SLOW, async () => {
    const cl = await sendingClaim(1);
    const a = await start(cl, 0);
    await expectPgError(run(planner, (tx) => tx.execute(sql`update app.claim_transmission set result_note = 'x' where id = ${a}`)), '42501');
    await expectPgError(run(planner, (tx) => tx.execute(sql`delete from app.claim_transmission where id = ${a}`)), '42501');
  });
});

describe('청구 상태 집계', () => {
  it('일부 실패 → partially_failed, 재시도(attempt 2)가 성공하면 sent', SLOW, async () => {
    const cl = await sendingClaim();
    const a = await start(cl, 0);
    await finish(a, 'failed');
    expect(await statuses(cl)).toEqual({ claim: 'sending', targets: ['failed', 'document_ready'] }); // 아직 열린 대상
    const b = await start(cl, 1);
    await finish(b, 'delivered');
    expect(await statuses(cl)).toEqual({ claim: 'partially_failed', targets: ['failed', 'delivered'] });
    await expectPgError(start(cl, 0), 'BZD01'); // 청구가 sending이 아님 → 재시도 전 전송 시작 필요
    await cl.setClaim('sending');
    const a2 = await start(cl, 0);
    const r = (await t.pg.query<{ attempt: number; retry: string }>(`select attempt::int, retry_of_id::text retry from app.claim_transmission where id = $1`, [a2])).rows[0]!;
    expect(r).toEqual({ attempt: 2, retry: a });
    await finish(a2, 'delivered');
    expect(await statuses(cl)).toEqual({ claim: 'sent', targets: ['delivered', 'delivered'] });
    expect((await t.pg.query<{ c: boolean }>(`select completed_at is not null c from app.claim where id = $1`, [cl.claimId])).rows[0]!.c).toBe(true);
  });

  it('전부 실패 → failed, 전부 취소 → canceled', SLOW, async () => {
    const f = await sendingClaim();
    await finish(await start(f, 0), 'failed');
    await finish(await start(f, 1), 'failed');
    expect(await statuses(f)).toEqual({ claim: 'failed', targets: ['failed', 'failed'] });
    const c = await sendingClaim(1);
    await setTx(await start(c, 0), 'canceled');
    expect(await statuses(c)).toEqual({ claim: 'canceled', targets: ['canceled'] });
  });
});

describe('취소된 청구의 전송 기록(0041)', () => {
  it('sending 청구를 취소하면 대기 기록은 취소되고, 진행 중 기록의 끝난 결과는 대상에도 남는다(청구 상태 그대로)', SLOW, async () => {
    const cl = await sendingClaim();
    const queued = await start(cl, 0);
    const flying = await start(cl, 1);
    await setTx(flying, 'sending');
    await cl.setClaim('canceled');
    const st = async (id: string) =>
      (await t.pg.query<{ s: string }>(`select status::text s from app.claim_transmission where id = $1`, [id])).rows[0]!.s;
    expect(await st(queued)).toBe('canceled');
    await setTx(flying, 'delivered');
    expect(await st(flying)).toBe('delivered');
    expect(await statuses(cl)).toEqual({ claim: 'canceled', targets: ['canceled', 'delivered'] });
  });
});

describe('기록 생성 규칙', () => {
  it('청구가 sending이 아니면 거부(document_ready), 대상당 열린 기록은 1개', SLOW, async () => {
    const cl = await sendingClaim(1);
    await cl.setClaim('canceled'); // sending → canceled(예약 전량 취소) — 이제 sending이 아님
    await expectPgError(start(cl, 0), 'BZD01');
    const c2 = await sendingClaim(1);
    await start(c2, 0);
    await expectPgError(start(c2, 0), 'BZD02'); // 대상이 queued
    // 슈퍼유저가 트리거를 끄고 넣어도 부분 유니크가 두 번째 열린 기록을 막는다
    await expectPgError(
      t.pg.exec(`set session_replication_role = replica;
        insert into app.claim_transmission (tenant_id, claim_target_id, claim_document_id, channel, request_no, recorded_by_user_id)
        select tenant_id, claim_target_id, claim_document_id, channel, 'dup-open-12345', recorded_by_user_id from app.claim_transmission where claim_target_id = '${c2.tg[0]}';`),
      '23505',
    );
    await t.pg.exec(`reset session_replication_role`);
  });

  it('request_no는 테넌트 안에서 유일하다', SLOW, async () => {
    const cl = await sendingClaim();
    const no = reqNo();
    await finish(await start(cl, 0, { requestNo: no }), 'delivered');
    await expectPgError(start(cl, 1, { requestNo: no }), '23505');
    await expectPgError(start(cl, 1, { requestNo: 'short' }), '23514');
  });

  it('문서는 그 대상의 살아 있는 fax_bundle이어야 한다(다른 대상 문서 거부)', SLOW, async () => {
    const cl = await sendingClaim();
    await expectPgError(start(cl, 0, { doc: cl.docs[1]! }), 'BZD04');
  });

  it('증빙 파일: 청구 소유자의 살아 있는 claim_attachment 파일만(남의 파일·다른 용도·삭제·다른 테넌트 거부)', SLOW, async () => {
    const cl = await sendingClaim(1);
    const mine = await file('claim_attachment');
    const wrongPurpose = await file('signature_image');
    const deleted = await file('claim_attachment');
    await run(planner, (tx) => tx.execute(sql`update app.file_object set deleted_at = now() where id = ${deleted}`));
    // 청구 소유자(PA) 아닌 사용자 소유 파일, 다른 테넌트 파일(슈퍼유저 시드, 트리거 끔)
    const [others, foreign] = [crypto.randomUUID(), crypto.randomUUID()];
    await t.pg.exec(`set session_replication_role = replica;
      insert into app.file_object (id, tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, sha256_cipher) values
        ('${others}', '${TA}', '${OA}', 'claim_attachment', 'f/${others}', 'image/png', 1, 50, '${KA}', '\\x${'07'.repeat(32)}'),
        ('${foreign}', '${TB}', '${OB}', 'claim_attachment', 'f/${foreign}', 'image/png', 1, 50, '${KB}', '\\x${'07'.repeat(32)}');
      reset session_replication_role;`);
    for (const bad of [others, foreign, wrongPurpose, deleted, crypto.randomUUID()]) await expectPgError(start(cl, 0, { evidence: bad }), 'BZD05');
    const ok = await start(cl, 0, { evidence: mine, note: '팩스 전송 확인' });
    const row = (await t.pg.query<{ e: string; note: string }>(`select evidence_file_id::text e, result_note note from app.claim_transmission where id = $1`, [ok])).rows[0]!;
    expect(row).toEqual({ e: mine, note: '팩스 전송 확인' });
  });
});

describe('격리·가시성', () => {
  it('다른 테넌트는 읽기·쓰기 모두 거부, 담당 planner·배정 assistant는 보고 쓴다', SLOW, async () => {
    const cl = await sendingClaim();
    const a = await start(cl, 0);
    const seen = (c: typeof planner) => run(c, async (tx) => (await tx.execute<{ id: string }>(sql`select id from app.claim_transmission where id = ${a}`)).rows.length);
    expect(await seen(planner)).toBe(1);
    expect(await seen(assistant)).toBe(1);
    expect(await seen(otherTenant)).toBe(0);
    await expect(
      run(otherTenant, (tx) =>
        tx.execute(sql`insert into app.claim_transmission (tenant_id, claim_target_id, claim_document_id, channel, request_no, recorded_by_user_id)
          values (${TB}, ${cl.tg[1]}, ${cl.docs[1]}, 'self_manual', ${reqNo()}, ${OB})`),
      ),
    ).rejects.toThrow();
    // 다른 테넌트가 A의 기록 상태를 바꿀 수 없다(0행)
    const upd = await run(otherTenant, (tx) => tx.execute(sql`update app.claim_transmission set status = 'sending' where id = ${a}`));
    expect((upd as { affectedRows?: number; rowCount?: number }).affectedRows ?? (upd as { rowCount?: number }).rowCount).toBe(0);
    expect((await t.pg.query<{ s: string }>(`select status::text s from app.claim_transmission where id = $1`, [a])).rows[0]!.s).toBe('queued');
    await finish(a, 'delivered'); // 소유 planner는 계속 가능
    const b = await start(cl, 1, { c: assistant });
    await setTx(b, 'canceled', assistant);
  });

  it('기록자는 본인이어야 하고(recorded_by) 같은 테넌트 owner·admin은 쓰지 못한다(담당자만)', SLOW, async () => {
    const cl = await sendingClaim(1);
    await expect(
      run(planner, (tx) =>
        tx.execute(sql`insert into app.claim_transmission (tenant_id, claim_target_id, claim_document_id, channel, request_no, recorded_by_user_id)
          values (${TA}, ${cl.tg[0]}, ${cl.docs[0]}, 'self_manual', ${reqNo()}, ${OA})`),
      ),
    ).rejects.toThrow();
    await expect(start(cl, 0, { c: owner })).rejects.toThrow();
  });

  it('채널은 self_manual·popbill_fax 둘이다(0046)', async () => {
    const r = await t.pg.query<{ v: string }>(`select unnest(enum_range(null::app.delivery_channel))::text v`);
    expect(r.rows.map((x) => x.v)).toEqual(['self_manual', 'popbill_fax']);
  });
});

describe('0020 회귀(반박 검토 반영)', () => {
  it('M1: 대상 상태는 bz_app·bz_jobs가 직접 바꿀 수 없다(기록 없는 delivered 차단)', SLOW, async () => {
    const cl = await sendingClaim(1);
    for (const role of ['bz_app', 'bz_jobs'] as const)
      await expectPgError(
        run(planner, (tx) => tx.execute(sql`update app.claim_target set status = 'queued' where claim_id = ${cl.claimId}`), role),
        '42501',
      );
    expect((await statuses(cl)).targets).toEqual(['document_ready']);
  });

  /** 이 테스트 전용 게시 양식(공유 픽스처 LAYOUT_NL은 건드리지 않는다) */
  const newLayout = async (version: number) => {
    const id = crypto.randomUUID();
    await t.pg.query(
      `insert into ref.claim_form_layout (id, template_id, insurer_id, version, field_map, status) values ($1, $2, $3, $4, '[]', 'published')`,
      [id, TPL_NL, INS_NL, version],
    );
    return id;
  };

  it('M3: 양식이 retired가 돼도 이미 나간 청구의 결과 기록은 된다', SLOW, async () => {
    const cl = await sendingClaim(1);
    const layout = await newLayout(11);
    await t.pg.exec(`set session_replication_role = replica; update app.claim_target set form_layout_id = '${layout}' where claim_id = '${cl.claimId}'; reset session_replication_role;`);
    await t.pg.query(`update ref.claim_form_layout set status = 'retired' where id = $1`, [layout]);
    await finish(await start(cl, 0), 'delivered'); // 0007 guard였다면 '게시된 양식' 확인에서 거부
    expect(await statuses(cl)).toEqual({ claim: 'sent', targets: ['delivered'] });
  });

  it('교체된 배치는 기존 청구에서만 문서 준비에 쓸 수 있고 새 대상에 지정할 수 없다', SLOW, async () => {
    const layout = await newLayout(12);
    const id = await run(planner, async (tx) => {
      const c = (
        await tx.execute<{ id: string }>(sql`insert into app.claim (tenant_id, owner_user_id, created_by_user_id, line, template_id, sign_mode, insured_name)
          values (${TA}, ${PA}, ${PA}, 'non_life', ${TPL_NL}, 'in_person', '김고객') returning id`)
      ).rows[0]!.id;
      await tx.execute(sql`insert into app.claim_target (tenant_id, claim_id, seq, insurer_id, form_layout_id) values (${TA}, ${c}, 1, ${INS_NL}, ${layout})`);
      return c;
    });
    await t.pg.query(`update ref.claim_form_layout set status = 'retired' where id = $1`, [layout]);
    await expectPgError(
      run(planner, (tx) =>
        tx.execute(sql`insert into app.claim_target (tenant_id,claim_id,seq,insurer_id,form_layout_id)
        values (${TA},${id},2,${INS_NL},${layout})`),
      ),
      'P0001',
    );
    const done = await run(
      planner,
      (tx) =>
        tx.execute(sql`update app.claim_target set status = 'document_ready' where claim_id = ${id} returning id`),
      'bz_crypto',
    );
    expect(done.rows).toHaveLength(1);
  });

  it('VW: owner·admin은 대상·문서·전송 기록·첨부를 보지만 쓰지는 못한다', SLOW, async () => {
    const cl = await sendingClaim();
    const a = await start(cl, 0);
    await t.pg.exec(`set session_replication_role = replica; insert into app.claim_attachment (tenant_id, claim_id, file_id, page_order, uploaded_by) values ('${TA}', '${cl.claimId}', '${FA}', 1, 'planner'); reset session_replication_role;`);
    const counts = (c: typeof planner) =>
      run(c, async (tx) => {
        const n = async (q: ReturnType<typeof sql>) => (await tx.execute<{ n: number }>(q)).rows[0]!.n;
        return [
          await n(sql`select count(*)::int n from app.claim_target where claim_id = ${cl.claimId}`),
          await n(sql`select count(*)::int n from app.claim_document d join app.claim_target t on t.id = d.claim_target_id where t.claim_id = ${cl.claimId}`),
          await n(sql`select count(*)::int n from app.claim_transmission where id = ${a}`),
          await n(sql`select count(*)::int n from app.claim_attachment where claim_id = ${cl.claimId}`),
        ];
      });
    for (const c of [planner, assistant, owner, ctx(TA, AA, 'admin')]) expect(await counts(c)).toEqual([2, 2, 1, 1]);
    expect(await counts(otherTenant)).toEqual([0, 0, 0, 0]);
    // 쓰기는 그대로 막힌다(owner의 대상·첨부 변경 0행)
    const upd = await run(owner, (tx) => tx.execute(sql`update app.claim_target set seq = seq where claim_id = ${cl.claimId}`));
    expect((upd as { affectedRows?: number; rowCount?: number }).affectedRows ?? (upd as { rowCount?: number }).rowCount).toBe(0);
    const upa = await run(owner, (tx) => tx.execute(sql`update app.claim_attachment set page_order = page_order where claim_id = ${cl.claimId}`));
    expect((upa as { affectedRows?: number; rowCount?: number }).affectedRows ?? (upa as { rowCount?: number }).rowCount).toBe(0);
    await expect(start(cl, 1, { c: ctx(TA, AA, 'admin') })).rejects.toThrow();
  });
});

describe('감사 코드', () => {
  it('delivery_record가 등록돼 있다', async () => {
    const r = await t.pg.query<{ c: string }>(`select code c from audit.action_code where code like 'delivery\\_%'`);
    expect(r.rows.map((x) => x.c)).toEqual(['delivery_record']);
  });
});

describe('팝빌 팩스 채널(0047)', () => {
  const fax = (cl: Cl, i: number, requestNo = reqNo()) =>
    run(
      planner,
      async (tx) =>
        (
          await tx.execute<{ id: string }>(sql`insert into app.claim_transmission (tenant_id, claim_target_id, claim_document_id, channel, request_no, receiver_number, recorded_by_user_id)
            values (${TA}, ${cl.tg[i]}, ${cl.docs[i]}, 'popbill_fax', ${requestNo}, '0212345678', ${PA}) returning id`)
        ).rows[0]!.id,
    );
  const upd = (id: string, set: ReturnType<typeof sql>, role: Role = 'bz_app') =>
    run(planner, (tx) => tx.execute(sql`update app.claim_transmission set ${set} where id = ${id}`), role);

  it('접수 번호 없이 sending 불가, 접수 번호는 한 번만, 업체 칸은 popbill_fax 기록에만', SLOW, async () => {
    const cl = await sendingClaim();
    const a = await fax(cl, 0);
    await expectPgError(upd(a, sql`status = 'sending'`), 'BZD08');
    await upd(a, sql`status = 'sending', vendor_receipt_no = '026120403000000001'`);
    await expectPgError(upd(a, sql`vendor_receipt_no = '026120403000000002'`), 'BZD06');
    const m = await start(cl, 1);
    await expectPgError(upd(m, sql`vendor_receipt_no = '1'`), '23514');
  });

  it('bz_app 은 popbill_fax 를 delivered 로 만들거나 결과 코드를 쓰지 못한다(결과는 jobs)', SLOW, async () => {
    const cl = await sendingClaim(1);
    const a = await fax(cl, 0);
    await upd(a, sql`status = 'sending', vendor_receipt_no = '026120403000000003'`);
    await expectPgError(upd(a, sql`status = 'delivered'`), '42501');
    await expectPgError(upd(a, sql`vendor_result_code = 100`), '42501');
  });

  it('bz_jobs: popbill_fax 기록만 보고 결과를 쓴다 → 대상·청구 상태가 따라온다', SLOW, async () => {
    const cl = await sendingClaim();
    const a = await fax(cl, 0);
    await upd(a, sql`status = 'sending', vendor_receipt_no = '026120403000000004'`);
    const m = await start(cl, 1);
    await finish(m, 'delivered');
    const seen = await run(
      planner,
      async (tx) => (await tx.execute<{ id: string }>(sql`select id from app.claim_transmission where claim_target_id in (${cl.tg[0]}, ${cl.tg[1]})`)).rows,
      'bz_jobs',
    );
    expect(seen.map((r) => r.id)).toEqual([a]);
    const touched = await run(planner, (tx) => tx.execute(sql`update app.claim_transmission set vendor_result_code = 1 where id = ${m}`), 'bz_jobs');
    expect(touched.rowCount ?? (touched as unknown as { affectedRows: number }).affectedRows).toBe(0);
    await upd(a, sql`status = 'delivered', vendor_result_code = 100`, 'bz_jobs');
    expect(await statuses(cl)).toEqual({ claim: 'sent', targets: ['delivered', 'delivered'] });
  });

  it('업체 거절: queued → failed 바로, 그 뒤 재시도(attempt 2)가 된다', SLOW, async () => {
    const cl = await sendingClaim(); // 대상 2개: 다른 대상이 진행 중이라 청구는 sending 에 남는다
    const a = await fax(cl, 0);
    await upd(a, sql`status = 'failed'`);
    expect(await statuses(cl)).toEqual({ claim: 'sending', targets: ['failed', 'document_ready'] });
    const b = await fax(cl, 0);
    const r = await t.pg.query<{ attempt: number; retry_of_id: string }>(`select attempt, retry_of_id from app.claim_transmission where id = $1`, [b]);
    expect(r.rows[0]).toEqual({ attempt: 2, retry_of_id: a });
  });
});
