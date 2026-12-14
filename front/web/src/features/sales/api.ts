// 영업 관리 API(RTK Query): 상담 기록·실적 계약(0075)과 일정·실적 재료. 고객 이름·연락처가 든 응답은
// platform/api/sensitive.ts 에서 캐시를 바로 버린다.
import { generatedApi } from '../../platform/api/generated';

const api = generatedApi.enhanceEndpoints({
  addTagTypes: ['Consultation', 'SalesContract', 'PerformanceTarget'],
  endpoints: {
    listConsultations: { providesTags: [{ type: 'Consultation', id: 'LIST' }] },
    createConsultation: { invalidatesTags: [{ type: 'Consultation', id: 'LIST' }] },
    updateConsultation: { invalidatesTags: [{ type: 'Consultation', id: 'LIST' }] },
    setConsultationStatus: { invalidatesTags: [{ type: 'Consultation', id: 'LIST' }] },
    deleteConsultation: { invalidatesTags: [{ type: 'Consultation', id: 'LIST' }] },
    getScheduleSources: { providesTags: [{ type: 'Consultation', id: 'LIST' }] },
    listSalesContracts: { providesTags: [{ type: 'SalesContract', id: 'LIST' }] },
    getPerformanceSources: { providesTags: [{ type: 'SalesContract', id: 'LIST' }, 'PerformanceTarget'] },
    createSalesContract: { invalidatesTags: [{ type: 'SalesContract', id: 'LIST' }] },
    updateSalesContract: { invalidatesTags: [{ type: 'SalesContract', id: 'LIST' }] },
    deleteSalesContract: { invalidatesTags: [{ type: 'SalesContract', id: 'LIST' }] },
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
  useListSalesContractsQuery,
  useGetPerformanceSourcesQuery,
  useCreateSalesContractMutation,
  useUpdateSalesContractMutation,
  useDeleteSalesContractMutation,
  useSetPerformanceTargetMutation,
} = api;
export type {
  ListConsultationsApiResponse,
  ListSalesContractsApiResponse,
  GetPerformanceSourcesApiResponse,
  GetScheduleSourcesApiResponse,
} from '../../platform/api/generated';
