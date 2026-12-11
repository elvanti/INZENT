// 미청구 보험금 찾기 설계사 API(RTK Query). 생성물에 tags 만 덧붙인다. 링크 원문(토큰)은 발급 응답에만 있고 목록에는 없다.
import { generatedApi } from '../../platform/api/generated';

const api = generatedApi.enhanceEndpoints({
  // Coupon: 링크를 보내거나 회수하면 쿠폰 창의 '새로 보낼 수 있는 링크' 수가 바뀐다
  addTagTypes: ['UnclaimedLink', 'UnclaimedDecisions', 'Coupon'],
  endpoints: {
    listUnclaimedLinks: { providesTags: (_r, _e, a) => [{ type: 'UnclaimedLink', id: a.id }] },
    issueUnclaimedLink: { invalidatesTags: (_r, _e, a) => [{ type: 'UnclaimedLink', id: a.id }, 'Coupon'] },
    revokeUnclaimedLink: { invalidatesTags: ['Coupon'] },
    // 회수 인자는 링크 id 라 고객 단위 태그를 모른다 — 화면이 회수 뒤 목록을 다시 받는다
    getUnclaimedDecisions: { providesTags: (_r, _e, a) => [{ type: 'UnclaimedDecisions', id: a.id }] },
  },
});

export const unclaimedApi = api;
export const { useListUnclaimedLinksQuery, useIssueUnclaimedLinkMutation, useRevokeUnclaimedLinkMutation } = api;
