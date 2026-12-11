// DOM 에 직접 닿는 도우미(모바일 포팅 때 이 파일만 바꾼다).
import { joinLinkPath } from '@inzent/shared';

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
