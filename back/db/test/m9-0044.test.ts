import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadMigrations, migrate } from '../src/migrate';
import { emptyDb, MIGRATIONS_DIR, SLOW, type TestDb } from './harness';
import { invariantViolations } from './invariants';

// 0044: 운영자 계정·활동 기록. admin-api(bz_operator)가 할 수 있는 것과 없는 것
let t: TestDb;
const all = loadMigrations(MIGRATIONS_DIR);

beforeAll(async () => {
  t = await emptyDb();
  await migrate(t.pg, all.filter((m) => m.id < '0044'));
  await t.pg.exec(`begin; set local role bz_owner; ${all.find((m) => m.id === '0044')!.sql}; commit;`);
  await t.pg.exec(`
    insert into app.operator_account (id, email, name, setup_token_hash, setup_expires_at)
      values ('00000000-0000-4000-8000-0000000000a1', 'op@example.com', '운영자', '\\x01', now() + interval '1 day');
    insert into app.operator_account (id, email, name, status) values ('00000000-0000-4000-8000-0000000000a2', 'off@example.com', '비활성', 'disabled');`);
}, 120_000);
afterAll(async () => {
  await t.pg.close();
});

const asOperator = async <T>(sql: string, params: unknown[] = []) => {
  await t.pg.exec(`begin; set local role bz_operator;`);
  try {
    const r = await t.pg.query<T>(sql, params);
    await t.pg.exec(`commit`);
    return r;
  } catch (e) {
    await t.pg.exec(`rollback`);
    throw e;
  }
};
const A1 = '00000000-0000-4000-8000-0000000000a1';
const A2 = '00000000-0000-4000-8000-0000000000a2';

describe('0044 운영자 계정', () => {
  it('DB 불변 조건(RLS FORCE·소유자·PUBLIC 실행 없음)을 지킨다', SLOW, async () => {
    expect(await invariantViolations(t.pg)).toEqual([]);
  });

  it('admin-api 는 설정을 마쳐 active 로 바꿀 수 있지만, 비밀번호·TOTP 없이 active 는 안 된다', SLOW, async () => {
    await expect(asOperator(`update app.operator_account set status = 'active' where id = $1`, [A1])).rejects.toThrow(/check/);
    await asOperator(
      `update app.operator_account set password_hash = 'h', totp_secret_enc = '\\x02', setup_token_hash = null, setup_expires_at = null, status = 'active' where id = $1`,
      [A1],
    );
    expect((await t.pg.query<{ status: string }>(`select status from app.operator_account where id = $1`, [A1])).rows[0]!.status).toBe('active');
  });

  it('TOTP 스텝은 늘기만 한다(같은 비밀일 때)', SLOW, async () => {
    await asOperator(`update app.operator_account set totp_last_step = 100 where id = $1`, [A1]);
    await expect(asOperator(`update app.operator_account set totp_last_step = 99 where id = $1`, [A1])).rejects.toThrow(/totp step/);
    await asOperator(`update app.operator_account set totp_last_step = 101 where id = $1`, [A1]);
  });

  it('계정을 만들거나 비활성화·재활성화하지 못한다', SLOW, async () => {
    await expect(asOperator(`insert into app.operator_account (email, name) values ('x@example.com', 'x')`)).rejects.toThrow(/permission/);
    await expect(asOperator(`update app.operator_account set status = 'active' where id = $1`, [A2])).rejects.toThrow(/re-enabled/);
    await expect(asOperator(`update app.operator_account set status = 'disabled' where id = $1`, [A1])).rejects.toThrow(/jobs CLI/);
    await expect(asOperator(`update app.operator_account set email = 'y@example.com' where id = $1`, [A1])).rejects.toThrow(/permission/);
  });

  it('jobs CLI(소유자 역할)는 FORCE RLS 아래에서도 계정을 만들고 끈다', SLOW, async () => {
    await t.pg.exec(`begin; set local role bz_owner;
      insert into app.operator_account (email, name, setup_token_hash, setup_expires_at) values ('cli@example.com', 'cli', '\\x03', now() + interval '1 hour');
      update app.operator_account set status = 'disabled', setup_token_hash = null, setup_expires_at = null where email = 'cli@example.com';
      insert into app.operator_event (action) values ('account.disable');
      commit;`);
    expect((await t.pg.query<{ s: string }>(`select status s from app.operator_account where email = 'cli@example.com'`)).rows[0]!.s).toBe('disabled');
  });

  it('활동 기록은 덧붙이기만, 사용자 앱 역할은 운영자 표에 접근하지 못한다', SLOW, async () => {
    await asOperator(`insert into app.operator_event (operator_id, action, ip) values ($1, 'login.ok', '127.0.0.1')`, [A1]);
    await expect(asOperator(`delete from app.operator_event`)).rejects.toThrow();
    await expect(asOperator(`update app.operator_event set action = 'x'`)).rejects.toThrow();
    await t.pg.exec(`begin; set local role bz_app;`);
    await expect(t.pg.query(`select * from app.operator_account`)).rejects.toThrow(/permission/);
    await t.pg.exec(`rollback`);
  });
});
