import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { affected, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { ctx, inTenant, KA, OA, PA, SA, SEED_M2, TA } from './fixtures-m2';
import { CA1, encBlob, FA, SEED_M3 } from './fixtures-m3';
import { INS_LIFE, INS_NL, SEED_M4 } from './fixtures-m4';
import { SEED_M5, TPL_LIFE, TPL_NL } from './fixtures-m5';

// D-053 ⑥·D-054(0024): 서명 뒤 draft 청구의 서명 대상 내용(비민감 열·당사자·대상·첨부)이 실제로 바뀌면 살아 있는 서명 무효 + 열린 서명 링크 회수
// + 감사 claim_content_change. 민감 값(values_enc) 단독 변경은 0023 경로만 탄다.
let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  for (const s of [SEED_M2, SEED_M3, SEED_M4, SEED_M5]) await t.pg.exec(s);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const planner = ctx(TA, PA, 'planner');
const assistant = ctx(TA, SA, 'assistant');
const owner = ctx(TA, OA, 'owner');
type C = typeof planner;
const as = <T>(c: C, q: ReturnType<typeof sql>) => inTenant(t.db, c, (tx) => tx.execute<T & Record<string, unknown>>(q));

/** 자식 행이 없는 draft 청구 */
const bareClaim = async () =>
  (
    await as<{ id: string }>(
      planner,
      sql`insert into app.claim (tenant_id, owner_user_id, created_by_user_id, line, template_id, sign_mode, insured_name)
          values (${TA}, ${PA}, ${PA}, 'non_life', ${TPL_NL}, 'in_person', '김고객') returning id`,
    )
  ).rows[0]!.id;
/** 청구 소유자(PA)의 첨부용 파일(첨부는 청구당 같은 살아 있는 파일 1번만, attach_file_once) */
const newFile = async () =>
  (
    await t.pg.query<{ id: string }>(
      `insert into app.file_object (tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, sha256_cipher)
       values ($1, $2, 'claim_attachment', $3, 'image/png', 1, 50, $4, $5) returning id`,
      [TA, PA, `att/${randomBytes(8).toString('hex')}`, KA, randomBytes(32)],
    )
  ).rows[0]!.id;
/** 당사자(insured)·대상(손보 1사)이 있는 draft 청구 */
const newClaim = async () => {
  const id = (
    await as<{ id: string }>(
      planner,
      sql`insert into app.claim (tenant_id, owner_user_id, created_by_user_id, line, template_id, sign_mode, insured_customer_id, insured_name, values)
          values (${TA}, ${PA}, ${PA}, 'non_life', ${TPL_NL}, 'in_person', ${CA1}, '김고객', '{"a":1}') returning id`,
    )
  ).rows[0]!.id;
  await as(planner, sql`insert into app.claim_party (tenant_id, claim_id, role, customer_id, name) values (${TA}, ${id}, 'insured', ${CA1}, '김고객')`);
  await as(planner, sql`insert into app.claim_target (tenant_id, claim_id, seq, insurer_id) values (${TA}, ${id}, 1, ${INS_NL})`);
  return id;
};
const sign = (id: string, role = 'insured') =>
  as(
    planner,
    sql`insert into app.signature (tenant_id, claim_id, party_role, signer_name, method, image_file_id, preview_sha256, signed_at)
        values (${TA}, ${id}, ${role}::app.party_role, '김고객', 'in_person', ${FA}, ${new Uint8Array(32).fill(1)}::bytea, now())`,
  );
const openLink = (id: string) =>
  as(
    planner,
    sql`insert into app.signature_request (tenant_id, claim_id, token_hash, roles, expires_at, created_by)
        values (${TA}, ${id}, ${randomBytes(32)}::bytea, '{contractor}', now() + interval '72 hours', ${PA})`,
  );
/** 서명 2건(insured·claimant) + 열린 링크 1건 */
const signed = async () => {
  const id = await newClaim();
  await sign(id);
  await sign(id, 'claimant');
  await openLink(id);
  return id;
};
const state = async (id: string) => ({
  live: (await t.pg.query<{ n: number }>(`select count(*)::int n from app.signature where claim_id = $1 and invalidated_at is null`, [id])).rows[0]!.n,
  links: (await t.pg.query<{ s: string }>(`select status::text s from app.signature_request where claim_id = $1 order by created_at`, [id])).rows.map(
    (r) => r.s,
  ),
});
const audits = async (id: string, action = 'claim_content_change') =>
  (
    await t.pg.query<{ actor_type: string; actor_id: string | null; entity_type: string; field: string | null; meta: Record<string, unknown> }>(
      `select actor_type, actor_id, entity_type, field, meta from audit.audit_log where action = $2 and entity_id = $1 order by id`,
      [id, action],
    )
  ).rows.map((r) => ({ ...r }));
const meta = (source: string, op: string, fields: string[], invalidated = 2, revoked = 1) => ({
  reason: 'content_changed',
  source,
  op,
  fields,
  invalidated,
  revoked,
});

describe('청구 비민감 내용(0024 claim_after_content)', () => {
  it('서명 대상 열이 바뀌면 살아 있는 서명 전부 무효 + 열린 링크 회수 + 감사 1행(열 이름·건수만, 값 없음)', SLOW, async () => {
    const id = await signed();
    await as(planner, sql`update app.claim set insured_name = '김고객2', accident_date = '2026-11-01', values = '{"a":2}' where id = ${id}`);
    expect(await state(id)).toEqual({ live: 0, links: ['revoked'] });
    const a = await audits(id);
    expect(a).toEqual([
      { actor_type: 'user', actor_id: PA, entity_type: 'claim', field: null, meta: meta('claim', 'update', ['insured_name', 'accident_date', 'values']) },
    ]);
    expect(JSON.stringify(a)).not.toContain('김고객2');
    expect(await audits(id, 'claim_sensitive_change')).toEqual([]);
    // 재서명하면 다시 살아 있는 서명
    await sign(id);
    expect((await state(id)).live).toBe(1);
  });

  it('열마다: sign_mode·accident_type·payment_type·bank_code·notice_recipient·insured_customer_id·account_enc 각각 무효화', SLOW, async () => {
    const sets = [
      sql`sign_mode = 'untact'`,
      sql`accident_type = 'injury'`,
      sql`payment_type = 'general'`,
      sql`bank_code = '088'`,
      sql`notice_recipient = 'insured'`,
      sql`insured_customer_id = null`,
      sql`account_enc = ${encBlob(KA)}::bytea`,
    ];
    for (const s of sets) {
      const id = await newClaim();
      await sign(id);
      await as(planner, sql`update app.claim set ${s} where id = ${id}`);
      expect((await state(id)).live).toBe(0);
      expect(await audits(id)).toHaveLength(1);
    }
  });

  it('값이 같으면(IS NOT DISTINCT FROM) 유지·감사 없음. 서명 대상 밖(memo)·버전만 바뀌어도 유지', SLOW, async () => {
    const id = await signed();
    await as(
      planner,
      sql`update app.claim set insured_name = '김고객', values = '{"a": 1}'::jsonb, sign_mode = 'in_person', accident_date = null where id = ${id}`,
    );
    await as(planner, sql`update app.claim set memo = '내부 메모' where id = ${id}`);
    expect(await state(id)).toEqual({ live: 2, links: ['pending'] });
    expect(await audits(id)).toEqual([]);
  });

  it('서명·링크가 없으면 무효화할 것이 없어 감사도 없다', SLOW, async () => {
    const id = await newClaim();
    await as(planner, sql`update app.claim set insured_name = '박고객' where id = ${id}`);
    expect(await audits(id)).toEqual([]);
  });
});

describe('0023(values_enc)과의 관계', () => {
  const blob = (tail: number) => {
    const b = encBlob(KA);
    b[b.length - 1] = tail;
    return b;
  };

  it('민감 값만 바뀌면 0023 경로만: claim_sensitive_change 1행, claim_content_change 없음, 열린 링크는 회수(0040)', SLOW, async () => {
    const id = await newClaim();
    await as(planner, sql`update app.claim set values_enc = ${blob(1)}::bytea where id = ${id}`);
    await sign(id);
    await openLink(id);
    await as(planner, sql`update app.claim set values_enc = ${blob(2)}::bytea where id = ${id}`);
    expect(await state(id)).toEqual({ live: 0, links: ['revoked'] });
    expect(await audits(id)).toEqual([]);
    expect((await audits(id, 'claim_sensitive_change')).map((a) => a.meta)).toEqual([
      { reason: 'values_enc_changed', op: 'replace', invalidated: 1, revoked: 1, delegate: false },
    ]);
  });

  it('민감 값과 비민감 값이 한 UPDATE에서 바뀌면 0024가 먼저 전부 무효화하고 감사 1행(fields에 values_enc), 0023은 0건이라 기록 없음', SLOW, async () => {
    const id = await newClaim();
    await as(planner, sql`update app.claim set values_enc = ${blob(3)}::bytea where id = ${id}`);
    await sign(id);
    await sign(id, 'claimant');
    await openLink(id);
    await as(planner, sql`update app.claim set values_enc = ${blob(4)}::bytea, insured_name = '최고객' where id = ${id}`);
    expect(await state(id)).toEqual({ live: 0, links: ['revoked'] });
    expect((await audits(id)).map((a) => a.meta)).toEqual([meta('claim', 'update', ['insured_name', 'values_enc'])]);
    expect(await audits(id, 'claim_sensitive_change')).toEqual([]);
  });

  it('대리 작성 assistant가 둘 다 바꾸면 0024 감사(무효·회수) + 0023 대리 감사(invalidated 0) — 한 서명이 두 번 무효화되지 않는다', SLOW, async () => {
    const id = await newClaim();
    await sign(id);
    await as(assistant, sql`update app.claim set values_enc = ${blob(5)}::bytea, insured_name = '대리' where id = ${id}`);
    expect((await audits(id)).map((a) => [a.actor_id, a.meta])).toEqual([[SA, meta('claim', 'update', ['insured_name', 'values_enc'], 1, 0)]]);
    expect((await audits(id, 'claim_sensitive_change')).map((a) => a.meta)).toEqual([
      { reason: 'values_enc_changed', op: 'set', invalidated: 0, revoked: 0, delegate: true },
    ]);
    expect((await t.pg.query(`select 1 from app.signature where claim_id = $1`, [id])).rows).toHaveLength(1);
  });
});

describe('당사자·대상(0024 claim_child_after_content)', () => {
  it('당사자 수정 → 무효·회수·감사(source claim_party, 바뀐 열 이름만), 같은 값 수정은 유지', SLOW, async () => {
    const id = await signed();
    await as(planner, sql`update app.claim_party set name = '김고객', phone = null where claim_id = ${id}`);
    expect((await state(id)).live).toBe(2);
    await as(planner, sql`update app.claim_party set phone = '01012345678', address = '서울' where claim_id = ${id}`);
    expect(await state(id)).toEqual({ live: 0, links: ['revoked'] });
    const a = await audits(id);
    expect(a.map((x) => x.meta)).toEqual([meta('claim_party', 'update', ['address', 'phone'])]);
    expect(JSON.stringify(a)).not.toContain('01012345678');
  });

  it('당사자 추가·삭제도 서명 대상 변경', SLOW, async () => {
    const a = await newClaim();
    await sign(a);
    await as(planner, sql`insert into app.claim_party (tenant_id, claim_id, role, name) values (${TA}, ${a}, 'contractor', '계약자')`);
    expect((await state(a)).live).toBe(0);
    const b = await newClaim();
    await sign(b);
    await as(planner, sql`delete from app.claim_party where claim_id = ${b} and role = 'insured'`);
    expect((await state(b)).live).toBe(0);
    expect([...(await audits(a)), ...(await audits(b))].map((x) => x.meta)).toEqual([
      meta('claim_party', 'insert', [], 1, 0),
      meta('claim_party', 'delete', [], 1, 0),
    ]);
  });

  it('대상 수정·추가·삭제 → 무효, 같은 값 수정은 유지', SLOW, async () => {
    const id = await newClaim();
    await sign(id);
    await as(planner, sql`update app.claim_target set is_group_insurance = false, fax_number_snapshot = null where claim_id = ${id}`);
    expect((await state(id)).live).toBe(1);
    await as(planner, sql`update app.claim_target set is_group_insurance = true where claim_id = ${id}`);
    expect((await state(id)).live).toBe(0);
    await sign(id);
    await as(planner, sql`insert into app.claim_target (tenant_id, claim_id, seq, insurer_id) values (${TA}, ${id}, 2, ${INS_LIFE})`);
    expect((await state(id)).live).toBe(0);
    await sign(id);
    await as(planner, sql`delete from app.claim_target where claim_id = ${id} and seq = 2`);
    expect((await state(id)).live).toBe(0);
    expect((await audits(id)).map((x) => x.meta)).toEqual([
      meta('claim_target', 'update', ['is_group_insurance'], 1, 0),
      meta('claim_target', 'insert', [], 1, 0),
      meta('claim_target', 'delete', [], 1, 0),
    ]);
  });

  it('동시 실행: 당사자 변경은 무효화 전에 청구 행을 잠근다(서명 삽입의 FOR SHARE와 직렬화)', SLOW, async () => {
    const id = await newClaim();
    await sign(id);
    const locked = await inTenant(t.db, planner, async (tx) => {
      await tx.execute(sql`update app.claim_party set job_text = '회사원' where claim_id = ${id}`);
      await tx.execute(sql`reset role`);
      const r = await tx.execute<{ locked: boolean }>(
        sql`select c.xmax::text = (pg_current_xact_id()::text::bigint % 4294967296)::text as locked from app.claim c where c.id = ${id}`,
      );
      return r.rows[0]!.locked;
    });
    expect(locked).toBe(true);
  });
});

describe('청구 line·template_id(검토 Info-6)', () => {
  it('line+template_id를 다른 게시 템플릿으로, template_id만 같은 업권 새 게시본으로 바꿔도 무효(fields에 열 이름)', SLOW, async () => {
    const a = await newClaim();
    await sign(a);
    await as(planner, sql`update app.claim set line = 'life', template_id = ${TPL_LIFE} where id = ${a}`);
    expect((await state(a)).live).toBe(0);
    const tpl3 = (
      await t.pg.query<{ id: string }>(
        `insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 3, 'published', '{"fields":[]}', now()) returning id`,
      )
    ).rows[0]!.id;
    const b = await newClaim();
    await sign(b);
    await as(planner, sql`update app.claim set template_id = ${tpl3} where id = ${b}`);
    expect((await state(b)).live).toBe(0);
    expect([...(await audits(a)), ...(await audits(b))].map((x) => x.meta)).toEqual([
      meta('claim', 'update', ['line', 'template_id'], 1, 0),
      meta('claim', 'update', ['template_id'], 1, 0),
    ]);
  });
});

describe('첨부(0024 claim_attachment_after_content, D-054 보완 M1 (a))', () => {
  const attach = async (id: string, order: number, kind = 'document') => {
    const f = await newFile();
    return (
      await as<{ id: string }>(
        planner,
        sql`insert into app.claim_attachment (tenant_id, claim_id, file_id, kind, page_order, uploaded_by)
            values (${TA}, ${id}, ${f}, ${kind}, ${order}, 'planner') returning id`,
      )
    ).rows[0]!.id;
  };

  it('추가 → 무효·회수·감사(source claim_attachment, op insert)', SLOW, async () => {
    const id = await signed();
    await attach(id, 1, 'id_card');
    expect(await state(id)).toEqual({ live: 0, links: ['revoked'] });
    expect((await audits(id)).map((x) => x.meta)).toEqual([meta('claim_attachment', 'insert', [])]);
  });

  it('순서 변경·삭제 표시(deleted_at) → 무효, 같은 값 갱신은 유지', SLOW, async () => {
    const id = await newClaim();
    const a1 = await attach(id, 1);
    const a2 = await attach(id, 2);
    await sign(id);
    await as(planner, sql`update app.claim_attachment set page_order = page_order, kind = 'document', image_mode = 'original' where claim_id = ${id}`);
    expect((await state(id)).live).toBe(1);
    await as(planner, sql`update app.claim_attachment set page_order = 3 where id = ${a1}`);
    expect((await state(id)).live).toBe(0);
    await sign(id);
    await as(planner, sql`update app.claim_attachment set deleted_at = now() where id = ${a2}`);
    expect((await state(id)).live).toBe(0);
    expect((await audits(id)).map((x) => x.meta)).toEqual([
      meta('claim_attachment', 'update', ['page_order'], 1, 0),
      meta('claim_attachment', 'update', ['deleted_at'], 1, 0),
    ]);
  });

  it('signed 이후 첨부 추가·순서·삭제는 0007 가드가 거부(P0001), 서명·감사 변화 없음', SLOW, async () => {
    const id = await newClaim();
    const a1 = await attach(id, 1);
    await sign(id);
    await as(planner, sql`update app.claim set status = 'signed' where id = ${id}`);
    await expectPgError(attach(id, 2), 'P0001');
    await expectPgError(as(planner, sql`update app.claim_attachment set page_order = 5 where id = ${a1}`), 'P0001');
    await expectPgError(as(planner, sql`update app.claim_attachment set deleted_at = now() where id = ${a1}`), 'P0001');
    expect((await state(id)).live).toBe(1);
    expect(await audits(id)).toEqual([]);
  });
});

describe('자식 행 claim_id 불변(검토 L3)', () => {
  it('당사자·대상·첨부의 claim_id 변경은 앱 역할이면 열 권한(42501), 권한이 있어도 트리거가 거부(P0001) — 서명된 청구에서 행을 빼낼 수 없다', SLOW, async () => {
    const from = await newClaim();
    await as(planner, sql`insert into app.claim_attachment (tenant_id, claim_id, file_id, page_order, uploaded_by) values (${TA}, ${from}, ${FA}, 1, 'planner')`);
    await sign(from);
    const to = await bareClaim();
    for (const tbl of ['claim_party', 'claim_target', 'claim_attachment']) {
      await expectPgError(as(planner, sql`update ${sql.raw(`app.${tbl}`)} set claim_id = ${to} where claim_id = ${from}`), '42501');
      // 열 GRANT가 넓어진 경우를 흉내: 소유자 권한(슈퍼유저 세션)으로 직접 바꿔도 거부
      let msg = '';
      await expectPgError(
        t.pg.query(`update app.${tbl} set claim_id = $1 where claim_id = $2`, [to, from]).catch((e: { message?: string }) => {
          msg = e.message ?? '';
          throw e;
        }),
        'P0001',
      );
      // 당사자·대상은 0024 트리거, 첨부는 0007 가드(claim/file/page_count 불변)가 먼저 거부한다
      expect(msg).toContain(tbl === 'claim_attachment' ? 'are immutable' : `${tbl}: claim_id is immutable`);
    }
    expect((await state(from)).live).toBe(1);
  });
});

describe('상태·잠금(0007 그대로)', () => {
  it('signed 이후 내용 변경은 여전히 거부(P0001), 서명·링크·감사 변화 없음', SLOW, async () => {
    const id = await newClaim();
    await sign(id);
    await as(planner, sql`update app.claim set status = 'signed' where id = ${id}`);
    await expectPgError(as(planner, sql`update app.claim set insured_name = 'X' where id = ${id}`), 'P0001');
    await expectPgError(as(planner, sql`update app.claim_party set name = 'X' where claim_id = ${id}`), 'P0001');
    await expectPgError(as(planner, sql`delete from app.claim_target where claim_id = ${id}`), 'P0001');
    expect((await state(id)).live).toBe(1);
    expect(await audits(id)).toEqual([]);
  });

  it('draft 복귀와 같은 UPDATE의 내용 변경은 claim_after_status(0007·0008)가 처리한다 — claim_content_change 없음', SLOW, async () => {
    const id = await newClaim();
    await sign(id);
    await as(planner, sql`update app.claim set status = 'signed' where id = ${id}`);
    await as(planner, sql`update app.claim set status = 'draft', insured_name = '복귀' where id = ${id}`);
    expect((await state(id)).live).toBe(0);
    expect(await audits(id)).toEqual([]);
  });
});

describe('권한 역할별', () => {
  it('assistant(배정된 대리 작성)의 변경도 무효화되고 감사 행위자는 assistant', SLOW, async () => {
    const id = await signed();
    await as(assistant, sql`update app.claim set notice_recipient = 'agent' where id = ${id}`);
    expect(await state(id)).toEqual({ live: 0, links: ['revoked'] });
    expect((await audits(id)).map((a) => [a.actor_type, a.actor_id])).toEqual([['user', SA]]);
  });

  it('쓰기 권한이 없는 같은 조직 owner는 RLS(owner_writable)로 0행 — 서명 그대로(트리거가 RLS를 우회하지 않는다)', SLOW, async () => {
    const id = await signed();
    const r = await as(owner, sql`update app.claim set insured_name = 'owner' where id = ${id}`);
    expect(affected(r)).toBe(0);
    expect((await t.pg.query<{ n: string }>(`select insured_name n from app.claim where id = $1`, [id])).rows[0]!.n).toBe('김고객');
    await as(owner, sql`update app.claim_party set name = 'owner' where claim_id = ${id}`);
    await as(owner, sql`delete from app.claim_target where claim_id = ${id}`);
    expect(await state(id)).toEqual({ live: 2, links: ['pending'] });
    expect(await audits(id)).toEqual([]);
  });

  it('bz_crypto·bz_jobs는 내용 열 UPDATE 권한이 없다(42501), 앱 역할은 무효화 함수를 직접 실행하지 못한다', SLOW, async () => {
    const id = await signed();
    await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(sql`update app.claim set insured_name = 'c' where id = ${id}`), 'bz_crypto'), '42501');
    await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(sql`update app.claim set insured_name = 'j' where id = ${id}`), 'bz_jobs'), '42501');
    for (const role of ['bz_app', 'bz_crypto', 'bz_jobs', 'bz_operator'] as const)
      await expectPgError(
        inTenant(t.db, planner, (tx) => tx.execute(sql`select app.claim_content_invalidate(${id}::uuid, 'claim', 'update', '{}')`), role),
        '42501',
      );
    expect(await state(id)).toEqual({ live: 2, links: ['pending'] });
  });

  it('DEFINER 함수 3개: 소유자 bz_owner, search_path 고정, PUBLIC EXECUTE 없음', SLOW, async () => {
    const r = await t.pg.query<{ f: string; owner: string; cfg: string[] | null; pub: boolean }>(
      `select p.proname f, pg_get_userbyid(p.proowner) owner, p.proconfig cfg,
              has_function_privilege('public', p.oid, 'execute') pub
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'app' and p.proname in ('claim_content_invalidate','claim_after_content','claim_child_after_content') and p.prosecdef
        order by 1`,
    );
    expect(r.rows.map((x) => ({ ...x }))).toEqual(
      ['claim_after_content', 'claim_child_after_content', 'claim_content_invalidate'].map((f) => ({
        f,
        owner: 'bz_owner',
        cfg: ['search_path=pg_catalog, pg_temp'],
        pub: false,
      })),
    );
  });
});
