// 소셜 로그인 업체(네이버·카카오·구글) OAuth 2.0 authorization code 흐름. 서버가 client secret 으로 코드를 바꾸고
// 프로필을 한 번 읽은 뒤 업체 토큰은 버린다(저장하지 않는다). 요청·응답 원문을 로그·오류에 싣지 않는다.
export const OAUTH_PROVIDERS = ['naver', 'kakao', 'google'] as const;
export type OAuthProviderId = (typeof OAUTH_PROVIDERS)[number];

export interface OAuthProfile {
  /** 업체 안의 고유 번호(바뀌지 않는다). 이메일은 바뀔 수 있어 연동 기준으로 쓰지 않는다 */
  subject: string;
  /** 업체가 확인한 이메일만. 없으면 null */
  email: string | null;
  name: string | null;
}

export interface OAuthProvider {
  authorizeUrl(p: { state: string; redirectUri: string }): string;
  profile(p: { code: string; state: string; redirectUri: string }): Promise<OAuthProfile>;
}

/** 업체 호출 실패(이유만, 원문 없음) */
export class OAuthError extends Error {
  constructor(readonly reason: 'timeout' | 'http' | 'profile') {
    super(`oauth ${reason}`);
  }
}

interface Spec {
  authorize: string;
  token: string;
  profile: string;
  /** 동의 항목은 카카오·네이버는 업체 콘솔에서 정한다(여기서 scope 를 주면 콘솔과 어긋날 때 실패한다) */
  scope?: string;
  extra?: Record<string, string>;
  /** 네이버는 코드 교환에도 state 를 요구한다 */
  tokenState?: boolean;
  parse(j: unknown): OAuthProfile | null;
}

type J = Record<string, unknown> | undefined;
const obj = (v: unknown): J => (v && typeof v === 'object' ? (v as Record<string, unknown>) : undefined);
const str = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null;
const email = (v: unknown): string | null => {
  const s = str(v, 254);
  return s && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s.toLowerCase() : null;
};
const name = (v: unknown): string | null => str(v, 50);
const subject = (v: unknown): string | null =>
  typeof v === 'number' && Number.isSafeInteger(v) ? String(v) : str(v, 255);

const SPECS: Record<OAuthProviderId, Spec> = {
  naver: {
    authorize: 'https://nid.naver.com/oauth2.0/authorize',
    token: 'https://nid.naver.com/oauth2.0/token',
    profile: 'https://openapi.naver.com/v1/nid/me',
    tokenState: true,
    parse(j) {
      const r = obj(obj(j)?.response);
      const id = subject(r?.id);
      return obj(j)?.resultcode === '00' && id ? { subject: id, email: email(r?.email), name: name(r?.name) } : null;
    },
  },
  kakao: {
    authorize: 'https://kauth.kakao.com/oauth/authorize',
    token: 'https://kauth.kakao.com/oauth/token',
    profile: 'https://kapi.kakao.com/v2/user/me',
    parse(j) {
      const id = subject(obj(j)?.id);
      const a = obj(obj(j)?.kakao_account);
      const verified = a?.is_email_valid === true && a?.is_email_verified === true;
      return id
        ? {
            subject: id,
            email: verified ? email(a?.email) : null,
            name: name(a?.name) ?? name(obj(a?.profile)?.nickname),
          }
        : null;
    },
  },
  google: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    profile: 'https://openidconnect.googleapis.com/v1/userinfo',
    scope: 'openid email profile',
    extra: { prompt: 'select_account' },
    parse(j) {
      const o = obj(j);
      const id = subject(o?.sub);
      return id
        ? { subject: id, email: o?.email_verified === true ? email(o?.email) : null, name: name(o?.name) }
        : null;
    },
  },
};

export class HttpOAuthProvider implements OAuthProvider {
  private readonly spec: Spec;
  private readonly fetchImpl: typeof fetch;

  constructor(
    id: OAuthProviderId,
    private readonly opts: { clientId: string; clientSecret: string; fetchImpl?: typeof fetch; timeoutMs?: number },
  ) {
    this.spec = SPECS[id];
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  authorizeUrl({ state, redirectUri }: { state: string; redirectUri: string }): string {
    const u = new URL(this.spec.authorize);
    const q = u.searchParams;
    q.set('response_type', 'code');
    q.set('client_id', this.opts.clientId);
    q.set('redirect_uri', redirectUri);
    q.set('state', state);
    if (this.spec.scope) q.set('scope', this.spec.scope);
    for (const [k, v] of Object.entries(this.spec.extra ?? {})) q.set(k, v);
    return u.toString();
  }

  async profile({ code, state, redirectUri }: { code: string; state: string; redirectUri: string }) {
    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: this.opts.clientId,
      client_secret: this.opts.clientSecret,
      code,
      redirect_uri: redirectUri,
      ...(this.spec.tokenState ? { state } : {}),
    });
    const tok = obj(
      await this.json(this.spec.token, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' },
        body: form.toString(),
      }),
    );
    const access = str(tok?.access_token, 4096);
    if (!access) throw new OAuthError('http');
    const p = this.spec.parse(await this.json(this.spec.profile, { headers: { authorization: `Bearer ${access}` } }));
    if (!p) throw new OAuthError('profile');
    return p;
  }

  private async json(url: string, init: RequestInit): Promise<unknown> {
    let res: Response;
    try {
      res = await this.fetchImpl(url, { ...init, signal: AbortSignal.timeout(this.opts.timeoutMs ?? 10_000) });
    } catch (e) {
      throw new OAuthError(e instanceof Error && e.name === 'TimeoutError' ? 'timeout' : 'http');
    }
    if (!res.ok) throw new OAuthError('http');
    return res.json().catch(() => {
      throw new OAuthError('http');
    });
  }
}
