// 전환 기간 호환 훅(R47 → R71에서 삭제). 기존 zustand useSessionStore와 같은 시그니처를 sessionSlice(Redux store) 위에 제공한다:
// useSessionStore() / useSessionStore(selector) / useSessionStore.getState() / useSessionStore.setState(partial).
// 새 코드는 이 파일 대신 sessionSlice의 액션·셀렉터와 useAppSelector를 쓴다(R39a·b에서 이전).
// Provider 없이도 동작하도록 useSyncExternalStore로 store 싱글턴을 직접 구독한다(zustand와 같은 방식, 기존 테스트 하네스 무변경).
import { useSyncExternalStore } from 'react';
import type { Me } from '../platform/api/auth';
import { sessionActions, type SessionData } from './sessionSlice';
import { store } from './store';

export type { SessionStatus } from './sessionSlice';
export interface SessionState extends SessionData {
  setSession: (accessToken: string, me: Me) => void;
  setAccessToken: (accessToken: string) => void;
  clear: (by?: 'logout') => void;
}

const actions = {
  setSession: (accessToken: string, me: Me) => void store.dispatch(sessionActions.setSession({ accessToken, me })),
  setAccessToken: (accessToken: string) => void store.dispatch(sessionActions.setAccessToken(accessToken)),
  clear: (by?: 'logout') => void store.dispatch(sessionActions.clear(by)),
};

// 같은 session 상태에는 같은 객체를 돌려준다(useSyncExternalStore 스냅샷 안정성, 셀렉터 없는 호출 대비)
let last: { data: SessionData; view: SessionState } | null = null;
function getState(): SessionState {
  const data = store.getState().session;
  if (last?.data !== data) last = { data, view: { ...data, ...actions } };
  return last.view;
}

const identity = (s: SessionState) => s;
export function useSessionStore(): SessionState;
export function useSessionStore<T>(selector: (s: SessionState) => T): T;
export function useSessionStore<T>(selector: (s: SessionState) => T = identity as (s: SessionState) => T): T {
  return useSyncExternalStore(store.subscribe, () => selector(getState()));
}
useSessionStore.getState = getState;
useSessionStore.setState = (partial: Partial<SessionData>) => void store.dispatch(sessionActions.patch(partial));

export const selectIsAuthenticated = (s: SessionState) => s.status === 'authenticated';
/** 활성 조직이 정해졌는가(조직 화면은 이게 있어야 쓸 수 있다) */
export const selectActiveMembership = (s: SessionState) =>
  s.me?.memberships.find((m) => m.tenantId === s.me?.activeTenantId) ?? null;
