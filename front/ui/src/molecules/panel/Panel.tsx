import { useId, type FormHTMLAttributes, type HTMLAttributes, type ReactNode } from 'react';
import styles from './Panel.module.css';

export type PanelProps = Omit<HTMLAttributes<HTMLElement>, 'title'> &
  Pick<FormHTMLAttributes<HTMLFormElement>, 'noValidate'> & {
    /** 패널 제목. 없으면 머리줄을 그리지 않는다 */
    title?: ReactNode;
    /** 제목 오른쪽 액션(버튼·배지 등) */
    actions?: ReactNode;
    /** 제목 수준. 화면 제목(h1) 아래 구역은 2, 패널 안 패널은 3 */
    headingLevel?: 2 | 3;
    /** 제목 요소 id. 생략하면 만든다. section·form 은 aria-label(ledby)을 따로 주지 않으면 이 제목으로 이름 붙는다 */
    titleId?: string;
    /** form 이면 패널 전체가 폼이다(onSubmit·noValidate 를 그대로 넘긴다) */
    as?: 'section' | 'div' | 'nav' | 'article' | 'form';
  };

/** 화면 안 한 구역(테두리 카드). 제목·액션 머리줄 + 내용 */
export function Panel({
  title,
  actions,
  headingLevel = 2,
  titleId,
  as: Tag = 'section',
  className,
  children,
  ...rest
}: PanelProps) {
  const autoId = useId();
  const headingId = titleId ?? autoId;
  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  const named = rest['aria-label'] !== undefined || rest['aria-labelledby'] !== undefined;
  return (
    <Tag
      className={[styles.panel, className].filter(Boolean).join(' ')}
      aria-labelledby={title && (Tag === 'section' || Tag === 'form') && !named ? headingId : undefined}
      {...rest}
    >
      {title || actions ? (
        <div className={styles.head}>
          {title ? (
            <Heading id={headingId} className={styles.title}>
              {title}
            </Heading>
          ) : null}
          {actions}
        </div>
      ) : null}
      {children}
    </Tag>
  );
}
