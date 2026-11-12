import { create } from 'zustand';

// 세션 스토어(틀). 실제 인증 API 는 아직 없다.
// devLoggedIn 은 개발용 가짜 로그인 플래그이며, 개발 빌드(import.meta.env.DEV)에서만 켤 수 있다.
export interface SessionState {
  accessToken: string | null;
  /** DEV ONLY: 실제 인증이 붙으면 제거한다. */
  devLoggedIn: boolean;
  devLogin: () => void;
  logout: () => void;
}

export const useSessionStore = create<SessionState>((set) => ({
  accessToken: null,
  devLoggedIn: false,
  devLogin: () => {
    if (import.meta.env.DEV) set({ devLoggedIn: true });
  },
  logout: () => set({ accessToken: null, devLoggedIn: false }),
}));

export const selectIsAuthenticated = (s: SessionState) => s.accessToken !== null || s.devLoggedIn;
