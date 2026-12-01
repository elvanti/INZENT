// 청구서 전달 기록 API(D-053 T2-5, FN-065). 생성물에 tags를 덧붙인다(enhanceEndpoints).
// recordDeliveryOutcome은 flows.ts가 track:false로만 부른다(보낸 곳·메모가 state.api.mutations에 남지 않게).
import { generatedApi } from '../../platform/api/generated';

const api = generatedApi.enhanceEndpoints({
  addTagTypes: ['Delivery'],
  endpoints: {
    getClaimDelivery: { providesTags: (_r, _e, a) => [{ type: 'Delivery', id: a.claimId }] },
  },
});

export const deliveryApi = api;
export const { useGetClaimDeliveryQuery } = api;
