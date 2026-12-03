import { postJson } from '../../platform/api';

export interface Operator {
  id: string;
  email: string;
  name: string;
}

export const setupPassword = (token: string, password: string) =>
  postJson<{ otpauthUri: string }>('/v1/setup/password', { token, password });
export interface Session {
  accessToken: string;
  expiresIn: number;
  operator: Operator;
}
/** 설정을 마치면 서버가 바로 세션을 준다(같은 코드로 다시 로그인하지 않게) */
export const setupConfirm = (token: string, code: string) =>
  postJson<{ ok: true } & Session>('/v1/setup/confirm', { token, code });
export const login = (email: string, password: string) =>
  postJson<{ mfaToken: string }>('/v1/login', { email, password });
export const loginMfa = (mfaToken: string, code: string) => postJson<Session>('/v1/login/mfa', { mfaToken, code });
