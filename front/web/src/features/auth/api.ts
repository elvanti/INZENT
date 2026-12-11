// 가입·참여 화면의 서버 호출(RTK Query). 비밀번호가 오가는 가입 자체는 authApi(독립 fetch)로 하고, 여기는 비밀이 없는 것만:
// 코드 미리보기·상위자 후보(로그인 전), 내 참여 신청 목록·코드로 참여 신청(로그인 후).
import { generatedApi } from '../../platform/api/generated';

export const joinApi = generatedApi.enhanceEndpoints({
  addTagTypes: ['JoinRequest'],
  endpoints: {
    listMyJoinRequests: { providesTags: ['JoinRequest'] },
    requestJoin: { invalidatesTags: ['JoinRequest'] },
  },
});

export const {
  useLazyPreviewJoinCodeQuery,
  useListJoinParentCandidatesQuery,
  useListMyJoinRequestsQuery,
  useRequestJoinMutation,
} = joinApi;
