// 증권 바인더 API: 내 연락처(getMe·updateMyProfile). 저장하면 getMe 를 다시 받는다
import { generatedApi } from '../../platform/api/generated';

const api = generatedApi.enhanceEndpoints({
  addTagTypes: ['Me'],
  endpoints: {
    getMe: { providesTags: ['Me'] },
    updateMyProfile: { invalidatesTags: ['Me'] },
  },
});

export const { useGetMeQuery, useUpdateMyProfileMutation } = api;
