// 영업 관리 API(RTK Query): 상담 기록(0075)과 일정·실적 재료. 실적은 고객 증권 중 신규 계약이라(0078)
// 증권을 바꾸면(customers api 의 Policy 태그) 실적 재료를 다시 불러온다. 고객 이름·연락처가 든 응답은
// platform/api/sensitive.ts 에서 캐시를 바로 버린다.
import { generatedApi } from '../../platform/api/generated';

const api = generatedApi.enhanceEndpoints({
  addTagTypes: ['Consultation', 'Policy', 'PerformanceTarget'],
  endpoints: {
    listConsultations: { providesTags: [{ type: 'Consultation', id: 'LIST' }] },
    createConsultation: { invalidatesTags: [{ type: 'Consultation', id: 'LIST' }] },
    updateConsultation: { invalidatesTags: [{ type: 'Consultation', id: 'LIST' }] },
    setConsultationStatus: { invalidatesTags: [{ type: 'Consultation', id: 'LIST' }] },
    deleteConsultation: { invalidatesTags: [{ type: 'Consultation', id: 'LIST' }] },
    getScheduleSources: { providesTags: [{ type: 'Consultation', id: 'LIST' }] },
    getPerformanceSources: { providesTags: [{ type: 'Policy', id: 'LIST' }, 'PerformanceTarget'] },
    setPerformanceTarget: { invalidatesTags: ['PerformanceTarget'] },
  },
});

export const {
  useListConsultationsQuery,
  useCreateConsultationMutation,
  useUpdateConsultationMutation,
  useSetConsultationStatusMutation,
  useDeleteConsultationMutation,
  useGetScheduleSourcesQuery,
  useGetPerformanceSourcesQuery,
  useSetPerformanceTargetMutation,
} = api;
export type {
  ListConsultationsApiResponse,
  GetPerformanceSourcesApiResponse,
  GetScheduleSourcesApiResponse,
} from '../../platform/api/generated';
