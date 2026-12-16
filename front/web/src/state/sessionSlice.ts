// 세션 slice(R47). access 토큰은 메모리 store에만 둔다(영속화 금지, ARCHITECTURE.md §5).
// 새로고침하면 refresh 쿠키(__Host-rt, httpOnly)로 다시 받는다. CryptoKey 등 비직렬화 값은 platform/keystore에 둔다.
// status: unknown = 시작 직후 refresh 확인 중, anonymous = 로그인 필요, authenticated = 토큰 + 내 정보 있음.
import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { Me } from '../platform/api/auth';

export type SessionStatus = 'unknown' | 'anonymous' | 'authenticated';
export interface SessionData {
  status: SessionStatus;
  accessToken: string | null;
  me: Me | null;
  /** 세션이 끝난 이유. 'logout'(사용자가 직접)이면 다음 로그인은 직전 화면이 아니라 홈으로 */
  endedBy: 'logout' | null;
}

const initialState: SessionData = { status: 'unknown', accessToken: null, me: null, endedBy: null };

export const sessionSlice = createSlice({
  name: 'session',
  initialState,
  reducers: {
    /**
     * 로그인·전환 결과 반영. guard: 이미 열린 세션을 갱신하는 늦은 응답(단계 인증·약관·기기 연결 뒤 /me 등)이면
     * 그 사이 로그아웃했거나 다른 사람으로 로그인했을 때 무시한다(세션을 되살리거나 남의 세션을 덮지 않게)
     */
    setSession: (s, a: PayloadAction<{ accessToken: string; me: Me; guard?: boolean }>) =>
      a.payload.guard &&
      (s.status !== 'authenticated' ||
        s.me?.user.id !== a.payload.me.user.id ||
        s.me?.activeTenantId !== a.payload.me.activeTenantId) // 같은 사람이라도 그 사이 조직을 바꿨으면 늦은 응답이 되돌리지 않게
        ? s
        : { status: 'authenticated', accessToken: a.payload.accessToken, me: a.payload.me, endedBy: null },
    /** refresh 결과 반영. 그 사이 세션이 끝났으면(anonymous) 무시한다(로그아웃 뒤 늦게 끝난 refresh가 토큰을 되살리지 않게) */
    setAccessToken: (s, a: PayloadAction<string>) => {
      if (s.status !== 'anonymous') s.accessToken = a.payload;
    },
    /** 세션 종료. 이미 anonymous이고 이유(payload)가 없으면 기존 endedBy를 유지한다(로그아웃 뒤 늦게 실패한 refresh가 'logout'을 지우지 않게) */
    clear: (s, a: PayloadAction<'logout' | undefined>) =>
      s.status === 'anonymous' && a.payload === undefined
        ? s
        : { status: 'anonymous', accessToken: null, me: null, endedBy: a.payload ?? null },
    /** 전환 기간 전용(R71에서 삭제): 호환 훅 useSessionStore.setState(zustand setState의 얕은 병합) */
    patch: (s, a: PayloadAction<Partial<SessionData>>) => ({ ...s, ...a.payload }),
  },
});

export const sessionActions = sessionSlice.actions;

export const sameSessionOwner = (a: SessionData, b: SessionData) =>
  a.me?.user.id === b.me?.user.id && a.me?.activeTenantId === b.me?.activeTenantId;

type WithSession = { session: SessionData };
export const selectSession = (s: WithSession) => s.session;
export const selectAccessToken = (s: WithSession) => s.session.accessToken;
export const selectIsAuthenticated = (s: WithSession) => s.session.status === 'authenticated';
/** 활성 조직이 정해졌는가(조직 화면은 이게 있어야 쓸 수 있다) */
export const selectActiveMembership = (s: WithSession) =>
  s.session.me?.memberships.find((m) => m.tenantId === s.session.me?.activeTenantId) ?? null;
