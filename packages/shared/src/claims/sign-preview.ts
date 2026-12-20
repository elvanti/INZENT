/**
 * 대면 서명 화면이 보여 주는 미리보기 글. 서명에 이 글의 SHA-256 을 남기고, 서버는 지금 청구로 같은 글을 만들어 대조한다
 * (화면을 연 뒤 대상·피보험자가 바뀐 청구에 이전 화면의 서명이 붙지 않게). 보험사는 대상 순서(seq)대로.
 */
export function inPersonSignPreview(c: {
  claimNo: number | string;
  insuredName: string;
  insurerNames: string[];
}): string {
  return `INZENT 대면 서명\n청구 ${c.claimNo}번\n피보험자 ${c.insuredName}\n보험사 ${c.insurerNames.join(', ')}`;
}
