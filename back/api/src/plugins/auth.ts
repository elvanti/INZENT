// access 토큰 검증 preHandler. Authorization: Bearer <jwt> 만 받는다(쿠키로 access를 받지 않음 → CSRF 면).
// 세션 생존: 로그아웃·refresh 재사용 감지·기기 폐기 뒤 남은 access 토큰(최대 10분)을 막는다.
// - 조직 업무 API: requireTenant 가 같은 트랜잭션 안에서 확인한다(db 없이 부른다 — 왕복 한 번 아끼기)
// - 조직 밖 본인 계정 API(/me·TOTP·기기·약관): db 를 넘겨 여기서 확인한다
import type { FastifyRequest } from 'fastify';
import { sql } from 'drizzle-orm';
import { verifyJwt, type AccessClaims } from '../auth/jwt.js';
import { rowsOf, type DbRunner, type Tx } from '../db.js';
import { HttpError } from '../http-error.js';

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AccessClaims;
  }
}

/** 코드는 만료 토큰과 같은 'unauthorized': 화면 reauth(front baseQuery)가 이 코드에만 refresh→실패 시 로그아웃을 탄다 */
export const SESSION_REVOKED = () => new HttpError(401, 'unauthorized', '다시 로그인해 주세요.');

/** 이 access 토큰의 세션이 살아 있는가(본인 세션만, withUser·withTenant 트랜잭션 안에서) */
export async function sessionAlive(tx: Tx, sid: string): Promise<boolean> {
  return rowsOf<{ ok: boolean }>(await tx.execute(sql`select app.auth_session_active(${sid}) as ok`))[0]?.ok === true;
}

export function requireAccess(jwtSecret: Uint8Array, now: () => number, db?: DbRunner) {
  return async (req: FastifyRequest) => {
    const h = req.headers.authorization ?? '';
    const m = /^Bearer ([A-Za-z0-9_\-.]+)$/.exec(h);
    const claims = m ? verifyJwt(jwtSecret, m[1]!, 'access', Math.floor(now() / 1000)) : null;
    if (!claims) throw new HttpError(401, 'unauthorized', '로그인이 필요합니다.');
    if (db && !(await db.user(claims.sub, (tx) => sessionAlive(tx, claims.sid)))) throw SESSION_REVOKED();
    req.auth = claims;
  };
}
