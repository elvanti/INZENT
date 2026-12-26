import type { ReactNode } from 'react';
import { BrandMark } from '../../atoms/brand-mark';
import { ChevronLeftIcon } from '../../atoms/icons';
import focus from '../../styles/focus.module.css';
import styles from './AuthSplit.module.css';

export type AuthSplitProps = {
  children: ReactNode;
  /** 화면 제목(h1). 없으면 본문이 제목을 그린다(가입 단계처럼 진행 표시가 제목 위에 올 때) */
  title?: ReactNode;
  /** 제목 아래 한 줄 안내 */
  description?: ReactNode;
  /** 제목 위에 YUZU 표지를 둔다(로그인). 표지는 제목의 일부로 읽힌다("YUZU 로그인") */
  logo?: boolean;
  /** 본문 아래 링크 줄 */
  footer?: ReactNode;
  /** 왼쪽 위 뒤로 가기 */
  back?: { label: string; onClick: () => void; disabled?: boolean };
  /** 브랜드 판 그림: 물결(로그인·가입), 고리(2단계 인증) */
  art?: 'wave' | 'ring';
  /** 본문 폭: sm 400(로그인·인증), md 440(가입) */
  width?: 'sm' | 'md';
};

/**
 * 설계사 비로그인 화면(로그인·2단계 인증·가입·재설정 등)의 틀. 시안 A01·A02·A19: 왼쪽 브랜드 판 + 오른쪽 가운데 본문.
 * 좁은 화면에서는 브랜드 판을 숨긴다. 본문 안의 입력·버튼은 시안 모양(data-control-look="outline")을 따른다.
 * 고객용 화면(서명·미청구·키 분실)은 AuthCard 를 쓴다.
 */
export function AuthSplit({
  children,
  title,
  description,
  logo,
  footer,
  back,
  art = 'wave',
  width = 'sm',
}: AuthSplitProps) {
  return (
    <div className={styles.page}>
      <aside className={styles.brand} data-art={art} aria-label="YUZU 소개">
        <p className={styles.brandRow}>
          <BrandMark size={48} />
          YUZU
        </p>
        <div className={styles.message}>
          <p className={styles.headline}>
            보험금 청구,
            <br />
            작성부터 전송까지 한 곳에서
          </p>
          <p className={styles.lead}>
            고객 정보 관리, 청구서 작성과 서명, 보험사 전송까지 이어서 할 수 있어요.
            <br />
            고객의 민감 정보는 암호화해 안전하게 보관해요.
          </p>
        </div>
      </aside>
      <main className={styles.main}>
        {back ? (
          <button
            type="button"
            className={[styles.back, focus.ring].join(' ')}
            aria-label={back.label}
            disabled={back.disabled}
            onClick={back.onClick}
          >
            <ChevronLeftIcon />
          </button>
        ) : null}
        <div className={styles.body} data-width={width} data-control-look="outline">
          {title ? (
            <div className={styles.head}>
              <h1 className={styles.title}>
                {logo ? (
                  <span className={styles.logo}>
                    <BrandMark size={48} />
                    <span className={styles.sr}>YUZU</span>
                  </span>
                ) : null}
                {logo ? ' ' : null}
                {title}
              </h1>
              {description ? <p className={styles.description}>{description}</p> : null}
            </div>
          ) : null}
          {children}
          {footer ? <div className={styles.footer}>{footer}</div> : null}
        </div>
      </main>
    </div>
  );
}
