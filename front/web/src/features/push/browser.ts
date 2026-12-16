// 브라우저 푸시 구독(서비스 워커 PushManager). DOM·브라우저 API 는 이 파일에만 둔다(모바일 포팅 때 바꿀 곳).
// 서비스 워커는 배포본(PwaUpdatePrompt 가 /sw.js 등록)에만 있다. 개발 서버에서는 등록이 없어 '지원 안 함'으로 본다.

export interface PushKeys {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** 이 브라우저가 웹 푸시를 받을 수 있는가(아이폰은 홈 화면에 추가한 앱에서만 PushManager 가 있다) */
export const pushSupported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export const notificationPermission = (): NotificationPermission | 'unsupported' =>
  pushSupported() ? Notification.permission : 'unsupported';

const registration = async () => (pushSupported() ? ((await navigator.serviceWorker.getRegistration()) ?? null) : null);

const fromB64url = (s: string) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};
const sameKey = (a: ArrayBuffer | null, b: Uint8Array) => {
  if (!a || a.byteLength !== b.length) return false;
  const x = new Uint8Array(a);
  return x.every((v, i) => v === b[i]);
};
const keysOf = (s: PushSubscription): PushKeys => {
  const j = s.toJSON();
  return { endpoint: s.endpoint, p256dh: j.keys?.p256dh ?? '', auth: j.keys?.auth ?? '' };
};

/** 지금 이 브라우저의 구독(없으면 null) */
export async function currentPush(publicKey: string): Promise<PushKeys | null> {
  const s = await (await registration())?.pushManager.getSubscription();
  return s && sameKey(s.options.applicationServerKey, fromB64url(publicKey)) ? keysOf(s) : null;
}

export class PushNotReady extends Error {}
export class PushDenied extends Error {}

/** 알림 권한을 묻고 구독한다. 반드시 사용자가 버튼을 눌렀을 때 부른다. 서버 키가 바뀌었으면 새로 구독한다 */
export async function subscribePush(publicKey: string): Promise<PushKeys> {
  const reg = await registration();
  if (!reg) throw new PushNotReady('앱이 아직 준비되지 않았습니다. 새로고침한 뒤 다시 눌러 주세요.');
  if ((await Notification.requestPermission()) !== 'granted')
    throw new PushDenied('알림이 허용되지 않았습니다. 브라우저 설정에서 이 사이트의 알림을 허용해 주세요.');
  const key = fromB64url(publicKey);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub.options.applicationServerKey, key)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  return keysOf(sub);
}

/** 이 브라우저 구독을 끝낸다. 끝낸 주소(서버에서도 지울 것)를 돌려준다 */
export async function unsubscribePush(): Promise<string | null> {
  const s = await (await registration())?.pushManager.getSubscription();
  if (!s) return null;
  await s.unsubscribe();
  return s.endpoint;
}

/** 아이폰·아이패드인데 홈 화면 앱이 아닌가(안내 문구용) */
export const iosNeedsHomeScreen = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) && !window.matchMedia('(display-mode: standalone)').matches;
