import { Button, ChevronRightIcon, Panel } from '@yuzu/ui';
import dash from '@yuzu/ui/styles/dashboard.module.css';
import type { UnclaimedCandidate } from '@yuzu/shared';
import { manwon, unclaimedAmount } from '../model/amount';
import type { CustomerSubmission } from '../useCustomerSubmission';
import type { UnclaimedState } from '../useUnclaimed';
import styles from './UnclaimedCard.module.css';

/** 청구 기한 막대 칸 수(사건일 → 기한 3년을 12칸, 한 칸 3개월) */
const SLOTS = 12;
const dot = (ymd: string) => ymd.replaceAll('-', '.');
const eventKey = (c: UnclaimedCandidate) => `${c.event.date}|${c.event.provider}|${c.event.careType}`;

/** '입원 5일 · 2026.03.10' */
function eventLine(c: UnclaimedCandidate): string {
  const e = c.event;
  const care = e.careType === 'inpatient' ? `입원${e.days > 0 ? ` ${e.days}일` : ''}` : '통원';
  return `${care} · ${dot(e.date)}`;
}

/** 사건일부터 기한까지 지난 칸 수(오늘 기준) */
function passedSlots(c: UnclaimedCandidate, nowMs: number): number {
  const from = Date.parse(`${c.event.date}T00:00:00Z`);
  const to = Date.parse(`${c.deadline}T00:00:00Z`);
  if (!(to > from)) return SLOTS;
  return Math.min(SLOTS, Math.max(0, Math.round(((nowMs - from) / (to - from)) * SLOTS)));
}

/**
 * 고객 상세 [조회 결과]의 미청구 보험금 카드(시안 08 고객 상세-01): 예상 금액, 기한이 가장 급한 진료와 청구 기한 막대,
 * [더 확인할 진료 N건](전체 결과), [청구서 작성하기](그 진료로 청구 시작 — 전체 결과의 [청구]와 같다).
 */
export function UnclaimedCard({
  data,
  state,
  onOpenAll,
}: {
  data: CustomerSubmission;
  state: UnclaimedState;
  onOpenAll: () => void;
}) {
  const { result, claimed, decisions, busyKey, claim } = state;
  const open = result ? result.candidates.filter((c) => !claimed.has(c.key)) : [];
  const top = open[0] ?? null;
  const others = new Set(open.map(eventKey));
  if (top) others.delete(eventKey(top));
  const passed = top ? passedSlots(top, Date.now()) : 0;

  let body;
  if (data.kind === 'none')
    body = <p className={dash.empty}>고객이 조회 결과를 보내면 청구할 수 있는 진료를 찾아요.</p>;
  else if (data.kind === 'error') body = <p className={dash.empty}>조회 결과를 열지 못했어요.</p>;
  else if (!result) body = <p role="status">결과를 여는 중…</p>;
  else
    body = (
      <div className={styles.body}>
        <div className={styles.summary}>
          <p className={styles.amount}>
            <strong>{manwon(unclaimedAmount(result))}</strong> <span>예상 금액</span>
          </p>
          <p className={styles.event}>{top ? eventLine(top) : '청구할 진료를 찾지 못했어요'}</p>
        </div>
        {top ? (
          <div className={styles.deadline}>
            <div
              className={styles.slots}
              role="img"
              aria-label={`청구 기한까지 ${top.daysLeft.toLocaleString('ko-KR')}일 남음`}
            >
              {Array.from({ length: SLOTS }, (_, i) => (
                <span key={i} className={styles.slot} data-passed={i < passed ? '' : undefined} />
              ))}
            </div>
            <p className={styles.deadlineRow}>
              <span>청구 기한</span>
              <strong>{dot(top.deadline)}</strong>
            </p>
          </div>
        ) : null}
        <div className={styles.actions}>
          <button type="button" className={styles.more} onClick={onOpenAll}>
            {others.size ? `더 확인할 진료 ${others.size}건` : '전체 결과 보기'}
            <ChevronRightIcon aria-hidden="true" />
          </button>
          {top ? (
            <Button
              block
              className={styles.claim}
              loading={busyKey === top.key}
              // 결정 파일을 못 풀었으면 청구로 표시할 수 없다(전체 결과 화면이 이유를 알린다)
              disabled={!decisions?.value || busyKey !== null}
              onClick={() => void claim(top)}
            >
              청구서 작성하기
            </Button>
          ) : null}
        </div>
      </div>
    );
  return (
    <Panel variant="dashboard" title="미청구 보험금" className={styles.card}>
      {body}
    </Panel>
  );
}
