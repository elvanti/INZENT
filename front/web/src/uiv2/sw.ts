// v2 서비스워커는 범위 /uiv2/ 에 따로 둔다(v1 은 범위 /, /uiv2/ 탐색을 가로채지 않게 막아 두었다).
// 새 버전 안내 화면은 없다: 새 워커가 바로 넘겨받고(skipWaiting), 바뀌면 한 번 새로 읽는다.
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const base = import.meta.env.BASE_URL;
  void navigator.serviceWorker
    .register(`${base}sw.js`, { scope: base })
    .catch((e: unknown) => console.warn('서비스 워커 등록 실패', e));
  // 처음 설치할 때(앞선 워커가 없을 때)는 새로 읽지 않는다
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return;
    reloaded = true;
    window.location.reload();
  });
}
