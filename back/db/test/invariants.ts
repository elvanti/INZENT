import type { SqlRunner } from '../src/migrate';

/**
 * 모든 마이그레이션 시점에 성립해야 하는 보안 불변식. 위반 목록(빈 배열 = 통과)을 돌려준다.
 * TASK-018 하니스가 '매 마이그레이션 적용 후'로 확장한다.
 */
export async function invariantViolations(pg: SqlRunner): Promise<string[]> {
  const out: string[] = [];
  const priv = await pg.query<{ rolname: string }>(
    `select rolname from pg_roles where rolname in ('bz_app','bz_crypto','bz_jobs','bz_operator','bz_owner')
       and (rolsuper or rolbypassrls or rolcreaterole or rolcreatedb)`,
  );
  for (const r of priv.rows) out.push(`privileged role: ${r.rolname}`);

  // 역할 분리: bz_* 역할은 다른 역할의 권한을 물려받지 않는다(예: bz_app ⊂ bz_crypto면 암호문 열람 가능)
  const members = await pg.query<{ m: string; g: string }>(
    `select u.rolname m, g.rolname g from pg_auth_members a
       join pg_roles u on u.oid = a.member join pg_roles g on g.oid = a.roleid
      where u.rolname like 'bz\\_%' order by 1, 2`,
  );
  for (const r of members.rows) out.push(`role membership: ${r.m} member of ${r.g}`);

  // schema §7 규칙 3: tenant_id 보유 테이블은 RLS ENABLE + FORCE
  const noRls = await pg.query<{ t: string }>(
    `select format('%I.%I', n.nspname, c.relname) t
       from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
      where a.attname = 'tenant_id' and not a.attisdropped and c.relkind in ('r','p')
        and n.nspname not in ('pg_catalog','information_schema')
        and not (c.relrowsecurity and c.relforcerowsecurity)
      order by 1`,
  );
  for (const r of noRls.rows) out.push(`tenant table without ENABLE+FORCE RLS: ${r.t}`);

  // app 스키마 테이블은 tenant_id가 없어도(계정·세션 등) 전부 RLS ENABLE+FORCE
  const appNoRls = await pg.query<{ t: string }>(
    `select format('app.%I', c.relname) t from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'app' and c.relkind in ('r','p') and not (c.relrowsecurity and c.relforcerowsecurity)
        and not exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped)
      order by 1`,
  );
  for (const r of appNoRls.rows) out.push(`app table without ENABLE+FORCE RLS: ${r.t}`);

  // 소유자 = bz_owner (FORCE RLS가 소유자에도 걸리고, DEFINER 함수가 bz_owner 권한으로 돈다)
  const owners = await pg.query<{ o: string }>(
    `select format('%I.%I', n.nspname, c.relname) o from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('app','ref','audit') and c.relkind in ('r','p','v','m','S') and pg_get_userbyid(c.relowner) <> 'bz_owner'
     union all
     select format('%I.%I', n.nspname, p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('app','ref','audit') and pg_get_userbyid(p.proowner) <> 'bz_owner'
     union all
     select nspname from pg_namespace where nspname in ('app','ref','audit') and pg_get_userbyid(nspowner) <> 'bz_owner'
     order by 1`,
  );
  for (const r of owners.rows) out.push(`object not owned by bz_owner: ${r.o}`);

  // 함수는 PUBLIC EXECUTE 없음(DEFINER 함수가 모든 역할에 열리는 것 방지). proacl NULL = 기본값 = PUBLIC 실행 가능
  const openFns = await pg.query<{ f: string }>(
    `select p.oid::regprocedure::text f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('app','ref','audit')
        and (p.proacl is null or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE'))
      order by 1`,
  );
  for (const r of openFns.rows) out.push(`function executable by PUBLIC: ${r.f}`);

  // #28 T2: SECURITY DEFINER 함수는 search_path를 고정해야 한다(호출자가 만든 같은 이름 객체로 바꿔치기 방지)
  const definerPath = await pg.query<{ f: string }>(
    `select p.oid::regprocedure::text f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('app','ref','audit') and p.prosecdef
        and not exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c where c like 'search\\_path=%')
      order by 1`,
  );
  for (const r of definerPath.rows) out.push(`SECURITY DEFINER function without fixed search_path: ${r.f}`);

  // schema §4-1: bz_app은 암호문 컬럼을 SELECT할 수 없다(테이블 단위 GRANT도 잡힌다).
  // 암호문 = enc_blob 타입·그 배열·그 위의 도메인, 또는 이름이 *_enc (예: KMS 봉투 bytea secret_kms_enc)
  const encRead = await pg.query<{ c: string }>(
    `select format('%I.%I.%I', n.nspname, c.relname, a.attname) c
       from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
       join pg_type ty on ty.oid = a.atttypid
      where (a.atttypid = 'app.enc_blob'::regtype or ty.typelem = 'app.enc_blob'::regtype
             or ty.typbasetype = 'app.enc_blob'::regtype or a.attname like '%\\_enc')
        and not a.attisdropped and a.attnum > 0 and c.relkind in ('r','p','v','m')
        and has_column_privilege('bz_app', c.oid, a.attnum, 'SELECT')
      order by 1`,
  );
  for (const r of encRead.rows) out.push(`bz_app can SELECT ciphertext column: ${r.c}`);
  return out;
}
