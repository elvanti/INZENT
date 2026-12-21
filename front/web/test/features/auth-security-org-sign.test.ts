// @vitest-environment jsdom
// R39b: auth·security·org·coverage-analysis·sign·home·devices·app의 구조·RTK 이전 단언.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NO_REAUTH, NO_REAUTH_URL } from '../../src/platform/api/baseQuery';
import { signApi } from '../../src/features/sign/api';
import { sessionActions } from '../../src/state/sessionSlice';
import { store } from '../../src/state/store';
import type { Me } from '../../src/platform/api/auth';

const SRC = join(__dirname, '../../src');
const filesIn = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? filesIn(p) : [p];
  });
const code = (dir: string) => filesIn(join(SRC, dir)).filter((p) => /\.tsx?$/.test(p));
const read = (p: string) => readFileSync(p, 'utf8');
const importsOf = (p: string) => [...read(p).matchAll(/(?:from|import)\s+['"]([^'"]+)['"]/g)].map((m) => m[1]!);

afterEach(() => vi.unstubAllGlobals());

describe('정적 단언', () => {
  const targets = [
    ...['auth', 'security', 'org', 'coverage-analysis', 'sign', 'home', 'devices'].flatMap((f) => code(`features/${f}`)),
    ...code('app'),
    join(SRC, 'main.tsx'),
  ];
  it('@tanstack/react-query·zustand·호환 세션 훅(state/session)을 import하지 않는다', () => {
    expect(targets.length).toBeGreaterThan(30);
    for (const f of targets)
      expect(read(f), f).not.toMatch(/from ['"](@tanstack\/react-query|zustand|[./]+\/state\/session)['"]/);
  });
  it('app은 feature 공개 면(index)만 쓴다', () => {
    for (const f of code('app'))
      for (const i of importsOf(f)) expect(i, f).not.toMatch(/features\/[^/]+\/.+/);
  });
  it('claims·customers는 sign·security 공개 면을 직접 import한다(prop 주입 없음)', () => {
    expect(read(join(SRC, 'features/claims/ClaimDetailPage.tsx'))).not.toMatch(/\/sign'|SigningUi|signing=/);
    expect(read(join(SRC, 'features/customers/CustomerDetailPage.tsx'))).not.toMatch(/\/security'|ensureStepUp/);
    expect(read(join(SRC, 'features/claims/components/ClaimDetail.tsx'))).toContain("from '../../sign'");
    // 진료 메모·계좌는 재인증 없이 보이므로(2026-12-09) 고객 상세는 security 를 쓰지 않는다. 증권 파일 받기가 쓴다
    expect(read(join(SRC, 'features/customers/components/RecordPanels.tsx'))).toContain("from '../../security'");
  });
  it('L5 errorOf는 platform/api, Flow는 state/store에 있고 claims·customers가 그것을 쓴다', () => {
    expect(read(join(SRC, 'platform/api/errors.ts'))).toMatch(/export function errorOf/);
    expect(read(join(SRC, 'state/store.ts'))).toMatch(/export type Flow</);
    for (const f of [...code('features/claims'), ...code('features/customers')]) {
      expect(read(f), f).not.toMatch(/export (type )?\{?[^;]*\b(errorOf|Flow)\b[^;]*from|export type Flow</);
    }
  });
  it('L7 sign은 platform/api/client·platform/keystore 외 platform·state를 import하지 않는다', () => {
    const files = code('features/sign');
    expect(files.length).toBeGreaterThan(4);
    for (const f of files)
      for (const i of importsOf(f).filter((s) => s.startsWith('.'))) {
        const target = resolve(dirname(f), i);
        if (!/\/src\/(platform|state)\//.test(target)) continue;
        expect(target, `${f} → ${i}`).toMatch(/\/src\/platform\/(api\/client|keystore)$/);
      }
  });
});

describe('L7 NO_REAUTH_URL 드리프트 검사: 생성물의 토큰 발급 엔드포인트를 모두 덮는다', () => {
  const gen = read(join(SRC, 'platform/api/generated.ts'));
  // 엔드포인트 정의 블록(한 줄·여러 줄 포맷 모두)에서 첫 url 템플릿을 읽는다
  const urlOf = new Map<string, string>(
    gen
      .split(/\n(?=\s{4}\w+: build\.(?:query|mutation)<)/)
      .slice(1)
      .flatMap((blk): [string, string][] => {
        const m = /^\s{4}(\w+): build\./.exec(blk);
        const u = /url: `([^`]+)`/.exec(blk);
        return m && u ? [[m[1]!, u[1]!.replace(/\$\{[^}]+\}/g, 'x')]] : [];
      }),
  );
  const covered = (url: string) => NO_REAUTH_URL.some((re) => re.test(url));
  // 응답에 accessToken이 있는 엔드포인트 = 토큰 발급
  const issuing = [...gen.matchAll(/export type (\w+)ApiResponse =\s*([\s\S]*?)(?=\nexport type )/g)]
    .filter((m) => /\baccessToken\b/.test(m[2]!))
    .map((m) => m[1]![0]!.toLowerCase() + m[1]!.slice(1));

  it('엔드포인트·URL을 읽을 수 있다', () => {
    expect(urlOf.size).toBe(182); // 생성물의 엔드포인트 전부(여러 줄 포맷 포함). 생성물이 늘면 이 숫자를 갱신한다
    expect(urlOf.size).toBe([...gen.matchAll(/: build\.(?:query|mutation)</g)].length);
    expect(issuing.length).toBeGreaterThanOrEqual(5);
    expect(issuing).toContain('login'); // union 응답(토큰 | mfaRequired)도 검사 대상
  });
  it('accessToken을 돌려주는 모든 엔드포인트는 이름(NO_REAUTH)과 URL(NO_REAUTH_URL) 양쪽에 있다', () => {
    for (const n of issuing) {
      expect(NO_REAUTH.has(n), `NO_REAUTH에 ${n}`).toBe(true);
      expect(urlOf.has(n), `URL을 못 읽음 ${n}`).toBe(true);
      expect(covered(urlOf.get(n)!), `${n} ${urlOf.get(n)}`).toBe(true);
    }
  });
  it('NO_REAUTH 이름의 URL과 /v1/auth/ 아래 모든 엔드포인트는 URL 규칙도 덮는다', () => {
    for (const n of NO_REAUTH) expect(covered(urlOf.get(n) ?? ''), `${n} ${urlOf.get(n)}`).toBe(true);
    for (const [n, u] of urlOf) if (u.startsWith('/v1/auth/')) expect(NO_REAUTH.has(n), n).toBe(true);
  });
});

describe('L2 비밀을 받는 auth 엔드포인트의 생성 훅은 src에서 쓰지 않는다', () => {
  it('비밀번호·MFA 코드·TOTP 비밀이 RTK mutations 상태에 남지 않게 authApi(독립 fetch)만 쓴다', () => {
    const names = ['Signup', 'SignupOrg', 'SignupJoin', 'Login', 'LoginMfa', 'PasswordResetRequest', 'PasswordResetConfirm', 'TotpSetup', 'TotpConfirm', 'TotpStepUp', 'AcceptInvitation', 'OauthLogin', 'OauthLink'];
    const re = new RegExp(`\\buse(${names.join('|')})(Mutation|Query)\\b|\\b(${names.map((n) => n[0]!.toLowerCase() + n.slice(1)).join('|')})\\.(initiate|useMutation)`);
    for (const f of code('.').filter((p) => !p.endsWith('platform/api/generated.ts'))) expect(read(f), f).not.toMatch(re);
  });
});

describe('/sign 독립 fetch', () => {
  const ME: Me = {
    user: { id: 'u1', email: 'p@x.com', name: '김설계' },
    activeTenantId: 't1',
    memberships: [],
    security: { totpEnabled: false, keySetupDoneAt: null, sessionDeviceId: null, mfaAt: null },
  };
  it('로그인 세션이 있어도 쿠키 없이(credentials:omit) 토큰 헤더 없이 나가고, 401이어도 refresh하지 않는다', async () => {
    store.dispatch(sessionActions.setSession({ accessToken: 'tok', me: ME }));
    const fn = vi.fn(async () => new Response(JSON.stringify({ error: { code: 'unauthorized' } }), { status: 401 }));
    vi.stubGlobal('fetch', fn);
    await expect(signApi.open('T'.repeat(43))).rejects.toMatchObject({ status: 401 });
    expect(fn).toHaveBeenCalledTimes(1); // /v1/auth/refresh 호출 없음
    const [url, init] = fn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/v1/public/sign/open');
    expect(init.credentials).toBe('omit');
    expect(new Headers(init.headers).has('authorization')).toBe(false);
    expect(store.getState().session).toMatchObject({ status: 'authenticated', accessToken: 'tok' });
    store.dispatch(sessionActions.clear());
  });
});
