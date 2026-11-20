import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { affected, asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { AA, ctx, inTenant, OA, OB, PA, SA, SEED_M2, TA, TB } from './fixtures-m2';

let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const ZERO = '00000000-0000-0000-0000-000000000000';
const GENESIS = '0'.repeat(64);

type Row = {
  chain_id: string; chain_seq: number; tenant_id: string | null; actor_type: string; actor_id: string | null;
  action: string; entity_type: string | null; entity_id: string | null; field: string | null; purpose: string | null;
  request_id: string | null; host: string | null; user_agent: string | null; cred: string | null; meta: string;
  at: string; hash_version: number; prev_hash: string; row_hash: string;
};

/** 검증 잡이 읽는 방식(schema §3-9 하단): meta::text, to_char(at UTC …US), 해시는 hex. */
const readChain = async (chain: string): Promise<Row[]> =>
  (
    await t.pg.query<Row>(
      `select chain_id::text, chain_seq::int, tenant_id::text, actor_type, actor_id::text, action, entity_type,
              entity_id::text, field, purpose, request_id::text, host(ip) host, user_agent, encode(credential_id,'hex') cred,
              meta::text meta, to_char(at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US') at, hash_version,
              encode(prev_hash,'hex') prev_hash, encode(row_hash,'hex') row_hash
         from audit.audit_log where chain_id = $1 order by chain_seq`,
      [chain],
    )
  ).rows;

/**
 * PG와 독립된 v2 재계산(D-032): sha256(prev ‖ utf8(jsonb_build_array(2, …)::text)).
 * jsonb 배열 출력 = 원소를 ", "로 잇는다. 문자열 이스케이프는 JSON과 같다. meta는 DB의 meta::text 원문.
 */
const canon = (r: Row) => {
  const s = (v: string | null) => (v === null ? 'null' : JSON.stringify(v));
  return `[${[
    String(r.hash_version), s(r.chain_id), String(r.chain_seq), s(r.tenant_id), s(r.actor_type), s(r.actor_id), s(r.action),
    s(r.entity_type), s(r.entity_id), s(r.field), s(r.purpose), s(r.request_id), s(r.host), s(r.user_agent), s(r.cred),
    r.meta, s(r.at),
  ].join(', ')}]`;
};
const verify = (rows: Row[]): { ok: true } | { ok: false; seq: number; code: string } => {
  let prev = GENESIS;
  let seq = 1;
  for (const r of rows) {
    if (r.chain_seq !== seq) return { ok: false, seq, code: 'seq_gap' };
    if (r.prev_hash !== prev) return { ok: false, seq: r.chain_seq, code: 'prev_mismatch' };
    const h = createHash('sha256').update(Buffer.from(prev, 'hex')).update(canon(r), 'utf8').digest('hex');
    if (h !== r.row_hash) return { ok: false, seq: r.chain_seq, code: 'hash_mismatch' };
    prev = h;
    seq += 1;
  }
  return { ok: true };
};

const append = (c: ReturnType<typeof ctx>, a: { action: string; field?: string | null; purpose?: string | null; meta?: object | string; ua?: string }) =>
  inTenant(t.db, c, (tx) =>
    tx.execute(sql`select audit.append(${c.tenantId}::uuid, 'user', ${c.userId}::uuid, ${a.action}, 'customer',
                   '00000000-0000-4000-8000-0000000000c1'::uuid, ${a.field ?? null}, ${a.purpose ?? null}, gen_random_uuid(),
                   '2001:DB8:0:0:0:0:0:1'::inet, ${a.ua ?? 'Mozilla/5.0'}, '\\x00ff'::bytea, ${typeof a.meta === 'string' ? a.meta : JSON.stringify(a.meta ?? {})}::jsonb)`));

describe('audit.append v2 (D-032)', () => {
  beforeAll(async () => {
    await append(ctx(TA, PA, 'planner'), { action: 'sensitive_fetch', field: 'rrn', meta: { count: 1, z: [true, null], 한글: 'é"\\\n' } });
    await append(ctx(TA, PA, 'planner'), { action: 'decrypt', purpose: '청구', ua: 'a | b", "c' });
    await append(ctx(TA, AA, 'admin'), { action: 'role_change', meta: '{"from": "planner", "to": "assistant", "n": 1.0}' }); // 원문 텍스트(JS는 1.0을 1로 바꿈)
  }, 60_000);

  it('체인 첫 행 prev_hash = 0×32 바이트(S1), 모든 행 hash_version = 2, chain_head = 마지막 행', SLOW, async () => {
    const rows = await readChain(TA);
    expect(rows.length).toBe(4); // 시드 1 + 3
    expect(rows[0]!.prev_hash).toBe(GENESIS);
    expect(rows.every((r) => r.hash_version === 2)).toBe(true);
    const head = await t.pg.query<{ s: number; h: string }>(
      `select last_seq::int s, encode(last_hash,'hex') h from audit.chain_head where chain_id = $1`, [TA]);
    expect(head.rows[0]).toEqual({ s: 4, h: rows[3]!.row_hash });
  });

  it('append로 기록한 행을 독립 v2 재계산이 검증해 ok(테넌트 체인·플랫폼 체인)', SLOW, async () => {
    await t.pg.query(`select audit.append(null, 'system', null, 'purge', null, null, null, null, null, null, null, null, '{"n": 3}')`);
    expect(verify(await readChain(TA))).toEqual({ ok: true });
    expect(verify(await readChain(TB))).toEqual({ ok: true });
    const platform = await readChain(ZERO);
    expect(platform.map((r) => [r.chain_seq, r.tenant_id])).toEqual([[1, null]]);
    expect(verify(platform)).toEqual({ ok: true });
  });

  it('변조 위치를 지목: 칸 귀속 변경(field↔purpose)·내용 변경·삭제', SLOW, async () => {
    const rows = await readChain(TA);
    const swapped = rows.map((r) => (r.chain_seq === 2 ? { ...r, field: r.purpose, purpose: r.field } : r));
    expect(verify(swapped)).toEqual({ ok: false, seq: 2, code: 'hash_mismatch' });
    const edited = rows.map((r) => (r.chain_seq === 3 ? { ...r, user_agent: 'x' } : r));
    expect(verify(edited)).toEqual({ ok: false, seq: 3, code: 'hash_mismatch' });
    expect(verify(rows.filter((r) => r.chain_seq !== 2))).toEqual({ ok: false, seq: 2, code: 'seq_gap' });
  });

  it('meta 1.0 같은 PG 표기는 meta::text 원문으로 재현된다', SLOW, async () => {
    const rows = await readChain(TA);
    expect(rows[3]!.meta).toContain('"n": 1.0');
  });
});

describe('불변·기록 경로', () => {
  it.each([
    ['UPDATE', `update audit.audit_log set purpose = 'x'`],
    ['DELETE', `delete from audit.audit_log`],
    ['TRUNCATE', `truncate audit.audit_log`],
    ['앵커 UPDATE', `update audit.anchor set s3_object_key = 'x'`],
  ])('%s → 거부(슈퍼유저 연결도)', SLOW, async (_n, q) => {
    await expect(t.pg.query(q)).rejects.toMatchObject({ code: '42501' });
  });

  it('bz_app은 audit_log·chain_head에 직접 쓸 수 없다(append 함수만)', SLOW, async () => {
    await expectPgError(
      inTenant(t.db, ctx(TA, OA, 'owner'), (tx) =>
        tx.execute(sql`insert into audit.audit_log (chain_id, chain_seq, actor_type, action, at, prev_hash, row_hash)
                       values (${TA}, 99, 'user', 'login', now(), '\\x00', '\\x00')`)),
      '42501',
    );
    await expectPgError(asRole(t.db, 'bz_app', (tx) => tx.execute(sql`select * from audit.chain_head`)), '42501');
  });

  it('없는 action 코드는 거부, hash_version은 2만', SLOW, async () => {
    await expect(
      t.pg.query(`select audit.append(null, 'system', null, 'nope', null, null, null, null, null, null, null, null, null)`),
    ).rejects.toMatchObject({ code: '23503' });
    const r = await t.pg.query<{ d: string }>(
      `select pg_get_constraintdef(oid) d from pg_constraint where conrelid = 'audit.audit_log'::regclass and conname like '%hash_version%'`);
    expect(r.rows[0]!.d).toContain('2');
  });
});

describe('열람 범위(audit_read)', () => {
  const ids = (c: ReturnType<typeof ctx>) =>
    inTenant(t.db, c, async (tx) =>
      (await tx.execute<{ a: string | null; tn: string }>(sql`select actor_id::text a, tenant_id::text tn from audit.audit_log`)).rows);

  it('owner·admin은 테넌트 전체, planner·assistant는 본인 행위만, 다른 테넌트 0행', SLOW, async () => {
    const all = await ids(ctx(TA, OA, 'owner'));
    expect(new Set(all.map((r) => r.tn))).toEqual(new Set([TA]));
    expect(all.length).toBe(4);
    expect((await ids(ctx(TA, AA, 'admin'))).length).toBe(4);
    const mine = await ids(ctx(TA, PA, 'planner'));
    expect(mine.length).toBe(3);
    expect(mine.every((r) => r.a === PA)).toBe(true);
    expect(await ids(ctx(TA, SA, 'assistant'))).toEqual([]);
  });

  it('검증 잡(bz_jobs)은 컨텍스트 테넌트 체인 전부를 읽고 그 체인 앵커만 넣는다', SLOW, async () => {
    const n = await inTenant(t.db, ctx(TB, OB, 'owner'), async (tx) => {
      const r = await tx.execute<{ n: number }>(sql`select count(*)::int n from audit.audit_log`);
      await tx.execute(sql`insert into audit.anchor (chain_id, chain_seq, row_hash, s3_object_key)
                           select chain_id, chain_seq, row_hash, 'k/1' from audit.audit_log where chain_seq = 1`);
      return r.rows[0]!.n;
    }, 'bz_jobs');
    expect(n).toBe(1);
    await expectPgError(
      inTenant(t.db, ctx(TB, OB, 'owner'), (tx) =>
        tx.execute(sql`insert into audit.anchor (chain_id, chain_seq, row_hash, s3_object_key) values (${TA}, 1, '\\x00', 'k')`), 'bz_jobs'),
      '42501',
    );
  });
});

describe('outbox_event (E2)', () => {
  const count = async () => (await t.pg.query<{ n: number }>(`select count(*)::int n from app.outbox_event where type = 'claim.document_ready'`)).rows[0]!.n;
  const emit = (tx: Parameters<Parameters<typeof inTenant>[2]>[0], type = 'claim.document_ready', payload: unknown = { v: 1 }) =>
    tx.execute(sql`insert into app.outbox_event (tenant_id, type, aggregate_type, aggregate_id, payload)
                   values (${TA}, ${type}, 'claim', gen_random_uuid(), ${JSON.stringify(payload)}::jsonb)`);

  it('도메인 트랜잭션이 롤백되면 이벤트도 사라지고, 커밋되면 남는다', SLOW, async () => {
    await expect(
      inTenant(t.db, ctx(TA, PA, 'planner'), async (tx) => {
        await emit(tx);
        throw new Error('domain failure');
      }),
    ).rejects.toThrow('domain failure');
    expect(await count()).toBe(0);
    await inTenant(t.db, ctx(TA, PA, 'planner'), (tx) => emit(tx));
    expect(await count()).toBe(1);
  });

  it('bz_app은 넣기만(읽기·처리 표시 불가), 디스패처(bz_jobs)는 컨텍스트 테넌트 것만 처리', SLOW, async () => {
    await expectPgError(inTenant(t.db, ctx(TA, PA, 'planner'), (tx) => tx.execute(sql`select * from app.outbox_event`)), '42501');
    const done = await inTenant(t.db, ctx(TB, OB, 'owner'), (tx) =>
      tx.execute(sql`update app.outbox_event set dispatched_at = now(), attempts = attempts + 1 where dispatched_at is null`), 'bz_jobs');
    expect(affected(done)).toBe(1); // B 시드 1건만, A 이벤트는 그대로
    expect(await count()).toBe(1);
    await expectPgError(
      inTenant(t.db, ctx(TB, OB, 'owner'), (tx) => tx.execute(sql`update app.outbox_event set payload = '{}'`), 'bz_jobs'),
      '42501',
    );
  });

  it('type 형식(<aggregate>.<과거형>[.vN])·payload 객체·다른 테넌트 삽입 거부', SLOW, async () => {
    const c = ctx(TA, PA, 'planner');
    await expectPgError(inTenant(t.db, c, (tx) => emit(tx, 'ClaimSigned')), '23514');
    await expectPgError(inTenant(t.db, c, (tx) => emit(tx, 'claim.signed', [1])), '23514');
    await inTenant(t.db, c, (tx) => emit(tx, 'claim.signed.v2'));
    await expectPgError(
      inTenant(t.db, c, (tx) =>
        tx.execute(sql`insert into app.outbox_event (tenant_id, type, aggregate_type, aggregate_id) values (${TB}, 'claim.signed', 'claim', gen_random_uuid())`)),
      '42501',
    );
  });
});

describe('role_can (E3, D-030)', () => {
  const can = (role: ReturnType<typeof ctx>['role'], perm: string) =>
    inTenant(t.db, ctx(TA, OA, role), async (tx) =>
      (await tx.execute<{ ok: boolean }>(sql`select app.role_can(${perm}) ok`)).rows[0]!.ok);

  it.each([
    ['owner', 'tenant.close', true],
    ['owner', 'customer.sensitive.read', true],
    ['admin', 'member.manage', true],
    ['admin', 'tenant.close', false],
    ['admin', 'tenant.billing', false],
    ['admin', 'customer.sensitive.read', false],
    ['admin', 'key.loss_declare', false],
    ['planner', 'claim.send', true],
    ['planner', 'member.manage', false],
    ['assistant', 'claim.write', true],
    ['assistant', 'claim.send', false],
    ['assistant', 'customer.sensitive.read', false],
    ['owner', 'no.such_permission', false],
  ] as const)('%s · %s → %s', SLOW, async (role, perm, want) => {
    expect(await can(role, perm)).toBe(want);
  });

  it('역할 컨텍스트가 없으면 false(기본 거부)', SLOW, async () => {
    const r = await asRole(t.db, 'bz_app', (tx) => tx.execute<{ ok: boolean }>(sql`select app.role_can('customer.read') ok`));
    expect(r.rows[0]!.ok).toBe(false);
  });

  it('admin은 민감 권한이 하나도 없고, assistant는 민감·전송·삭제 권한이 없다', SLOW, async () => {
    const r = await t.pg.query<{ role: string; perms: string[] }>(
      `select rp.role::text role, array_agg(rp.permission order by rp.permission) perms from ref.role_permission rp
         join ref.permission p on p.name = rp.permission where p.sensitive or rp.permission like '%.delete' or rp.permission = 'claim.send'
        group by 1 order by 1`);
    const byRole = Object.fromEntries(r.rows.map((x) => [x.role, x.perms]));
    expect(byRole.admin).toEqual(['claim.delete', 'customer.delete']);
    expect(byRole.assistant).toBeUndefined();
  });

  it('앱 역할은 권한 표를 고칠 수 없다', SLOW, async () => {
    await expectPgError(
      asRole(t.db, 'bz_app', (tx) => tx.execute(sql`insert into ref.role_permission values ('assistant', 'claim.send')`)),
      '42501',
    );
  });
});
