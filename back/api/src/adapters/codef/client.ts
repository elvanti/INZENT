// 코드에프(CODEF) 호출 어댑터. 요청 본문에는 주민번호·인증 정보가 실리므로 본문·토큰·클라이언트 비밀·응답 본문은
// 로그와 오류 문구에 싣지 않는다(오류는 이유 하나만).
import { createPublicKey } from 'node:crypto';

/**
 * 이 서비스 CODEF 계정의 RSA 공개키(마이페이지 키 관리의 public_key, 데모·정식 공용). 비밀이 아니라 저장소에 둔다.
 * BZ_CODEF_PUBLIC_KEY 가 없거나 RSA 공개키로 읽히지 않으면 이 값을 쓴다(2026-12-09: 스테이징 env 값이 잘려 조회가 꺼졌다)
 */
export const CODEF_PUBLIC_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAvAU1m/KvUEaVsQXF12/XxGVqcopx4cGPPNRm5Y/5+q5BePdO05fXkjoYRl97w3eI4I5ycnz0oBwAwuCq1MiR+4/5UettbYkRVbXwIgJs5g/53fJWwcueZDv+osEd8D5NVRkEdvBtE6yDv58U+vd0mKZt8DMWu/0vAmbQEqzK91BaGsiP2MaQvqMxLw1Pp5Ih1xpUSXeWVLtLcQwc+z+0kxSFlnBkg37rwFSo8Vm4KjoLkiYxIxlNUY/xyGemWwg3/MvbWvaN4yrQOodLZnBiUHPjDJ/GD8o9z+j2ymnudMpgTHZ4KLt07MnWzM1zVDtyBilojteqpKo156jpntLhDwIDAQAB';

/**
 * 서버 env 의 CODEF 공개키를 브라우저가 읽는 SPKI base64 로 바꾼다. 붙여 넣을 때 섞이는 PEM 머리줄·줄바꿈(글자 그대로의 \\n 포함)·
 * 따옴표를 걷고, PKCS#1(RSAPublicKey)도 받는다. RSA 공개키가 아니면 null(미청구 조회를 끈다)
 */
export function codefPublicKeySpki(raw: string): string | null {
  const b64 = raw
    .replace(/-----(BEGIN|END) [A-Z ]+-----/g, '')
    .replace(/\\[nr]/g, '')
    .replace(/["'\s]/g, '');
  const der = Buffer.from(b64, 'base64');
  for (const type of ['spki', 'pkcs1'] as const) {
    try {
      const k = createPublicKey({ key: der, format: 'der', type });
      if (k.asymmetricKeyType === 'rsa') return k.export({ format: 'der', type: 'spki' }).toString('base64');
    } catch {
      // 다음 형식으로
    }
  }
  return null;
}

/** 고객 링크가 부르는 조회. car·carInfo·carFee 는 보험다모아 자동차보험(소유자동차·자동차보험정보·보험료계산) */
export type CodefApi = 'medical' | 'insurance' | 'register' | 'car' | 'carInfo' | 'carFee';
/** 서버만 부르는 것: 보험다모아 세션(본인인증 없음, 과금 없음). 소유자동차 1차 요청 앞에 붙인다 */
export type CodefCall = CodefApi | 'damoaSession';
export interface CodefResult {
  code: string;
  message: string;
  extraMessage: string;
  data: unknown;
}
export interface CodefClient {
  /** 요청 본문의 비밀번호·주민번호 등을 감쌀 RSA 공개키(base64 DER) */
  readonly publicKey: string;
  call(api: CodefCall, body: Record<string, unknown>): Promise<CodefResult>;
}

export class CodefError extends Error {
  constructor(readonly reason: 'auth' | 'http' | 'format' | 'timeout') {
    super(`codef error: ${reason}`);
  }
}

const PATHS: Record<CodefCall, string> = {
  medical: '/v1/kr/public/hw/hira-list/my-medical-information',
  insurance: '/v1/kr/insurance/0001/credit4u/contract-info',
  register: '/v1/kr/insurance/0001/credit4u/register',
  // 보험다모아(CODEF 개발가이드 2026-08-24). 소유자동차 경로의 maycar 는 CODEF 쪽 철자 그대로다
  damoaSession: '/v1/kr/insurance/0003/damoa/session',
  car: '/v1/kr/insurance/0003/damoa/maycar-list-info',
  carInfo: '/v1/kr/insurance/0003/damoa/car-insurance-info',
  carFee: '/v1/kr/insurance/0003/damoa/insurance-fee',
};
const BASES = { demo: 'https://development.codef.io', prod: 'https://api.codef.io' } as const;
const TOKEN_URL = 'https://oauth.codef.io/oauth/token';
// 만료 직전에 쓰다 401 이 나지 않게 1분 일찍 새로 받는다
const EARLY_MS = 60_000;

export class HttpCodefClient implements CodefClient {
  readonly publicKey: string;
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly base: string;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private token?: { value: string; expiresAt: number };
  private pending?: Promise<string>;

  constructor(opts: {
    clientId: string;
    clientSecret: string;
    env: 'demo' | 'prod';
    publicKey: string;
    fetchImpl?: typeof fetch;
    now?: () => number;
    timeoutMs?: number;
  }) {
    this.clientId = opts.clientId;
    this.clientSecret = opts.clientSecret;
    this.base = BASES[opts.env];
    this.publicKey = opts.publicKey;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.now = opts.now ?? Date.now;
    // 보험다보여·심평원 조회는 업체 쪽 수집이 길다
    this.timeoutMs = opts.timeoutMs ?? 300_000;
  }

  private async send(url: string, init: RequestInit, httpReason: 'auth' | 'http'): Promise<Response> {
    let res: Response;
    try {
      res = await this.fetchImpl(url, { ...init, signal: AbortSignal.timeout(this.timeoutMs) });
    } catch (e) {
      throw new CodefError(e instanceof Error && e.name === 'TimeoutError' ? 'timeout' : httpReason);
    }
    if (!res.ok) throw new CodefError(httpReason);
    return res;
  }

  private accessToken(): Promise<string> {
    if (this.token && this.now() < this.token.expiresAt) return Promise.resolve(this.token.value);
    // 동시에 여러 호출이 와도 토큰은 한 번만 받는다
    this.pending ??= this.fetchToken().finally(() => {
      this.pending = undefined;
    });
    return this.pending;
  }

  private async fetchToken(): Promise<string> {
    const basic = Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64');
    const res = await this.send(
      TOKEN_URL,
      {
        method: 'POST',
        headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'grant_type=client_credentials&scope=read',
      },
      'auth',
    );
    let json: { access_token?: unknown; expires_in?: unknown };
    try {
      json = (await res.json()) as typeof json;
    } catch {
      throw new CodefError('auth');
    }
    if (typeof json.access_token !== 'string' || typeof json.expires_in !== 'number') throw new CodefError('auth');
    this.token = { value: json.access_token, expiresAt: this.now() + json.expires_in * 1000 - EARLY_MS };
    return json.access_token;
  }

  async call(api: CodefCall, body: Record<string, unknown>): Promise<CodefResult> {
    const token = await this.accessToken();
    const res = await this.send(
      `${this.base}${PATHS[api]}`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        // CODEF 는 본문을 URL 디코딩해 읽는다. 인코딩하지 않으면 RSA 암호문(base64)의 + 가 공백이 되어 CF-04028
        body: encodeURIComponent(JSON.stringify(body)),
      },
      'http',
    );
    try {
      const parsed = JSON.parse(decodeURIComponent((await res.text()).replace(/\+/g, ' '))) as {
        result?: { code?: unknown; message?: unknown; extraMessage?: unknown };
        data?: unknown;
      };
      const r = parsed.result;
      if (!r || typeof r.code !== 'string') throw new Error('format');
      return {
        code: r.code,
        message: typeof r.message === 'string' ? r.message : '',
        extraMessage: typeof r.extraMessage === 'string' ? r.extraMessage : '',
        data: parsed.data,
      };
    } catch {
      throw new CodefError('format');
    }
  }
}
