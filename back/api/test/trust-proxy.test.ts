// R45★ 클라이언트 IP 신뢰 경계(refactor/plan-review.md H4). req.ip 하나가 감사 체인·세션·재설정·대면 서명 증빙·속도 제한에 쓰인다.
// - 신뢰 프록시가 없거나(기본) 비신뢰 출처면 X-Forwarded-For 위조는 네 곳 모두에서 무시된다(req.ip = TCP 상대)
// - 신뢰 대역(BZ_TRUST_PROXY_CIDRS)에서 온 XFF 는 네 곳 모두에 반영된다(오른쪽부터 신뢰 대역이 아닌 첫 주소)
// - 외부 Origin 의 CORS preflight 는 허용하지 않는다(D-043 같은 출처)
// 출처는 Fastify inject 의 remoteAddress 로 흉내 낸다.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { bearer, encryptFor, orgWithKeyedPlanner, previewSha, PW, startTestApp, type KeyedUser, type TestApp } from './support';

const PROXY = '172.30.0.10'; // compose 네트워크의 nginx(신뢰 대역 172.30.0.0/24)
const OUTSIDER = '203.0.113.9'; // 프록시를 거치지 않은 직접 연결
const CLIENT = '198.51.100.7'; // nginx 가 X-Forwarded-For 에 넣은 실제 클라이언트
const FORGED = '6.6.6.6'; // 공격자가 XFF 에 넣은 위조 주소
const hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const tpl = readFileSync(fileURLToPath(new URL('../../../data/claim-templates/non_life/v1.json', import.meta.url)), 'utf8');

interface Case {
  name: string;
  cidrs: string[];
  remote: string;
  xff: string;
  /** 네 곳에 기록돼야 하는 IP */
  want: string;
}
const CASES: Case[] = [
  { name: '신뢰 프록시 설정 없음(기본): XFF 위조 무시', cidrs: [], remote: OUTSIDER, xff: FORGED, want: OUTSIDER },
  { name: '신뢰 대역 밖에서 직접 온 연결: XFF 위조 무시', cidrs: ['172.30.0.0/24'], remote: OUTSIDER, xff: FORGED, want: OUTSIDER },
  { name: '신뢰 대역(nginx)에서 온 XFF: 반영', cidrs: ['172.30.0.0/24'], remote: PROXY, xff: CLIENT, want: CLIENT },
  {
    name: '신뢰 대역인데 클라이언트가 XFF 를 미리 채움(nginx 가 덧붙인 경우): 오른쪽 실제 주소만 반영',
    cidrs: ['172.30.0.0/24'],
    remote: PROXY,
    xff: `${FORGED}, ${CLIENT}`,
    want: CLIENT,
  },
];

describe.each(CASES)('$name', ({ cidrs, remote, xff, want }) => {
  let t: TestApp;
  let tenantId: string;
  let P: KeyedUser;
  const from = { remoteAddress: remote };
  const headers = (extra: Record<string, string> = {}) => ({ 'x-forwarded-for': xff, ...extra });
  const one = async <T>(q: string, p: unknown[]) => (await t.pg.query<T>(q, p)).rows[0]!;

  beforeAll(async () => {
    // 로그인 IP 축 한도 2(속도 제한 키 확인용). 계정 축은 기본값
    t = await startTestApp({ trustProxyCidrs: cidrs, rateRules: { loginPerIp: { max: 2, windowSec: 900 } } });
    ({ tenantId, planner: P } = await orgWithKeyedPlanner(t, `tp${cidrs.length}${remote.length}${xff.length}`));
    await t.pg.query(
      `insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 1, 'published', $1::jsonb, now())
       on conflict do nothing`,
      [tpl],
    );
  }, 180_000);
  afterAll(async () => {
    await t?.close();
  });

  it('세션(auth_session.ip)과 감사(login 행 ip)에 같은 IP 가 남는다', async () => {
    const email = `ip-${Math.random().toString(36).slice(2)}@x.com`;
    await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email, password: PW, name: 'i' } });
    const r = await t.app.inject({ method: 'POST', url: '/v1/auth/login', ...from, headers: headers(), payload: { email, password: PW } });
    expect(r.statusCode).toBe(200);
    const s = await one<{ ip: string }>(
      `select host(s.ip) ip from app.auth_session s join app.app_user u on u.id = s.user_id where u.email = $1 order by s.created_at desc limit 1`,
      [email],
    );
    expect(s.ip).toBe(want);
    const a = await one<{ ip: string }>(`select host(ip) ip from audit.audit_log where request_id = $1`, [r.headers['x-request-id']]);
    expect(a.ip).toBe(want);
  });

  it('비밀번호 재설정 요청(감사 행·password_reset_token.requested_ip)에 같은 IP 가 남는다', async () => {
    const email = `rs-${Math.random().toString(36).slice(2)}@x.com`;
    await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email, password: PW, name: 'r' } });
    const r = await t.app.inject({ method: 'POST', url: '/v1/auth/password-reset/request', ...from, headers: headers(), payload: { email } });
    expect(r.statusCode).toBe(202);
    const a = await one<{ ip: string }>(`select host(ip) ip from audit.audit_log where request_id = $1`, [r.headers['x-request-id']]);
    expect(a.ip).toBe(want);
    const tk = await one<{ ip: string }>(
      `select host(p.requested_ip) ip from app.password_reset_token p join app.app_user u on u.id = p.user_id where u.email = $1`,
      [email],
    );
    expect(tk.ip).toBe(want);
  });

  it('대면 서명 증빙(signature.ip)에 같은 IP 가 남는다', async () => {
    const call = (method: 'POST' | 'PUT', url: string, payload: unknown, extra: object = {}) =>
      t.app.inject({ method, url: `/v1${url}`, headers: bearer(P.fresh), payload: payload as object, ...extra });
    const claimId = (
      await call('POST', '/claims', {
        line: 'non_life',
        signMode: 'in_person',
        insuredName: '홍길동',
        accidentType: 'disease',
        values: { accident_detail_mode: 'attached' },
      })
    ).json().id as string;
    const e = await encryptFor(t, P.fresh, tenantId, P.userId, new Uint8Array(100).fill(3), 7);
    const img = (
      await call('POST', '/files', {
        purpose: 'signature_image',
        mime: 'image/png',
        sizeBytes: 100,
        cipherBytes: e.envelope.length,
        sha256Cipher: hex(e.envelope),
        dataKey: e.dataKey,
      })
    ).json().fileId as string;
    await t.app.inject({
      method: 'PUT',
      url: `/v1/files/${img}/content`,
      headers: { ...bearer(P.fresh), 'content-type': 'application/octet-stream' },
      payload: Buffer.from(e.envelope),
    });
    const s = await t.app.inject({
      method: 'POST',
      url: `/v1/claims/${claimId}/signatures`,
      ...from,
      headers: { ...bearer(P.fresh), ...headers() },
      payload: { partyRole: 'insured', signerName: '홍길동', imageFileId: img, previewSha256: await previewSha(t, claimId) },
    });
    expect(s.statusCode).toBe(201);
    expect((await one<{ ip: string }>(`select host(ip) ip from app.signature where claim_id = $1`, [claimId])).ip).toBe(want);
  });

  it('속도 제한 키도 같은 IP 다: XFF 를 바꿔 가며 보내도(위조) 비신뢰면 한 키로 묶이고, 신뢰 대역이면 클라이언트별로 갈린다', async () => {
    const login = (forwarded: string) =>
      t.app.inject({
        method: 'POST',
        url: '/v1/auth/login',
        ...from,
        headers: { 'x-forwarded-for': forwarded },
        payload: { email: `nobody-${Math.random().toString(36).slice(2)}@x.com`, password: 'wrong password 1' },
      });
    // 첫 테스트의 로그인 1회가 이미 want 키를 썼다(한도 2 → 남은 1). 클라이언트 주소만 바꾼 XFF 3건을 보낸다
    const trusted = want !== remote;
    const codes = [];
    for (const n of [21, 22, 23]) codes.push((await login(xff.replace(CLIENT, `198.51.100.${n}`).replace(FORGED, `6.6.6.${n}`))).statusCode);
    // 신뢰 대역: 클라이언트마다 다른 키라 막히지 않는다 / 비신뢰: XFF 는 무시되고 TCP 상대 하나로 묶여 한도에 걸린다
    expect(codes).toEqual(trusted ? [401, 401, 401] : [401, 429, 429]);
  });
});

// P2·P5: XFF 해석의 가장자리. 확정된 req.ip 하나가 세션·감사에 들어간다(쓰레기 값이면 연결 주소로 대체해 500 이 나지 않는다)
describe.each([
  { name: '다중 홉(신뢰 프록시 둘)', cidrs: ['172.30.0.0/24'], remote: PROXY, xff: `${CLIENT}, 172.30.0.11`, want: CLIENT },
  { name: 'IPv6 프록시·클라이언트', cidrs: ['fd00::/64'], remote: 'fd00::10', xff: '2001:db8::7', want: '2001:db8::7' },
  { name: 'IPv4-mapped 연결 주소(::ffff:)', cidrs: ['172.30.0.0/24'], remote: `::ffff:${PROXY}`, xff: CLIENT, want: CLIENT },
  { name: 'IPv4-mapped 클라이언트 주소는 IPv4 로', cidrs: ['172.30.0.0/24'], remote: PROXY, xff: `::ffff:${CLIENT}`, want: CLIENT },
  { name: '쓰레기 XFF → 연결 주소', cidrs: ['172.30.0.0/24'], remote: PROXY, xff: 'not-an-ip', want: PROXY },
  { name: '쓰레기가 섞인 XFF → 연결 주소', cidrs: ['172.30.0.0/24'], remote: PROXY, xff: `${CLIENT}, garbage`, want: PROXY },
  { name: '비신뢰 IPv4-mapped 직접 연결', cidrs: ['172.30.0.0/24'], remote: `::ffff:${OUTSIDER}`, xff: FORGED, want: OUTSIDER },
])('XFF 해석: $name', ({ cidrs, remote, xff, want }) => {
  let t: TestApp;
  const logLines: string[] = [];
  beforeAll(async () => {
    t = await startTestApp({ trustProxyCidrs: cidrs, logLines });
  }, 120_000);
  afterAll(async () => {
    await t?.close();
  });
  it(`세션·감사 IP = ${want}(500 없음)`, async () => {
    const email = `edge-${Math.random().toString(36).slice(2)}@x.com`;
    await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email, password: PW, name: 'e' } });
    const r = await t.app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      remoteAddress: remote,
      headers: { 'x-forwarded-for': xff },
      payload: { email, password: PW },
    });
    expect(r.statusCode).toBe(200);
    const s = (
      await t.pg.query<{ ip: string }>(
        `select host(s.ip) ip from app.auth_session s join app.app_user u on u.id = s.user_id where u.email = $1`,
        [email],
      )
    ).rows[0]!;
    expect(s.ip).toBe(want);
    const a = (
      await t.pg.query<{ ip: string }>(`select host(ip) ip from audit.audit_log where request_id = $1`, [r.headers['x-request-id']])
    ).rows[0]!;
    expect(a.ip).toBe(want);
    // 로그에는 표식만 있고 XFF 값·주소 원문은 없다
    for (const l of logLines) {
      expect(l).not.toContain('not-an-ip');
      expect(l).not.toContain('garbage');
      expect(l).not.toContain(FORGED);
    }
  });
});

describe('P1: 비신뢰 상대의 XFF 는 무시하고 경고 표식만 남긴다', () => {
  let t: TestApp;
  const logLines: string[] = [];
  beforeAll(async () => {
    t = await startTestApp({ trustProxyCidrs: ['172.30.0.0/24'], logLines });
  }, 120_000);
  afterAll(async () => {
    await t?.close();
  });
  it('비신뢰 상대 + XFF → untrustedXff 표식(값 없음), 신뢰 프록시 + XFF·XFF 없음 → 경고 없음', async () => {
    await t.app.inject({ method: 'GET', url: '/v1/health', remoteAddress: OUTSIDER, headers: { 'x-forwarded-for': FORGED } });
    const warned = logLines.filter((l) => l.includes('"untrustedXff":true'));
    expect(warned).toHaveLength(1);
    expect(warned[0]).not.toContain(FORGED);
    expect(warned[0]).not.toContain(OUTSIDER);
    logLines.length = 0;
    await t.app.inject({ method: 'GET', url: '/v1/health', remoteAddress: PROXY, headers: { 'x-forwarded-for': CLIENT } });
    await t.app.inject({ method: 'GET', url: '/v1/health', remoteAddress: OUTSIDER });
    expect(logLines.filter((l) => l.includes('untrustedXff'))).toEqual([]);
  });
});

describe('CORS: 외부 Origin preflight 허용 없음(D-043 같은 출처)', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await startTestApp();
  }, 120_000);
  afterAll(async () => {
    await t?.close();
  });
  it.each(['/v1/auth/login', '/v1/auth/refresh', '/v1/customers', '/v1/claims', '/v1/files', '/v1/health'])(
    '%s OPTIONS(외부 Origin)에 Access-Control-Allow-* 가 없다',
    async (url) => {
      const r = await t.app.inject({
        method: 'OPTIONS',
        url,
        headers: {
          origin: 'https://evil.example',
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'authorization, content-type',
        },
      });
      const allow = Object.keys(r.headers).filter((h) => h.startsWith('access-control-'));
      expect([url, allow]).toEqual([url, []]);
      expect(r.statusCode).toBeGreaterThanOrEqual(400);
    },
  );
  it('일반 요청에도 외부 Origin 에 Access-Control-Allow-Origin 을 돌려주지 않는다', async () => {
    const r = await t.app.inject({ method: 'GET', url: '/v1/health', headers: { origin: 'https://evil.example' } });
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('설정: BZ_TRUST_PROXY_CIDRS', () => {
  const key = (n: number) => Buffer.alloc(32, n).toString('base64url');
  const dev = {
    BZ_JWT_SECRET: key(1),
    BZ_PEPPER: key(2),
    BZ_TOTP_KEY: key(3),
    BZ_WEB_BASE_URL: 'https://app.example.com',
    BZ_ALLOWED_ORIGINS: 'https://app.example.com',
    BZ_DEV_PGLITE: '1',
  };
  it('기본은 빈 목록(믿지 않음), none 도 빈 목록, CIDR 목록만 받는다(맨 주소·true·홉 수는 거부)', () => {
    expect(loadConfig(dev).BZ_TRUST_PROXY_CIDRS).toEqual([]);
    expect(loadConfig({ ...dev, BZ_TRUST_PROXY_CIDRS: 'none' }).BZ_TRUST_PROXY_CIDRS).toEqual([]);
    expect(loadConfig({ ...dev, BZ_TRUST_PROXY_CIDRS: '172.30.0.0/24, fd00::/64' }).BZ_TRUST_PROXY_CIDRS).toEqual([
      '172.30.0.0/24',
      'fd00::/64',
    ]);
    for (const bad of ['true', '1', '172.30.0.10', '172.30.0.0/33', 'loopback'])
      expect(() => loadConfig({ ...dev, BZ_TRUST_PROXY_CIDRS: bad }), bad).toThrow(/BZ_TRUST_PROXY_CIDRS/);
  });
  it('P4: 전체·넓은 대역(0.0.0.0/0, ::/0, /7, IPv6 /16)과 공인 대역은 거부, 공인은 BZ_TRUST_PROXY_ALLOW_PUBLIC=1 로만', () => {
    for (const bad of ['0.0.0.0/0', '::/0', '10.0.0.0/7', 'fc00::/16', '203.0.113.0/24', '2001:db8::/48', '8.8.8.8/32'])
      expect(() => loadConfig({ ...dev, BZ_TRUST_PROXY_CIDRS: bad }), bad).toThrow(/BZ_TRUST_PROXY_CIDRS/);
    for (const ok of ['10.0.0.0/8', '172.16.0.0/12', '192.168.1.0/24', '127.0.0.1/32', '169.254.0.0/16', 'fd00::/64', '::1/128', 'fe80::/64'])
      expect(loadConfig({ ...dev, BZ_TRUST_PROXY_CIDRS: ok }).BZ_TRUST_PROXY_CIDRS, ok).toEqual([ok]);
    expect(loadConfig({ ...dev, BZ_TRUST_PROXY_CIDRS: '203.0.113.0/24', BZ_TRUST_PROXY_ALLOW_PUBLIC: '1' }).BZ_TRUST_PROXY_CIDRS).toEqual([
      '203.0.113.0/24',
    ]);
    // 공인 허용이어도 너무 넓은 대역은 여전히 거부
    expect(() => loadConfig({ ...dev, BZ_TRUST_PROXY_CIDRS: '0.0.0.0/0', BZ_TRUST_PROXY_ALLOW_PUBLIC: '1' })).toThrow(/너무 넓다/);
  });
  it('P1: 운영에서 비어 있으면 시작 실패, none 을 명시하면 허용(프록시 없이 직접 노출)', () => {
    const prod = {
      ...dev,
      BZ_DEV_PGLITE: undefined,
      BZ_ENV: 'production',
      BZ_DB_URL_APP: 'postgres://bz_app@db/bz',
      BZ_DB_URL_CRYPTO: 'postgres://bz_crypto@db/bz',
      BZ_DEVICE_CODE_PEPPER: key(4),
      BZ_KEK_PROVIDER: 'aws-kms',
      BZ_KMS_KEY_ID: 'arn:aws:kms:ap-northeast-2:000000000000:key/test',
      BZ_OBJECT_STORE: 's3',
      BZ_S3_BUCKET: 'b',
      BZ_MAILER: 'smtp',
      BZ_SMTP_HOST: 'smtp.example.com',
      BZ_SMTP_USER: 'u',
      BZ_SMTP_PASSWORD: 'p',
      BZ_MAIL_FROM: 'a@b.test',
    };
    expect(() => loadConfig(prod)).toThrow(/BZ_TRUST_PROXY_CIDRS: 운영은 필수/);
    expect(() => loadConfig({ ...prod, BZ_TRUST_PROXY_CIDRS: '  ' })).toThrow(/BZ_TRUST_PROXY_CIDRS: 운영은 필수/);
    expect(() => loadConfig({ ...prod, BZ_TRUST_PROXY_CIDRS: ', ,' })).toThrow(/BZ_TRUST_PROXY_CIDRS: 운영은 필수/);
    expect(loadConfig({ ...prod, BZ_TRUST_PROXY_CIDRS: 'none' }).BZ_TRUST_PROXY_CIDRS).toEqual([]);
    expect(loadConfig({ ...prod, BZ_TRUST_PROXY_CIDRS: '172.30.0.0/24' }).BZ_TRUST_PROXY_CIDRS).toEqual(['172.30.0.0/24']);
  });
});
