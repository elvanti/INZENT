// 청구서 전달 기록 API(D-053 T2-5, FN-065). 생성물에 tags를 덧붙인다(enhanceEndpoints).
// recordDeliveryOutcome은 flows.ts가 track:false로만 부른다(보낸 곳·메모가 state.api.mutations에 남지 않게).
import { generatedApi, type SendClaimFaxApiResponse } from '../../platform/api/generated';

const api = generatedApi.enhanceEndpoints({
  addTagTypes: ['Delivery'],
  endpoints: {
    getClaimDelivery: { providesTags: (_r, _e, a) => [{ type: 'Delivery', id: a.claimId }] },
  },
});

/** 팩스 자동 전송(팝빌): 복호화한 PDF 원시 바이트. 생성 sendClaimFax 는 본문 스키마가 없어 따로 둔다(track:false 로만 부른다) */
const withFax = api.injectEndpoints({
  endpoints: (build) => ({
    sendFaxPdf: build.mutation<SendClaimFaxApiResponse, { targetId: string; requestNo: string; pdf: Uint8Array }>({
      query: ({ targetId, requestNo, pdf }) => ({
        url: `/v1/claim-targets/${targetId}/fax`,
        method: 'POST',
        params: { requestNo },
        headers: { 'content-type': 'application/pdf' },
        body: pdf.slice().buffer,
      }),
    }),
  }),
});

export const deliveryApi = withFax;
export const { useGetClaimDeliveryQuery } = api;
