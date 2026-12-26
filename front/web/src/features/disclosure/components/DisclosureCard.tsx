import type { CSSProperties } from 'react';
import { AlertIcon, Badge, Panel } from '@yuzu/ui';
import dash from '@yuzu/ui/styles/dashboard.module.css';
import type { CustomerSubmission, DisclosureItem, DisclosureJudgement } from '../../unclaimed';
import styles from './DisclosureCard.module.css';

/** 카드에 보이는 항목 수(나머지는 [전체 질문 보기]) */
const SHOWN = 2;
const dot = (ymd: string) => ymd.replaceAll('-', '.');
const ms = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`);
const yearsBefore = (ymd: string, n: number) => `${Number(ymd.slice(0, 4)) - n}${ymd.slice(4)}`;

/** 기준일 5년 전 ~ 기준일 사이 위치(0~100%) */
function at(item: DisclosureItem, ref: string): string {
  const from = ms(yearsBefore(ref, 5));
  const span = ms(ref) - from;
  const p = span > 0 ? (ms(item.date) - from) / span : 1;
  return `${(Math.min(1, Math.max(0, p)) * 100).toFixed(2)}%`;
}

/**
 * 고객 상세 [조회 결과]의 알릴의무 카드(시안 08 고객 상세-01): 최근 5년 막대 위 진료 위치, 알릴 것 두 건, 참고 문구.
 * 판정은 고객 상세가 한 번 해서 요약 칸과 같이 쓴다. 기준일을 바꾸거나 PDF·직접 입력으로 판정하는 것은 [전체 질문 보기].
 */
export function DisclosureCard({
  data,
  judgement,
  onOpenAll,
}: {
  data: CustomerSubmission;
  judgement: DisclosureJudgement | null;
  onOpenAll: () => void;
}) {
  const ok = judgement?.kind === 'ok' ? judgement : null;
  const shown = ok ? ok.items.slice(0, SHOWN) : [];
  const ref = ok?.report.referenceDate ?? '';
  return (
    <Panel
      variant="dashboard"
      title="알릴의무"
      count={ok ? `${ok.items.length}건` : undefined}
      actions={
        <button type="button" className={dash.headLink} onClick={onOpenAll}>
          전체 질문 보기
        </button>
      }
    >
      {ok ? (
        <div className={styles.body}>
          <div className={styles.timeline}>
            <div className={styles.track} role="img" aria-label="최근 5년 진료 위치">
              {shown.map((item, i) => (
                <span
                  key={item.groupKey}
                  className={styles.marker}
                  data-first={i === 0 ? '' : undefined}
                  style={{ '--at': at(item, ref) } as CSSProperties}
                  aria-hidden="true"
                >
                  {i + 1}
                </span>
              ))}
            </div>
            <div className={styles.scale} aria-hidden="true">
              <span>5년 전</span>
              <span className={styles.yearAgo}>1년 전</span>
              <span>오늘</span>
            </div>
          </div>
          {shown.length ? (
            <ol className={styles.items}>
              {shown.map((item, i) => (
                <li key={item.groupKey} className={styles.item} data-first={i === 0 ? '' : undefined}>
                  <span className={styles.no} aria-hidden="true">
                    {i + 1}
                  </span>
                  <div className={styles.text}>
                    <div className={styles.titleRow}>
                      <strong className={styles.title}>{item.title}</strong>
                      <Badge tone={item.verdict === 'disclose' ? 'brand' : 'brand-subtle'}>
                        {item.verdict === 'disclose' ? '알려야 해요' : '고객에게 확인'}
                      </Badge>
                    </div>
                    <span className={styles.date}>{dot(item.date)}</span>
                    <span className={styles.hint}>{item.hint}</span>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className={dash.empty}>최근 5년 진료에서 알릴 것을 찾지 못했어요.</p>
          )}
          <p className={dash.note}>
            <AlertIcon />
            참고용 결과예요. 최근 진료는 빠질 수 있으니 고객과 청약서 질문으로 꼭 확인해 주세요.
          </p>
        </div>
      ) : !judgement && (data.kind === 'loading' || data.kind === 'ok') ? (
        <p role="status">알릴의무를 판정하는 중…</p>
      ) : (
        <p className={dash.empty}>
          {judgement?.kind === 'error'
            ? judgement.message
            : judgement?.kind === 'old'
              ? '예전 형식 조회 결과라 판정할 수 없어요. 새 링크로 다시 조회하거나 [전체 질문 보기]에서 PDF로 판정해 주세요.'
              : data.kind === 'error'
                ? '조회 결과를 열지 못했어요.'
                : '고객 링크로 조회하면 심평원 5년 자료로 판정해요. [전체 질문 보기]에서 PDF나 직접 입력으로도 판정할 수 있어요.'}
        </p>
      )}
    </Panel>
  );
}
