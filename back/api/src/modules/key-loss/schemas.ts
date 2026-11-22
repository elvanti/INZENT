// zod 요청·응답 스키마(OpenAPI 원천). 메일 링크 토큰은 256bit base64url(43자).
import { z } from 'zod';

export const LinkToken = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });

export const KeyLossStatusOut = z.object({
  /** 가장 최근 키 세대. 키를 아직 설정하지 않았으면 null·none */
  generation: z.number().int().nullable(),
  status: z.enum(['none', 'active', 'loss_pending', 'shredding', 'shredded']),
  declaredAt: z.string().nullable(),
  /** 유예 끝(이때까지 취소 가능, 지나면 파기 잡이 처리한다) */
  cooldownUntil: z.string().nullable(),
  shreddedAt: z.string().nullable(),
});
export type KeyLossStatusDto = z.infer<typeof KeyLossStatusOut>;

export const KeyLossRequestOut = z.object({ expiresAt: z.string() });
export const KeyLossDeclareOut = z.object({ status: z.literal('loss_pending'), cooldownUntil: z.string() });
export const KeyLossCancelOut = z.object({ status: z.literal('active') });
