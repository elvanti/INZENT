import { useEffect, useState } from 'react';
import { PwaUpdateNotice } from './PwaUpdateNotice';

const UPDATE_CHECK_MS = 60 * 60 * 1000;

/** 등록은 번들된 외부 스크립트로 해 CSP script-src 'self' 를 지킨다(인라인·workbox-window 의존 없음). 1시간마다 업데이트를 확인한다. */
export function PwaUpdatePrompt() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    let reloading = false;
    const onControllerChange = () => {
      if (reloading) return;
      reloading = true;
      location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    void navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
      .then((reg) => {
        const watch = () => {
          // 이미 SW가 제어 중일 때만(첫 설치는 안내하지 않는다)
          if (reg.waiting && navigator.serviceWorker.controller) setWaiting(reg.waiting);
        };
        watch();
        reg.addEventListener('updatefound', () => {
          reg.installing?.addEventListener('statechange', watch);
        });
        timer = setInterval(() => void reg.update(), UPDATE_CHECK_MS);
      })
      .catch((e: unknown) => console.warn('서비스 워커 등록 실패', e));
    return () => {
      clearInterval(timer);
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
    };
  }, []);
  return (
    <PwaUpdateNotice needRefresh={waiting !== null} onUpdate={() => waiting?.postMessage({ type: 'SKIP_WAITING' })} />
  );
}
