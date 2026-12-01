// 서명 링크 복사·공유(D-053 T2-6, FN-066). 링크(토큰 포함)는 props 로만 받아 렌더하고 로그·store 에 남기지 않는다.
// 복사 실패(권한·비보안 컨텍스트)면 선택하기 쉬운 텍스트 영역으로 폴백한다. sign 쪽 코드는 import 하지 않는다(R39b 격리).
import { useState } from 'react';
import { Button, useToast } from '@bozone/ui';
import styles from './claims.module.css';

export function SigningLinkShare({ link }: { link: string }) {
  const toast = useToast();
  const [fallback, setFallback] = useState(false);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setFallback(false);
      toast.show({ tone: 'success', title: '링크를 복사했습니다.' });
    } catch {
      setFallback(true);
      toast.show({ tone: 'warning', title: '복사하지 못했습니다. 아래 링크를 선택해 복사해 주세요.' });
    }
  };
  const share = async () => {
    try {
      await navigator.share({ title: '서명 요청', url: link });
    } catch (e) {
      // 사용자가 공유창을 닫은 경우(AbortError)는 정상. 그 외 실패는 복사 폴백.
      if (!(e instanceof DOMException && e.name === 'AbortError')) setFallback(true);
    }
  };
  return (
    <>
      <code className={styles.secret} aria-label="서명 링크">
        {link}
      </code>
      <Button variant="secondary" onClick={() => void copy()}>
        링크 복사
      </Button>
      {canShare ? (
        <Button variant="secondary" onClick={() => void share()}>
          공유
        </Button>
      ) : null}
      {fallback ? (
        <textarea
          readOnly
          aria-label="복사용 서명 링크"
          value={link}
          rows={3}
          onFocus={(e) => e.currentTarget.select()}
          style={{ width: '100%' }}
        />
      ) : null}
    </>
  );
}
