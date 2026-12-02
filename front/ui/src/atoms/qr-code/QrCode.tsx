// otpauth URI 등 텍스트를 QR 이미지(data URL)로 보여 준다. CSP img-src data: 만 필요하고 style 태그는 쓰지 않는다.
// 변환기는 부모가 준다(`qrcode` 패키지의 toDataURL). front/ui에 qrcode 의존성이 생기면 기본값으로 연결한다.
// text(비밀 시드 포함)는 alt·title·로그에 넣지 않는다.
import { useEffect, useState } from 'react';
import styles from './QrCode.module.css';

export interface QrCodeProps {
  text: string;
  toDataUrl: (text: string) => Promise<string>;
  /** 이미지 설명. 비밀 값을 넣지 않는다. */
  alt: string;
  size?: number;
  onError?: () => void;
}

export function QrCode({ text, toDataUrl, alt, size = 192, onError }: QrCodeProps) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setSrc(null);
    setFailed(false);
    toDataUrl(text).then(
      (u) => alive && setSrc(u),
      () => {
        if (!alive) return;
        setFailed(true); // 변환이 끝났으니 로딩(aria-busy)도 끝낸다
        onError?.();
      },
    );
    return () => {
      alive = false;
    };
  }, [text, toDataUrl, onError]);

  return src ? (
    <img src={src} alt={alt} width={size} height={size} className={styles.qr} />
  ) : (
    <div aria-busy={failed ? undefined : 'true'} role="img" aria-label={alt} className={styles.qr} />
  );
}
