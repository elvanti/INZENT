// 청구 API(RTK Query). 생성물(platform/api/generated.ts)에 tags·keepUnusedDataFor를 덧붙이고(enhanceEndpoints) 훅을 export한다.
// 청구·첨부·서명·서명 링크 응답은 민감하다 → keepUnusedDataFor: 0(D-015). 생성 엔드포인트의 0 설정은 platform/api/sensitive.ts 한 곳에 있다.
// 템플릿 값 values는 비민감만 보낸다(서버가 민감 평문을 거부). 민감 값은 flows.saveClaim이 암호화(valuesEnc)해 track:false로 보낸다.
import type { ThunkDispatch, UnknownAction } from '@reduxjs/toolkit';
import { errorOf } from '../../platform/api/errors';
import { generatedApi } from '../../platform/api/generated';
import type { ListClaimsApiArg, ListClaimsApiResponse } from '../../platform/api/generated';
import type { RootState } from '../../state/store';
import type { AttachmentList, ClaimDetail } from './model/types';

const api = generatedApi.enhanceEndpoints({
  addTagTypes: ['Claim', 'Attachment', 'Signature', 'SigningLink', 'Party'],
  endpoints: {
    getClaim: {
      // DETAIL: 서명 링크 발급·회수처럼 청구 id를 모르는 변경이 상세만 다시 받게 하는 꼬리표
      providesTags: (_r, _e, a) => [
        { type: 'Claim', id: a.id },
        { type: 'Claim', id: 'DETAIL' },
      ],
    },
    createClaim: { invalidatesTags: [{ type: 'Claim', id: 'LIST' }] },
    // 급한 일 카드: 목록과 같이 다시 받는다
    listUrgentClaims: { providesTags: [{ type: 'Claim', id: 'LIST' }] },
    // 민감 값이 바뀌면 서버가 서명을 무효 표시한다(0023 commitment) → 서명 목록을 다시 받는다
    updateClaim: {
      invalidatesTags: (_r, _e, a) =>
        _e
          ? []
          : [
              { type: 'Claim', id: 'LIST' },
              { type: 'Signature', id: a.id },
              { type: 'SigningLink', id: a.id },
              { type: 'Party', id: a.id },
            ],
    },
    listClaimParties: { providesTags: (_r, _e, a) => [{ type: 'Party', id: a.id }] },
    // 당사자가 바뀌면 서버가 서명을 무효로 하고 링크를 회수한다(0024)
    setClaimParties: {
      invalidatesTags: (_r, _e, a) => [
        { type: 'Party', id: a.id },
        { type: 'Signature', id: a.id },
        { type: 'SigningLink', id: a.id },
      ],
    },
    setClaimNotes: { invalidatesTags: (_r, _e, a) => [{ type: 'Claim', id: a.id }] },
    // 상세(id) 태그는 무효화하지 않는다: 마운트된 상세가 삭제된 청구를 다시 조회해 404를 받지 않게(목록만 다시 받는다)
    deleteClaim: { invalidatesTags: [{ type: 'Claim', id: 'LIST' }] },
    setClaimTargets: {
      invalidatesTags: (_r, _e, a) =>
        _e
          ? []
          : [
              { type: 'Claim', id: 'LIST' },
              { type: 'Signature', id: a.id },
              { type: 'SigningLink', id: a.id },
            ],
    },
    transitionClaim: {
      invalidatesTags: (_r, _e, a) =>
        _e
          ? []
          : [
              { type: 'Claim', id: 'LIST' },
              { type: 'Party', id: a.id },
              { type: 'Signature', id: a.id },
              { type: 'SigningLink', id: a.id },
            ],
    },
    listAttachments: {
      providesTags: (_r, _e, a) => [{ type: 'Attachment', id: a.id }],
    },
    // 바꾸기(replacesAttachmentId)는 잃은 키의 첨부 재입력 표시를 닫는다(FN-057). 다른 곳에서 먼저 바꿨거나 지워 404·409면
    // 첨부 목록·표시를 다시 받아 낡은 배지가 남지 않게 한다
    addAttachment: {
      invalidatesTags: (_r, _e, a) =>
        _e
          ? [404, 409].includes(errorOf(_e).status ?? 0)
            ? [{ type: 'Attachment', id: a.id }]
            : []
          : [
              { type: 'Signature', id: a.id },
              { type: 'SigningLink', id: a.id },
            ],
    },
    reorderAttachments: {
      invalidatesTags: (_r, _e, a) =>
        _e
          ? []
          : [
              { type: 'Signature', id: a.id },
              { type: 'SigningLink', id: a.id },
            ],
    },
    removeAttachment: {
      invalidatesTags: (_r, _e, a) =>
        _e
          ? []
          : [
              { type: 'Signature', id: a.id },
              { type: 'SigningLink', id: a.id },
            ],
    },
    listSignatures: {
      providesTags: (_r, _e, a) => [{ type: 'Signature', id: a.id }],
    },
    addInPersonSignature: { invalidatesTags: (_r, _e, a) => [{ type: 'Signature', id: a.id }] },
    listSigningLinks: {
      providesTags: (_r, _e, a) => [
        { type: 'SigningLink', id: a.id },
        { type: 'SigningLink', id: 'LIST' },
      ],
    },
    issueSigningLink: {
      invalidatesTags: (_r, _e, a) => [
        { type: 'SigningLink', id: a.id },
        { type: 'Claim', id: 'DETAIL' },
        { type: 'Party', id: a.id },
      ],
    },
    revokeSigningLink: {
      invalidatesTags: [
        { type: 'SigningLink', id: 'LIST' },
        { type: 'Claim', id: 'DETAIL' },
      ],
    },
  },
});

type Started<T> = {
  dispatch: ThunkDispatch<RootState, unknown, UnknownAction>;
  queryFulfilled: Promise<{ data: T }>;
};

// 변경 응답(최신 청구·첨부 목록)을 캐시에 바로 반영한다(setQueryData 대신 updateQueryData). 오류는 호출한 쪽이 처리한다.
async function syncClaim(a: { id: string }, { dispatch, queryFulfilled }: Started<ClaimDetail>) {
  try {
    const { data } = await queryFulfilled;
    dispatch(api.util.updateQueryData('getClaim', { id: a.id }, () => data));
  } catch {
    /* 호출한 쪽의 unwrap이 오류를 받는다 */
  }
}
async function syncAttachments(a: { id: string }, { dispatch, queryFulfilled }: Started<AttachmentList | null>) {
  try {
    const { data } = await queryFulfilled;
    if (data) dispatch(api.util.updateQueryData('listAttachments', { id: a.id }, () => data));
    else dispatch(api.util.invalidateTags([{ type: 'Attachment', id: a.id }]));
  } catch {
    /* 호출한 쪽의 unwrap이 오류를 받는다 */
  }
}
api.enhanceEndpoints({
  endpoints: {
    updateClaim: { onQueryStarted: syncClaim },
    setClaimNotes: { onQueryStarted: syncClaim },
    setClaimTargets: { onQueryStarted: syncClaim },
    transitionClaim: {
      onQueryStarted: async (a, { dispatch, queryFulfilled }: Started<ClaimDetail>) => {
        try {
          const { data } = await queryFulfilled;
          dispatch(api.util.updateQueryData('getClaim', { id: a.id }, () => data));
        } catch (err) {
          const cause = err && typeof err === 'object' && 'error' in err ? err.error : err;
          if (errorOf(cause).status === 409) dispatch(api.util.invalidateTags([{ type: 'Claim', id: a.id }]));
        }
      },
    },
    addAttachment: { onQueryStarted: syncAttachments },
    reorderAttachments: { onQueryStarted: syncAttachments },
    removeAttachment: { onQueryStarted: syncAttachments },
  },
});

/** 청구 목록. 쿼리 순서(tab, limit, offset, customerId, 그 뒤 고른 검색·거르기·정렬)를 고정한다(생성 listClaims와 같은 응답, 요청 문자열이 기존과 같도록). */
const claimsApiInjected = api.injectEndpoints({
  endpoints: (build) => ({
    listClaimsPage: build.query<ListClaimsApiResponse, ListClaimsApiArg>({
      query: (a) => ({
        url: '/v1/claims',
        params: {
          tab: a.tab ?? 'all',
          limit: a.limit ?? 20,
          offset: a.offset ?? 0,
          customerId: a.customerId,
          q: a.q || undefined,
          line: a.line,
          insurerId: a.insurerId,
          days: a.days,
          sort: a.sort,
          dir: a.dir,
        },
      }),
      keepUnusedDataFor: 0,
      providesTags: (res) => [
        { type: 'Claim', id: 'LIST' },
        ...(res?.items ?? []).map((c) => ({ type: 'Claim' as const, id: c.id })),
      ],
    }),
    /** 암호문 업로드(octet-stream). 생성 uploadFileContent는 본문 스키마가 없어 따로 둔다 */
    uploadFileBytes: build.mutation<unknown, { id: string; bytes: Uint8Array }>({
      query: ({ id, bytes }) => ({
        url: `/v1/files/${id}/content`,
        method: 'PUT',
        headers: { 'content-type': 'application/octet-stream' },
        body: bytes.slice().buffer,
      }),
    }),
  }),
});

export const claimsApi = claimsApiInjected;

export const {
  useListClaimsPageQuery,
  useListUrgentClaimsQuery,
  useGetClaimQuery,
  useCreateClaimMutation,
  useUpdateClaimMutation,
  useDeleteClaimMutation,
  useListClaimPartiesQuery,
  useSetClaimPartiesMutation,
  useSetClaimNotesMutation,
  useSetClaimTargetsMutation,
  useTransitionClaimMutation,
  useListAttachmentsQuery,
  useAddAttachmentMutation,
  useReorderAttachmentsMutation,
  useRemoveAttachmentMutation,
  useListSignaturesQuery,
  useListSigningLinksQuery,
  useIssueSigningLinkMutation,
  useRevokeSigningLinkMutation,
  useListInsurersQuery,
  useRecipientKeysQuery,
  useLazyExportClaimsQuery,
  useCheckClaimsBulkSendMutation,
} = claimsApi;
