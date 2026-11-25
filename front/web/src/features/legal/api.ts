// 약관·처리방침·위탁 API(RTK Query, FN-070). 생성물(generated.ts)의 훅을 그대로 쓴다(덧붙일 tags 없음).
// 공개 문서(listLegalDocuments·getLegalDocument)는 로그인 없이도 200이다(토큰이 있으면 붙지만 쓰지 않는다).
// 동의(acceptLegalDocuments) 뒤에는 게이트가 /me를 다시 받는다(me.legalPending).
import { generatedApi } from '../../platform/api/generated';

export const { useListLegalDocumentsQuery, useGetLegalDocumentQuery, useAcceptLegalDocumentsMutation } = generatedApi;
