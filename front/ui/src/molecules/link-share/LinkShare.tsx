import { useState } from 'react';
import { Button } from '../../atoms/button';
import styles from './LinkShare.module.css';

/**
 * 문자 앱을 여는 주소. 받는 번호는 숫자만 남긴다.
 * 본문 앞 구분자는 `?&body=`: 안드로이드는 `?body=`, iOS는 `&body=`를 읽는데 이 모양이면 둘 다 본문을 채운다
 */
export function smsHref(phone: string | null | undefined, body: string): string {
  const to = (phone ?? '').replace(/[^\d+]/g, '');
  return `sms:${to}?&body=${encodeURIComponent(body)}`;
}

export type LinkShareProps = {
  /** 보낼 링크(화면에 그대로 보인다) */
  link: string;
  /** 카카오톡·문자로 보낼 안내문 전체(링크 포함) */
  message: string;
  /** 휴대폰 공유 창 제목 */
  title: string;
  /** 문자 받는 사람 번호. 없으면 문자 앱에서 고른다 */
  phone?: string | null;
  /** 카카오톡 친구 고르기를 바로 연다(카카오 공유). 열었으면 true, 쓸 수 없으면 false → 공유 창·복사로 넘어간다 */
  sendKakao?: () => Promise<boolean>;
};

/**
 * 휴대폰 브라우저인지. PC 크롬·엣지에도 navigator.share 가 있지만 Windows 공유 창에는 카카오톡이 없어,
 * 공유 창은 휴대폰에서만 쓴다(2026-12-15 사용자 제보: PC에서 눌러도 카톡이 안 뜬다)
 */
export function isMobileBrowser(nav: Navigator = navigator): boolean {
  const data = (nav as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData;
  if (data && typeof data.mobile === 'boolean') return data.mobile;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent);
}

/**
 * 고객에게 링크 보내기: 카카오톡(휴대폰은 공유 창, PC는 안내문 복사 → 채팅창에 붙여 넣기), 문자(문자 앱을 안내문이 채워진 채로 연다), 복사.
 * 카카오 SDK·문자 발송 업체 없이 설계사 기기의 앱으로 보낸다(외부 스크립트는 CSP가 막는다)
 */
export function LinkShare({ link, message, title, phone, sendKakao }: LinkShareProps) {
  const [status, setStatus] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setStatus({ tone: 'ok', text: done });
    } catch {
      setStatus({ tone: 'error', text: '복사하지 못했습니다. 위 링크를 길게 눌러 복사해 주세요.' });
    }
  };

  const toKakao = async () => {
    setStatus(null);
    if (sendKakao && (await sendKakao().catch(() => false))) {
      setStatus({ tone: 'ok', text: '카카오톡에서 고객을 골라 보내 주세요.' });
      return;
    }
    if (isMobileBrowser() && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text: message });
        setStatus({ tone: 'ok', text: '공유 창에서 카카오톡을 골라 고객에게 보내 주세요.' });
        return;
      } catch (e) {
        // 사용자가 닫음: 아무것도 하지 않는다. 그 밖의 실패는 복사로 넘어간다
        if (e instanceof DOMException && e.name === 'AbortError') return;
      }
    }
    await copy(message, '안내문과 링크를 복사했습니다. 카카오톡에서 고객 채팅방을 열고 붙여 넣어 주세요.');
  };

  const toSms = () => {
    setStatus({
      tone: 'ok',
      text: '문자 앱이 열리면 받는 사람을 확인하고 보내 주세요. PC에서 열리지 않으면 [안내문 복사]로 복사해 휴대폰 문자로 보내 주세요.',
    });
    window.location.href = smsHref(phone, message);
  };

  return (
    <div className={styles.root}>
      <code className={styles.link} aria-label="보낼 링크">
        {link}
      </code>
      <div className={styles.actions}>
        <Button onClick={() => void toKakao()}>카카오톡으로 보내기</Button>
        <Button onClick={toSms}>문자로 보내기</Button>
        <Button variant="secondary" onClick={() => void copy(message, '안내문과 링크를 복사했습니다.')}>
          안내문 복사
        </Button>
        <Button variant="secondary" onClick={() => void copy(link, '링크를 복사했습니다.')}>
          링크만 복사
        </Button>
      </div>
      {status ? (
        <p className={styles.status} data-tone={status.tone} role={status.tone === 'error' ? 'alert' : 'status'}>
          {status.text}
        </p>
      ) : null}
    </div>
  );
}
