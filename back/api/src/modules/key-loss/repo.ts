// SQL만(0017 key_loss_* DEFINER 함수). tx를 첫 인자로 받고 PG 오류는 매핑하지 않는다(매핑은 service의 트랜잭션 경계).
import { sql } from 'drizzle-orm';
import { rowsOf, type Tx } from '../../db.js';

export interface GenerationRow {
  generation: number;
  status: 'active' | 'loss_pending' | 'shredding' | 'shredded';
  declaredAt: string | null;
  cooldownUntil: string | null;
  shreddedAt: string | null;
}

/** 본인(사용자 컨텍스트)의 가장 최근 세대 */
export async function latestGeneration(tx: Tx): Promise<GenerationRow | undefined> {
  return rowsOf<GenerationRow>(
    await tx.execute(sql`select generation, status, loss_declared_at::text as "declaredAt",
                                loss_cooldown_until::text as "cooldownUntil", shredded_at::text as "shreddedAt"
                           from app.key_generation where user_id = app.current_user_id() order by generation desc limit 1`),
  )[0];
}

/** 본인 메일 주소(사용자 컨텍스트, self_read) — 수신자로만 쓴다(본문에 넣지 않는다) */
export async function ownEmail(tx: Tx): Promise<string> {
  return rowsOf<{ email: string }>(
    await tx.execute(sql`select email::text as email from app.app_user where id = app.current_user_id()`),
  )[0]!.email;
}

/** 선언 링크 토큰 해시 저장(30분, 이전 미사용 선언 링크 무효). 사용자 컨텍스트 */
export async function requestLoss(tx: Tx, tokenHash: Uint8Array): Promise<string> {
  return rowsOf<{ e: string }>(await tx.execute(sql`select app.key_loss_request(${tokenHash}::bytea)::text as e`))[0]!
    .e;
}

/** 메일 링크로 선언(컨텍스트 없음): loss_pending + 24시간 유예, 취소 링크 토큰 해시 저장 */
export async function declareLoss(
  tx: Tx,
  tokenHash: Uint8Array,
  cancelTokenHash: Uint8Array,
): Promise<{ userId: string; cooldownUntil: string }> {
  return rowsOf<{ userId: string; cooldownUntil: string }>(
    await tx.execute(sql`select user_id as "userId", cooldown_until::text as "cooldownUntil"
                           from app.key_loss_declare(${tokenHash}::bytea, ${cancelTokenHash}::bytea)`),
  )[0]!;
}

/** 본인 세션에서 취소(사용자 컨텍스트) */
export async function cancelLoss(tx: Tx): Promise<void> {
  await tx.execute(sql`select app.key_loss_cancel()`);
}

/** 메일 취소 링크(컨텍스트 없음). 취소된 사용자 id */
export async function cancelLossByToken(tx: Tx, tokenHash: Uint8Array): Promise<string> {
  return rowsOf<{ u: string }>(
    await tx.execute(sql`select app.key_loss_cancel_by_token(${tokenHash}::bytea)::text as u`),
  )[0]!.u;
}
