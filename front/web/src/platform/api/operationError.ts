// 저장·발급 등 작업 오류를 화면 문구로. `messages`는 화면별 코드 문구, 없으면 서버 문구. UI·React 비의존.
import { errorOf } from './errors';

export function operationError(e: unknown, messages: Record<string, string> = {}): string {
  const v = errorOf(e);
  return messages[v.code] ?? v.message;
}
