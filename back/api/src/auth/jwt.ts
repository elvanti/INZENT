// access·MFA 대기 토큰(JWT HS256, @bozone/server-core signHs256·verifyHs256).
import { signHs256, verifyHs256 } from '@bozone/server-core';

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
