// 인증 API(TASK-024). access 토큰은 메모리(zustand)에만, refresh 토큰은 서버가 심는 __Host-rt httpOnly 쿠키(JS가 못 읽음).
// 로그인·refresh 같은 토큰 발급 호출은 401 재시도 래퍼(api)를 거치지 않는다.
import { ApiError } from './client';

export type TenantRole = 'owner' | 'admin' | 'planner' | 'assistant';
export interface Membership {
  tenantId: string;
  tenantName: string;
  kind: string;
  role: TenantRole;
}
export interface Me {
  user: { id: string; email: string; name: string };
  activeTenantId: string | null;
  memberships: Membership[];
}
export interface TokenResponse {
  accessToken: string;
  expiresIn: number;
}
export type LoginResponse = TokenResponse | { mfaRequired: true; mfaToken: string };

export interface AuthTransport {
  baseUrl: string;
  fetchImpl?: typeof fetch;
}

export function createAuthApi(t: AuthTransport) {
  const doFetch = t.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  async function call<T>(
    path: string,
    init: { method?: string; body?: unknown; token?: string | null } = {},
  ): Promise<T> {
    const headers = new Headers();
    if (init.body !== undefined) headers.set('content-type', 'application/json');
    if (init.token) headers.set('authorization', `Bearer ${init.token}`);
    const res = await doFetch(`${t.baseUrl}/v1${path}`, {
      method: init.method ?? 'POST',
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      credentials: 'include',
    });
    const text = await res.text();
    let body: unknown = null;
    if (text)
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    if (!res.ok) throw new ApiError(res.status, body);
    return body as T;
  }
  return {
    signup: (b: { email: string; password: string; name: string }) =>
      call<{ userId: string; tenantId: string }>('/auth/signup', { body: b }),
    login: (b: { email: string; password: string }) => call<LoginResponse>('/auth/login', { body: b }),
    loginMfa: (b: { mfaToken: string; code?: string; recoveryCode?: string }) =>
      call<TokenResponse>('/auth/login/mfa', { body: b }),
    refresh: () => call<TokenResponse>('/auth/refresh'),
    logout: () => call<null>('/auth/logout'),
    me: (token: string) => call<Me>('/me', { method: 'GET', token }),
    switchTenant: (token: string, tenantId: string) =>
      call<TokenResponse>('/me/active-tenant', { token, body: { tenantId } }),
    acceptInvitation: (token: string, invite: string) =>
      call<{ tenantId: string }>('/auth/invitations/accept', { token, body: { token: invite } }),
    resetRequest: (email: string) => call<null>('/auth/password-reset/request', { body: { email } }),
    resetConfirm: (token: string, password: string) =>
      call<null>('/auth/password-reset/confirm', { body: { token, password } }),
  };
}
export type AuthApi = ReturnType<typeof createAuthApi>;
