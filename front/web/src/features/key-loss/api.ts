// 키 분실 API(RTK Query, D-053 T1-3·FN-057). 생성물에 tags를 덧붙이고(enhanceEndpoints) 훅을 export한다.
// 메일 링크 토큰을 담는 선언·취소(declareKeyLoss·cancelKeyLossByToken)는 flows.ts가 track:false로만 부른다(state.api.mutations에 토큰이 남지 않게).
import { generatedApi } from '../../platform/api/generated';

const api = generatedApi.enhanceEndpoints({
  addTagTypes: ['KeyLoss'],
  endpoints: {
    getKeyLossStatus: { providesTags: ['KeyLoss'] },
    cancelKeyLoss: { invalidatesTags: ['KeyLoss'] },
    declareKeyLoss: { invalidatesTags: ['KeyLoss'] },
    cancelKeyLossByToken: { invalidatesTags: ['KeyLoss'] },
  },
});

export const keyLossApi = api;
export const { useGetKeyLossStatusQuery } = api;
