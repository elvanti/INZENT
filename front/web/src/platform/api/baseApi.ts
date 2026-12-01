// RTK Query 단일 API(R47). 엔드포인트는 feature마다 baseApi.injectEndpoints로 주입하고, 생성물(generated.ts)은
// enhanceEndpoints로 tags·keepUnusedDataFor를 덧붙인다(ARCHITECTURE.md §5). tagTypes는 이 파일 한 곳에 모은다.
// 민감 응답 엔드포인트는 keepUnusedDataFor: 0(D-015). /sign 공개 서명은 여기를 쓰지 않는다(features/sign/api.ts 독립 fetch).
import { createApi } from '@reduxjs/toolkit/query/react';
import { baseQueryWithReauth } from './baseQuery';

export const baseApi = createApi({
  reducerPath: 'api',
  baseQuery: baseQueryWithReauth,
  tagTypes: [],
  endpoints: () => ({}),
});
