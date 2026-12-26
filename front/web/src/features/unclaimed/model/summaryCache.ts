// 고객 목록 할 일 줄의 '미청구 48만원 · 알릴의무 2건'을 이 탭 메모리에만 둔다(목록을 다시 열 때 제출본을 또 풀지 않게).
// 같은 세션 주인(사용자·조직)과 같은 제출본(fileId)일 때만 쓰고, 결정(해당 없음·청구)을 바꾸면 그 고객 것을 지운다.
// 새로고침하면 사라진다.
const cache = new Map<string, { owner: string; fileId: string; text: string }>();

export const cachedSummary = (owner: string, customerId: string, fileId: string): string | null => {
  const hit = cache.get(customerId);
  return hit && hit.owner === owner && hit.fileId === fileId ? hit.text : null;
};
export const putSummary = (owner: string, customerId: string, fileId: string, text: string) => {
  cache.set(customerId, { owner, fileId, text });
};
export const forgetSummary = (customerId: string) => {
  cache.delete(customerId);
};
/** 테스트용: 모두 지운다 */
export const clearSummaries = () => cache.clear();
