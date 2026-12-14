// 기기 분실 선언 상태 해석(DB 0076). 유예가 끝났으면 첫 기기 등록이 이전 기기를 폐기하고 새로 시작한다.
export interface KeyLoss {
  status: 'none' | 'active' | 'loss_pending';
  cooldownUntil: string | null;
}

/** 유예 중(아직 새 기기를 못 만든다)인가 */
export const lossWaiting = (k: KeyLoss | undefined, now = Date.now()) =>
  k?.status === 'loss_pending' && k.cooldownUntil !== null && Date.parse(k.cooldownUntil) > now;

/** 유예가 끝나 첫 기기로 다시 시작할 수 있는가 */
export const lossReady = (k: KeyLoss | undefined, now = Date.now()) =>
  k?.status === 'loss_pending' && !lossWaiting(k, now);

/** 유예 끝 시각을 한국 시간으로(예: 12월 15일 오후 8:10) */
export const formatUntil = (iso: string) =>
  new Intl.DateTimeFormat('ko-KR', {
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Seoul',
  }).format(new Date(iso));
