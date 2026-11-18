// 로그인 이후 공통 흐름: 토큰 → 내 정보 → 활성 조직 결정. UI 비의존(테스트·RN 재사용).
import type { AuthApi, Me } from '../../platform/api/auth';

export type AfterLogin = { kind: 'ready'; token: string; me: Me } | { kind: 'choose_tenant'; token: string; me: Me };

/** 활성 조직이 없으면: 소속이 하나면 그 조직으로 전환, 여럿이면 선택 화면, 선호 조직(가입 직후·초대 수락)이 있으면 그것 */
export async function completeLogin(auth: AuthApi, token: string, preferredTenantId?: string): Promise<AfterLogin> {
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
  return me.activeTenantId ? { kind: 'ready', token, me } : { kind: 'choose_tenant', token, me };
}

/** 앱 시작: refresh 쿠키가 살아 있으면 세션 복원 */
export async function restoreSession(auth: AuthApi): Promise<{ token: string; me: Me } | null> {
  try {
    const { accessToken } = await auth.refresh();
    return { token: accessToken, me: await auth.me(accessToken) };
  } catch {
    return null;
  }
}

/** URL #fragment의 토큰(재설정·초대 링크). 쿼리가 아니라 fragment라 서버·프록시 로그에 안 남는다 */
export function fragmentToken(hash: string, key = 'token'): string | null {
  const m = new RegExp(`[#&]${key}=([A-Za-z0-9_-]{20,100})`).exec(hash);
  return m ? m[1]! : null;
}
