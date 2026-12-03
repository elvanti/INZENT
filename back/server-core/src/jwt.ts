// JWT HS256(서명만, 암호화 없음). 알고리즘은 고정(헤더의 alg 를 믿지 않는다), 서명은 상수 시간 비교.
// 서비스마다 비밀 키가 다르다(api·admin-api) — 한쪽 토큰을 다른 쪽에서 쓰지 못한다. 클레임 형식은 각 서비스가 정한다.
import { createHmac } from 'node:crypto';
import { b64url, fromB64url, safeEqual } from './crypto.js';

const HEADER = b64url(Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));

export interface BaseClaims {
  /** 토큰 종류(access 를 MFA 대기 토큰으로 못 쓰게) */
  use: string;
  sub: string;
  iat: number;
  exp: number;
}

export function signHs256(secret: Uint8Array, claims: BaseClaims): string {
  const body = b64url(Buffer.from(JSON.stringify(claims)));
  const sig = createHmac('sha256', secret).update(`${HEADER}.${body}`).digest();
  return `${HEADER}.${body}.${b64url(sig)}`;
}

/** 서명·종류·만료·sub 를 확인한 클레임. 아니면 null(이유 구분 없음). */
export function verifyHs256<C extends BaseClaims>(
  secret: Uint8Array,
  token: string,
  use: string,
  nowSec: number,
): C | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== HEADER) return null;
  const expected = createHmac('sha256', secret).update(`${parts[0]}.${parts[1]}`).digest();
  if (!safeEqual(expected, fromB64url(parts[2]!))) return null;
  let c: BaseClaims;
  try {
    c = JSON.parse(fromB64url(parts[1]!).toString('utf8')) as BaseClaims;
  } catch {
    return null;
  }
  if (c.use !== use || typeof c.exp !== 'number' || c.exp <= nowSec || typeof c.sub !== 'string') return null;
  return c as C;
}
