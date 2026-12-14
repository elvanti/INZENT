import { Link } from 'react-router';
import { CONSULT_STAGE_LABELS, CONSULT_STATE_LABELS, consultationState } from '@inzent/shared';
import { InlineNotice, Panel, StatusBadge } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { useListConsultationsQuery } from '../api';
import { STATE_TONE, consultWhen } from '../model/consultation';
import { nowKst } from '../model/time';
import { errorOf } from '../../../platform/api/errors';

/** 고객 상세 [상담 이력] 탭: 이 고객과 이어 둔 상담(최근 것부터) */
export function CustomerConsultations({ customerId }: { customerId: string }) {
  const list = useListConsultationsQuery({ customerId });
  const now = nowKst();
  return (
    <Panel title="상담 이력" actions={<Link to="/my?tab=consultations">내 페이지에서 상담 등록 →</Link>}>
      {list.isError ? (
        <InlineNotice role="alert" tone="danger">
          {errorOf(list.error).message}
        </InlineNotice>
      ) : !list.currentData ? (
        <p role="status" className={page.note}>
          불러오는 중…
        </p>
      ) : list.currentData.items.length === 0 ? (
        <p className={page.note}>이 고객과 이은 상담이 없습니다. 상담을 등록할 때 고객을 연결하면 여기에 모입니다.</p>
      ) : (
        <ul className={page.list} aria-label="상담 이력">
          {list.currentData.items.map((c) => {
            const st = consultationState(c, now);
            return (
              <li key={c.id} className={page.row}>
                <span className={page.spread}>
                  <strong>
                    {c.at.slice(0, 4)}.{consultWhen(c.at)} · {CONSULT_STAGE_LABELS[c.stage]}
                  </strong>
                  <StatusBadge tone={STATE_TONE[st]}>{CONSULT_STATE_LABELS[st]}</StatusBadge>
                </span>
                {c.memo ? <span className={page.note}>{c.memo}</span> : null}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
