// v2 서비스워커는 범위 /uiv2/ 에 따로 둔다(v1 은 범위 /, /uiv2/ 탐색을 가로채지 않게 막아 두었다).
// 새 버전 안내 화면은 아직 없다: 다음 방문 때 바뀐다.
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const base = import.meta.env.BASE_URL;
  void navigator.serviceWorker
    .register(`${base}sw.js`, { scope: base })
    .catch((e: unknown) => console.warn('서비스 워커 등록 실패', e));
}
