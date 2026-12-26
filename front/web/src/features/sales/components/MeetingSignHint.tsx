import { CONSULT_STAGE_LABELS } from '@yuzu/shared';
import { CalendarIcon } from '@yuzu/ui';
import { useListConsultationsQuery } from '../api';
import { nowKst, todayKst } from '../model/time';
import { useAppSelector } from '../../../state/store';
import { selectSession } from '../../../state/sessionSlice';
import styles from './sales.module.css';

/**
 * 청구 상세 '다음 단계 · 서명 받기'(시안 08 청구 상세-03): 오늘 이 고객과 아직 남은 내 상담이 있으면 만나서 서명받기를 권한다.
 * 약속이 없으면 아무것도 그리지 않는다. 오늘 만날 고객 카드와 같은 조회라 따로 요청하지 않는다.
 */
export function MeetingSignHint({ customerId }: { customerId: string }) {
  const today = todayKst();
  const now = nowKst();
  const me = useAppSelector(selectSession).me?.user.id;
  const list = useListConsultationsQuery({ from: today, to: today });
  const next = (list.currentData?.items ?? [])
    .filter((c) => c.status === 'scheduled' && c.plannerUserId === me && c.customerId === customerId && c.at >= now)
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))[0];
  if (!next) return null;
  const sub = [CONSULT_STAGE_LABELS[next.stage], next.placeDetail || next.placeAddress].filter(Boolean).join(' · ');
  return (
    <div className={styles.meetHint}>
      <span className={styles.meetIcon}>
        <CalendarIcon aria-hidden="true" />
      </span>
      <p className={styles.meetText}>오늘 {next.at.slice(11, 16)}에 만나요. 만나서 서명받을까요?</p>
      {sub ? <p className={styles.meetSub}>{sub}</p> : null}
    </div>
  );
}
