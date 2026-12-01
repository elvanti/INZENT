import { Link } from 'react-router';
import { Notice } from '@bozone/ui';

/**
 * N25 B(D-053): 민감 열람·전송·반출, 기기 승인·분실 선언은 2단계 인증(TOTP) 등록이 필수다(비밀번호로 대신하지 않는다).
 * 미등록자에게 등록을 안내한다. action은 "기기 승인" 같은 작업 이름.
 */
export function TotpRequiredNotice({ action }: { action: string }) {
  return (
    <Notice tone="warning">
      {action}에는 2단계 인증(인증 앱) 등록이 필요합니다. <Link to="/security">보안 설정에서 2단계 인증 등록하기</Link>
    </Notice>
  );
}
