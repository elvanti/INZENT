// 카카오톡 공유(2026-12-15 사용자 결정): 공유 창을 거치지 않고 카카오톡 친구 고르기를 연다.
// SDK 는 외부 CDN 이 아니라 받아 둔 사본(public/vendor/kakao, 무결성 검사)을 같은 출처에서 읽는다(script-src 'self').
// SDK 가 나가는 곳은 CSP 에 연 두 곳뿐이다: 휴대폰은 kapi.kakao.com 에 템플릿을 확인받고 카카오톡 앱을 열고,
// PC 는 sharer.kakao.com 팝업에 폼을 보낸다(connect-src·form-action, security-headers.json).

/** 카카오 개발자 앱의 JavaScript 키. 브라우저에 드러나는 값이고 등록한 도메인에서만 쓰인다. 비어 있으면 카카오 공유를 쓰지 않는다 */
export const KAKAO_JS_KEY = '';

const SDK_SRC = '/vendor/kakao/kakao-2.8.5.min.js';
const SDK_INTEGRITY = 'sha384-v6JKY3z4FUkWq21oZDHZe74YvuPk/WUrVLrDHTBojHXClOSa3iXy7sCXPY1jkFbj';

interface KakaoLink {
  mobileWebUrl: string;
  webUrl: string;
}
interface KakaoSdk {
  init(key: string): void;
  isInitialized(): boolean;
  Share: {
    sendDefault(t: {
      objectType: 'feed';
      content: { title: string; description: string; imageUrl: string; link: KakaoLink };
      buttons: { title: string; link: KakaoLink }[];
    }): void;
  };
}

let loading: Promise<KakaoSdk> | null = null;

function loadSdk(): Promise<KakaoSdk> {
  const w = window as unknown as { Kakao?: KakaoSdk };
  if (w.Kakao) return Promise.resolve(w.Kakao);
  loading ??= new Promise<KakaoSdk>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SDK_SRC;
    s.integrity = SDK_INTEGRITY;
    s.crossOrigin = 'anonymous';
    s.async = true;
    s.onload = () => (w.Kakao ? resolve(w.Kakao) : reject(new Error('kakao sdk')));
    s.onerror = () => {
      loading = null;
      s.remove();
      reject(new Error('kakao sdk'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

export const kakaoShareAvailable = () => KAKAO_JS_KEY !== '';

/** 링크를 보여 줄 때 미리 읽는다. PC 팝업은 누른 직후에 열어야 막히지 않아서, 누른 뒤 SDK 를 받으면 늦을 수 있다 */
export function preloadKakao(): void {
  if (kakaoShareAvailable()) void loadSdk().catch(() => undefined);
}

/**
 * 링크를 카카오톡으로 보낸다. 키가 없거나 SDK 를 읽지 못하면 false(부르는 쪽이 복사로 넘어간다).
 * 링크 미리보기 이미지는 이 출처의 /og/link.png(링크 주소와 같은 도메인이어야 카카오가 받아 준다)
 */
export async function shareLinkToKakao(m: { link: string; title: string; description: string }): Promise<boolean> {
  if (!kakaoShareAvailable()) return false;
  let sdk: KakaoSdk;
  try {
    sdk = await loadSdk();
  } catch {
    return false;
  }
  if (!sdk.isInitialized()) sdk.init(KAKAO_JS_KEY);
  const link = { mobileWebUrl: m.link, webUrl: m.link };
  sdk.Share.sendDefault({
    objectType: 'feed',
    content: { title: m.title, description: m.description, imageUrl: `${location.origin}/og/link.png`, link },
    buttons: [{ title: '열기', link }],
  });
  return true;
}
