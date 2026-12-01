// D-049 D5: ref.permission·ref.role_permission(마이그레이션 시드)와 shared rbac(카탈로그·매트릭스)의 대조.
// 위치: back/db는 shared를 의존하지 않으므로(ARCHITECTURE 의존 표) 둘 다 의존하는 back/api에 둔다.
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { loadMigrations, migrate, MIGRATIONS_DIR } from '@bozone/db';
import { RBAC_PERMISSIONS, rolePermissionSeedRows, TENANT_ROLES } from '@bozone/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let pg: PGlite;
beforeAll(async () => {
  pg = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
  await migrate(pg, loadMigrations(MIGRATIONS_DIR));
}, 60_000);
afterAll(async () => {
  await pg.close();
});

/** 두 집합의 차이를 "DB에만 있음 / shared에만 있음" 메시지로. 같으면 빈 문자열. */
function diffSets(db: readonly string[], shared: readonly string[]): string {
  const d = new Set(db);
  const s = new Set(shared);
  const onlyDb = db.filter((x) => !s.has(x)).sort();
  const onlyShared = shared.filter((x) => !d.has(x)).sort();
  if (!onlyDb.length && !onlyShared.length) return '';
  return `DB에만 있음: [${onlyDb.join(', ')}]\nshared에만 있음: [${onlyShared.join(', ')}]`;
}

const tenantRoles = new Set<string>(TENANT_ROLES);
// DB는 테넌트 역할만 시드한다(platform·support 권한은 ref에 없음).
const sharedPermissions = Object.entries(RBAC_PERMISSIONS)
  .filter(([, v]) => v.scope === 'tenant')
  .map(([name, v]) => `${name}|sensitive=${v.sensitive}|mfa=${v.mfa}`);
const sharedRolePerms = rolePermissionSeedRows()
  .filter((r) => tenantRoles.has(r.role))
  .map((r) => `${r.role}:${r.permission}`);

async function dbPermissions(): Promise<string[]> {
  const r = await pg.query<{ name: string; sensitive: boolean; mfa: boolean }>('select name, sensitive, mfa from ref.permission');
  return r.rows.map((x) => `${x.name}|sensitive=${x.sensitive}|mfa=${x.mfa}`);
}
async function dbRolePerms(): Promise<string[]> {
  const r = await pg.query<{ role: string; permission: string }>('select role::text as role, permission from ref.role_permission');
  return r.rows.map((x) => `${x.role}:${x.permission}`);
}

describe('rbac 시드 대조 (D-049 D5)', () => {
  it('ref.permission(이름·sensitive·mfa) = shared 카탈로그의 tenant 권한', async () => {
    const db = await dbPermissions();
    expect(diffSets(db, sharedPermissions), '권한 불일치').toBe('');
    expect(db.length).toBe(sharedPermissions.length);
  });

  it('ref.role_permission(role, permission) = shared rolePermissionSeedRows의 테넌트 역할 행', async () => {
    const db = await dbRolePerms();
    expect(diffSets(db, sharedRolePerms), '역할-권한 불일치').toBe('');
    expect(db.length).toBe(sharedRolePerms.length);
  });

  it('대조기 자체 검증: shared 기대값에서 한 행 빼거나 더하면 불일치를 보고한다', async () => {
    const db = await dbRolePerms();
    const removed = sharedRolePerms.slice(1);
    expect(diffSets(db, removed)).toBe(`DB에만 있음: [${sharedRolePerms[0]}]\nshared에만 있음: []`);
    const added = [...sharedRolePerms, 'assistant:claim.send'];
    expect(diffSets(db, added)).toBe('DB에만 있음: []\nshared에만 있음: [assistant:claim.send]');
    const permDb = await dbPermissions();
    expect(diffSets(permDb, sharedPermissions.slice(1))).toContain('DB에만 있음: [');
  });
});
