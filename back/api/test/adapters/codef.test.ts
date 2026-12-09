import { createPublicKey, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CODEF_PUBLIC_KEY, CodefError, codefPublicKeySpki, HttpCodefClient } from '../../src/adapters/codef/client';

const enc = (v: unknown) => encodeURIComponent(JSON.stringify(v));
const ok = { result: { code: 'CF-00000', message: '성공' }, data: { a: 1 } };

type Call = { url: string; init: RequestInit };
function fake(apiBody: () => Response = () => new Response(enc(ok))) {
  const calls: Call[] = [];
  let tokens = 0;
  const fetchImpl = (async (url: string | URL, init: RequestInit) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith('https://oauth.codef.io/')) {
      tokens += 1;
      return new Response(JSON.stringify({ access_token: `tok${tokens}`, expires_in: 600 }));
    }
    return apiBody();
  }) as typeof fetch;
  return { calls, fetchImpl, tokenCount: () => tokens };
}
const mk = (f: ReturnType<typeof fake>, over: Partial<ConstructorParameters<typeof HttpCodefClient>[0]> = {}) =>
  new HttpCodefClient({ clientId: 'id', clientSecret: 'sec', env: 'demo', publicKey: 'PK', fetchImpl: f.fetchImpl, ...over });

describe('CODEF 클라이언트', () => {
  it('토큰을 Basic 헤더로 받고 재사용하며, 응답을 풀어 준다', async () => {
    const f = fake();
    const c = mk(f);
    const r = await c.call('medical', { x: 1 });
    expect(r).toMatchObject({ code: 'CF-00000', message: '성공', data: { a: 1 } });
    await c.call('insurance', {});
    expect(f.tokenCount()).toBe(1);
    const tokenCall = f.calls[0]!;
    expect((tokenCall.init.headers as Record<string, string>).Authorization).toBe(
      `Basic ${Buffer.from('id:sec').toString('base64')}`,
    );
    expect(String(tokenCall.init.body)).toBe('grant_type=client_credentials&scope=read');
    expect(f.calls[1]!.url).toBe('https://development.codef.io/v1/kr/public/hw/hira-list/my-medical-information');
    expect((f.calls[1]!.init.headers as Record<string, string>).Authorization).toBe('Bearer tok1');
    expect(f.calls[2]!.url).toBe('https://development.codef.io/v1/kr/insurance/0001/credit4u/contract-info');
  });

  it('만료 1분 전이 지나면 토큰을 다시 받는다', async () => {
    const f = fake();
    let t = 0;
    const c = mk(f, { now: () => t });
    await c.call('register', {});
    t = 539_000;
    await c.call('register', {});
    expect(f.tokenCount()).toBe(1);
    t = 541_000;
    await c.call('register', {});
    expect(f.tokenCount()).toBe(2);
    expect(f.calls.at(-1)!.url).toBe('https://development.codef.io/v1/kr/insurance/0001/credit4u/register');
  });

  it('prod 는 api.codef.io 를 쓴다', async () => {
    const f = fake();
    await mk(f, { env: 'prod' }).call('medical', {});
    expect(f.calls[1]!.url.startsWith('https://api.codef.io/')).toBe(true);
  });

  it('요청 본문은 URL 인코딩한 JSON 이다(암호문의 + 가 공백으로 읽히면 CF-04028)', async () => {
    const f = fake();
    await mk(f).call('insurance', { password: 'ab+c/d==', userName: '홍 길동' });
    const sent = String(f.calls[1]!.init.body);
    expect(sent).not.toContain('+');
    expect(JSON.parse(decodeURIComponent(sent))).toEqual({ password: 'ab+c/d==', userName: '홍 길동' });
  });

  it('+ 로 온 공백을 풀어 읽는다', async () => {
    const f = fake(() => new Response(enc(ok).replace(/%20/g, '+')));
    const body = { result: { code: 'CF-00000', message: 'a b' }, data: null };
    const g = fake(() => new Response(enc(body).replace(/%20/g, '+')));
    expect((await mk(g).call('medical', {})).message).toBe('a b');
    expect((await mk(f).call('medical', {})).code).toBe('CF-00000');
  });

  it('HTTP 500 은 http 오류이고 메시지에 요청 값이 없다', async () => {
    const f = fake(() => new Response('boom', { status: 500 }));
    const err = await mk(f)
      .call('medical', { identity: '9001011234567' })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CodefError);
    expect((err as CodefError).reason).toBe('http');
    expect(String((err as Error).message)).not.toContain('9001011234567');
    expect(String((err as Error).message)).not.toContain('sec');
  });

  it('본문 형식이 이상하면 format, 토큰 실패는 auth', async () => {
    const bad = fake(() => new Response('%E0%A4%A'));
    await expect(mk(bad).call('medical', {})).rejects.toMatchObject({ reason: 'format' });
    const authFail = (async () => new Response('no', { status: 401 })) as unknown as typeof fetch;
    await expect(mk(fake(), { fetchImpl: authFail }).call('medical', {})).rejects.toMatchObject({ reason: 'auth' });
  });

  it('시간 초과는 timeout', async () => {
    const hang = ((_u: unknown, init: RequestInit) =>
      new Promise((_r, rej) => {
        init.signal!.addEventListener('abort', () => rej(init.signal!.reason));
      })) as unknown as typeof fetch;
    await expect(mk(fake(), { fetchImpl: hang, timeoutMs: 20 }).call('medical', {})).rejects.toMatchObject({
      reason: 'timeout',
    });
  });
});

describe('CODEF 공개키 정리(codefPublicKeySpki)', () => {
  const spki = generateKeyPairSync('rsa', { modulusLength: 1024 })
    .publicKey.export({ format: 'der', type: 'spki' })
    .toString('base64');
  it('PEM 머리줄·줄바꿈·글자 그대로의 \\n·따옴표를 걷고, PKCS#1 은 SPKI 로 바꾼다', () => {
    const lines = spki.match(/.{1,64}/g)!;
    expect(codefPublicKeySpki(spki)).toBe(spki);
    expect(codefPublicKeySpki(`"-----BEGIN PUBLIC KEY-----\n${lines.join('\n')}\n-----END PUBLIC KEY-----"`)).toBe(spki);
    expect(codefPublicKeySpki(`-----BEGIN PUBLIC KEY-----\\n${lines.join('\\n')}\\n-----END PUBLIC KEY-----`)).toBe(spki);
    const pkcs1 = createPublicKey({ key: Buffer.from(spki, 'base64'), format: 'der', type: 'spki' })
      .export({ format: 'der', type: 'pkcs1' })
      .toString('base64');
    expect(codefPublicKeySpki(pkcs1)).toBe(spki);
  });
  it('저장소의 계정 공개키는 RSA 공개키로 읽히고, 잘린 값(스테이징 364자)은 읽히지 않는다', () => {
    expect(codefPublicKeySpki(CODEF_PUBLIC_KEY)).toBe(CODEF_PUBLIC_KEY);
    expect(codefPublicKeySpki(CODEF_PUBLIC_KEY.slice(0, 364))).toBeNull();
  });
  it('RSA 공개키가 아니면(데모 시크릿 등 다른 값) null — 서버는 시작하고 미청구 조회만 끈다', () => {
    expect(codefPublicKeySpki('demo-client-secret-0000')).toBeNull();
    expect(codefPublicKeySpki('')).toBeNull();
  });
});
