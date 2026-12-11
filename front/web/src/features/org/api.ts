// 조직 관리 API(RTK Query): 구성원·역할·초대·보조자 배정·팩스(팝빌) 설정, 조직 정보·코드·조직도·참여 승인·팀·직책. 생성물(platform/api/generated.ts)에 tags를 덧붙이고(enhanceEndpoints) 훅을 export한다.
// DB 정책이 최종(owner/admin), 화면은 shared rbac로 먼저 가린다. 구성원·배정은 고객 민감 응답이 아니라 기본 캐시 수명을 쓴다.
import { generatedApi } from '../../platform/api/generated';

export const orgApi = generatedApi.enhanceEndpoints({
  // Delivery: 팩스 설정이 바뀌면 청구 전달 현황의 자동 전송 여부(faxAutoSend)도 바뀐다
  // OrgChart 는 팀까지 담는다: 팀·배치·승인·직책이 바뀌면 다시 받는다
  addTagTypes: ['Member', 'Assignment', 'FaxSetting', 'Delivery', 'Org', 'OrgChart', 'JoinRequest'],
  endpoints: {
    listMembers: { providesTags: [{ type: 'Member', id: 'LIST' }] },
    changeMemberRole: { invalidatesTags: ['Org', 'OrgChart', { type: 'Member', id: 'LIST' }] },
    listAssistantAssignments: { providesTags: [{ type: 'Assignment', id: 'LIST' }] },
    assignAssistant: { invalidatesTags: [{ type: 'Assignment', id: 'LIST' }] },
    revokeAssistantAssignment: { invalidatesTags: [{ type: 'Assignment', id: 'LIST' }] },
    getFaxSetting: { providesTags: ['FaxSetting'], keepUnusedDataFor: 0 },
    saveFaxSetting: { invalidatesTags: ['FaxSetting', 'Delivery'] },
    deleteFaxSetting: { invalidatesTags: ['FaxSetting', 'Delivery'] },
    getOrganization: { providesTags: ['Org'] },
    updateOrganization: { invalidatesTags: ['Org'] },
    rotateJoinCode: { invalidatesTags: ['Org'] },
    getOrgChart: { providesTags: ['OrgChart'] },
    listJoinRequests: { providesTags: ['JoinRequest'] },
    approveJoinRequests: { invalidatesTags: ['JoinRequest', 'OrgChart', { type: 'Member', id: 'LIST' }] },
    rejectJoinRequests: { invalidatesTags: ['JoinRequest'] },
    placeMember: { invalidatesTags: ['OrgChart'] },
    setMemberOffice: { invalidatesTags: ['Org', 'OrgChart', { type: 'Member', id: 'LIST' }] },
    createTeam: { invalidatesTags: ['OrgChart'] },
    updateTeam: { invalidatesTags: ['OrgChart'] },
    deleteTeam: { invalidatesTags: ['OrgChart', { type: 'Member', id: 'LIST' }] }, // 이전 팀장이 플래너가 된다
    appointTeamLeader: { invalidatesTags: ['OrgChart', { type: 'Member', id: 'LIST' }] },
  },
});

export const {
  useListMembersQuery,
  useChangeMemberRoleMutation,
  useCreateInvitationMutation,
  useListAssistantAssignmentsQuery,
  useAssignAssistantMutation,
  useRevokeAssistantAssignmentMutation,
  useGetFaxSettingQuery,
  useSaveFaxSettingMutation,
  useDeleteFaxSettingMutation,
  useGetOrganizationQuery,
  useUpdateOrganizationMutation,
  useRotateJoinCodeMutation,
  useGetOrgChartQuery,
  useListJoinRequestsQuery,
  useApproveJoinRequestsMutation,
  useRejectJoinRequestsMutation,
  usePlaceMemberMutation,
  useSetMemberOfficeMutation,
  useCreateTeamMutation,
  useUpdateTeamMutation,
  useDeleteTeamMutation,
  useAppointTeamLeaderMutation,
} = orgApi;
