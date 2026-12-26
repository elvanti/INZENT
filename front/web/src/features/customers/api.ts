// 고객 API(RTK Query). 생성물(platform/api/generated.ts)에 tags·keepUnusedDataFor를 덧붙이고(enhanceEndpoints) 훅을 export한다.
// 고객 정보(진료 메모 포함)·계약·가족 관계·동의·계좌 응답은 민감하다 → keepUnusedDataFor: 0(D-015, platform/api/sensitive.ts 한 곳에서 설정). 주민번호 전체는 이 파일을 거치지 않는다
// (flows.ts가 이 기기에서 암호화한 봉투만 보낸다).
import type { ThunkDispatch, UnknownAction } from '@reduxjs/toolkit';
import { uuidV7 } from '@yuzu/crypto-core';
import { generatedApi } from '../../platform/api/generated';
import type { RootState } from '../../state/store';
import type { CustomerDetail } from './model/types';

/** 고객 생성 멱등 키(멱등성 리뷰 I-5): 폼을 열 때 한 번 만들고, 재전송·중복 확인 후 등록에도 같은 값을 보낸다(서버는 UUID v7 만 받는다) */
export const newCustomerId = (): string => uuidV7();

const api = generatedApi.enhanceEndpoints({
  addTagTypes: ['Customer', 'Policy', 'Relation', 'Consent', 'Account'],
  endpoints: {
    listCustomers: {
      providesTags: (res) => [
        { type: 'Customer', id: 'LIST' },
        ...(res?.items ?? []).map((c) => ({ type: 'Customer' as const, id: c.id })),
      ],
    },
    // 요약은 상담·청구·조회 링크로도 바뀌지만 그 태그는 다른 feature 것이라 고객 목록 태그로만 다시 받는다(목록 화면을 열 때마다 새로 받는다)
    listCustomerOverview: {
      providesTags: (res) => [
        { type: 'Customer', id: 'LIST' },
        ...(res?.items ?? []).map((c) => ({ type: 'Customer' as const, id: c.id })),
      ],
    },
    getCustomer: { providesTags: (_r, _e, a) => [{ type: 'Customer', id: a.id }] },
    createCustomer: { invalidatesTags: [{ type: 'Customer', id: 'LIST' }] },
    updateCustomer: { invalidatesTags: [{ type: 'Customer', id: 'LIST' }] },
    // 상세(id) 태그는 무효화하지 않는다: 마운트된 상세가 삭제된 고객을 다시 조회해 404를 받지 않게(목록만 다시 받는다)
    deleteCustomer: {
      invalidatesTags: [
        { type: 'Customer', id: 'LIST' },
        { type: 'Policy', id: 'LIST' },
      ],
    },
    // 저장하면 버전이 바뀌므로 상세를 다시 받는다
    putCustomerSensitive: {
      invalidatesTags: (_r, _e, a) => [{ type: 'Customer', id: a.id }],
    },
    listPolicies: {
      providesTags: (_r, _e, a) => [
        { type: 'Policy', id: a.id },
        { type: 'Policy', id: 'LIST' },
      ],
    },
    // 새 증권이 신규 계약이면 실적(sales getPerformanceSources, Policy LIST)도 바뀐다
    createPolicy: {
      invalidatesTags: (_r, _e, a) => [
        { type: 'Policy', id: a.id },
        { type: 'Policy', id: 'LIST' },
      ],
    },
    // 잃은 키의 증권을 바꾸면 서버가 재입력 표시를 닫는다(FN-057). 고객 id를 모르므로 LIST
    setPolicyCertificate: {
      invalidatesTags: [{ type: 'Policy', id: 'LIST' }],
    },
    deletePolicy: {
      invalidatesTags: [{ type: 'Policy', id: 'LIST' }],
    },
    updatePolicy: {
      invalidatesTags: [{ type: 'Policy', id: 'LIST' }],
    },
    listCustomerAccounts: { providesTags: (_r, _e, a) => [{ type: 'Account', id: a.id }] },
    addCustomerAccount: { invalidatesTags: (_r, _e, a) => [{ type: 'Account', id: a.id }] },
    updateCustomerAccount: { invalidatesTags: (_r, _e, a) => [{ type: 'Account', id: a.id }] },
    deleteCustomerAccount: { invalidatesTags: (_r, _e, a) => [{ type: 'Account', id: a.id }] },
    listRelations: { providesTags: (_r, _e, a) => [{ type: 'Relation', id: a.id }] },
    addRelation: { invalidatesTags: (_r, _e, a) => [{ type: 'Relation', id: a.id }] },
    removeRelation: { invalidatesTags: (_r, _e, a) => [{ type: 'Relation', id: a.id }] },
    customerConsents: {
      providesTags: (_r, _e, a) => [
        { type: 'Consent', id: a.id },
        { type: 'Consent', id: 'LIST' },
      ],
    },
    recordConsent: {
      invalidatesTags: (_r, _e, a) => [{ type: 'Consent', id: a.id }],
    },
    revokeConsent: {
      invalidatesTags: [{ type: 'Consent', id: 'LIST' }],
    },
  },
});

type Started<T> = {
  dispatch: ThunkDispatch<RootState, unknown, UnknownAction>;
  queryFulfilled: Promise<{ data: T }>;
};

// 수정 응답(최신 고객)을 상세 캐시에 바로 반영한다(setQueryData 대신 updateQueryData). 오류는 호출한 쪽이 처리한다.
api.enhanceEndpoints({
  endpoints: {
    updateCustomer: {
      onQueryStarted: async (a, { dispatch, queryFulfilled }: Started<CustomerDetail>) => {
        try {
          const { data } = await queryFulfilled;
          dispatch(api.util.updateQueryData('getCustomer', { id: a.id }, () => data));
        } catch {
          /* 호출한 쪽의 unwrap이 오류를 받는다 */
        }
      },
    },
    // 진료 메모 저장 응답도 최신 고객이다(버전·메모)
    putCustomerMedicalNote: {
      onQueryStarted: async (a, { dispatch, queryFulfilled }: Started<CustomerDetail>) => {
        try {
          const { data } = await queryFulfilled;
          dispatch(api.util.updateQueryData('getCustomer', { id: a.id }, () => data));
        } catch {
          /* 호출한 쪽의 unwrap이 오류를 받는다 */
        }
      },
    },
  },
});

export const customersApi = api;

export const {
  useListCustomersQuery,
  useListCustomerOverviewQuery,
  useGetCustomerQuery,
  useCreateCustomerMutation,
  useUpdateCustomerMutation,
  useDeleteCustomerMutation,
  useGetFeaturesQuery,
  useListPoliciesQuery,
  useCreatePolicyMutation,
  useDeletePolicyMutation,
  useUpdatePolicyMutation,
  useSetPolicyCertificateMutation,
  useListRelationsQuery,
  useAddRelationMutation,
  useRemoveRelationMutation,
  useCustomerConsentsQuery,
  useListConsentDocumentsQuery,
  useRevokeConsentMutation,
  useListCustomerAccountsQuery,
  useAddCustomerAccountMutation,
  useUpdateCustomerAccountMutation,
  useDeleteCustomerAccountMutation,
  usePutCustomerMedicalNoteMutation,
} = customersApi;
