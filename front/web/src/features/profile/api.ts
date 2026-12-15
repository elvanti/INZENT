// 설계사 프로필·명함·보험사별 사번 API(0079). 본인 것만 오간다. 공개 명함은 로그인 없이 slug 로 읽는다
import { generatedApi } from '../../platform/api/generated';

const api = generatedApi.enhanceEndpoints({
  addTagTypes: ['PlannerProfile'],
  endpoints: {
    getPlannerProfile: { providesTags: ['PlannerProfile'] },
    updatePlannerProfile: { invalidatesTags: ['PlannerProfile'] },
    putPlannerPhoto: { invalidatesTags: ['PlannerProfile'] },
    deletePlannerPhoto: { invalidatesTags: ['PlannerProfile'] },
    setPlannerCard: { invalidatesTags: ['PlannerProfile'] },
    putPlannerInsurerCode: { invalidatesTags: ['PlannerProfile'] },
    deletePlannerInsurerCode: { invalidatesTags: ['PlannerProfile'] },
  },
});

export const {
  useGetPlannerProfileQuery,
  useUpdatePlannerProfileMutation,
  usePutPlannerPhotoMutation,
  useDeletePlannerPhotoMutation,
  useSetPlannerCardMutation,
  usePutPlannerInsurerCodeMutation,
  useDeletePlannerInsurerCodeMutation,
} = api;
import type { GetPlannerProfileApiResponse } from '../../platform/api/generated';
export type { GetPlannerProfileApiResponse };
/** 공개 명함(/v1/public/cards/:slug) 응답: 내 프로필에서 명함 링크·사번을 뺀 칸(공개 경로는 코드 생성에서 빠진다) */
export type PlannerCard = Omit<GetPlannerProfileApiResponse, 'cardSlug' | 'insurerCodes'>;
