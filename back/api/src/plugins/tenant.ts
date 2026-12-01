// 테넌트 컨텍스트(TASK-016). access 토큰의 tid가 가리키는 테넌트에서 '지금' active인 membership의 역할만 인가에 쓴다
// (토큰에 역할을 넣지 않는다 — 역할 변경·정지가 다음 요청부터 바로 반영. D-030 역할 출처 = 현재 테넌트 membership).
// 약관 동의(재동의)가 남아 있으면 403 legal_pending(FN-070, plugins/legal.ts).
import { authorizeRole, type TenantRole } from '@bozone/shared';
import type { FastifyRequest } from 'fastify';
import { sql } from 'drizzle-orm';
import type { DbRunner } from '../db.js';
import { rowsOf } from '../db.js';
import { HttpError } from '../http-error.js';
import { SESSION_REVOKED, sessionAlive } from './auth.js';
import { isLegalPending } from './legal.js';

declare module 'fastify' {
  interface FastifyRequest {
    tenant?: { tenantId: string; role: TenantRole };
  }
}

/** 민감 권한의 'MFA 신선' 한도(D-024 [제안] 5분) */
export const MFA_FRESH_SEC = 5 * 60;
/** 서버 간 시계 차이 허용. mfa_at이 이보다 미래면 신선하지 않은 것으로 본다(미래 값은 'now − mfa_at'을 음수로 만들어 신선도를 끝없이 늘린다). */
export const MFA_CLOCK_SKEW_SEC = 60;

export function isMfaFresh(mfaAt: number | null | undefined, nowMs: number): boolean {
  if (mfaAt == null) return false;
  const age = Math.floor(nowMs / 1000) - mfaAt;
  return age >= -MFA_CLOCK_SKEW_SEC && age <= MFA_FRESH_SEC;
}

/** now: 약관 시행 판정 시각(기본 실제 시각). 호출부는 db만 넘긴다 */
export function requireTenant(db: DbRunner, now: () => number = Date.now) {
  return async (req: FastifyRequest) => {
    const a = req.auth;
    if (!a) throw new HttpError(401, 'unauthorized', '로그인이 필요합니다.');
    if (!a.tid) throw new HttpError(403, 'tenant_required', '조직을 먼저 선택해 주세요.');
    const { alive, rows, legalPending } = await db.user(a.sub, async (tx) => {
      if (!(await sessionAlive(tx, a.sid))) return { alive: false, rows: [], legalPending: false };
      const rows = rowsOf<{ role: TenantRole }>(
        await tx.execute(sql`select role::text as role from app.membership
                              where tenant_id = ${a.tid} and user_id = ${a.sub} and status = 'active'`),
      );
      return {
        alive: true,
        rows,
        legalPending: rows.length > 0 && (await isLegalPending(tx, a.sub, new Date(now()).toISOString())),
      };
    });
    if (!alive) throw SESSION_REVOKED();
    if (!rows[0]) throw new HttpError(403, 'not_member', '이 조직의 구성원이 아닙니다.');
    // 약관·처리방침·위탁 동의(재동의) 전에는 조직 업무 API를 막는다(FN-070). 화면은 이 코드를 받으면 내 정보를 다시 받아 동의 화면을 띄운다
    if (legalPending)
      throw new HttpError(403, 'legal_pending', '약관·개인정보 처리방침·처리 위탁에 동의한 뒤 이용할 수 있습니다.');
    req.tenant = { tenantId: a.tid, role: rows[0].role };
  };
}

/** 권한 판정. 거부면 403(MFA가 필요하면 mfa_required — 화면이 step-up을 띄운다). */
export function permit(req: FastifyRequest, permission: string, nowMs: number): void {
  const mfaAt = req.auth?.mfa_at;
  const mfaFresh = isMfaFresh(mfaAt, nowMs);
  const d = authorizeRole({ role: req.tenant!.role, permission, mfaFresh });
  if (!d.allowed)
    throw d.reason === 'mfa_required'
      ? new HttpError(403, 'mfa_required', '2단계 인증을 다시 확인해 주세요.')
      : new HttpError(403, 'forbidden', '권한이 없습니다.');
}
