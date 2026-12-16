// Fastify 앱 조립(TASK-014). 서버 프로세스 시작(listen)·DB 풀은 server.ts / TASK-015 이후.
// - /v1 접두사(E6), zod 검증·응답 직렬화(응답 스키마 = 내보내는 필드 허용 목록), OpenAPI 자동 생성
// - 요청 id는 서버가 만든다(들어온 x-request-id는 믿지 않는다 — 로그 위조 방지), 응답 헤더로 돌려준다
import { randomUUID } from 'node:crypto';
import { BlockList, isIP } from 'node:net';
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
import { claimPartyRoutes } from './modules/claim-parties/index.js';
import { claimRoutes } from './modules/claims/routes.js';
import { consentRoutes } from './modules/consents/routes.js';
import { customerRecordRoutes } from './modules/customer-records/routes.js';
import { salesRoutes } from './modules/sales/routes.js';
import { profileRoutes } from './modules/profile/routes.js';
import { pushRoutes } from './modules/push/routes.js';
import { couponRoutes } from './modules/coupons/index.js';
import { customerRoutes } from './modules/customers/routes.js';
import { deviceEnrollmentRoutes } from './modules/devices/enrollment.js';
import { deviceRoutes } from './modules/devices/routes.js';
import { keyLossRoutes } from './modules/devices/loss.js';
import { fileRoutes } from './modules/files/routes.js';
import { sensitiveRoutes } from './modules/sensitive';
import { insurerRoutes } from './modules/insurers/routes.js';
import { referenceSearchRoutes } from './modules/reference-search/routes.js';
import { deliveryRoutes } from './modules/delivery/index.js';
import { legalRoutes } from './modules/legal/index.js';
import { memberRoutes } from './modules/members/routes.js';
import { organizationRoutes } from './modules/organization/index.js';
import { signingRoutes } from './modules/signing/routes.js';
import { tenantRoutes } from './modules/tenants/routes.js';
import { unclaimedRoutes } from './modules/unclaimed/index.js';
import { healthRoutes } from './routes/health.js';
import { API_VERSION } from './version.js';

export interface BuildAppOptions {
  logger?: FastifyServerOptions['logger'];
  /** 인증 의존성(DB·키·메일). 없으면 인증 경로를 등록하지 않는다(health만 — 문서 생성·단위 테스트용) */
  auth?: AuthDeps;
  /** X-Forwarded-For 를 믿을 프록시 CIDR(config BZ_TRUST_PROXY_CIDRS). 비우면 믿지 않는다(R45) */
  trustProxyCidrs?: readonly string[];
}

export async function buildApp(opts: BuildAppOptions = {}) {
  const app = Fastify({
    logger: opts.logger ?? false,
    genReqId: () => randomUUID(),
    requestIdHeader: false,
    bodyLimit: 1024 * 1024,
    // req.ip 의 유일한 출처(R45): 이 대역에서 온 연결만 XFF 를 따른다. 오른쪽부터 신뢰 대역이 아닌 첫 주소가 req.ip 다
    trustProxy: opts.trustProxyCidrs?.length ? [...opts.trustProxyCidrs] : false,
  }).withTypeProvider<ZodTypeProvider>();

  // 클라이언트 IP 확정(R45): req.ip 는 이 훅이 정한 값 하나만 쓴다(감사·세션·재설정·대면 서명·속도 제한).
  // - 신뢰 프록시가 넘긴 XFF 를 따른 값이 IP 가 아니면(쓰레기 헤더) 연결 주소로 대체한다(inet 캐스트 500 방지, P2)
  // - IPv4-mapped(::ffff:a.b.c.d)는 IPv4 로 맞춘다(같은 클라이언트가 두 속도 제한 키로 갈리지 않게)
  // - 신뢰 프록시가 아닌 상대가 XFF 를 보내면 무시하고 표식만 남긴다(주소·헤더 값은 로그에 남기지 않는다, P1)
  // req.hostname·req.protocol 은 X-Forwarded-Host·Proto 의 영향을 받으므로 쓰지 않는다. 링크·Origin 은 config 값(BZ_WEB_BASE_URL·
  // BZ_ALLOWED_ORIGINS)을 쓴다(P3, eslint no-restricted-properties)
  const trusted = new BlockList();
  for (const c of opts.trustProxyCidrs ?? []) {
    const [a, n] = c.split('/') as [string, string];
    trusted.addSubnet(a, Number(n), isIP(a) === 6 ? 'ipv6' : 'ipv4');
  }
  const unmap = (a: string) => (/^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(a) ? a.slice(7) : a);
  const isTrusted = (a: string) => {
    const x = unmap(a);
    const v = isIP(x);
    return v !== 0 && trusted.check(x, v === 6 ? 'ipv6' : 'ipv4');
  };
  app.addHook('onRequest', async (req) => {
    const remote = unmap(req.socket.remoteAddress ?? '');
    const viaXff = req.headers['x-forwarded-for'] !== undefined;
    let ip = unmap(req.ip);
    if (viaXff && !isTrusted(remote))
      req.log.warn({ untrustedXff: true }, 'x-forwarded-for from untrusted peer ignored');
    if (isIP(ip) === 0) {
      req.log.warn({ badForwardedIp: true }, 'forwarded client ip is not an ip address; using peer address');
      ip = remote;
    }
    if (ip !== req.ip) Object.defineProperty(req, 'ip', { value: ip, configurable: true });
  });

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
      info: { title: 'INZENT API', version: API_VERSION },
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
        await v1.register(salesRoutes(opts.auth));
        await v1.register(profileRoutes(opts.auth));
        await v1.register(pushRoutes(opts.auth));
        await v1.register(deviceRoutes(opts.auth));
        await v1.register(deviceEnrollmentRoutes(opts.auth));
        await v1.register(keyLossRoutes(opts.auth));
        await v1.register(sensitiveRoutes(opts.auth));
        await v1.register(fileRoutes(opts.auth));
        await v1.register(claimFileRoutes(opts.auth));
        await v1.register(claimPartyRoutes(opts.auth));
        await v1.register(consentRoutes(opts.auth));
        await v1.register(signingRoutes(opts.auth));
        await v1.register(unclaimedRoutes(opts.auth));
        await v1.register(couponRoutes(opts.auth));
        await v1.register(memberRoutes(opts.auth));
        await v1.register(organizationRoutes(opts.auth));
        await v1.register(insurerRoutes(opts.auth));
        await v1.register(referenceSearchRoutes(opts.auth));
        await v1.register(legalRoutes(opts.auth));
      }
      // 플러그인 자리(TASK-016~017·033): tenant(withTenant 주입), audit(아웃박스), mfa_at 문지기
    },
    { prefix: '/v1' },
  );
  return app;
}

export type App = Awaited<ReturnType<typeof buildApp>>;
