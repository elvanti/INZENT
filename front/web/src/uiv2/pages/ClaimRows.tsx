import { CLAIM_LINE_LABELS, CLAIM_STATUS_LABELS } from '@inzent/shared';
import { STATUS_TONE, type ClaimSummary } from '../../features/claims';
import { monthDay } from '../../platform/format';
import { ChevronRightIcon } from '../ui/icons';
import s from './ClaimRow.module.css';

const toneOf = (c: ClaimSummary) => STATUS_TONE[c.status as keyof typeof STATUS_TONE] ?? 'neutral';

/** 청구 줄 카드 목록(홈 최근 청구·청구 목록). 상세는 아직 v1 화면으로 연다 */
export function ClaimRows({
  items,
  empty,
  error,
}: {
  items: readonly ClaimSummary[] | undefined;
  empty: string;
  error: boolean;
}) {
  return (
    <ul className={s.rows}>
      {(items ?? []).map((c) => (
        <li key={c.id}>
          <a className={s.row} href={`/claims/${c.id}`}>
            <span className={s.av}>{c.insuredName.slice(0, 1)}</span>
            <span className={s.who}>
              <b>{c.insuredName}</b>
              <small>{CLAIM_LINE_LABELS[c.line]}</small>
            </span>
            <span className={s.ins}>{c.insurerNames.join(', ') || '–'}</span>
            <span className={s.badge} data-tone={toneOf(c)}>
              <span className={s.dot} data-tone={toneOf(c)} />
              {CLAIM_STATUS_LABELS[c.status]}
            </span>
            <span className={s.date}>{monthDay(c.createdAt)}</span>
            <ChevronRightIcon size={16} className={s.chev} />
          </a>
        </li>
      ))}
      {items?.length === 0 && !error && <li className={s.emptyRow}>{empty}</li>}
      {error && <li className={s.emptyRow}>청구 목록을 불러오지 못했어요</li>}
    </ul>
  );
}
