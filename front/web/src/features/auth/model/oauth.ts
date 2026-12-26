// 소셜 로그인의 순수 로직: 업체 이름, 로그인 방법 구분, 업체에서 돌아온 주소 읽기. UI·DOM 비의존.
import type { OAuthProvider } from '../../../platform/api';

/** 버튼·연동 목록 순서(시안 A01: 카카오·네이버·Google·Apple) */
export const PROVIDERS: readonly OAuthProvider[] = ['kakao', 'naver', 'google', 'apple'];
/** 구글·애플은 업체 지침대로 영문 이름(Google로 로그인) */
export const PROVIDER_LABELS: Record<OAuthProvider, string> = {
  naver: '네이버',
  kakao: '카카오',
  google: 'Google',
  apple: 'Apple',
};
export const isProvider = (v: unknown): v is OAuthProvider => PROVIDERS.includes(v as OAuthProvider);

/** 이 브라우저에서 마지막으로 로그인한 방법(최근 사용 표시용). 이메일 주소 등 계정 정보는 담지 않는다 */
export type LoginMethod = 'email' | OAuthProvider;
export const isLoginMethod = (v: unknown): v is LoginMethod => v === 'email' || isProvider(v);

/** 업체로 떠나기 전에 남겨 두는 것(돌아와서 이어 가기). 비밀은 담지 않는다(state 확인은 서버 쿠키가 한다) */
export interface PendingOAuth {
  provider: OAuthProvider;
  intent: 'login' | 'link';
  /** 로그인 뒤 갈 곳 */
  from?: string;
  /** 가입으로 이어지면 돌아갈 가입 화면 주소(가입 링크의 코드·팀 포함) */
  signupPath?: string;
}
export function parsePending(raw: string | null): PendingOAuth | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<PendingOAuth>;
    if (!isProvider(v.provider) || (v.intent !== 'login' && v.intent !== 'link')) return null;
    const path = (s: unknown) => (typeof s === 'string' && s.startsWith('/') && !s.startsWith('//') ? s : undefined);
    return { provider: v.provider, intent: v.intent, from: path(v.from), signupPath: path(v.signupPath) };
  } catch {
    return null;
  }
}

/** 업체에서 돌아온 주소의 쿼리: code·state, 또는 사용자가 동의를 취소한 경우 등의 error */
export type CallbackQuery = { kind: 'code'; code: string; state: string } | { kind: 'denied' } | { kind: 'invalid' };
export function readCallback(search: string): CallbackQuery {
  const q = new URLSearchParams(search);
  const code = q.get('code');
  const state = q.get('state');
  if (q.get('error')) return { kind: 'denied' };
  return code && state ? { kind: 'code', code, state } : { kind: 'invalid' };
}
