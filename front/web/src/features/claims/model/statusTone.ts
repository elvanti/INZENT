// 상태 배지 색(Figma D01): 작성 중·전송 중=파랑, 청구 완료=초록, 일부 실패=주황, 전송 실패=빨강. 나머지는 회색.
export const STATUS_TONE = {
  draft: 'info',
  sending: 'info',
  sent: 'success',
  partially_failed: 'warning',
  failed: 'danger',
} as const;
