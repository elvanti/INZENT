// access·MFA 대기 토큰(JWT HS256). 알고리즘은 고정(헤더의 alg를 믿지 않는다), 서명은 상수 시간 비교.
import { createHmac } from 'node:crypto';
import { b64url, fromB64url, safeEqual } from './crypto.js';

const HEADER = b64url(Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));

/** access 클레임(TASK-015): sub, sid, tid, dev, mfa_at, amr. use는 토큰 종류(access를 mfa 대기 토큰으로 못 쓰게). */
export interface AccessClaims {
  use: 'access';
  sub: string;
  sid: string;
  tid: string | null;
  dev: string | null;
  /** 마지막 MFA 시각(epoch 초). 민감 API 게이트(TASK-033)가 본다 */
  mfa_at: number | null;
  amr: string[];
  iat: number;
  exp: number;
}
export interface MfaPendingClaims {
  use: 'mfa';
  sub: string;
  /** 발급 시점 계정 행 표식(app_user.updated_at, DB 시계). 바뀌었으면(비밀번호 재설정 등) 토큰 무효 */
  uat: string | null;
  iat: number;
  exp: number;
}
export type Claims = AccessClaims | MfaPendingClaims;

export function signJwt(secret: Uint8Array, claims: Claims): string {
  const body = b64url(Buffer.from(JSON.stringify(claims)));
  const sig = createHmac('sha256', secret).update(`${HEADER}.${body}`).digest();
  return `${HEADER}.${body}.${b64url(sig)}`;
}

/** 서명·종류·만료를 확인한 클레임. 아니면 null(이유 구분 없음). */
export function verifyJwt<U extends Claims['use']>(
  secret: Uint8Array,
  token: string,
  use: U,
  nowSec: number,
): Extract<Claims, { use: U }> | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== HEADER) return null;
  const expected = createHmac('sha256', secret).update(`${parts[0]}.${parts[1]}`).digest();
  if (!safeEqual(expected, fromB64url(parts[2]!))) return null;
  let c: Claims;
  try {
    c = JSON.parse(fromB64url(parts[1]!).toString('utf8')) as Claims;
  } catch {
    return null;
  }
  if (c.use !== use || typeof c.exp !== 'number' || c.exp <= nowSec || typeof c.sub !== 'string') return null;
  return c as Extract<Claims, { use: U }>;
}
