import { Badge } from '@inzent/ui';
import {
  parkingText,
  subjectsText,
  telHref,
  todayStatus,
  transitText,
  weekHours,
  type FacilityItem,
} from '../model/facility';
import styles from './reference-search.module.css';

/** 기관 이름 옆 배지: 전문병원 지정분야·응급실 */
export function FacilityBadges({ f }: { f: FacilityItem }) {
  const er = f.detail && (f.detail.emergencyDay || f.detail.emergencyNight);
  return (
    <>
      {f.specialties.map((s) => (
        <Badge key={s} tone="info">
          {s} 전문병원
        </Badge>
      ))}
      {er ? <Badge tone="danger">응급실</Badge> : null}
    </>
  );
}

/** 오늘 진료시간 한 줄(진료시간 자료가 있을 때만) */
export function TodayHours({ f, now }: { f: FacilityItem; now: Date }) {
  const today = todayStatus(f.detail?.hours ?? null, now);
  if (!today) return null;
  return (
    <div>
      <dt>오늘</dt>
      <dd>
        <span data-open={today.open} className={styles.today}>
          {today.text}
        </span>
      </dd>
    </div>
  );
}

/** 진료과목(전문의 수). 진료과목 자료가 있을 때만 */
export function Subjects({ f }: { f: FacilityItem }) {
  if (!f.subjects.length) return null;
  return (
    <div>
      <dt>진료과목</dt>
      <dd>{subjectsText(f.subjects)}</dd>
    </div>
  );
}

/** 펼쳐 보는 진료시간·휴진·응급실·주차·찾아가는 길. 보일 것이 없으면 그리지 않는다 */
export function FacilityMore({ f }: { f: FacilityItem }) {
  const d = f.detail;
  if (!d && f.transit.length === 0) return null;
  const parking = d ? parkingText(d) : '';
  const er = d && (d.emergencyDay || d.emergencyNight);
  const erTel = d ? telHref(d.emergencyPhone) : null;
  const rows: [string, string][] = d
    ? (
        [
          ['점심(평일)', d.lunch],
          ['점심(토)', d.lunchSat],
          ['접수(평일)', d.reception],
          ['접수(토)', d.receptionSat],
          ['일요일 안내', d.closedSun],
          ['공휴일 안내', d.closedHoliday],
          ['주차', parking],
          ['위치', d.place],
        ] as [string, string][]
      ).filter(([, v]) => v)
    : [];
  return (
    <details className={styles.more}>
      <summary>진료시간·찾아가는 길</summary>
      <dl className={styles.facilityBody}>
        {d?.hours
          ? weekHours(d.hours).map((w) => (
              <div key={w.day}>
                <dt>{w.day}요일</dt>
                <dd>{w.text}</dd>
              </div>
            ))
          : null}
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
        {er ? (
          <div>
            <dt>응급실</dt>
            <dd>
              {[d.emergencyDay ? '주간' : '', d.emergencyNight ? '야간' : ''].filter(Boolean).join('·')} 운영
              {d.emergencyPhone ? (
                <>
                  {' · '}
                  {erTel ? <a href={erTel}>{d.emergencyPhone}</a> : d.emergencyPhone}
                </>
              ) : null}
            </dd>
          </div>
        ) : null}
        {f.transit.length ? (
          <div>
            <dt>교통</dt>
            <dd>
              <ul className={styles.transit}>
                {f.transit.map((t, i) => (
                  <li key={i}>{transitText(t)}</li>
                ))}
              </ul>
            </dd>
          </div>
        ) : null}
      </dl>
      <p className={styles.moreNote}>진료시간은 바뀔 수 있으니 방문 전에 전화로 확인해 주세요.</p>
    </details>
  );
}
