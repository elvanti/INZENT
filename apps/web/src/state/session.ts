import { create } from 'zustand';
import type { Me } from '../platform/api/auth';

// 세션 스토어. access 토큰은 메모리에만 둔다(새로고침하면 refresh 쿠키로 다시 받는다 — 저장소에 쓰지 않음).
// status: unknown = 시작 직후 refresh 확인 중, anonymous = 로그인 필요, authenticated = 토큰 + 내 정보 있음.
export type SessionStatus = 'unknown' | 'anonymous' | 'authenticated';
export interface SessionState {
  status: SessionStatus;
  accessToken: string | null;
  me: Me | null;
  /** 세션이 끝난 이유. 'logout'(사용자가 직접)이면 다음 로그인은 직전 화면이 아니라 홈으로 */
  endedBy: 'logout' | null;
  setSession: (accessToken: string, me: Me) => void;
  setAccessToken: (accessToken: string) => void;
  clear: (by?: 'logout') => void;
}

export const useSessionStore = create<SessionState>((set) => ({
  status: 'unknown',
  accessToken: null,
  me: null,
  endedBy: null,
  setSession: (accessToken, me) => set({ status: 'authenticated', accessToken, me, endedBy: null }),
  setAccessToken: (accessToken) => set({ accessToken }),
  clear: (by) => set({ status: 'anonymous', accessToken: null, me: null, endedBy: by ?? null }),
}));

export const selectIsAuthenticated = (s: SessionState) => s.status === 'authenticated';
/** 활성 조직이 정해졌는가(조직 화면은 이게 있어야 쓸 수 있다) */
export const selectActiveMembership = (s: SessionState) =>
  s.me?.memberships.find((m) => m.tenantId === s.me?.activeTenantId) ?? null;
