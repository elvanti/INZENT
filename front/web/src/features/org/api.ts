// 조직 관리 API(RTK Query): 구성원·역할·초대·보조자 배정. 생성물(platform/api/generated.ts)에 tags를 덧붙이고(enhanceEndpoints) 훅을 export한다.
// DB 정책이 최종(owner/admin), 화면은 shared rbac로 먼저 가린다. 구성원·배정은 고객 민감 응답이 아니라 기본 캐시 수명을 쓴다.
import { generatedApi } from '../../platform/api/generated';

export const orgApi = generatedApi.enhanceEndpoints({
  addTagTypes: ['Member', 'Assignment'],
  endpoints: {
    listMembers: { providesTags: [{ type: 'Member', id: 'LIST' }] },
    changeMemberRole: { invalidatesTags: [{ type: 'Member', id: 'LIST' }] },
    listAssistantAssignments: { providesTags: [{ type: 'Assignment', id: 'LIST' }] },
    assignAssistant: { invalidatesTags: [{ type: 'Assignment', id: 'LIST' }] },
    revokeAssistantAssignment: { invalidatesTags: [{ type: 'Assignment', id: 'LIST' }] },
  },
});

export const {
  useListMembersQuery,
  useChangeMemberRoleMutation,
  useCreateInvitationMutation,
  useListAssistantAssignmentsQuery,
  useAssignAssistantMutation,
  useRevokeAssistantAssignmentMutation,
} = orgApi;
