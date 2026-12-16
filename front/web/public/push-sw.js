// 상담 일정 알림(웹 푸시, 0080) 서비스 워커 조각. vite-plugin-pwa 가 만든 sw.js 가 importScripts 로 읽는다(같은 출처).
// 알림 내용은 서버가 고객 이름 없이 만든다. 누르면 앱 안 경로만 연다(다른 출처 주소는 무시).
self.addEventListener('push', (event) => {
  let d;
  try {
    d = event.data ? event.data.json() : {};
  } catch {
    d = {};
  }
  if (!d || typeof d !== 'object') d = {};
  const url = typeof d.url === 'string' && d.url.startsWith('/') && !d.url.startsWith('//') ? d.url : '/';
  event.waitUntil(
    self.registration.showNotification(typeof d.title === 'string' ? d.title : 'INZENT 알림', {
      body: typeof d.body === 'string' ? d.body : '',
      tag: typeof d.tag === 'string' ? d.tag : undefined,
      lang: 'ko',
      data: { url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? '/', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const win = wins.find((w) => new URL(w.url).origin === self.location.origin);
      if (win) {
        await win.focus();
        if ('navigate' in win) await win.navigate(url);
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});
