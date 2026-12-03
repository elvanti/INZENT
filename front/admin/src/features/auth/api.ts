import { postJson } from '../../platform/api';

export interface Operator {
  id: string;
  email: string;
  name: string;
}

export const setupPassword = (token: string, password: string) =>
  postJson<{ otpauthUri: string }>('/v1/setup/password', { token, password });
export const setupConfirm = (token: string, code: string) =>
  postJson<{ ok: true }>('/v1/setup/confirm', { token, code });
export const login = (email: string, password: string) =>
  postJson<{ mfaToken: string }>('/v1/login', { email, password });
export const loginMfa = (mfaToken: string, code: string) =>
  postJson<{ accessToken: string; expiresIn: number; operator: Operator }>('/v1/login/mfa', { mfaToken, code });
