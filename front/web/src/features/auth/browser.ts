// DOM 에 직접 닿는 도우미(모바일 포팅 때 이 파일만 바꾼다).
import { joinLinkPath } from '@inzent/shared';
import { isLoginMethod, parsePending, type LoginMethod, type PendingOAuth } from './model/oauth';

/** 이 웹 주소 기준 가입 링크(조직 코드, 팀이 있으면 팀까지) */
export const joinLinkUrl = (code: string, teamId?: string | null) =>
  `${window.location.origin}${joinLinkPath(code, teamId ?? undefined)}`;

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

// ───────── 소셜 로그인 ─────────
// 최근 로그인 방법은 localStorage(이 브라우저에 오래), 업체로 떠난 동안의 이어 가기 정보는 sessionStorage(이 탭에만).
// 둘 다 방법·주소만 담는다(토큰·이메일 없음).
const LAST_LOGIN_KEY = 'bz.lastLogin';
const PENDING_KEY = 'bz.oauth';

export function lastLoginMethod(): LoginMethod | null {
  try {
    const v = window.localStorage.getItem(LAST_LOGIN_KEY);
    return isLoginMethod(v) ? v : null;
  } catch {
    return null;
  }
}
export function rememberLoginMethod(m: LoginMethod): void {
  try {
    window.localStorage.setItem(LAST_LOGIN_KEY, m);
  } catch {
    // 저장소를 막아 둔 브라우저: 최근 사용 표시만 빠진다
  }
}

export function savePendingOAuth(p: PendingOAuth): void {
  window.sessionStorage.setItem(PENDING_KEY, JSON.stringify(p));
}
export function readPendingOAuth(): PendingOAuth | null {
  try {
    return parsePending(window.sessionStorage.getItem(PENDING_KEY));
  } catch {
    return null;
  }
}
/** 돌아와서 한 번 쓰면 지운다(뒤로 가기로 다시 와도 이어 가지 않게) */
export function clearPendingOAuth(): void {
  try {
    window.sessionStorage.removeItem(PENDING_KEY);
  } catch {
    // 지우지 못해도 서버 state 는 한 번만 통과한다
  }
}

/** 업체 로그인 화면으로 떠난다(주소는 서버가 만든 것만) */
export function goToProvider(url: string): void {
  window.location.assign(url);
}
