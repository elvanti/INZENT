// 상담 일정 알림(웹 푸시, 0080) API. 서버 공개키를 받고, 이 브라우저 구독을 넣고 빼고, 시험 알림을 보낸다
import { generatedApi } from '../../platform/api/generated';

const api = generatedApi.enhanceEndpoints({ endpoints: {} });

export const {
  useGetPushConfigQuery,
  useCheckPushSubscriptionMutation,
  usePutPushSubscriptionMutation,
  useDeletePushSubscriptionMutation,
  useSendPushTestMutation,
} = api;
