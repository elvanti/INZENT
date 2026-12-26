import type { CSSProperties } from 'react';
import { DiagnosisStatus } from '@yuzu/shared';
import { Panel } from '@yuzu/ui';
import dash from '@yuzu/ui/styles/dashboard.module.css';
import type { CoverageResult } from '../model/analysis';
import styles from './CoverageGapCard.module.css';

/** 카드에 보이는 보장 수(부족액 큰 순) */
const SHOWN = 4;
/** 시안의 막대 색 차례 */
const COLORS = ['1', '2', '3', '2'] as const;
const man = (n: number) => Math.round(n / 10_000).toLocaleString('ko-KR');
const manwon = (n: number) => (n >= 100_000_000 && n % 100_000_000 === 0 ? `${n / 100_000_000}억원` : `${man(n)}만원`);

/**
 * 고객 상세 [조회 결과]의 부족한 보장 카드(시안 08 고객 상세-01): 권장 금액 대비 지금 금액을 아래에서 채운 막대 넷.
 * 가입했지만 권장보다 적은 보장(진단 '부족')만, 부족액 큰 순. 전체 표는 [보장분석 전체 보기].
 */
export function CoverageGapCard({
  result,
  loading,
  onOpenAll,
}: {
  result: CoverageResult | null;
  loading: boolean;
  onOpenAll: () => void;
}) {
  const short = (result?.rows ?? [])
    .filter((r) => r.diagnosis === DiagnosisStatus.INSUFFICIENT)
    .sort((a, b) => b.shortageAmount - a.shortageAmount);
  return (
    <Panel
      variant="dashboard"
      title="부족한 보장"
      count={result ? `${short.length}개` : undefined}
      actions={
        <button type="button" className={dash.headLink} onClick={onOpenAll}>
          보장분석 전체 보기
        </button>
      }
    >
      {short.length ? (
        <ul className={styles.bars}>
          {short.slice(0, SHOWN).map((r, i) => {
            const pct = Math.min(100, Math.max(0, r.achievementRate));
            return (
              <li key={r.standardCode} className={styles.item}>
                <div
                  className={styles.column}
                  role="img"
                  aria-label={`${r.standardName} 권장의 ${pct}%`}
                  style={{ '--fill': `${pct}%` } as CSSProperties}
                >
                  <span className={styles.until} aria-hidden="true">
                    권장까지
                  </span>
                  <span className={styles.fill} data-color={COLORS[i % COLORS.length]} aria-hidden="true">
                    {pct}%
                  </span>
                </div>
                <strong className={styles.name} title={r.standardName}>
                  {r.standardName}
                </strong>
                <span className={styles.short}>{manwon(r.shortageAmount)} 부족</span>
                <span className={styles.amounts}>
                  {man(r.currentAmount)} / {manwon(r.recommendedAmount)}
                </span>
              </li>
            );
          })}
        </ul>
      ) : loading ? (
        <p role="status">보장분석을 하는 중…</p>
      ) : (
        <p className={dash.empty}>
          {result
            ? '권장보다 적게 가입한 보장이 없어요.'
            : '고객 링크로 조회하거나 증권을 넣으면 보장분석이 여기에 나와요.'}
        </p>
      )}
    </Panel>
  );
}
