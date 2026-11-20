// __name__ API(RTK Query). baseApi.injectEndpoints로 feature 안에서 엔드포인트를 주입한다.
// TODO(R47 이전에는 없음): platform/api/baseApi.ts(createApi + tagTypes). 타입은 R47 이후 generated.ts의 생성 타입으로 교체한다.
import { baseApi } from '../../platform/api/baseApi';

export interface __Name__Item {
  id: string;
  updatedAt: string;
}

export const __camel__Api = baseApi.injectEndpoints({
  endpoints: (build) => ({
    list__Name__: build.query<__Name__Item[], void>({
      query: () => '/v1/__name__',
      // tags로 무효화한다(invalidateQueries·setQueryData 대신). tag 이름은 baseApi.tagTypes에 먼저 추가한다.
      providesTags: (res) => [
        { type: '__Name__', id: 'LIST' },
        ...(res ?? []).map((r) => ({ type: '__Name__' as const, id: r.id })),
      ],
      // 민감 응답이면 캐시를 즉시 버린다(D-015 gcTime: 0 대체): keepUnusedDataFor: 0,
    }),
    update__Name__: build.mutation<__Name__Item, { id: string; body: Partial<__Name__Item> }>({
      query: ({ id, body }) => ({ url: `/v1/__name__/${id}`, method: 'PATCH', body }),
      invalidatesTags: (_res, _err, { id }) => [
        { type: '__Name__', id },
        { type: '__Name__', id: 'LIST' },
      ],
    }),
  }),
});

export const { useList__Name__Query, useUpdate__Name__Mutation } = __camel__Api;
