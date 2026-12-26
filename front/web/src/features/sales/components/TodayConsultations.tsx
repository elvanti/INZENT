import { Link } from 'react-router';
import { CONSULT_STAGE_LABELS } from '@yuzu/shared';
import { Avatar, InlineNotice, Panel } from '@yuzu/ui';
import page from '@yuzu/ui/styles/page.module.css';
import { useListCustomerOverviewQuery, type CustomerPrefill } from '../../customers';
import { useListConsultationsQuery } from '../api';
import { nowKst, relativeTime, todayKst } from '../model/time';
import { errorOf } from '../../../platform/api/errors';
import { useAppSelector } from '../../../state/store';
import { selectSession } from '../../../state/sessionSlice';
import styles from './sales.module.css';

/**
 * 고객 목록 위 '오늘 만날 고객'(시안 08 고객 목록-03): 오늘 잡힌 내 상담. 목록에 없는 사람은 바로 고객 등록으로 잇는다.
 * 부제는 '단계 · 목록에 없음/결과 도착/장소'. 조회 결과가 도착한 고객은 [고객 상세]를 파랗게(먼저 볼 일).
 */
export function TodayConsultations() {
  const today = todayKst();
  const me = useAppSelector(selectSession).me?.user.id;
  const list = useListConsultationsQuery({ from: today, to: today });
  const now = nowKst();
  // 오늘 상담이 있는 고객의 조회 상태(고객 목록과 같은 개요)
  const overview = useListCustomerOverviewQuery({ next: 'today', limit: 50 });
  const arrived = new Set(
    (overview.currentData?.items ?? []).filter((c) => c.lookup.state === 'arrived').map((c) => c.id),
  );
  const items = (list.currentData?.items ?? [])
    .filter((c) => c.status === 'scheduled' && c.plannerUserId === me)
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));

  return (
    <Panel
      tone="brand"
      title={
        <>
          오늘 만날 고객 <span className={styles.todayCount}>{items.length}명</span>
        </>
      }
      actions={
        <Link to="/my?tab=schedule" className={styles.todayAll}>
          일정 전체 보기
        </Link>
      }
    >
      {list.isError ? (
        <InlineNotice role="alert" tone="danger">
          {errorOf(list.error).message}
        </InlineNotice>
      ) : !list.currentData ? (
        <p role="status" className={styles.todayNote}>
          불러오는 중…
        </p>
      ) : items.length === 0 ? (
        <p className={styles.todayNote}>오늘 잡힌 상담이 없어요.</p>
      ) : (
        <ul className={styles.todayList} aria-label="오늘 만날 고객">
          {items.map((c) => {
            const prefill: CustomerPrefill = { name: c.customerName, phone: c.phone };
            return (
              <li key={c.id} className={styles.todayCard}>
                <p className={styles.todayWhen}>
                  <span className={styles.todayTime}>{c.at.slice(11, 16)}</span>
                  <span className={page.note}>{relativeTime(c.at, now)}</span>
                </p>
                <div className={styles.todayWho}>
                  <Avatar name={c.customerName} />
                  <div className={styles.todayText}>
                    <span className={styles.todayName}>{c.customerName}</span>
                    <span className={styles.todaySub}>
                      {[
                        CONSULT_STAGE_LABELS[c.stage],
                        !c.customerId
                          ? '목록에 없음'
                          : arrived.has(c.customerId)
                            ? '결과 도착'
                            : c.placeDetail || c.placeAddress,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>
                  {c.customerId ? (
                    <Link
                      to={`/customers/${c.customerId}`}
                      className={styles.todayAction}
                      data-strong={arrived.has(c.customerId) ? '' : undefined}
                    >
                      고객 상세
                    </Link>
                  ) : (
                    <Link to="/customers/new" state={{ prefill }} className={styles.todayAction}>
                      고객 등록
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
