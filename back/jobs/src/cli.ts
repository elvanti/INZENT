// jobs CLI(R44): 유일한 진입점. 명령 분기, 명령별 접속 역할(D-029), 종료 코드만 맡는다. 작업 내용은 tasks/<작업>.ts.
// 종료 코드: 0 성공 / 1 실행 실패(설정·연결·쿼리·역할) / 2 사용법 오류(알 수 없는 명령·옵션) / 3 감사 체인 불일치(audit:verify).
// 출력: stdout 에 명령 결과 JSON 한 줄, stderr 에 경고·오류 JSON 한 줄. 오류 메시지에서 접속 URL(비밀번호 포함 가능)은 가린다.
// 번들: tsup → dist/cli.js(D-046). 마이그레이션·data/ 위치는 BZ_MIGRATIONS_DIR·BZ_DATA_DIR 로 주입한다.
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs, type ParseArgsOptionsConfig } from 'node:util';
import { MIGRATIONS_DIR, type SqlClient } from '@inzent/db';
import { LocalKeyProvider, TenantFaxVendors } from '@inzent/server-core';
import pg from 'pg';
import {
  ConfigError,
  isProdLike,
  loadConfig,
  PUBLISH_DRAFTS_ENVS,
  requireUrl,
  type Config,
  type DbUrlKey,
} from './config.js';
import type { Sql } from './sql.js';
import { verifyAllChains } from './tasks/audit-verify.js';
import { bootstrap } from './tasks/bootstrap.js';
import { ConsentCorrectError, correctConsent } from './tasks/consent-correct.js';
import { runMigrate } from './tasks/migrate.js';
import { addOperator, disableOperator, OperatorError } from './tasks/operator.js';
import { runFaxPoll } from './tasks/fax-poll.js';
import { runDispatch } from './tasks/outbox-dispatch.js';
import { importSeed, readSeedDir } from './tasks/seed-import.js';
import { importPublicFiles } from './tasks/public-files.js';
import { refreshPublicData } from './tasks/public-refresh.js';

export type Conn = SqlClient & { close(): Promise<void> };
export interface Deps {
  connect(url: string): Promise<Conn>;
  out(line: string): void;
  err(line: string): void;
  /** outbox:dispatch --loop 중지 신호(SIGTERM·SIGINT) */
  signal?: AbortSignal;
  /** 명령 env(main 이 채운다) */
  env?: NodeJS.ProcessEnv;
  /** 기본 @inzent/db MIGRATIONS_DIR(BZ_MIGRATIONS_DIR) */
  migrationsDir?: string;
  /** fax:poll 조직별 업체(테스트 주입). 없으면 BZ_FAX_CRED_KEY 로 만든다 */
  faxVendors?: TenantFaxVendors;
  /** public:refresh 의 업체 호출(테스트 주입). 없으면 전역 fetch */
  fetch?: typeof fetch;
}

type Role = 'migrator' | 'bz_jobs';
type Values = Record<string, string | boolean | undefined>;
interface Command {
  url: DbUrlKey;
  role: Role;
  options: ParseArgsOptionsConfig;
  run(db: Conn, v: Values, cfg: Config, d: Deps): Promise<number>;
}

const json = (o: unknown) => JSON.stringify(o);
/** audit:verify 가 변조·잘림을 찾았을 때(실행 실패 1과 구분해 경보를 나눈다, S4) */
export const EXIT_AUDIT_MISMATCH = 3;

const COMMANDS: Record<string, Command> = {
  migrate: {
    url: 'BZ_DB_URL_MIGRATOR',
    role: 'migrator',
    options: {},
    async run(db, _v, _c, d) {
      d.out(json({ cmd: 'migrate', ...(await runMigrate(db, d.migrationsDir ?? MIGRATIONS_DIR)) }));
      return 0;
    },
  },
  bootstrap: {
    url: 'BZ_DB_URL_MIGRATOR',
    role: 'migrator',
    options: {},
    async run(db, _v, c, d) {
      d.out(
        json({
          cmd: 'bootstrap',
          ...(await bootstrap(db, { totpKmsVersion: c.BZ_TOTP_KMS_VERSION, env: d.env?.BZ_ENV })),
        }),
      );
      return 0;
    },
  },
  'seed:import': {
    url: 'BZ_DB_URL_MIGRATOR',
    role: 'migrator',
    options: {
      dir: { type: 'string' },
      'publish-drafts': { type: 'boolean' },
      'overwrite-published': { type: 'boolean' },
      'forms-insert-only': { type: 'boolean' },
    },
    async run(db, v, c, d) {
      const dir = (v.dir as string | undefined) ?? c.BZ_DATA_DIR;
      if (!dir) throw new ConfigError('설정 오류: seed:import 에 --dir 또는 BZ_DATA_DIR 필요');
      const publishDrafts = v['publish-drafts'] === true;
      // 비운영 전용(R52-S6): 운영에서 draft 를 게시본으로 넣으면 검토 전 양식이 실제 청구에 쓰이고, 게시본 보호로 되돌릴 수 없다.
      // 그래서 BZ_ENV 가 허용 목록 값으로 명시됐을 때만 연다(미설정·production·오타 거부)
      if (publishDrafts && !PUBLISH_DRAFTS_ENVS.includes(d.env?.BZ_ENV ?? '')) {
        d.err(
          json({
            level: 'error',
            cmd: 'seed:import',
            error: `--publish-drafts 는 BZ_ENV=${PUBLISH_DRAFTS_ENVS.join('|')} 를 명시했을 때만 쓴다`,
          }),
        );
        return 2;
      }
      const overwritePublished = v['overwrite-published'] === true;
      // 비운영 전용: 운영 게시본을 바꾸면 이미 나간 청구의 근거가 달라진다(--publish-drafts 와 같은 허용 목록, 옵션만 줘도 시작 거부)
      if (overwritePublished && !PUBLISH_DRAFTS_ENVS.includes(d.env?.BZ_ENV ?? '')) {
        d.err(
          json({
            level: 'error',
            cmd: 'seed:import',
            error: `--overwrite-published 는 BZ_ENV=${PUBLISH_DRAFTS_ENVS.join('|')} 를 명시했을 때만 쓴다`,
          }),
        );
        return 2;
      }
      const report = await importSeed(db, readSeedDir(dir), {
        publishDrafts,
        overwritePublished,
        formsInsertOnly: v['forms-insert-only'] === true,
        env: d.env?.BZ_ENV,
      });
      // 기록: draft 를 게시본으로 넣었다는 사실을 경고 로그와 결과에 남긴다(DB 감사 action 은 없다 — 테넌트 없는 기준 데이터라 체인이 없다)
      if (publishDrafts)
        d.err(
          json({ level: 'warn', cmd: 'seed:import', publishDrafts: true, publishedDrafts: report.publishedDrafts }),
        );
      if (overwritePublished)
        d.err(json({ level: 'warn', cmd: 'seed:import', overwritePublished: true, overwritten: report.overwritten }));
      // 공공데이터 파일 자료(0062): 양식 시드와 따로 커밋한다(기준월이 같으면 건너뛴다)
      const publicFiles = await importPublicFiles(db, dir);
      d.out(json({ cmd: 'seed:import', ...report, publicFiles }));
      return 0;
    },
  },
  'consent:correct': {
    url: 'BZ_DB_URL_MIGRATOR',
    role: 'migrator',
    options: {
      tenant: { type: 'string' },
      record: { type: 'string' },
      'granted-at': { type: 'string' },
      reason: { type: 'string' },
      operator: { type: 'string' },
      'dry-run': { type: 'boolean' },
    },
    async run(db, v, _c, d) {
      const need = (k: string) => {
        const x = v[k];
        if (typeof x !== 'string' || !x) throw new UsageError(`--${k} 필요`);
        return x;
      };
      const input = {
        tenantId: need('tenant'),
        recordId: need('record'),
        grantedAt: need('granted-at'),
        reason: need('reason'),
        operator: need('operator'),
        dryRun: v['dry-run'] === true,
      };
      try {
        d.out(json({ cmd: 'consent:correct', ...(await correctConsent(db, input)) }));
      } catch (e) {
        if (e instanceof ConsentCorrectError) throw new UsageError(e.message);
        throw e;
      }
      return 0;
    },
  },
  // 내부 작업자 계정(0044). 설정 토큰 원문은 stdout 에 한 번만 나온다(로그에 남기지 말고 운영자에게 직접 전달)
  'operator:add': {
    url: 'BZ_DB_URL_MIGRATOR',
    role: 'migrator',
    options: { email: { type: 'string' }, name: { type: 'string' } },
    async run(db, v, _c, d) {
      if (typeof v.email !== 'string' || typeof v.name !== 'string') throw new UsageError('--email·--name 필요');
      try {
        d.out(json({ cmd: 'operator:add', ...(await addOperator(db, { email: v.email, name: v.name })) }));
      } catch (e) {
        if (e instanceof OperatorError) throw new UsageError(e.message);
        throw e;
      }
      return 0;
    },
  },
  'operator:disable': {
    url: 'BZ_DB_URL_MIGRATOR',
    role: 'migrator',
    options: { email: { type: 'string' } },
    async run(db, v, _c, d) {
      if (typeof v.email !== 'string') throw new UsageError('--email 필요');
      try {
        d.out(json({ cmd: 'operator:disable', ...(await disableOperator(db, v.email)) }));
      } catch (e) {
        if (e instanceof OperatorError) throw new UsageError(e.message);
        throw e;
      }
      return 0;
    },
  },
  'audit:verify': {
    url: 'BZ_DB_URL_JOBS',
    role: 'bz_jobs',
    options: {},
    async run(db, _v, _c, d) {
      const results = await verifyAllChains(db);
      const bad = results.filter((r) => !r.ok);
      for (const r of bad)
        d.err(json({ level: 'error', cmd: 'audit:verify', chainId: r.chainId, problems: r.problems }));
      const checked = results.reduce((n, r) => n + r.checked, 0);
      d.out(json({ cmd: 'audit:verify', chains: results.length, checked, failed: bad.length }));
      return bad.length ? EXIT_AUDIT_MISMATCH : 0;
    },
  },
  'outbox:dispatch': {
    url: 'BZ_DB_URL_JOBS',
    role: 'bz_jobs',
    options: { loop: { type: 'boolean' }, interval: { type: 'string' } },
    async run(db, v, _c, d) {
      const sec = v.interval === undefined ? 30 : Number(v.interval);
      // Node 타이머 상한(2^31-1 ms)을 넘으면 1ms 로 바뀌어 DB 를 쉬지 않고 두드린다
      if (!Number.isInteger(sec) || sec < 1 || sec * 1000 > 2_147_483_647)
        throw new UsageError('--interval 은 1 이상 2147483 이하의 정수(초)');
      await runDispatch(db, {
        loop: v.loop === true,
        intervalMs: sec * 1000,
        ...(d.signal && { signal: d.signal }),
        onReport: (r) => {
          d.out(json({ cmd: 'outbox:dispatch', ...r }));
          // 생산자 0·처리기 0(R46): 처리기 없는 이벤트가 있으면 경고만 남긴다(처리하지 않고 남겨 둔다)
          if (r.skippedNoHandler)
            d.err(
              json({ level: 'warn', cmd: 'outbox:dispatch', msg: '처리기 없는 이벤트', count: r.skippedNoHandler }),
            );
        },
      });
      return 0;
    },
  },
  // 공공데이터 주간 갱신(0068). 호스트 cron 이 주 1회 부른다. 하나라도 실패하면 1(cron 실패 알림으로)
  'public:refresh': {
    url: 'BZ_DB_URL_JOBS',
    role: 'bz_jobs',
    options: {},
    async run(db, _v, c, d) {
      if (!c.BZ_DATA_GO_KR_KEY) throw new ConfigError('설정 오류: public:refresh 에 BZ_DATA_GO_KR_KEY 필요');
      const report = await refreshPublicData(db, { key: c.BZ_DATA_GO_KR_KEY, ...(d.fetch && { fetch: d.fetch }) });
      const failed = Object.entries(report).filter(([, r]) => r.status === 'failed');
      for (const [dataset, r] of failed) d.err(json({ level: 'error', cmd: 'public:refresh', dataset, ...r }));
      d.out(json({ cmd: 'public:refresh', ...report }));
      return failed.length ? 1 : 0;
    },
  },
  'fax:poll': {
    url: 'BZ_DB_URL_JOBS',
    role: 'bz_jobs',
    options: { loop: { type: 'boolean' }, interval: { type: 'string' } },
    async run(db, v, c, d) {
      const vendors =
        d.faxVendors ?? (c.BZ_FAX_CRED_KEY ? new TenantFaxVendors(new LocalKeyProvider(c.BZ_FAX_CRED_KEY)) : null);
      if (!vendors) throw new ConfigError('설정 오류: fax:poll 에 BZ_FAX_CRED_KEY 필요(api 와 같은 값)');
      const sec = v.interval === undefined ? 120 : Number(v.interval);
      if (!Number.isInteger(sec) || sec < 1 || sec * 1000 > 2_147_483_647)
        throw new UsageError('--interval 은 1 이상 2147483 이하의 정수(초)');
      await runFaxPoll(db, vendors, {
        loop: v.loop === true,
        intervalMs: sec * 1000,
        ...(d.signal && { signal: d.signal }),
        onReport: (r) => d.out(json({ cmd: 'fax:poll', ...r })),
      });
      return 0;
    },
  },
};

export const HELP = `사용법: inzent-jobs <명령> [옵션]

명령                                        접속 URL env         DB 역할
  migrate                                   BZ_DB_URL_MIGRATOR   마이그레이터(LOGIN, bz_owner 구성원)
  bootstrap                                 BZ_DB_URL_MIGRATOR   마이그레이터
  seed:import [--dir <경로>] [--publish-drafts] [--overwrite-published] [--forms-insert-only]
                                            BZ_DB_URL_MIGRATOR   마이그레이터(기본 --dir = BZ_DATA_DIR. --publish-drafts·--overwrite-published: 비운영 전용, draft 를 게시본으로·다른 게시본 덮어쓰기. --forms-insert-only: 양식은 DB 에 없는 것만 넣기)
  consent:correct --tenant <id> --record <id> --granted-at <ISO> --reason <text> --operator <text> [--dry-run]
                                            BZ_DB_URL_MIGRATOR   마이그레이터(미래 granted_at 정정, 감사 consent_correct)
  operator:add --email <주소> --name <이름>   BZ_DB_URL_MIGRATOR   마이그레이터(내부 작업자 계정 발급·재발급, 일회성 설정 토큰 출력)
  operator:disable --email <주소>            BZ_DB_URL_MIGRATOR   마이그레이터(내부 작업자 계정 비활성화)
  audit:verify                              BZ_DB_URL_JOBS       bz_jobs
  outbox:dispatch [--loop] [--interval <초>] BZ_DB_URL_JOBS       bz_jobs(기본 30초)
  fax:poll [--loop] [--interval <초>]        BZ_DB_URL_JOBS       bz_jobs(팝빌 팩스 결과 확인, 기본 120초. BZ_FAX_CRED_KEY 필요)
  public:refresh                            BZ_DB_URL_JOBS       bz_jobs(병원·약국·e약은요 주간 갱신. BZ_DATA_GO_KR_KEY 필요, 실패 시 1)

그 밖의 env: BZ_MIGRATIONS_DIR(마이그레이션 SQL 위치), BZ_TOTP_KMS_VERSION(기본 1)
종료 코드
  0  성공
  1  실행 실패(설정·연결·쿼리·접속 역할 거부)
  2  사용법 오류(알 수 없는 명령·옵션)
  3  감사 체인 불일치(audit:verify)
최초 1회 준비(슈퍼유저)와 역할 표: back/jobs/README.md`;

class UsageError extends Error {
  override name = 'UsageError';
}

/**
 * 접속 역할이 명령에 맞는지 본다(S3). session_user(로그인 역할)와 current_user 를 함께 본다 — 슈퍼유저가 URL 에
 * options=-c role=bz_jobs 를 붙여 current_user 만 바꾸는 우회를 막는다(api assertAppRole 과 같은 기준).
 * - 둘 중 하나라도 슈퍼유저·BYPASSRLS 면 거부, 둘이 다르면 거부(SET ROLE 금지)
 * - jobs 명령: bz_jobs 이고 bz_owner 구성원이 아니어야 한다
 * - 마이그레이터 명령: bz_owner 구성원(bz_owner 자신은 아님)이고 CREATEROLE·CREATEDB 가 없어야 한다
 */
async function assertRole(db: Sql, role: Role, cmd: string): Promise<void> {
  const r = (
    await db.query<{ s: string; u: string; priv: boolean; cr: boolean; owner: boolean }>(
      `select session_user::text s, current_user::text u,
              (s.rolsuper or s.rolbypassrls or c.rolsuper or c.rolbypassrls) priv, (c.rolcreaterole or c.rolcreatedb) cr,
              coalesce((select pg_has_role(current_user, o.oid, 'MEMBER') from pg_roles o where o.rolname = 'bz_owner'), false) owner
         from pg_roles s, pg_roles c where s.rolname = session_user and c.rolname = current_user`,
    )
  ).rows[0]!;
  const why = r.priv
    ? '슈퍼유저·BYPASSRLS 연결 금지'
    : r.s !== r.u
      ? `session_user(${r.s})와 current_user 가 다르다(SET ROLE·options role 금지)`
      : role === 'bz_jobs'
        ? r.u !== 'bz_jobs'
          ? 'bz_jobs 로 접속해야 한다'
          : r.owner
            ? 'bz_jobs 가 bz_owner 구성원이면 안 된다'
            : null
        : r.cr
          ? '마이그레이터에 CREATEROLE·CREATEDB 금지'
          : r.owner && r.u !== 'bz_owner'
            ? null
            : 'bz_owner 구성원인 마이그레이터 LOGIN 역할로 접속해야 한다';
  if (why) throw new Error(`${cmd}: 접속 역할 ${r.u} 거부 — ${why}`);
}

const redact = (s: string) => s.replace(/postgres(ql)?:\/\/\S+/gi, 'postgres://***');

export async function main(argv: readonly string[], env: NodeJS.ProcessEnv, d: Deps): Promise<number> {
  const [name, ...rest] = argv;
  if (name === '--help' || name === '-h' || name === 'help') return (d.out(HELP), 0);
  // 자기 속성만(toString 같은 상속 이름은 명령이 아니다)
  const cmd = name !== undefined && Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (!cmd) {
    // 명령 모양이 아닌 인자는 되울리지 않는다: 명령 자리에 접속 URL·비밀번호를 잘못 넣으면 stderr 에 그대로 남는다
    d.err(
      json({
        level: 'error',
        error:
          name === undefined
            ? '명령이 없다'
            : /^[a-z][a-z:-]{0,40}$/.test(name)
              ? `알 수 없는 명령: ${name}`
              : '알 수 없는 명령',
      }),
    );
    d.err(HELP);
    return 2;
  }
  let values: Values;
  try {
    values = parseArgs({
      args: [...rest],
      options: { ...cmd.options, help: { type: 'boolean', short: 'h' } },
      strict: true,
      allowPositionals: false,
    }).values;
  } catch (e) {
    d.err(json({ level: 'error', cmd: name, error: (e as Error).message }));
    return 2;
  }
  if (values.help) return (d.out(HELP), 0);
  let db: Conn | undefined;
  try {
    const cfg = loadConfig(env);
    const url = requireUrl(cfg, cmd.url, name!);
    db = await d.connect(url);
    await assertRole(db, cmd.role, name!);
    // R43-1: 상주 jobs 명령(bz_jobs)에 마이그레이터 URL 이 있으면 안 된다. 운영은 거부, 그 밖은 경고
    if (cmd.role === 'bz_jobs' && cfg.BZ_DB_URL_MIGRATOR) {
      const msg =
        'BZ_DB_URL_MIGRATOR 가 jobs 명령 env 에 있다 — 마이그레이터 URL 은 일회성 배포 작업 컨테이너에만 준다';
      if (isProdLike(env.BZ_ENV)) throw new ConfigError(`설정 오류: ${msg}`);
      d.err(json({ level: 'warn', cmd: name, msg }));
    }
    return await cmd.run(db, values, cfg, { ...d, env });
  } catch (e) {
    const err = e as Error;
    d.err(json({ level: 'error', cmd: name, error: redact(`${err.name ?? 'Error'}: ${err.message ?? String(e)}`) }));
    return e instanceof UsageError ? 2 : 1;
  } finally {
    await db?.close().catch(() => undefined);
  }
}

/** 운영 연결: node-postgres 클라이언트 하나(명령은 순차 실행이라 풀이 필요 없다). */
export async function pgConnect(url: string): Promise<Conn> {
  const c = new pg.Client({ connectionString: url });
  c.on('error', () => undefined); // 끊김은 다음 query 의 거부로 드러난다
  await c.connect();
  const conn: Conn = {
    query: async <T>(q: string, p?: unknown[]) => ({ rows: (await c.query(q, p)).rows as T[] }),
    exec: (q: string) => c.query(q),
    async transaction(fn) {
      await c.query('begin');
      try {
        const out = await fn(conn);
        await c.query('commit');
        return out;
      } catch (e) {
        await c.query('rollback').catch(() => undefined);
        throw e;
      }
    },
    close: () => c.end(),
  };
  return conn;
}

// 직접 실행할 때만(번들 dist/cli.js 포함 — api server.ts 와 같은 realpath 비교)
const isMain = (() => {
  const arg = process.argv[1];
  if (!arg) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(arg)).href;
  } catch {
    return false;
  }
})();
if (isMain) {
  // 신호를 쓰는 것은 상주 루프(outbox:dispatch·fax:poll --loop)뿐이다. 일회성 명령(migrate 등)에 처리기를 달면 Ctrl+C 가 기본 종료를
  // 막아 DB 대기 중인 명령이 멈추지 않는다
  const ac = new AbortController();
  if (process.argv.includes('--loop')) {
    process.once('SIGTERM', () => ac.abort());
    process.once('SIGINT', () => ac.abort());
  }
  process.exitCode = await main(process.argv.slice(2), process.env, {
    connect: pgConnect,
    out: (l) => process.stdout.write(`${l}\n`),
    err: (l) => process.stderr.write(`${l}\n`),
    signal: ac.signal,
  });
}
