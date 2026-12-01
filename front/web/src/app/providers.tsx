// 앱 전역 프로바이더(R47): Redux store(RTK Query 훅이 쓰는 컨텍스트).
import type { ReactNode } from 'react';
import { Provider } from 'react-redux';
import { store } from '../state/store';

export function AppProviders({ children }: { children: ReactNode }) {
  return <Provider store={store}>{children}</Provider>;
}
