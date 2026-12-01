// @vitest-environment jsdom
// R47 ④: 운영 모드(import.meta.env.DEV=false)의 store는 Redux DevTools 확장에 연결하지 않는다.
// RTK는 모듈 로드 시 window.__REDUX_DEVTOOLS_EXTENSION_COMPOSE__를 읽으므로 import 전에(vi.hoisted) 가짜 확장을 심는다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeStore } from '../src/state/store';

type Fn = (x: unknown) => unknown;
const ext = vi.hoisted(() => {
  // 확장의 compose 흉내: 받은 enhancer를 오른쪽부터 합성한다
  const fn = vi.fn(
    () =>
      (...fns: Fn[]) =>
      (x: unknown) =>
        fns.reduceRight((acc, f) => f(acc), x),
  );
  (window as unknown as Record<string, unknown>).__REDUX_DEVTOOLS_EXTENSION_COMPOSE__ = fn;
  return fn;
});

beforeEach(() => {
  ext.mockClear();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('store DevTools(④)', () => {
  it('운영 모드 기본값은 DevTools 연결 없음', () => {
    vi.stubEnv('DEV', false);
    makeStore();
    expect(ext).not.toHaveBeenCalled();
  });

  it('개발 모드에서만 연결한다(가짜 확장이 실제로 감지되는지 대조)', () => {
    vi.stubEnv('DEV', true);
    makeStore();
    expect(ext).toHaveBeenCalledTimes(1);
  });
});
