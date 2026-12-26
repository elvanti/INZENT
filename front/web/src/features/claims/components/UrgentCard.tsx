import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Avatar, Button, ChevronLeftIcon, ChevronRightIcon, SendIcon } from '@yuzu/ui';
import styles from './claims.module.css';
import {
  claimHref,
  dayTimeLabel,
  failureText,
  LIST_STATUS_LABELS,
  namesText,
  type ClaimProgressRow,
} from '../model/progress';
import { CLAIM_STEPS, claimStepOf } from '../model/steps';

export type UrgentItem = ClaimProgressRow & {
  claimNo: number;
  insuredName: string;
  failedAt: string | null;
};

/** 한 줄 안내: 실패면 '삼성화재 팩스가 응답하지 않았어요', 서명 링크면 언제 끝나는지 */
function messageOf(c: UrgentItem, nowMs: number): string {
  if (c.status === 'failed' || c.status === 'partially_failed') {
    const text = failureText(c);
    // 이유가 팩스 결과면 앞에 보험사 이름을 붙인다(이미 이름으로 시작하면 그대로)
    return c.failedInsurerNames.length && !text.startsWith(c.failedInsurerNames[0]!)
      ? `${namesText(c.failedInsurerNames)} ${text}`
      : text;
  }
  if (!c.signExpiresAt) return '서명 링크를 보내 주세요';
  const at = new Date(c.signExpiresAt).getTime();
  return at <= nowMs ? '서명 링크가 만료됐어요' : '서명 링크가 곧 끝나요';
}

/** 급한 일(시안 08 청구 목록-01 파란 카드): 전송 실패·곧 끝나는 서명 링크를 한 건씩 넘겨 본다 */
export function UrgentCard({ items, nowMs }: { items: UrgentItem[]; nowMs: number }) {
  const navigate = useNavigate();
  const [at, setAt] = useState(0);
  if (items.length === 0)
    return (
      <section className={styles.urgent} aria-label="급한 일">
        <p className={styles.urgentEmpty}>
          <strong>지금 급한 일이 없어요</strong>
          전송에 실패하거나 서명 링크가 곧 끝나면 여기에 알려 드려요.
        </p>
      </section>
    );
  const index = Math.min(at, items.length - 1);
  const c = items[index]!;
  const failed = c.status === 'failed' || c.status === 'partially_failed';
  const step = claimStepOf(c.status) ?? 0;
  const move = (d: number) => setAt((index + d + items.length) % items.length);
  // 실패는 실패한 시각, 서명 링크는 끝나는 시각
  const when = failed
    ? c.failedAt && dayTimeLabel(c.failedAt, nowMs)
    : c.signExpiresAt && `${dayTimeLabel(c.signExpiresAt, nowMs)} 만료`;
  return (
    <section className={styles.urgent} aria-label="급한 일">
      <div className={styles.urgentTop}>
        <Avatar name={c.insuredName} size="lg" />
        <div className={styles.urgentWho}>
          <h2 className={styles.urgentName}>
            {c.insuredName} #{c.claimNo}
            <span className={styles.urgentBadge} data-tone={failed ? undefined : 'warning'}>
              {failed ? LIST_STATUS_LABELS[c.status] : '서명 대기'}
            </span>
          </h2>
          <p className={styles.urgentMessage}>{messageOf(c, nowMs)}</p>
        </div>
        {items.length > 1 ? (
          <div className={styles.urgentPager} role="group" aria-label="급한 일 넘기기">
            <button type="button" aria-label="이전 급한 일" onClick={() => move(-1)}>
              <ChevronLeftIcon aria-hidden="true" />
            </button>
            <span aria-live="polite">
              급한 일 {index + 1} / {items.length}
            </span>
            <button type="button" aria-label="다음 급한 일" onClick={() => move(1)}>
              <ChevronRightIcon aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>
      <ol className={styles.urgentSteps} aria-label="진행 단계">
        {CLAIM_STEPS.map((label, i) => (
          <li
            key={label}
            className={styles.urgentStep}
            data-state={i < step ? 'done' : i === step ? 'current' : undefined}
            data-failed={i === step && failed ? '' : undefined}
            aria-current={i === step ? 'step' : undefined}
          >
            {label}
          </li>
        ))}
      </ol>
      <div className={styles.urgentActions}>
        <Button
          className={styles.urgentMain}
          icon={<SendIcon />}
          onClick={() => navigate(claimHref(c.id, failed ? 'delivery' : 'signing'))}
        >
          {failed ? '다시 보내기' : '링크 다시 보내기'}
        </Button>
        <Button className={styles.urgentOpen} onClick={() => navigate(claimHref(c.id))}>
          청구 열기
        </Button>
        {when ? <p className={styles.urgentWhen}>{when}</p> : null}
      </div>
    </section>
  );
}
