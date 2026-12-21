// access·MFA 대기 토큰(JWT HS256, @inzent/server-core signHs256·verifyHs256).
import { signHs256, verifyHs256 } from '@inzent/server-core';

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
/**
 * 소셜 로그인 요청(업체로 보내는 state). 같은 브라우저인지는 __Host-oauth 쿠키(원문)와 bnd(그 sha256)로 확인한다.
 * sub: 연동(link)이면 요청한 사용자, 로그인이면 빈 문자열
 */
export interface OAuthStateClaims {
  use: 'oauth_state';
  sub: string;
  prv: string;
  int: 'login' | 'link';
  /** 연동이면 요청한 세션(같은 세션에서만 마친다) */
  sid: string | null;
  bnd: string;
  iat: number;
  exp: number;
}
/** 연동 없는 소셜 계정으로 가입할 때: 업체가 확인한 계정. sub = 업체 안의 고유 번호. 가입하면 그 계정에 붙인다 */
export interface OAuthSignupClaims {
  use: 'oauth_signup';
  sub: string;
  prv: string;
  em: string | null;
  nm: string | null;
  iat: number;
  exp: number;
}
export type Claims = AccessClaims | MfaPendingClaims | OAuthStateClaims | OAuthSignupClaims;

export function signJwt(secret: Uint8Array, claims: Claims): string {
  return signHs256(secret, claims);
}

/** 서명·종류·만료를 확인한 클레임. 아니면 null(이유 구분 없음). */
export function verifyJwt<U extends Claims['use']>(
  secret: Uint8Array,
  token: string,
  use: U,
  nowSec: number,
): Extract<Claims, { use: U }> | null {
  return verifyHs256<Extract<Claims, { use: U }>>(secret, token, use, nowSec);
}
