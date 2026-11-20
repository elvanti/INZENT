// 토큰·해시 공통. 토큰 원문은 256bit 무작위(base64url), DB에는 sha256만.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const b64url = (b: Uint8Array): string => Buffer.from(b).toString('base64url');
export const fromB64url = (s: string): Buffer => Buffer.from(s, 'base64url');
export const sha256 = (b: Uint8Array | string): Buffer => createHash('sha256').update(b).digest();

/** 256bit 토큰: 원문(쿠키·링크에만)과 sha256(DB). */
export function newToken(): { raw: string; hash: Buffer } {
  const raw = b64url(randomBytes(32));
  return { raw, hash: sha256(raw) };
}
export const hashToken = (raw: string): Buffer => sha256(raw);

/** 백업 코드처럼 엔트로피가 낮은 값은 서버 페퍼 HMAC으로(DB만 새어서는 대입 공격 불가). */
export const pepperHash = (pepper: Uint8Array, value: string): Buffer =>
  createHmac('sha256', pepper).update(value).digest();

export function safeEqual(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}
