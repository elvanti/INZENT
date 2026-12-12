// R44: jobs CLI. 빈 DB(PGlite)에서 README 의 최초 1회 슈퍼유저 준비만 한 뒤, 명령마다 지정 역할로 내려 실행한다.
// PGlite 는 슈퍼유저 연결 하나라 connect(url) 가 URL 의 사용자 이름으로 SET SESSION AUTHORIZATION 한다(session_user·current_user
// 모두 그 역할 = LOGIN 접속과 같다). URL 의 options=-c role=X 는 실 PG 처럼 그 뒤 SET ROLE X 로 흉내 낸다(S3 우회 재현).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { main, type Conn, type Deps } from '../src/cli';

vi.setConfig({ testTimeout: 120_000 });
const DATA = fileURLToPath(new URL('../../../data', import.meta.url));
const ENV = {
  BZ_DB_URL_MIGRATOR: 'postgres://bz_migrator:secret-pw@db.invalid/bozone',
  BZ_DB_URL_JOBS: 'postgres://bz_jobs:secret-pw@db.invalid/bozone',
  BZ_DATA_DIR: DATA,
};
/** README §최초 1회와 같은 준비(역할 6개 + DB 권한). PGlite 의 DB 는 postgres. */
const SUPERUSER_PREP = `
  create role bz_owner nologin nosuperuser nobypassrls nocreaterole nocreatedb;
  create role bz_app login nosuperuser nobypassrls nocreaterole nocreatedb;
  create role bz_crypto login nosuperuser nobypassrls nocreaterole nocreatedb;
  create role bz_jobs login nosuperuser nobypassrls nocreaterole nocreatedb;
  create role bz_operator login nosuperuser nobypassrls nocreaterole nocreatedb;
  create role bz_migrator login nosuperuser nobypassrls nocreaterole nocreatedb in role bz_owner;
  grant create on database postgres to bz_migrator;
  grant create on schema public to bz_migrator;`;

let pg: PGlite;
beforeAll(async () => {
  pg = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
  await pg.exec(SUPERUSER_PREP);
}, 120_000);
afterAll(async () => {
  await pg?.close();
});

function deps(): Deps & { outs: string[]; errs: string[]; last: () => Record<string, unknown> } {
  const outs: string[] = [];
  const errs: string[] = [];
  return {
    outs,
    errs,
    last: () => JSON.parse(outs.at(-1)!) as Record<string, unknown>,
    out: (l) => void outs.push(l),
    err: (l) => void errs.push(l),
    async connect(url: string): Promise<Conn> {
      const u = new URL(url);
      await pg.exec(`set session authorization ${decodeURIComponent(u.username)}`);
      const role = /-c\s*role=(\w+)/.exec(u.searchParams.get('options') ?? '')?.[1];
      if (role) await pg.exec(`set role ${role}`);
      return {
        query: (q, p) => pg.query(q, p),
        exec: (q) => pg.exec(q),
        transaction: (fn) => pg.transaction((tx) => fn(tx)),
        // PGlite 는 RESET SESSION AUTHORIZATION 이 듣지 않아 슈퍼유저로 명시해 되돌린다
        close: async () => void (await pg.exec('reset role; set session authorization postgres')),
      };
    },
  };
}
const run = async (...argv: string[]) => {
  const d = deps();
  // 상주 jobs 명령 env 에는 마이그레이터 URL 이 없다(R43-1)
  const env = ['audit:verify', 'outbox:dispatch'].includes(argv[0] ?? '')
    ? { ...ENV, BZ_DB_URL_MIGRATOR: undefined }
    : ENV;
  const code = await main(argv, env, d);
  return { code, ...d };
};

describe('jobs CLI(R44): 빈 DB → migrate → bootstrap → seed:import(2회 멱등) → audit:verify', () => {
  it('migrate(bz_migrator): 처음엔 전부 적용, 두 번째는 0', async () => {
    const a = await run('migrate');
    expect(a.code, a.errs.join('\n')).toBe(0);
    const { applied, total } = a.last() as { applied: string[]; total: number };
    expect(applied.length).toBe(total);
    expect(total).toBeGreaterThan(0);
    const b = await run('migrate');
    expect(b.last()).toMatchObject({ applied: [], total });
    // 마이그레이터가 만든 객체도 소유자는 bz_owner(마이그레이션의 OWNER TO)
    const notOwned = await pg.query(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname in ('app','ref','audit') and c.relkind in ('r','v','S') and pg_get_userbyid(c.relowner) <> 'bz_owner'`,
    );
    expect(notOwned.rows).toEqual([]);
  });

  it('bootstrap(bz_migrator): kms_key_version totp·tenant_kek 각 1행, 두 번째는 변경 0', async () => {
    const first = await run('bootstrap');
    expect(first.code, first.errs.join('\n')).toBe(0);
    expect(first.last()).toEqual({ cmd: 'bootstrap', kmsKeyVersion: { id: 1, inserted: 1 }, tenantKek: { inserted: 1 } });
    expect((await run('bootstrap')).last()).toEqual({ cmd: 'bootstrap', kmsKeyVersion: { id: 1, inserted: 0 }, tenantKek: { inserted: 0 } });
    const rows = await pg.query(`select id, purpose, status from ref.kms_key_version order by id`);
    expect(rows.rows).toEqual([
      { id: 1, purpose: 'totp_secret', status: 'active' },
      { id: 101, purpose: 'tenant_kek', status: 'active' },
    ]);
  });

  it('bootstrap: 다른 id 의 active totp_secret 이 있으면 실패(1)', async () => {
    const r = await main(['bootstrap'], { ...ENV, BZ_TOTP_KMS_VERSION: '2' }, deps());
    expect(r).toBe(1);
  });

  it('seed:import(bz_migrator, 기본 BZ_DATA_DIR): 두 번째는 변경 0', async () => {
    const a = await run('seed:import');
    expect(a.code, a.errs.join('\n')).toBe(0);
    const n = (a.last() as { templates: { inserted: number } }).templates.inserted;
    expect(n).toBeGreaterThan(0);
    // 공공데이터 파일 자료(0062): 저장소의 가장 최근 기준월을 넣는다
    expect(a.last()).toMatchObject({
      publicFiles: {
        hira_detail: { status: 'imported', source: expect.stringMatching(/^hira-/) },
        disease: { status: 'imported', source: expect.stringMatching(/^kcd-/) },
        hospital_dept: { status: 'imported', source: expect.stringMatching(/^dept-/) },
        drug_product: { status: 'imported', source: expect.stringMatching(/^drug-/) },
        facility: { status: 'imported', source: expect.stringMatching(/^facility-/) },
      },
    });
    const b = await run('seed:import', '--dir', DATA);
    expect(b.last()).toMatchObject({
      templates: { inserted: 0, updated: 0, unchanged: n },
      layouts: { inserted: 0, updated: 0 },
      publicFiles: {
        hira_detail: { status: 'unchanged' },
        disease: { status: 'unchanged' },
        hospital_dept: { status: 'unchanged' },
        drug_product: { status: 'unchanged' },
        facility: { status: 'unchanged' },
      },
    });
  });

  it('audit:verify(bz_jobs): 정상이면 0, 감사 행을 변조하면 1', async () => {
    const T = '00000000-0000-4000-8000-0000000000c3';
    await pg.exec(`insert into app.tenant (id, kind, name) values ('${T}', 'solo', 'C')`);
    for (const m of ['{"n": 1}', '{}', '{"k": "가"}'])
      await pg.query(
        `select audit.append($1::uuid, 'system', null, 'purge', 'customer', gen_random_uuid(), null, null, null, null, null, null, $2::jsonb)`,
        [T, m],
      );
    const ok = await run('audit:verify');
    expect(ok.code, ok.errs.join('\n')).toBe(0);
    expect(ok.last()).toEqual({ cmd: 'audit:verify', chains: 2, checked: 3, failed: 0 });

    await pg.exec(`alter table audit.audit_log disable trigger audit_no_update;
      update audit.audit_log set meta = '{"n": 2}' where chain_id = '${T}' and chain_seq = 1;
      alter table audit.audit_log enable trigger audit_no_update;`);
    const bad = await run('audit:verify');
    expect(bad.code).toBe(3); // 감사 불일치 = 3(실행 실패 1과 구분, S4)
    expect(bad.last()).toMatchObject({ failed: 1 });
    expect(JSON.parse(bad.errs[0]!)).toMatchObject({ chainId: T, problems: [{ seq: 1, code: 'hash_mismatch' }] });
  });
});

describe('jobs CLI(R44): outbox·역할·사용법', () => {
  it('outbox:dispatch(bz_jobs): 처리기 0 — 이벤트가 있으면 경고만 남기고 0', async () => {
    const T = '00000000-0000-4000-8000-0000000000c3';
    const empty = await run('outbox:dispatch');
    expect(empty.code).toBe(0);
    expect(empty.errs).toEqual([]);
    await pg.exec(
      `insert into app.outbox_event (tenant_id, type, aggregate_type, aggregate_id) values ('${T}', 'claim.signed', 'claim', gen_random_uuid())`,
    );
    const w = await run('outbox:dispatch');
    expect(w.code).toBe(0);
    expect(w.last()).toEqual({ cmd: 'outbox:dispatch', dispatched: 0, failed: 0, skippedNoHandler: 1, failedTenants: 0 });
    expect(JSON.parse(w.errs[0]!)).toMatchObject({ level: 'warn', count: 1 });
  });

  it('outbox:dispatch --loop: 중지 신호까지 반복한다', async () => {
    const ac = new AbortController();
    const d = deps();
    const origOut = d.out;
    d.out = (l) => {
      origOut(l);
      if (d.outs.length === 2) ac.abort();
    };
    expect(await main(['outbox:dispatch', '--loop', '--interval', '1'], ENV, { ...d, signal: ac.signal })).toBe(0);
    expect(d.outs.length).toBe(2);
  });

  it('역할이 맞지 않으면 1: migrate 를 bz_jobs 로, audit:verify 를 마이그레이터로, 슈퍼유저 거부', async () => {
    const swap = { ...ENV, BZ_DB_URL_MIGRATOR: ENV.BZ_DB_URL_JOBS, BZ_DB_URL_JOBS: ENV.BZ_DB_URL_MIGRATOR };
    for (const c of ['migrate', 'seed:import', 'audit:verify', 'outbox:dispatch']) {
      const d = deps();
      expect(await main([c], swap, d)).toBe(1);
      expect(d.errs[0]).toMatch(/접속 역할 .* 거부/);
    }
    const d = deps();
    expect(await main(['migrate'], { ...ENV, BZ_DB_URL_MIGRATOR: 'postgres://postgres@db.invalid/x' }, d)).toBe(1);
    expect(d.errs[0]).toMatch(/슈퍼유저/);
  });

  it('S3: 슈퍼유저 세션에 role=bz_jobs 를 붙여도 거부(session_user 검사)', async () => {
    const d = deps();
    const url = 'postgres://postgres@db.invalid/x?options=-c%20role%3Dbz_jobs';
    expect(await main(['audit:verify'], { ...ENV, BZ_DB_URL_JOBS: url }, d)).toBe(1);
    expect(d.errs[0]).toMatch(/슈퍼유저/);
  });

  it('S3: session_user 와 current_user 가 다르면 거부', async () => {
    await pg.exec(`create role bz_ops_x login nosuperuser nobypassrls in role bz_jobs`);
    const d = deps();
    const url = 'postgres://bz_ops_x@db.invalid/x?options=-c%20role%3Dbz_jobs';
    expect(await main(['audit:verify'], { ...ENV, BZ_DB_URL_JOBS: url }, d)).toBe(1);
    expect(d.errs[0]).toMatch(/session_user/);
    await pg.exec(`drop role bz_ops_x`);
  });

  it('S3: bz_jobs 가 bz_owner 구성원이거나 BYPASSRLS 면 jobs 명령 거부', async () => {
    for (const [on, off] of [
      ['grant bz_owner to bz_jobs', 'revoke bz_owner from bz_jobs'],
      ['alter role bz_jobs bypassrls', 'alter role bz_jobs nobypassrls'],
    ] as const) {
      await pg.exec(on);
      const d = deps();
      try {
        expect(await main(['audit:verify'], ENV, d), on).toBe(1);
        expect(d.errs[0]).toMatch(/거부/);
      } finally {
        await pg.exec(off);
      }
    }
    expect((await run('audit:verify')).code).toBe(3); // 되돌린 뒤에는 다시 검사까지 간다(앞 테스트의 변조로 3)
  });

  it('S3: 마이그레이터에 CREATEROLE·CREATEDB 가 있으면 거부', async () => {
    for (const attr of ['createrole', 'createdb']) {
      await pg.exec(`alter role bz_migrator ${attr}`);
      const d = deps();
      try {
        expect(await main(['migrate'], ENV, d), attr).toBe(1);
        expect(d.errs[0]).toMatch(/CREATEROLE·CREATEDB/);
      } finally {
        await pg.exec(`alter role bz_migrator no${attr}`);
      }
    }
    expect((await run('migrate')).code).toBe(0);
  });

  it('bz_jobs 는 ref 를 쓸 수 없다(최소 권한): bz_jobs 로 bootstrap 을 흉내 내면 권한 오류', async () => {
    await pg.exec('set role bz_jobs');
    await expect(pg.query(`insert into ref.kms_key_version values (9, 'totp_secret', 'x', 'retired')`)).rejects.toThrow(
      /permission denied/,
    );
    await pg.exec('reset role');
  });

  it('--help 0, 명령 없음·알 수 없는 명령·알 수 없는 옵션 2, 설정 누락 1(URL 비밀은 출력하지 않는다)', async () => {
    expect((await run('--help')).code).toBe(0);
    expect((await run('migrate', '--help')).outs[0]).toMatch(/사용법/);
    expect((await run()).code).toBe(2);
    expect((await run('nope')).code).toBe(2);
    expect((await run('audit:verify', '--bogus')).code).toBe(2);
    expect((await run('outbox:dispatch', '--interval', '0')).code).toBe(2);
    const d = deps();
    expect(await main(['audit:verify'], { BZ_DB_URL_MIGRATOR: ENV.BZ_DB_URL_MIGRATOR }, d)).toBe(1);
    expect(d.errs[0]).toMatch(/BZ_DB_URL_JOBS/);
    const bad = deps();
    expect(await main(['migrate'], { BZ_DB_URL_MIGRATOR: 'http://u:secret-pw@h/x' }, bad)).toBe(1);
    expect(bad.errs.join('')).not.toMatch(/secret-pw/);
  });

  it('연결 오류 메시지에 접속 URL 이 들어가도 가린다', async () => {
    const d = deps();
    d.connect = async (url) => {
      throw new Error(`cannot connect ${url}`);
    };
    expect(await main(['migrate'], ENV, d)).toBe(1);
    expect(d.errs[0]).not.toMatch(/secret-pw/);
    expect(d.errs[0]).toMatch(/postgres:\/\/\*\*\*/);
  });
});

describe('R66 consent:correct CLI 경로 / R43-1', () => {
  const U = '00000000-0000-4000-8000-000000000001';
  const base = ['consent:correct', '--tenant', U, '--record', U, '--granted-at', '2026-01-01T00:00:00Z', '--reason', 'r', '--operator', 'op'];
  const without = (flag: string) => {
    const i = base.indexOf(flag);
    return base.filter((_, j) => j !== i && j !== i + 1);
  };
  const set = (flag: string, v: string) => base.map((x, j) => (j === base.indexOf(flag) + 1 ? v : x));

  it('인자 누락·잘못된 UUID·잘못된 날짜는 종료 코드 2', async () => {
    expect((await run(...without('--operator'))).code).toBe(2);
    expect((await run(...set('--tenant', 'abc'))).code).toBe(2);
    expect((await run(...set('--granted-at', '1'))).code).toBe(2);
    expect((await run(...set('--granted-at', '2026-01-01T00:00:00'))).code).toBe(2); // 타임존 없음
  });

  it('bz_jobs 명령에 마이그레이터 URL 이 있으면 경고, BZ_ENV=production 이면 거부(R43-1)', async () => {
    const w = deps();
    expect(await main(['outbox:dispatch'], ENV, w)).toBe(0);
    expect(w.errs.join('')).toMatch(/BZ_DB_URL_MIGRATOR/);
    const p = deps();
    expect(await main(['outbox:dispatch'], { ...ENV, BZ_ENV: 'production' }, p)).toBe(1);
    expect(p.errs.join('')).toMatch(/마이그레이터 URL/);
    expect(p.outs).toEqual([]);
  });

  // R52-S1: 공개 스테이징은 운영과 같은 가드(R43-1 마이그레이터 거부, D1 저장소 필수). 오타는 비운영으로 새지 않고 거부
  it('BZ_ENV=staging 은 production 과 같은 가드, 알 수 없는 BZ_ENV 는 거부', async () => {
    const m = deps();
    expect(await main(['outbox:dispatch'], { ...ENV, BZ_ENV: 'staging' }, m)).toBe(1);
    expect(m.errs.join('')).toMatch(/설정 오류.*마이그레이터 URL/);
    for (const mode of ['prod', 'Production', 'stage']) {
      const t = deps();
      expect(await main(['audit:verify'], { BZ_DB_URL_JOBS: ENV.BZ_DB_URL_JOBS, BZ_ENV: mode }, t), mode).toBe(1);
      expect(t.errs.join(''), mode).toMatch(/BZ_ENV: development \| staging \| production \| test/);
    }
  });

  // 스테이징 첫 기동 결함: compose 의 `${X:-}` 빈 문자열은 없음으로 본다(withoutEmpty)
  it('compose 가 넘기는 빈 문자열 env 는 없음: outbox:dispatch(staging·s3) 통과, 필수 값이 빈 문자열이면 거부', async () => {
    const compose = {
      BZ_DB_URL_JOBS: ENV.BZ_DB_URL_JOBS,
      BZ_DB_URL_MIGRATOR: '',
      BZ_ENV: 'staging',
      BZ_LOG_LEVEL: 'info',
      BZ_OBJECT_STORE: 's3',
      BZ_S3_BUCKET: 'bz-objects',
      BZ_S3_REGION: 'us-east-1',
      BZ_S3_ENDPOINT: '',
      BZ_S3_FORCE_PATH_STYLE: '1',
      BZ_TOTP_KMS_VERSION: '',
      BZ_OBJECT_DIR: '',
    };
    const okRun = deps();
    expect(await main(['outbox:dispatch'], compose, okRun), okRun.errs.join('')).toBe(0);
    expect(okRun.errs.join('')).not.toMatch(/마이그레이터|설정 오류/);
    const noUrl = deps();
    expect(await main(['outbox:dispatch'], { ...compose, BZ_DB_URL_JOBS: '' }, noUrl)).toBe(1);
    expect(noUrl.errs.join('')).toContain('BZ_DB_URL_JOBS');
  });

  it("가드 판정은 isProdLike 하나: src 에서 'production' 문자열 비교는 config.ts 의 정의 한 곳뿐", () => {
    const src = join(import.meta.dirname, '../src');
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
    const hits = files.flatMap((f) =>
      (readFileSync(join(src, f), 'utf8').match(/[=!]==\s*'production'|'production'\s*[=!]==/g) ?? []).map(() => f),
    );
    expect(hits).toEqual(['config.ts']);
  });
});

// R52: 스테이징은 data/ 템플릿이 모두 draft 라 seed:import 만으로는 게시본이 0개(청구 생성 불가). --publish-drafts 는 비운영 전용
describe('seed:import --publish-drafts(R52, 비운영 전용)', () => {
  const STAGING = { ...ENV, BZ_ENV: 'staging' };
  const published = async () =>
    (await pg.query<{ n: number }>(`select count(*)::int n from ref.claim_template where status = 'published'`)).rows[0]!.n;

  // S6: 허용 목록(development·staging·test 명시)만. BZ_ENV 를 빠뜨린 운영(미설정)·production·오타는 되돌릴 수 없으므로 거부
  // 오타·대문자는 그보다 앞서 설정 검사(BZ_ENV 값 목록)가 exit 1 로 막는다
  const ALLOW = '--publish-drafts 는 BZ_ENV=development|staging|test';
  const ENUM = 'BZ_ENV: development | staging | production | test';
  it.each([
    ['미설정', undefined, 2, ALLOW],
    ['빈 값', '', 2, ALLOW],
    ['production', 'production', 2, ALLOW],
    ['오타(prod)', 'prod', 1, ENUM],
    ['대문자(STAGING)', 'STAGING', 1, ENUM],
  ])('BZ_ENV %s 이면 거부(exit %i)하고 아무것도 바꾸지 않는다', async (_n, mode, code, msg) => {
    const before = await published();
    const d = deps();
    const env = mode === undefined ? ENV : { ...ENV, BZ_ENV: mode };
    expect(await main(['seed:import', '--publish-drafts'], env, d)).toBe(code);
    expect(d.errs.join('')).toContain(msg);
    expect(d.outs.join('')).not.toContain('"cmd":"seed:import"');
    expect(await published()).toBe(before);
  });

  it('BZ_ENV=staging: draft 템플릿·양식을 게시본으로 넣고, 결과(publishedDrafts)와 경고 로그에 남긴다. 다시 돌리면 변경 0', async () => {
    const drafts = (await pg.query<{ n: number }>(`select count(*)::int n from ref.claim_template where status = 'draft'`))
      .rows[0]!.n;
    expect(drafts).toBeGreaterThan(0); // 앞선 일반 seed:import 가 draft 로 넣었다
    const a = deps();
    expect(await main(['seed:import', '--publish-drafts'], STAGING, a)).toBe(0);
    const out = a.last();
    expect(out).toMatchObject({ cmd: 'seed:import', publishedDrafts: { templates: drafts } });
    expect(a.errs.join('')).toMatch(/"level":"warn".*"publishDrafts":true/);
    expect((await pg.query<{ n: number }>(`select count(*)::int n from ref.claim_template where status = 'draft'`)).rows[0]!.n).toBe(0);
    expect((await pg.query<{ n: number }>(`select count(*)::int n from ref.claim_template where status = 'published' and published_at is null`)).rows[0]!.n).toBe(0);
    const b = deps();
    expect(await main(['seed:import', '--publish-drafts'], STAGING, b)).toBe(0);
    expect(b.last()).toMatchObject({ templates: { inserted: 0, updated: 0 } });
  });

  it('옵션이 없으면 결과에 publishedDrafts 가 없다(기존 동작 그대로)', async () => {
    const d = deps();
    // 위에서 게시본이 됐으므로 옵션 없이 돌리면 draft 로 되돌리려다 게시본 보호에 막힌다(스테이징은 계속 옵션을 쓴다)
    const code = await main(['seed:import'], ENV, d);
    expect(d.outs.join('')).not.toContain('publishedDrafts');
    expect([code, d.errs.join('')]).toEqual([1, expect.stringMatching(/published|게시|draft/)]);
  });
});

// 스테이징 게시본 덮어쓰기(0038): 저장소 내용이 바뀐 published 템플릿·양식을 비운영에서만 덮어쓴다
describe('seed:import --overwrite-published(비운영 전용)', () => {
  const STAGING = { ...ENV, BZ_ENV: 'staging' };
  // 시드 import 의 게시 상태를 만든 뒤 DB 쪽 내용을 일부러 어긋나게 한다(테스트 전용 슈퍼유저 우회)
  const tamper = async () => {
    await pg.exec(`reset role; set session authorization postgres; set session_replication_role = replica;
      update ref.claim_template set schema = '{"x":1}'::jsonb where id = (select id from ref.claim_template where status = 'published' order by line, version limit 1);
      update ref.claim_form_layout set field_map = '["x"]'::jsonb where id = (select id from ref.claim_form_layout where status = 'published' limit 1);
      set session_replication_role = origin;`);
  };

  it('표식(ref.deployment_env)이 없으면 DB 함수가 거부한다(운영 bootstrap 은 표식을 쓰지 않는다)', async () => {
    const a = deps();
    expect(await main(['seed:import', '--publish-drafts'], STAGING, a)).toBe(0);
    await tamper();
    const b = deps();
    expect(await main(['seed:import', '--publish-drafts', '--overwrite-published'], STAGING, b)).toBe(1);
    expect(b.errs.join('')).toMatch(/DB 환경 표식\(없음\)/);
    expect((await run('bootstrap')).last()).not.toHaveProperty('deploymentEnv'); // BZ_ENV 없음 = 표식 안 씀
    const p = deps();
    expect(await main(['bootstrap'], { ...ENV, BZ_ENV: 'production' }, p)).toBe(0);
    expect((await pg.query(`select 1 from ref.deployment_env`)).rows).toHaveLength(0);
    const s = deps();
    expect(await main(['bootstrap'], STAGING, s)).toBe(0);
    expect(s.last()).toMatchObject({ deploymentEnv: 'staging' });
    // 표식(staging)과 실행 환경(development)이 다르면 덮어쓰지 않는다
    const m = deps();
    expect(await main(['seed:import', '--publish-drafts', '--overwrite-published'], { ...ENV, BZ_ENV: 'development' }, m)).toBe(1);
    expect(m.errs.join('')).toMatch(/DB 환경 표식\(staging\)이 BZ_ENV\(development\)와 다르다/);
    // 스테이징 DB 를 운영으로 올린 경우: 운영 bootstrap 이 남아 있던 표식을 지운다
    const p2 = deps();
    expect(await main(['bootstrap'], { ...ENV, BZ_ENV: 'production' }, p2)).toBe(0);
    expect(p2.last()).toMatchObject({ deploymentEnvCleared: true });
    expect((await pg.query(`select 1 from ref.deployment_env`)).rows).toHaveLength(0);
  });

  it('production·미설정이면 옵션만 줘도 exit 2, 아무것도 바꾸지 않는다', async () => {
    for (const env of [{ ...ENV, BZ_ENV: 'production' }, ENV]) {
      const d = deps();
      expect(await main(['seed:import', '--overwrite-published'], env, d)).toBe(2);
      expect(d.errs.join('')).toContain('--overwrite-published 는 BZ_ENV=development|staging|test');
      expect(d.outs.join('')).not.toContain('"cmd":"seed:import"');
    }
  });

  it('옵션 없이는 내용이 다른 게시본을 기존 가드가 막고, staging 에서는 덮어쓰고 경고 로그를 남긴다', async () => {
    // 앞 테스트가 게시·어긋난 상태를 남겼다(표식 없음)
    
    const b = deps();
    expect(await main(['seed:import', '--publish-drafts'], STAGING, b)).toBe(1);
    expect(b.errs.join('')).toMatch(/내용을 바꿀 수 없다/);
    expect(await main(['bootstrap'], STAGING, deps())).toBe(0); // 표식(이미 있으면 그대로)
    const c = deps();
    expect(await main(['seed:import', '--publish-drafts', '--overwrite-published'], STAGING, c)).toBe(0);
    const out = c.last() as { overwritten: { templates: string[]; layouts: string[] } };
    expect(out.overwritten.templates).toHaveLength(1);
    expect(out.overwritten.layouts).toHaveLength(1);
    expect(c.errs.join('')).toMatch(/"level":"warn".*"overwritePublished":true/);
    expect(
      (await pg.query<{ n: number }>(`select count(*)::int n from ref.claim_template where schema = '{"x":1}'::jsonb`)).rows[0]!.n,
    ).toBe(0);
    const e = deps();
    expect(await main(['seed:import', '--publish-drafts', '--overwrite-published'], STAGING, e)).toBe(0);
    expect(e.last()).toMatchObject({ overwritten: { templates: [], layouts: [] } });
  });

  it('덮어쓰면 ref.seed_overwrite_log 에 이전·이후 해시가 남는다', async () => {
    const r = await pg.query<{ kind: string }>(`select kind from ref.seed_overwrite_log order by id`);
    expect(r.rows.map((x) => x.kind)).toEqual(['claim_template', 'claim_form_layout']);
  });

  it('게시본 보호 트리거는 그대로: 마이그레이터 직접 UPDATE·SET ROLE bz_owner·다른 DEFINER 경로는 막힌다', async () => {
    const upd = `update ref.claim_template set schema = '{"y":1}'::jsonb where status = 'published'`;
    await pg.exec(`reset role; set session authorization bz_migrator`);
    await expect(pg.exec(upd)).rejects.toThrow(/frozen/);
    await pg.exec(`set role bz_owner`);
    await expect(pg.exec(upd)).rejects.toThrow(/frozen/);
    await pg.exec(`reset role`);
    // bz_owner 소유 DEFINER 함수(GUC 를 켜지 않는 다른 경로)도 막힌다
    await pg.exec(`set role bz_owner; create function ref.t_other() returns void language sql security definer as $$ ${upd} $$; reset role`);
    await expect(pg.exec(`select ref.t_other()`)).rejects.toThrow(/frozen/);
    await pg.exec(`set role bz_owner; drop function ref.t_other(); reset role`);
    // 앱 역할은 DB 함수를 호출할 수 없다
    await pg.exec(`reset role; set session authorization bz_app`);
    await expect(pg.exec(`select ref.seed_overwrite_template(gen_random_uuid(), '{}'::jsonb)`)).rejects.toThrow(/permission denied/);
    await pg.exec(`reset role; set session authorization postgres`);
  });
});
