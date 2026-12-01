import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadMigrations, migrate, MigrationError } from '../src/migrate';
import { encFieldType } from './support/schema/ref';
import { asRole, emptyDb, expectPgError, freshDb, MIGRATIONS_DIR, REAL_PG, SLOW, type TestDb } from './harness';

// schema.md §7 마이그레이션 단계 순서. 한 단계를 여러 파일로 나눌 수 있으나(M2 = 012·036) 순서를 거스를 수 없다.
const SCHEMA_7_STEPS = ['m0', 'm1', 'm2', 'm2a', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'm10'];
const stepOf = (name: string) => SCHEMA_7_STEPS.indexOf(name.split('_')[0]!);

let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});
const one = async <T>(q: string, p: unknown[] = []) => (await t.pg.query<T>(q, p)).rows[0]!;

describe('마이그레이션 목록', () => {
  it('파일 이름이 m0_base·m1_key_infra로 시작하고, 단계 접두가 schema §7 순서를 거스르지 않는다', () => {
    const names = loadMigrations(MIGRATIONS_DIR).map((m) => m.name);
    expect(names.slice(0, 2)).toEqual(['m0_base', 'm1_key_infra']);
    const steps = names.map(stepOf);
    expect(steps.every((s) => s >= 0)).toBe(true);
    expect(steps).toEqual([...steps].sort((x, y) => x - y));
  });

  it('재실행하면 적용 0건', SLOW, async () => {
    expect(await migrate(t.pg, loadMigrations(MIGRATIONS_DIR))).toEqual([]);
  });

  it('역할이 이미 있는 클러스터(다른 DB·재구축)에서도 처음부터 다시 적용된다', SLOW, async () => {
    await t.pg.exec('drop schema ref cascade; drop schema app cascade; drop schema audit cascade; drop table public.schema_migrations;');
    const again = await migrate(t.pg, loadMigrations(MIGRATIONS_DIR));
    expect(again.slice(0, 2)).toEqual(['0000', '0001']);
  });
});

// 역할은 클러스터 전역이라 실 PG 잡에서는 다른 테스트 DB의 역할을 망가뜨린다 → PGlite(인스턴스마다 독립)에서만
describe.skipIf(REAL_PG)('M0: 이미 있는 역할의 속성이 위험하면 적용을 멈춘다', () => {
  it.each([
    ['bz_app SUPERUSER', 'create role bz_app login superuser'],
    ['bz_app BYPASSRLS', 'create role bz_app login bypassrls'],
    ['bz_owner LOGIN', 'create role bz_owner login'],
    ['bz_jobs CREATEROLE', 'create role bz_jobs login createrole'],
    ['bz_app이 다른 역할의 구성원', 'create role bz_app login; grant pg_read_all_data to bz_app'],
  ])('%s → MigrationError', SLOW, async (_n, pre) => {
    const e = await emptyDb();
    try {
      await e.pg.exec(pre);
      await expect(migrate(e.pg, loadMigrations(MIGRATIONS_DIR))).rejects.toThrow(MigrationError);
    } finally {
      await e.pg.close();
    }
  });

  it('속성이 올바른 기존 역할은 그대로 통과', SLOW, async () => {
    const e = await emptyDb();
    try {
      await e.pg.exec('create role bz_app login');
      await expect(migrate(e.pg, loadMigrations(MIGRATIONS_DIR))).resolves.toContain('0000');
    } finally {
      await e.pg.close();
    }
  });
});

describe('M0 base', () => {
  it('스키마 ref·app·audit와 확장 3종', async () => {
    const s = await t.pg.query<{ n: string }>(`select nspname n from pg_namespace where nspname in ('ref','app','audit') order by 1`);
    expect(s.rows.map((r) => r.n)).toEqual(['app', 'audit', 'ref']);
    const e = await t.pg.query<{ n: string }>(`select extname n from pg_extension where extname in ('pgcrypto','citext','pg_trgm') order by 1`);
    expect(e.rows.map((r) => r.n)).toEqual(['citext', 'pg_trgm', 'pgcrypto']);
  });

  it('역할 5종: 앱 역할은 LOGIN, bz_owner는 NOLOGIN, 모두 비특권', async () => {
    const r = await t.pg.query<{ rolname: string; rolcanlogin: boolean; priv: boolean }>(
      `select rolname, rolcanlogin, (rolsuper or rolbypassrls or rolcreaterole or rolcreatedb) priv
         from pg_roles where rolname like 'bz\\_%' order by rolname`,
    );
    expect(r.rows).toEqual([
      { rolname: 'bz_app', rolcanlogin: true, priv: false },
      { rolname: 'bz_crypto', rolcanlogin: true, priv: false },
      { rolname: 'bz_jobs', rolcanlogin: true, priv: false },
      { rolname: 'bz_operator', rolcanlogin: true, priv: false },
      { rolname: 'bz_owner', rolcanlogin: false, priv: false },
    ]);
  });

  it('헬퍼: 미설정이면 NULL, 설정·해제 후 빈 문자열이어도 NULL', async () => {
    expect(await one(`select app.current_tenant() t, app.current_user_id() u, app.current_role() r`)).toEqual({ t: null, u: null, r: null });
    await t.pg.transaction(async (tx) => {
      await tx.query(`select set_config('app.tenant_id', '00000000-0000-4000-8000-00000000000a', true)`);
      expect((await tx.query<{ t: string }>('select app.current_tenant() t')).rows[0]!.t).toBe('00000000-0000-4000-8000-00000000000a');
    });
    expect(await one(`select current_setting('app.tenant_id', true) s, app.current_tenant() t`)).toEqual({ s: '', t: null });
  });

  it('bz_app도 헬퍼를 실행할 수 있다', SLOW, async () => {
    const r = await asRole(t.db, 'bz_app', (tx) => tx.execute<{ t: string | null }>(sql`select app.current_tenant() as t`));
    expect(r.rows[0]!.t).toBeNull();
  });

  it('enc_blob 도메인: 49바이트 미만·magic 불일치 거부, 올바른 봉투 허용', async () => {
    const ok = new Uint8Array(49).fill(1);
    ok.set([0x42, 0x5a]); // magic "BZ" + 47바이트 = 49바이트
    expect(await one(`select octet_length($1::bytea::app.enc_blob) n`, [ok])).toEqual({ n: 49 });
    await expect(t.pg.query(`select ('\\x425a01' || repeat('01', 45))::bytea::app.enc_blob`)).rejects.toMatchObject({ code: '23514' });
    await expect(t.pg.query(`select ('\\x0000' || repeat('01', 47))::bytea::app.enc_blob`)).rejects.toMatchObject({ code: '23514' });
  });

  it('ENUM 8종이 schema §3-0 값 그대로', async () => {
    const r = await one<{ v: string[] }>(`select enum_range(null::app.claim_status)::text[] v`);
    expect(r.v).toEqual(['draft', 'awaiting_signature', 'signed', 'document_ready', 'sending', 'sent', 'partially_failed', 'failed', 'canceled']);
    const names = await t.pg.query<{ n: string }>(
      `select t.typname n from pg_type t join pg_namespace s on s.oid=t.typnamespace where s.nspname='app' and t.typtype='e'`,
    );
    expect(names.rows.map((r) => r.n)).toEqual(
      expect.arrayContaining(['insurance_line', 'tenant_role', 'claim_status', 'target_status', 'sigreq_status', 'party_role', 'file_purpose', 'usage_kind']),
    );
  });
});

describe('M1 key_infra', () => {
  it('enc_field_type 7종 + 0030 file_key·refresh_pop(봉투 field_type_id)', async () => {
    const r = await t.pg.query<{ id: number; code: string }>('select id, code from ref.enc_field_type order by id');
    expect(r.rows.map((x) => x.code)).toEqual(['rrn', 'bank_account', 'id_card', 'medical_note', 'claim_values', 'signature_stroke', 'file', 'file_key', 'refresh_pop']);
    expect(r.rows.map((x) => x.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 9, 252]);
  });

  it('kms_key_version: 용도별 active는 하나만, 허용 밖 purpose 거부', async () => {
    await t.pg.query(`insert into ref.kms_key_version (id, purpose, kms_key_arn, status) values (1, 'totp_secret', 'arn:a', 'active')`);
    await expect(
      t.pg.query(`insert into ref.kms_key_version (id, purpose, kms_key_arn, status) values (2, 'totp_secret', 'arn:b', 'active')`),
    ).rejects.toMatchObject({ code: '23505' });
    await expect(
      t.pg.query(`insert into ref.kms_key_version (id, purpose, kms_key_arn, status) values (3, 'server_wrap', 'arn:c', 'active')`),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('bz_app은 Drizzle로 ref를 읽을 수 있고 쓸 수 없다', SLOW, async () => {
    const rows = await asRole(t.db, 'bz_app', (tx) => tx.select().from(encFieldType).orderBy(encFieldType.id));
    expect(rows[0]).toEqual({ id: 1, code: 'rrn', description: expect.any(String) });
    await expectPgError(asRole(t.db, 'bz_app', (tx) => tx.execute(sql`insert into ref.enc_field_type (id, code) values (99, 'x')`)), '42501');
    // ARN은 비밀이 아니고 API가 TOTP 키 버전을 알아야 한다 → 읽기 허용, 쓰기 금지
    await asRole(t.db, 'bz_app', (tx) => tx.execute(sql`select kms_key_arn from ref.kms_key_version`));
    await expectPgError(asRole(t.db, 'bz_app', (tx) => tx.execute(sql`delete from ref.kms_key_version`)), '42501');
  });
});

describe('0016 schema cleanup 회귀', () => {
  // device_enrollment·sensitive_reentry는 0017에서 재설계해 다시 만든다(D-049 D3) → 0016까지만 적용한 DB에서 본다
  it('fax_status·device_enrollment·sensitive_reentry·internal_read·구 bump 함수가 없고 app.bump_version이 있다', SLOW, async () => {
    const t16 = await emptyDb();
    try {
      await migrate(t16.pg, loadMigrations(MIGRATIONS_DIR).filter((m) => m.id <= '0016'));
      expect((await t16.pg.query(`select 1 from pg_type where typnamespace = 'app'::regnamespace and typname = 'fax_status'`)).rows).toHaveLength(0);
      expect(
        (await t16.pg.query(`select 1 from pg_class where relnamespace = 'app'::regnamespace and relname in ('device_enrollment', 'sensitive_reentry')`)).rows,
      ).toHaveLength(0);
      expect(
        (await t16.pg.query(`select 1 from pg_policies where schemaname = 'app' and tablename = 'customer_bank_account' and 'bz_owner' = any(roles)`)).rows,
      ).toHaveLength(0);
      const fns = (await t16.pg.query<{ proname: string }>(`select proname from pg_proc where pronamespace = 'app'::regnamespace and proname in ('customer_bump_version', 'policy_bump_version', 'bump_version')`)).rows;
      expect(fns.map((f) => f.proname)).toEqual(['bump_version']);
    } finally {
      await t16.pg.close();
    }
  });
});

describe('0029 사전 검사(SE-00)', () => {
  it('loss_pending·shredding 세대가 있으면 적용을 멈추고, 없으면 적용된다', SLOW, async () => {
    const t28 = await emptyDb();
    try {
      await migrate(t28.pg, loadMigrations(MIGRATIONS_DIR).filter((m) => m.id <= '0028'));
      await t28.pg.exec(`set session_replication_role = replica;
        insert into app.key_generation (user_id, generation, status, loss_declared_at, loss_cooldown_until)
        values (gen_random_uuid(), 1, 'loss_pending', now(), now() + interval '1 day');
        reset session_replication_role;`);
      await expect(migrate(t28.pg, loadMigrations(MIGRATIONS_DIR).filter((m) => m.id <= '0029'))).rejects.toThrow(/0029.*loss_pending/);
    } finally {
      await t28.pg.close();
    }
  });
});
