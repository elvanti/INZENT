// 내부 작업자(운영자) 계정 발급·비활성화(0044). 실행 역할: 마이그레이터(소유자 구성원) — admin-api(bz_operator)는 계정을 만들거나 끄지 못한다.
// 발급: pending 계정 + 일회성 설정 토큰(원문은 이 출력에 한 번만, DB 에는 sha256). 운영자는 내부 도구에서 이 토큰으로 비밀번호·TOTP 를 등록한다.
// 이미 있는 계정에 다시 발급하면 비밀번호·TOTP 를 지우고 pending 으로 되돌린다(분실·교체). 비활성 계정은 다시 발급해야 쓸 수 있다.
import { newToken } from '@bozone/server-core';
import type { Sql } from '../sql.js';

export class OperatorError extends Error {
  override name = 'OperatorError';
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const SETUP_TOKEN_HOURS = 24;

export async function addOperator(
  db: Sql,
  input: { email: string; name: string },
): Promise<{ email: string; status: 'pending'; reset: boolean; setupToken: string; expiresInHours: number }> {
  if (!EMAIL.test(input.email)) throw new OperatorError('--email 형식이 아니다');
  if (!input.name.trim()) throw new OperatorError('--name 필요');
  const { raw, hash } = newToken();
  const r = await db.query<{ reset: boolean }>(
    `insert into app.operator_account (email, name, setup_token_hash, setup_expires_at)
       values ($1, $2, $3, now() + make_interval(hours => $4))
     on conflict (email) do update set name = excluded.name, status = 'pending', password_hash = null, totp_secret_enc = null,
       totp_last_step = null, setup_token_hash = excluded.setup_token_hash, setup_expires_at = excluded.setup_expires_at
     returning (xmax <> 0) as reset`,
    [input.email, input.name.trim(), hash, SETUP_TOKEN_HOURS],
  );
  await db.query(
    `insert into app.operator_event (operator_id, action, detail)
     select id, 'account.issue', jsonb_build_object('by', 'jobs', 'reset', $2::boolean) from app.operator_account where email = $1`,
    [input.email, r.rows[0]!.reset],
  );
  return {
    email: input.email,
    status: 'pending',
    reset: r.rows[0]!.reset,
    setupToken: raw,
    expiresInHours: SETUP_TOKEN_HOURS,
  };
}

export async function disableOperator(db: Sql, email: string): Promise<{ email: string; status: 'disabled' }> {
  const r = await db.query<{ id: string }>(
    `update app.operator_account set status = 'disabled', setup_token_hash = null, setup_expires_at = null
      where email = $1 returning id`,
    [email],
  );
  if (!r.rows[0]) throw new OperatorError(`운영자 ${email} 없음`);
  await db.query(
    `insert into app.operator_event (operator_id, action, detail) values ($1, 'account.disable', '{"by":"jobs"}')`,
    [r.rows[0].id],
  );
  return { email, status: 'disabled' };
}
