// Fastify 앱 조립(TASK-014). 서버 프로세스 시작(listen)·DB 풀은 server.ts / TASK-015 이후.
// - /v1 접두사(E6), zod 검증·응답 직렬화(응답 스키마 = 내보내는 필드 허용 목록), OpenAPI 자동 생성
// - 요청 id는 서버가 만든다(들어온 x-request-id는 믿지 않는다 — 로그 위조 방지), 응답 헤더로 돌려준다
import { randomUUID } from 'node:crypto';
import swagger from '@fastify/swagger';
import Fastify, { type FastifyServerOptions } from 'fastify';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { AuthDeps } from './auth/config.js';
import { errorHandler, notFoundHandler } from './errors.js';
import { authRoutes } from './modules/auth/routes.js';
import { claimFileRoutes } from './modules/claim-files/routes.js';
import { claimRoutes } from './modules/claims/routes.js';
import { consentRoutes } from './modules/consents/routes.js';
import { customerRecordRoutes } from './modules/customer-records/routes.js';
import { customerRoutes } from './modules/customers/routes.js';
import { deviceEnrollmentRoutes } from './modules/devices/enrollment.js';
import { deviceRoutes } from './modules/devices/routes.js';
import { fileRoutes } from './modules/files/routes.js';
import { sensitiveRoutes } from './modules/sensitive';
import { insurerRoutes } from './modules/insurers/routes.js';
import { deliveryRoutes } from './modules/delivery/index.js';
import { keyLossRoutes } from './modules/key-loss/index.js';
import { memberRoutes } from './modules/members/routes.js';
import { signingRoutes } from './modules/signing/routes.js';
import { tenantRoutes } from './modules/tenants/routes.js';
import { healthRoutes } from './routes/health.js';
import { API_VERSION } from './version.js';

export interface BuildAppOptions {
  logger?: FastifyServerOptions['logger'];
  /** 인증 의존성(DB·키·메일). 없으면 인증 경로를 등록하지 않는다(health만 — 문서 생성·단위 테스트용) */
  auth?: AuthDeps;
}

export async function buildApp(opts: BuildAppOptions = {}) {
  const app = Fastify({
    logger: opts.logger ?? false,
    genReqId: () => randomUUID(),
    requestIdHeader: false,
    bodyLimit: 1024 * 1024,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler(notFoundHandler);
  app.addHook('onSend', async (req, reply) => {
    void reply.header('x-request-id', req.id);
  });

  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: { title: 'bozone API', version: API_VERSION },
    },
    transform: jsonSchemaTransform,
  });

  await app.register(
    async (v1) => {
      await v1.register(healthRoutes);
      if (opts.auth) {
        await v1.register(authRoutes(opts.auth), { prefix: '/auth' });
        await v1.register(tenantRoutes(opts.auth));
        await v1.register(customerRoutes(opts.auth));
        await v1.register(claimRoutes(opts.auth));
        await v1.register(deliveryRoutes(opts.auth));
        await v1.register(customerRecordRoutes(opts.auth));
        await v1.register(deviceRoutes(opts.auth));
        await v1.register(deviceEnrollmentRoutes(opts.auth));
        await v1.register(keyLossRoutes(opts.auth));
        await v1.register(sensitiveRoutes(opts.auth));
        await v1.register(fileRoutes(opts.auth));
        await v1.register(claimFileRoutes(opts.auth));
        await v1.register(consentRoutes(opts.auth));
        await v1.register(signingRoutes(opts.auth));
        await v1.register(memberRoutes(opts.auth));
        await v1.register(insurerRoutes(opts.auth));
      }
      // 플러그인 자리(TASK-016~017·033): tenant(withTenant 주입), audit(아웃박스), mfa_at 문지기
    },
    { prefix: '/v1' },
  );
  return app;
}

export type App = Awaited<ReturnType<typeof buildApp>>;
