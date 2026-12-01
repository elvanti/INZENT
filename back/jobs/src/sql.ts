/** 드라이버 무관 최소 인터페이스(PGlite·node-postgres 클라이언트 모두 맞음). */
export interface Sql {
  query<T>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

/**
 * 한 트랜잭션에서 테넌트 컨텍스트만 건다(배치는 사용자·역할 컨텍스트가 없다 — 정책은 tenant_id만 본다).
 * snapshot: 읽기 전용 REPEATABLE READ — 여러 문장이 같은 시점을 봐야 하는 검사(감사 체인과 chain_head)용
 */
export async function inJobTenant<T>(
  db: Sql,
  tenantId: string,
  fn: () => Promise<T>,
  role?: 'bz_jobs',
  snapshot = false,
): Promise<T> {
  await db.query(snapshot ? 'begin isolation level repeatable read read only' : 'begin');
  try {
    if (role) await db.query(`set local role ${role}`);
    await db.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const out = await fn();
    await db.query('commit');
    return out;
  } catch (e) {
    // 되돌리기가 실패해도(연결 끊김) 원래 오류를 던진다
    await db.query('rollback').catch(() => undefined);
    throw e;
  }
}

/** 플랫폼 체인(로그인 전 이벤트 등)의 chain_id */
export const PLATFORM_CHAIN = '00000000-0000-0000-0000-000000000000';
