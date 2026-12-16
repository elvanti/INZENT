// 웹 푸시 발송(0080, 2026-12-16 사용자 결정: Firebase 없이 브라우저 표준 웹 푸시 + VAPID).
// 내용은 받는 브라우저 키로 암호화되어(RFC 8291) 푸시 서비스(구글·모질라·애플·MS)는 읽지 못한다.
// 서버가 구독 주소로 직접 요청을 보내므로 알려진 푸시 서비스 주소만 받는다(내부망 등 아무 주소로 요청하게 하지 않는다).
import webpush from 'web-push';

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}
/** 알림 한 건. 고객 이름·연락처·메모를 넣지 않는다(잠금 화면에 그대로 보인다) */
export interface PushMessage {
  title: string;
  body: string;
  /** 누르면 열 앱 안 경로('/'로 시작) */
  url: string;
  /** 같은 tag 는 기기에서 한 알림으로 바뀐다 */
  tag?: string;
}
/** sent: 받음 / gone: 구독이 끝났다(지운다) / failed: 이번만 실패 */
export type PushResult = 'sent' | 'gone' | 'failed';

export interface PushSender {
  /** 브라우저 구독에 쓰는 VAPID 공개키(base64url) */
  readonly publicKey: string;
  send(to: PushTarget, msg: PushMessage, opts?: { ttlSec?: number }): Promise<PushResult>;
}

/** 브라우저 푸시 서비스 호스트(정확히 같거나 그 하위 도메인) */
const PUSH_HOSTS = ['fcm.googleapis.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com'];

/** 알려진 푸시 서비스의 https 주소인가(포트·사용자 정보 없이) */
export function isPushEndpoint(endpoint: string): boolean {
  let u: URL;
  try {
    u = new URL(endpoint);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.port !== '' || u.username || u.password) return false;
  const h = u.hostname.toLowerCase();
  return PUSH_HOSTS.some((d) => h === d || h.endsWith(`.${d}`));
}

export class WebPushSender implements PushSender {
  readonly publicKey: string;
  readonly #vapid: { subject: string; publicKey: string; privateKey: string };
  readonly #post: typeof webpush.sendNotification;

  constructor(o: {
    publicKey: Uint8Array;
    privateKey: Uint8Array;
    subject: string;
    /** 테스트 주입 */
    post?: typeof webpush.sendNotification;
  }) {
    this.publicKey = Buffer.from(o.publicKey).toString('base64url');
    this.#vapid = {
      subject: o.subject,
      publicKey: this.publicKey,
      privateKey: Buffer.from(o.privateKey).toString('base64url'),
    };
    this.#post = o.post ?? webpush.sendNotification.bind(webpush);
  }

  async send(to: PushTarget, msg: PushMessage, opts: { ttlSec?: number } = {}): Promise<PushResult> {
    if (!isPushEndpoint(to.endpoint)) return 'gone';
    try {
      await this.#post({ endpoint: to.endpoint, keys: { p256dh: to.p256dh, auth: to.auth } }, JSON.stringify(msg), {
        vapidDetails: this.#vapid,
        TTL: opts.ttlSec ?? 60 * 60,
        urgency: 'high',
        timeout: 10_000,
      });
      return 'sent';
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      return status === 404 || status === 410 ? 'gone' : 'failed';
    }
  }
}
