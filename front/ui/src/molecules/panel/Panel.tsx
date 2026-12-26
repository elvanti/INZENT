import { useId, type FormHTMLAttributes, type HTMLAttributes, type ReactNode } from 'react';
import styles from './Panel.module.css';

export type PanelProps = Omit<HTMLAttributes<HTMLElement>, 'title'> &
  // noValidate 는 as="form" 일 때만 쓴다
  Pick<FormHTMLAttributes<HTMLFormElement>, 'noValidate'> & {
    /** 패널 제목. 없으면 머리줄을 그리지 않는다 */
    title?: ReactNode;
    /** 제목 바로 뒤 건수(시안 08 고객 상세 카드의 '4건'). 제목에 붙어 읽힌다 */
    count?: ReactNode;
    /** 제목 오른쪽 액션(버튼·배지 등) */
    actions?: ReactNode;
    /** 제목 수준. 화면 제목(h1) 아래 구역은 2, 패널 안 패널은 3 */
    headingLevel?: 2 | 3;
    /** 다른 패널 안에 넣을 때: 테두리·바탕·안쪽 여백 없이 제목과 내용만 */
    plain?: boolean;
    /** brand: 파란 카드(시안 08 고객 등록 기본 정보 등). 안의 입력칸·글자가 파란 바탕용 모양을 쓴다 */
    tone?: 'brand';
    /** dashboard: 시안 08 고객 상세 카드(안쪽 여백 28·모서리 20·머리와 내용 사이 26) */
    variant?: 'dashboard';
    /** form 이면 패널 전체가 폼이다(onSubmit·noValidate 를 그대로 넘긴다) */
    as?: 'section' | 'div' | 'nav' | 'article' | 'form';
  };

/** 화면 안 한 구역(테두리 카드). 제목·액션 머리줄 + 내용 */
export function Panel({
  title,
  count,
  actions,
  headingLevel = 2,
  plain = false,
  tone,
  variant,
  as: Tag = 'section',
  className,
  children,
  ...rest
}: PanelProps) {
  // section·form 은 aria-label(ledby)을 따로 주지 않으면 제목으로 이름 붙는다
  const headingId = useId();
  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  const named = rest['aria-label'] !== undefined || rest['aria-labelledby'] !== undefined;
  return (
    <Tag
      className={[styles.panel, className].filter(Boolean).join(' ')}
      data-plain={plain || undefined}
      data-tone={tone}
      data-variant={variant}
      data-surface={tone === 'brand' ? 'brand' : undefined}
      aria-labelledby={title && (Tag === 'section' || Tag === 'form') && !named ? headingId : undefined}
      {...rest}
    >
      {title || actions ? (
        <div className={styles.head}>
          {title ? (
            <Heading id={headingId} className={styles.title}>
              {title}
              {count !== undefined ? <span className={styles.count}> {count}</span> : null}
            </Heading>
          ) : null}
          {actions}
        </div>
      ) : null}
      {children}
    </Tag>
  );
}
