// 상태 배지 색(잉크·제이드 시안): 서명 대기=꿀색, 전송 중=데님, 전송 완료=제이드, 실패=벽돌. 나머지는 중립.
export const STATUS_TONE = {
  awaiting_signature: 'warning',
  sending: 'info',
  sent: 'success',
  failed: 'danger',
  partially_failed: 'danger',
  canceled: 'neutral',
} as const;
