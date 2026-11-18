import type { PGlite } from '@electric-sql/pglite';

/**
 * 모든 마이그레이션 시점에 성립해야 하는 보안 불변식. 위반 목록(빈 배열 = 통과)을 돌려준다.
 * TASK-018 하니스가 '매 마이그레이션 적용 후'로 확장한다.
 */
export async function invariantViolations(pg: PGlite): Promise<string[]> {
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
