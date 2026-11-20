import { QueryClient } from '@tanstack/react-query';

// 민감 응답은 영속 캐시 금지, gcTime: 0 (stack-proposal §2). 영속화 플러그인은 도입하지 않는다.
export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

/** 민감 응답을 받는 쿼리에 펼쳐 쓰는 옵션. */
export const sensitiveQueryOptions = { gcTime: 0, staleTime: 0 } as const;
