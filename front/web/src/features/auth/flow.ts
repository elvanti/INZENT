// 로그인 이후 공통 흐름: 토큰 → 내 정보 → 활성 조직 결정. UI 비의존(테스트·RN 재사용).
import type { AuthApi, Me } from '../../platform/api/auth';

/** 이 브라우저에 저장된 기기 키 id(없으면 null). 키스토어는 UI 쪽에서 주입(이 파일은 암호 모듈 비의존) */
export type LocalDeviceLookup = (userId: string) => Promise<string | null>;

/**
 * 세션에 기기가 아직 연결되지 않았고 이 브라우저에 그 사용자의 기기 키가 있으면 연결(access에 dev).
 * 서버에서 회수된 기기 등으로 실패하면 연결 없이 진행한다(보안 화면이 상태를 보여 준다).
 */
async function bindLocalDevice(
  auth: AuthApi,
  token: string,
  me: Me,
  lookup?: LocalDeviceLookup,
): Promise<{ token: string; me: Me }> {
  if (!lookup || me.security.sessionDeviceId) return { token, me };
  const id = await lookup(me.user.id).catch(() => null);
  if (!id) return { token, me };
  try {
    const t = (await auth.useDevice(token, id)).accessToken;
    return { token: t, me: await auth.me(t) };
  } catch {
    return { token, me };
  }
}

export type AfterLogin = { kind: 'ready'; token: string; me: Me } | { kind: 'choose_tenant'; token: string; me: Me };

/** 활성 조직이 없으면: 소속이 하나면 그 조직으로 전환, 여럿이면 선택 화면, 선호 조직(가입 직후·초대 수락)이 있으면 그것 */
export async function completeLogin(
  auth: AuthApi,
  token: string,
  preferredTenantId?: string,
  lookup?: LocalDeviceLookup,
): Promise<AfterLogin> {
  let me = await auth.me(token);
  const target =
    preferredTenantId && me.memberships.some((m) => m.tenantId === preferredTenantId)
      ? preferredTenantId
      : !me.activeTenantId && me.memberships.length === 1
        ? me.memberships[0]!.tenantId
        : null;
  if (target && target !== me.activeTenantId) {
    token = (await auth.switchTenant(token, target)).accessToken;
    me = await auth.me(token);
  }
  ({ token, me } = await bindLocalDevice(auth, token, me, lookup));
  return me.activeTenantId ? { kind: 'ready', token, me } : { kind: 'choose_tenant', token, me };
}

/**
 * 앱 시작: refresh 쿠키가 살아 있으면 세션 복원. null = 서버가 세션을 거절(401·409) = 로그인 필요.
 * 다른 탭이 방금 쿠키를 회전했으면(409 refresh_superseded) 잠깐 뒤 한 번 더 한다.
 * 네트워크 오류·5xx 는 로그아웃이 아니다 — 던져서 호출자가 다시 시도하게 한다(로그인 화면으로 보내지 않게)
 */
export async function restoreSession(
  auth: AuthApi,
  lookup?: LocalDeviceLookup,
  retryDelayMs = 500,
): Promise<{ token: string; me: Me } | null> {
  for (let attempt = 0; ; attempt++) {
    try {
      const { accessToken } = await auth.refresh();
      return await bindLocalDevice(auth, accessToken, await auth.me(accessToken), lookup);
    } catch (e) {
      const status = (e as { status?: unknown }).status;
      const code = (e as { body?: { error?: { code?: unknown } } | null }).body?.error?.code;
      if (status === 409 && code === 'refresh_superseded' && attempt === 0) {
        await new Promise((r) => setTimeout(r, retryDelayMs));
        continue;
      }
      if (status === 401 || status === 409) return null;
      throw e;
    }
  }
}

/** URL #fragment의 토큰(재설정·초대 링크). 쿼리가 아니라 fragment라 서버·프록시 로그에 안 남는다 */
export function fragmentToken(hash: string, key = 'token'): string | null {
  const m = new RegExp(`[#&]${key}=([A-Za-z0-9_-]{20,100})`).exec(hash);
  return m ? m[1]! : null;
}
