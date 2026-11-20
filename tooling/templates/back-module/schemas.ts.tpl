// zod 요청·응답 스키마(OpenAPI 원천). HTTP 모양만 두고 도메인 검증은 @bozone/shared engine에 맡긴다.
import { z } from 'zod';

export const __Name__Out = z.object({
  id: z.uuid(),
  updatedAt: z.string(),
});

export const __Name__Params = z.object({ id: z.uuid() });

export type __Name__Dto = z.infer<typeof __Name__Out>;
