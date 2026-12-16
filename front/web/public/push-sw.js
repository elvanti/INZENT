// 상담 일정 알림(웹 푸시, 0080) 서비스 워커 조각. vite-plugin-pwa 가 만든 sw.js 가 importScripts 로 읽는다(같은 출처).
// 알림 내용은 서버가 고객 이름 없이 만든다. 누르면 일정 화면만 연다.
self.addEventListener('push', (event) => {
  let d;
  try {
    d = event.data ? event.data.json() : {};
  } catch {
    d = {};
  }
  if (!d || typeof d !== 'object') d = {};
  event.waitUntil(
    self.registration.showNotification(typeof d.title === 'string' ? d.title : 'INZENT 알림', {
      body: typeof d.body === 'string' ? d.body : '',
      tag: typeof d.tag === 'string' ? d.tag : undefined,
      lang: 'ko',
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL('/my?tab=schedule', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      // 다른 탭을 이동시키면 작성 중이던 청구를 잃을 수 있다.
      const win = wins.find((w) => w.url === url);
      if (win) {
        await win.focus();
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});
