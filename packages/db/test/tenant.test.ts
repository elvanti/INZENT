import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { assertAppRole, TenantContextError, withTenant, withUser, type TenantCtx } from '../src/tenant';
import { freshDb, SLOW, type TestDb } from './harness';

const TA = '00000000-0000-4000-8000-00000000000a';
const TB = '00000000-0000-4000-8000-00000000000b';
const U1 = '00000000-0000-4000-8000-0000000000a1';
const ctxA: TenantCtx = { tenantId: TA, userId: U1, role: 'admin' };

let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(`
    create table app.probe (id int primary key, tenant_id uuid not null);
    alter table app.probe enable row level security; alter table app.probe force row level security;
    create policy tenant_isolation on app.probe using (tenant_id = app.current_tenant()) with check (tenant_id = app.current_tenant());
    grant select, insert on app.probe to bz_app;
    insert into app.probe values (1, '${TA}'), (2, '${TB}');`);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

// 운영은 bz_app으로 접속한다. PGlite는 슈퍼유저 연결뿐이라 fn 첫 줄에서 역할을 내린다(테스트 전용).
const visibleIds = (ctx: TenantCtx) =>
  withTenant(t.db, ctx, async (tx) => {
    await tx.execute(sql`set local role bz_app`);
    const r = await tx.execute<{ id: number }>(sql`select id from app.probe order by id`);
    return r.rows.map((x) => x.id);
  });

describe('withTenant', () => {
  it.each([
    ['빈 tenantId', { ...ctxA, tenantId: '' }],
    ['SQL 조각', { ...ctxA, tenantId: "x' or 1=1 --" }],
    ['UUID 아닌 userId', { ...ctxA, userId: 'nope' }],
    ['모르는 role', { ...ctxA, role: 'root' as TenantCtx['role'] }],
  ])('%s → 트랜잭션 열기 전에 TenantContextError', async (_n, ctx) => {
    const spy = vi.spyOn(t.db, 'transaction');
    await expect(withTenant(t.db, ctx, async () => 1)).rejects.toBeInstanceOf(TenantContextError);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('M0 헬퍼로 읽히는 컨텍스트가 설정되고 자기 테넌트 행만 보인다', SLOW, async () => {
    const got = await withTenant(t.db, ctxA, async (tx) => {
      const r = await tx.execute<{ t: string; u: string; r: string }>(
        sql`select app.current_tenant()::text t, app.current_user_id()::text u, app.current_role() r`,
      );
      return r.rows[0];
    });
    expect(got).toEqual({ t: TA, u: U1, r: 'admin' });
    expect(await visibleIds(ctxA)).toEqual([1]);
    expect(await visibleIds({ ...ctxA, tenantId: TB })).toEqual([2]);
  });

  it('커밋·롤백 뒤 같은 연결에 컨텍스트가 남지 않는다', SLOW, async () => {
    await withTenant(t.db, ctxA, async () => 1);
    await expect(withTenant(t.db, ctxA, async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    const r = await t.pg.query<{ s: string }>(`select current_setting('app.tenant_id', true) s`);
    expect(r.rows[0]!.s).toBe('');
  });

  it('열린 컨텍스트 안에서 다시 부르면 거부(테넌트 바꿔 끼우기)', SLOW, async () => {
    await expect(
      withTenant(t.db, ctxA, (tx) => withTenant(tx, { ...ctxA, tenantId: TB }, async () => 1)),
    ).rejects.toBeInstanceOf(TenantContextError);
  });
});

describe('assertAppRole', () => {
  it('슈퍼유저 연결은 거부', async () => {
    await expect(assertAppRole(t.db)).rejects.toBeInstanceOf(TenantContextError);
  });

  // D-025·TASK-004d ③: 세션이 슈퍼유저면 SET ROLE로 앱 역할처럼 보여도 거부한다(RESET ROLE 한 줄로 슈퍼유저 복귀 가능).
  // 앱 역할 LOGIN 세션의 통과는 PGlite로 재현할 수 없어(session_user가 항상 postgres) 실 PG 잡(pg-real.test.ts)이 확인한다.
  it.each(['bz_app', 'bz_crypto', 'bz_jobs', 'bz_operator'])('슈퍼유저 세션의 SET LOCAL ROLE %s도 거부', SLOW, async (role) => {
    await t.db.transaction(async (tx) => {
      await tx.execute(sql.raw(`set local role ${role}`));
      await expect(assertAppRole(tx)).rejects.toThrow(/session_user/);
    });
  });
});

describe('withUser (로그인 후·테넌트 선택 전)', () => {
  it('UUID 아니면 트랜잭션 열기 전에 거부', async () => {
    const spy = vi.spyOn(t.db, 'transaction');
    await expect(withUser(t.db, "x' or 1=1", async () => 1)).rejects.toBeInstanceOf(TenantContextError);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('user_id만 설정하고 테넌트·역할은 비운다, 끝나면 남지 않는다', SLOW, async () => {
    const got = await withUser(t.db, U1, async (tx) => {
      const r = await tx.execute<{ t: string | null; u: string; r: string | null }>(
        sql`select app.current_tenant()::text t, app.current_user_id()::text u, app.current_role() r`,
      );
      return r.rows[0];
    });
    expect(got).toEqual({ t: null, u: U1, r: null });
    const r = await t.pg.query<{ s: string }>(`select current_setting('app.user_id', true) s`);
    expect(r.rows[0]!.s).toBe('');
  });

  it('#28 비차단 1: 세션 SET으로 app.role만 오염된 연결이면 withUser·withTenant 모두 거부', SLOW, async () => {
    await t.pg.exec(`set app.role = 'owner'`);
    try {
      await expect(withUser(t.db, U1, async () => 1)).rejects.toBeInstanceOf(TenantContextError);
      await expect(withTenant(t.db, ctxA, async () => 1)).rejects.toBeInstanceOf(TenantContextError);
    } finally {
      await t.pg.exec(`reset app.role`);
    }
  });

  it('테넌트 컨텍스트 안에서 부르면 거부(권한 범위를 바꿔 끼우지 않음)', SLOW, async () => {
    await expect(withTenant(t.db, ctxA, (tx) => withUser(tx, U1, async () => 1))).rejects.toBeInstanceOf(
      TenantContextError,
    );
  });
});

describe('deviceId (민감 경로: 요청 기기)', () => {
  const D1 = '00000000-0000-4000-8000-0000000000e1';
  it('UUID 아니면 트랜잭션 열기 전에 거부', async () => {
    await expect(withTenant(t.db, { ...ctxA, deviceId: 'x' }, async () => 1)).rejects.toBeInstanceOf(TenantContextError);
  });

  it('주면 app.device_id 설정, 안 주면 빈 값', SLOW, async () => {
    const q = sql`select current_setting('app.device_id', true) as d`;
    const get = (c: TenantCtx) => withTenant(t.db, c, async (tx) => (await tx.execute<{ d: string | null }>(q)).rows[0]!.d);
    expect(await get({ ...ctxA, deviceId: D1 })).toBe(D1);
    expect(await get(ctxA) ?? '').toBe('');
  });
});
