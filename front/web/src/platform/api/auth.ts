// 인증 API(TASK-024). access 토큰은 메모리(zustand)에만, refresh 토큰은 서버가 심는 __Host-rt httpOnly 쿠키(JS가 못 읽음).
// 로그인·refresh 같은 토큰 발급 호출은 401 재시도 래퍼(api)를 거치지 않는다.
import { ApiError } from './client';

export type TenantRole = 'owner' | 'admin' | 'team_lead' | 'planner' | 'assistant';
export interface Membership {
  tenantId: string;
  tenantName: string;
  kind: string;
  role: TenantRole;
}
export interface SecurityStatus {
  totpEnabled: boolean;
  keySetupDoneAt: string | null;
  /** 이 세션에 연결된 기기(access 토큰의 dev). 민감 읽기는 이게 있어야 한다 */
  sessionDeviceId: string | null;
  /** 마지막 2단계 인증 시각(초). 민감 읽기는 5분 안이어야 한다 */
  mfaAt: number | null;
}
export interface Me {
  /** phone: 본인 연락처(옛 응답·시험 데이터에는 없을 수 있다) */
  user: { id: string; email: string; name: string; phone?: string | null };
  activeTenantId: string | null;
  memberships: Membership[];
  security: SecurityStatus;
  /** 시행 중 약관류 문서에 동의(재동의)가 필요(FN-070). 있으면 앱 대신 동의 화면 */
  legalPending?: boolean;
}
export interface TokenResponse {
  accessToken: string;
  expiresIn: number;
}
export interface DeviceInfo {
  id: string;
  generation: number;
  alg: string;
  platform: string;
  label: string | null;
  status: string;
}
export type LoginResponse = TokenResponse | { mfaRequired: true; mfaToken: string };
/** 소셜 로그인 업체(서버 adapters/oauth OAUTH_PROVIDERS) */
export type OAuthProvider = 'naver' | 'kakao' | 'google' | 'apple';
/** 연동이 없으면 가입 화면을 채울 정보. emailTaken 이면 그 이메일 계정으로 로그인한 뒤 연동하게 안내한다 */
export interface OAuthSignupInfo {
  signupRequired: true;
  signupToken: string;
  email: string | null;
  name: string | null;
  emailTaken: boolean;
}
export type OAuthLoginResponse = LoginResponse | OAuthSignupInfo;
export interface OAuthIdentity {
  provider: OAuthProvider;
  email: string | null;
  linkedAt: string;
}
type OAuthCallback = { code: string; state: string };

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
    signup: (b: { email: string; password: string; name: string; oauthToken?: string }) =>
      call<{ userId: string; tenantId: string }>('/auth/signup', { body: b }),
    /** 조직 만들기 가입: 가입자 = 대표자, 조직 코드가 생긴다 */
    signupOrg: (b: { email: string; password: string; name: string; orgName: string; oauthToken?: string }) =>
      call<{ userId: string; tenantId: string; joinCode: string }>('/auth/signup/org', { body: b }),
    /** 조직 참여 가입: 승인 대기로만 들어간다 */
    signupJoin: (b: {
      email: string;
      password: string;
      name: string;
      code: string;
      teamId?: string | null;
      parentUserId?: string | null;
      oauthToken?: string;
    }) => call<{ userId: string; tenantId: string }>('/auth/signup/join', { body: b }),
    login: (b: { email: string; password: string }) => call<LoginResponse>('/auth/login', { body: b }),
    loginMfa: (b: { mfaToken: string; code?: string; recoveryCode?: string }) =>
      call<TokenResponse>('/auth/login/mfa', { body: b }),
    refresh: () => call<TokenResponse & { userId: string; activeTenantId: string | null }>('/auth/refresh'),
    /** 소셜 로그인: 켜진 업체, 업체로 갈 주소(로그인·연동), 돌아온 code·state 로 마치기, 연동 목록·해제 */
    oauthProviders: () => call<{ providers: OAuthProvider[] }>('/auth/oauth/providers', { method: 'GET' }),
    oauthStart: (p: OAuthProvider) => call<{ url: string }>(`/auth/oauth/${p}/start`),
    oauthLinkStart: (token: string, p: OAuthProvider) =>
      call<{ url: string }>(`/auth/oauth/${p}/link/start`, { token }),
    oauthLogin: (p: OAuthProvider, b: OAuthCallback) => call<OAuthLoginResponse>(`/auth/oauth/${p}/login`, { body: b }),
    oauthLink: (token: string, p: OAuthProvider, b: OAuthCallback) =>
      call<null>(`/auth/oauth/${p}/link`, { token, body: b }),
    oauthIdentities: (token: string) =>
      call<{ items: OAuthIdentity[] }>('/auth/oauth/identities', { method: 'GET', token }),
    oauthUnlink: (token: string, p: OAuthProvider) =>
      call<null>(`/auth/oauth/identities/${p}`, { method: 'DELETE', token }),
    logout: () => call<null>('/auth/logout'),
    me: (token: string) => call<Me>('/me', { method: 'GET', token }),
    switchTenant: (token: string, tenantId: string) =>
      call<TokenResponse>('/me/active-tenant', { token, body: { tenantId } }),
    acceptInvitation: (token: string, invite: string) =>
      call<{ tenantId: string }>('/auth/invitations/accept', { token, body: { token: invite } }),
    resetRequest: (email: string) => call<null>('/auth/password-reset/request', { body: { email } }),
    resetConfirm: (token: string, password: string) =>
      call<null>('/auth/password-reset/confirm', { body: { token, password } }),
    totpSetup: (token: string) => call<{ secret: string; otpauthUri: string }>('/auth/totp/setup', { token }),
    totpConfirm: (token: string, code: string) =>
      call<{ recoveryCodes: string[] }>('/auth/totp/confirm', { token, body: { code } }),
    totpVerify: (token: string, code: string) => call<TokenResponse>('/auth/totp/verify', { token, body: { code } }),
    devices: (token: string) => call<{ items: DeviceInfo[] }>('/devices', { method: 'GET', token }),
    registerFirstDevice: (
      token: string,
      b: { publicKey: string; alg: string; platform: 'browser' | 'pwa'; label?: string },
    ) => call<TokenResponse & { deviceId: string }>('/devices/first', { token, body: b }),
    useDevice: (token: string, deviceId: string) =>
      call<TokenResponse & { deviceId: string }>(`/devices/${deviceId}/use`, { token }),
    keySetupAck: (token: string) => call<{ keySetupDoneAt: string }>('/me/key-setup-ack', { token }),
  };
}
export type AuthApi = ReturnType<typeof createAuthApi>;
