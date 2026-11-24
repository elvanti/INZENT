// 저장·발급 등 작업 오류를 화면 문구로(FN-057). 유예 중 거부(423 keys_loss_pending)면 키 분실 화면 링크를 덧붙인다.
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { errorOf } from '../../../platform/api/errors';

/** 오류 → Notice 안에 넣을 내용. `messages`는 화면별 코드 문구. 링크 여부는 HTTP 상태가 아니라 오류 코드로만 정한다(423은 다른 뜻으로도 쓰인다) */
export function operationError(e: unknown, messages: Record<string, string> = {}): ReactNode {
  const v = errorOf(e);
  const message = messages[v.code] ?? v.message;
  if (v.code !== 'keys_loss_pending') return message;
  return (
    <>
      {message} <Link to="/security/key-loss">내 키 분실 상태 보기</Link>
    </>
  );
}
