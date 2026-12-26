// 소셜 로그인 업체(네이버·카카오·구글·Apple) OAuth 2.0 authorization code 흐름. 서버가 client secret 으로 코드를 바꾸고
// 프로필을 한 번 읽은 뒤 업체 토큰은 버린다(저장하지 않는다). 요청·응답 원문을 로그·오류에 싣지 않는다.
import { createPrivateKey, sign, type KeyObject } from 'node:crypto';

export const OAUTH_PROVIDERS = ['naver', 'kakao', 'google', 'apple'] as const;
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

const SPECS: Record<Exclude<OAuthProviderId, 'apple'>, Spec> = {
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
    id: Exclude<OAuthProviderId, 'apple'>,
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

  private json(url: string, init: RequestInit): Promise<unknown> {
    return fetchJson(this.fetchImpl, url, init, this.opts.timeoutMs);
  }
}

async function fetchJson(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs = 10_000,
): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw new OAuthError(e instanceof Error && e.name === 'TimeoutError' ? 'timeout' : 'http');
  }
  if (!res.ok) throw new OAuthError('http');
  return res.json().catch(() => {
    throw new OAuthError('http');
  });
}

const APPLE = 'https://appleid.apple.com';

/** Apple 개인 키(.p8, PKCS#8 PEM). 환경 변수에 한 줄로 넣느라 줄바꿈을 글자 \\n 으로 적었으면 되돌린다. P-256 이 아니면 null */
export function parseApplePrivateKey(pem: string): KeyObject | null {
  try {
    const k = createPrivateKey(pem.includes('\\n') ? pem.replaceAll('\\n', '\n') : pem);
    return k.asymmetricKeyType === 'ec' && k.asymmetricKeyDetails?.namedCurve === 'prime256v1' ? k : null;
  } catch {
    return null;
  }
}

/**
 * Apple 로그인. 다른 업체와 세 가지가 다르다.
 *  · 돌아올 때 form_post(교차 사이트 POST)라 웹 화면이 받지 못한다 — 돌아올 주소는 API 의 중계 라우트이고, 거기서 웹 콜백으로 넘긴다
 *  · client secret 은 개인 키로 서명한 ES256 JWT 를 요청마다 새로 만든다(5분)
 *  · 프로필 API 가 없어 토큰 응답의 id_token 을 읽는다. 우리 client secret 으로 Apple 토큰 주소에서 TLS 로 직접 받은 값이라
 *    서명 대신 발급자·대상·만료만 확인한다. 이름은 첫 동의 때 form 으로만 오므로 받지 않는다(가입 화면에서 적는다)
 */
export class AppleOAuthProvider implements OAuthProvider {
  private readonly key: KeyObject;
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly opts: {
      /** Services ID(웹용 식별자) */
      clientId: string;
      teamId: string;
      keyId: string;
      privateKey: string;
      fetchImpl?: typeof fetch;
      timeoutMs?: number;
      nowSec?: () => number;
    },
  ) {
    const key = parseApplePrivateKey(opts.privateKey);
    if (!key) throw new Error('Apple 개인 키가 P-256 PKCS#8 PEM 이 아니다');
    this.key = key;
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  private now() {
    return this.opts.nowSec?.() ?? Math.floor(Date.now() / 1000);
  }

  authorizeUrl({ state, redirectUri }: { state: string; redirectUri: string }): string {
    const u = new URL(`${APPLE}/auth/authorize`);
    const q = u.searchParams;
    q.set('response_type', 'code');
    // 이메일을 받으려면 scope 가 필요하고, scope 가 있으면 Apple 은 form_post 만 허용한다
    q.set('response_mode', 'form_post');
    q.set('client_id', this.opts.clientId);
    q.set('redirect_uri', redirectUri);
    q.set('state', state);
    q.set('scope', 'name email');
    return u.toString();
  }

  /** client secret(ES256 JWT, kid·iss=팀·sub=Services ID·aud=Apple) */
  clientSecret(): string {
    const b = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const iat = this.now();
    const head = `${b({ alg: 'ES256', kid: this.opts.keyId })}.${b({ iss: this.opts.teamId, iat, exp: iat + 300, aud: APPLE, sub: this.opts.clientId })}`;
    const sig = sign('sha256', Buffer.from(head), { key: this.key, dsaEncoding: 'ieee-p1363' });
    return `${head}.${sig.toString('base64url')}`;
  }

  async profile({ code, redirectUri }: { code: string; state: string; redirectUri: string }) {
    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: this.opts.clientId,
      client_secret: this.clientSecret(),
      code,
      redirect_uri: redirectUri,
    });
    const tok = obj(
      await fetchJson(
        this.fetchImpl,
        `${APPLE}/auth/token`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' },
          body: form.toString(),
        },
        this.opts.timeoutMs,
      ),
    );
    const idToken = str(tok?.id_token, 8192);
    if (!idToken) throw new OAuthError('http');
    const c = obj(jwtPayload(idToken));
    const id = subject(c?.sub);
    const exp = c?.exp;
    if (!c || !id || c.iss !== APPLE || c.aud !== this.opts.clientId || typeof exp !== 'number' || exp <= this.now())
      throw new OAuthError('profile');
    // 확인 여부는 문자열("true")로도 온다
    const verified = c.email_verified === true || c.email_verified === 'true';
    return { subject: id, email: verified ? email(c.email) : null, name: null };
  }
}

function jwtPayload(token: string): unknown {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}
