// 기기 API(RTK Query, D-053 T1-3). 생성물(platform/api/generated.ts)에 tags를 덧붙이고(enhanceEndpoints) 훅을 export한다.
// - 등록 코드(requestDeviceEnrollment)·소지 증명 challenge(verifyDeviceEnrollmentCode)·증명(confirm)·재래핑본(submit·증인 submitWitnessRewrap)·건너뛰기(skip)는 flows.ts가
//   track:false로만 부른다(state.api.mutations에 남지 않게). 화면 컴포넌트는 이 엔드포인트들의 mutation 훅을 쓰지 않는다.
// - 재래핑 목록(listEnrollmentRewrap, 래핑본 포함)·등록 상태(getDeviceEnrollment)·재봉인 challenge(getEnrollmentChallenge)는 민감 응답으로
//   keepUnusedDataFor: 0(platform/api/sensitive.ts). 폐기 challenge(getRevokeChallenge)는 mutation이라 flows.ts가 track:false로만 부른다(T1-4 H1).
import { generatedApi } from '../../platform/api/generated';

const api = generatedApi.enhanceEndpoints({
  addTagTypes: ['Device', 'Enrollment'],
  endpoints: {
    listDevices: { providesTags: [{ type: 'Device', id: 'LIST' }] },
    revokeDevice: { invalidatesTags: [{ type: 'Device', id: 'LIST' }] },
    requestDeviceEnrollment: { invalidatesTags: [{ type: 'Device', id: 'LIST' }] },
    getDeviceEnrollment: { providesTags: (_r, _e, a) => [{ type: 'Enrollment', id: a.id }] },
    getEnrollmentChallenge: { providesTags: (_r, _e, a) => [{ type: 'Enrollment', id: a.id }] },
    getRevokeChallenge: { invalidatesTags: [] },
    confirmDeviceEnrollment: { invalidatesTags: (_r, _e, a) => [{ type: 'Enrollment', id: a.id }] },
    submitEnrollmentRewrap: { invalidatesTags: (_r, _e, a) => [{ type: 'Enrollment', id: a.id }] },
    skipUnrecoverableDataKey: { invalidatesTags: (_r, _e, a) => [{ type: 'Enrollment', id: a.id }] },
    reportUnopenableDataKey: { invalidatesTags: [] },
    submitWitnessRewrap: { invalidatesTags: [] },
    activateDeviceEnrollment: {
      invalidatesTags: (_r, _e, a) => [
        { type: 'Enrollment', id: a.id },
        { type: 'Device', id: 'LIST' },
      ],
    },
  },
});

export const devicesApi = api;
export const { useListDevicesQuery, useGetDeviceEnrollmentQuery } = api;
export type { ListDevicesApiResponse } from '../../platform/api/generated';
