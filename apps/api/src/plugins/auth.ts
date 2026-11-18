// access 토큰 검증 preHandler. Authorization: Bearer <jwt> 만 받는다(쿠키로 access를 받지 않음 → CSRF 면).
import type { FastifyRequest } from 'fastify';
import { verifyJwt, type AccessClaims } from '../auth/jwt.js';

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AccessClaims;
  }
}

export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function requireAccess(jwtSecret: Uint8Array, now: () => number) {
  return async (req: FastifyRequest) => {
    const h = req.headers.authorization ?? '';
    const m = /^Bearer ([A-Za-z0-9_\-.]+)$/.exec(h);
    const claims = m ? verifyJwt(jwtSecret, m[1]!, 'access', Math.floor(now() / 1000)) : null;
    if (!claims) throw new HttpError(401, 'unauthorized', '로그인이 필요합니다.');
    req.auth = claims;
  };
}
