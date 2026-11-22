// 데이터 키(DEK) 제출 공통(민감 필드·파일·서명 획이 같이 쓴다). DEK 원문은 서버에 오지 않는다 —
// 브라우저가 만든 DEK id·세대와 '소유자 active 기기마다 HPKE로 래핑한 본'만 받는다. 래핑 규칙은 DB(0003)가 강제한다
// (DEK = 소유자의 현재 세대, 래핑 대상 = 그 세대 active 기기, 커밋 시점에 active 기기 전부를 덮어야 함).
import type { FastifyRequest } from 'fastify';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { fromB64url } from './auth/crypto.js';
import { HttpError } from './plugins/auth.js';
import type { Tx } from './db.js';

export const B64 = z
  .string()
  .regex(/^[A-Za-z0-9_-]+$/)
  .max(200_000);

export const DataKeyBundle = z.object({
  id: z.uuid(),
  generation: z.number().int().positive(),
  wraps: z
    .array(z.object({ deviceKeyId: z.uuid(), alg: z.string(), enc: B64, wrappedDek: B64 }))
    .min(1)
    .max(10),
});
export type DataKeyBundle = z.infer<typeof DataKeyBundle>;

export async function insertDataKey(tx: Tx, req: FastifyRequest, ownerUserId: string, k: DataKeyBundle): Promise<void> {
  const createdBy = req.tenant!.role === 'assistant' ? 'assistant_device' : 'planner_device';
  await tx.execute(sql`insert into app.data_key (id, tenant_id, owner_user_id, generation, created_by)
                       values (${k.id}, ${req.tenant!.tenantId}, ${ownerUserId}, ${k.generation}, ${createdBy})`);
  for (const w of k.wraps)
    await tx.execute(sql`insert into app.data_key_wrap (data_key_id, device_key_id, alg, enc, wrapped_dek)
                         values (${k.id}, ${w.deviceKeyId}, ${w.alg}, ${fromB64url(w.enc)}::bytea, ${fromB64url(w.wrappedDek)}::bytea)`);
}

const pg = (e: unknown) => (e as { cause?: { code?: string; message?: string } }).cause ?? {};

/** 분실 선언 유예·파기 중 거부(423). errors.ts도 매핑하지 않은 경로(서명 링크 발급 등)에서 같은 응답을 쓴다 */
export const keysLossPending = () =>
  new HttpError(
    423,
    'keys_loss_pending',
    '키 분실 선언이 진행 중이라 민감정보 저장·서명 링크 발급을 할 수 없습니다. 선언을 취소하거나 새 키를 설정해 주세요.',
  );

/** DEK·래핑 규칙 위반을 응답으로(DB 0003·0005 트리거 메시지 기준) */
export function mapKeyError(e: unknown): void {
  const c = pg(e);
  // 0017: 소유자 키가 분실 선언 유예·파기 중이면 기존 DEK로도 민감 필드·파일을 쓰지 못한다(N31 (a), 반박 검토 N4)
  if (c.code === 'P0001' && c.message?.includes('under loss declaration')) throw keysLossPending();
  if (c.code === 'P0001' && c.message?.includes('not wrapped'))
    throw new HttpError(
      409,
      'wraps_incomplete',
      '담당자의 모든 기기에 키를 래핑해야 합니다. 수신자 키를 다시 받아 주세요.',
    );
  if (
    c.code === 'P0001' &&
    (c.message?.includes('data key') || c.message?.includes('wrap target') || c.message?.includes('generation'))
  )
    throw new HttpError(409, 'bad_data_key', '암호화 키가 담당자의 현재 키가 아닙니다.');
}
