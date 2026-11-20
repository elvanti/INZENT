import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { API_VERSION } from '../version.js';

export const HealthSchema = z.object({ status: z.literal('ok'), version: z.string() });

/** 업타임 체크용. DB 확인은 하지 않는다(DB 장애로 프로세스 재시작이 연쇄되지 않게, readiness는 TASK-090). */
export const healthRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/health',
    {
      schema: {
        operationId: 'getHealth',
        tags: ['system'],
        summary: '살아 있음 확인',
        response: { 200: HealthSchema },
      },
    },
    async () => ({ status: 'ok' as const, version: API_VERSION }),
  );
};
