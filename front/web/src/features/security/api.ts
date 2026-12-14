// 기기 분실 선언 API(RTK Query, DB 0076). 생성물에 tags만 덧붙인다.
// 선언·취소 링크(declareKeyLoss·cancelKeyLossByLink)는 로그인 없이 메일 링크 화면에서 부른다(/v1/auth/ 아래라 재인증 제외).
import { generatedApi } from '../../platform/api/generated';

const api = generatedApi.enhanceEndpoints({
  addTagTypes: ['KeyLoss'],
  endpoints: {
    getKeyLossStatus: { providesTags: ['KeyLoss'] },
    requestKeyLoss: { invalidatesTags: [] },
    cancelKeyLoss: { invalidatesTags: ['KeyLoss'] },
    declareKeyLoss: { invalidatesTags: ['KeyLoss'] },
    cancelKeyLossByLink: { invalidatesTags: ['KeyLoss'] },
  },
});

export const {
  useGetKeyLossStatusQuery,
  useRequestKeyLossMutation,
  useCancelKeyLossMutation,
  useDeclareKeyLossMutation,
  useCancelKeyLossByLinkMutation,
} = api;
export type { GetKeyLossStatusApiResponse as KeyLossStatus } from '../../platform/api/generated';
