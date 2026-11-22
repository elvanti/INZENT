// Redux store(R47). 메모리 전용: 영속화(저장소 플러그인·브라우저 저장소) 금지, 운영 빌드는 DevTools 연결 없음(ARCHITECTURE.md §5).
// 위치: A4(app → pages → features → platform·state)상 state·platform·features가 store 타입과 싱글턴을 써야 하므로
// app/이 아니라 여기에 둔다(전환 기간 호환 훅 state/session.ts, 기존 api 클라이언트가 싱글턴을 쓴다).
import { configureStore, type Middleware, type ThunkAction, type UnknownAction } from '@reduxjs/toolkit';
import { useDispatch, useSelector } from 'react-redux';
import { baseApi } from '../platform/api/baseApi';
import '../platform/api/sensitive'; // 민감 응답 keepUnusedDataFor: 0 적용(feature 로드와 무관)
import { sessionActions, sessionSlice, type SessionData } from './sessionSlice';

// 세션이 끝나거나(clear) 다른 사용자·다른 활성 조직으로 바뀌면(setSession) 서버 상태 캐시를 비운다(이전 세션 데이터 노출 방지)
const resetApiOnSessionChange: Middleware<object, { session: SessionData }> = (api) => (next) => (action) => {
  const prev = api.getState().session.me;
  const result = next(action);
  const changed =
    sessionActions.setSession.match(action) &&
    (prev?.user.id !== action.payload.me.user.id || prev?.activeTenantId !== action.payload.me.activeTenantId);
  if (sessionActions.clear.match(action) || changed) api.dispatch(baseApi.util.resetApiState());
  return result;
};

export function makeStore(opts: { devTools?: boolean } = {}) {
  return configureStore({
    reducer: { session: sessionSlice.reducer, [baseApi.reducerPath]: baseApi.reducer },
    middleware: (getDefault) => getDefault().concat(baseApi.middleware, resetApiOnSessionChange),
    devTools: opts.devTools ?? import.meta.env.DEV,
  });
}

export const store = makeStore();
export type AppStore = ReturnType<typeof makeStore>;
export type RootState = ReturnType<AppStore['getState']>;
export type AppDispatch = AppStore['dispatch'];

/** 타입이 붙은 훅. 컴포넌트는 이것만 쓴다(Provider: app/providers.tsx) */
export const useAppSelector = useSelector.withTypes<RootState>();
export const useAppDispatch = useDispatch.withTypes<AppDispatch>();

/** 대화형 흐름(thunk): dispatch·getState를 받는 UI 비의존 함수. feature의 flows.ts가 쓴다 */
export type Flow<R> = ThunkAction<Promise<R>, RootState, unknown, UnknownAction>;
