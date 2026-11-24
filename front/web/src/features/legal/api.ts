// 약관·처리방침·위탁 API(RTK Query, FN-070). 생성물에 tags를 덧붙이고(enhanceEndpoints) 훅을 export한다.
// 공개 문서(listLegalDocuments·getLegalDocument)는 로그인 없이도 200이다(토큰이 있으면 붙지만 쓰지 않는다).
import { generatedApi } from '../../platform/api/generated';

const api = generatedApi.enhanceEndpoints({
  addTagTypes: ['MyLegal'],
  endpoints: {
    getMyLegal: { providesTags: ['MyLegal'] },
    acceptLegalDocuments: { invalidatesTags: ['MyLegal'] },
  },
});

export const legalApi = api;
export const { useListLegalDocumentsQuery, useGetLegalDocumentQuery, useAcceptLegalDocumentsMutation } = api;
