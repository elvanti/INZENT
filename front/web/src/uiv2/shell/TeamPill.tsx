import { useListMembersQuery } from '../../features/org';
import s from './TeamPill.module.css';

const SHOWN = 4;

/** 탭 줄 오른쪽 끝 팀 알약: 팀원 얼굴 겹침 + 인원. 접속 상태는 두지 않는다(2026-12-22 결정). 누르면 팀 화면(지금은 v1 조직 화면) */
export function TeamPill() {
  const members = useListMembersQuery().data?.members ?? [];
  if (members.length === 0) return null;
  return (
    <a className={s.pill} href="/organization" aria-label={`우리 팀 ${members.length}명, 팀 화면 열기`}>
      <span className={s.faces} aria-hidden="true">
        {members.slice(0, SHOWN).map((m) => (
          <span key={m.userId} className={s.face} title={m.name}>
            {m.name.trim().slice(0, 1)}
          </span>
        ))}
        {members.length > SHOWN && <span className={s.more}>+{members.length - SHOWN}</span>}
      </span>
      <span className={s.label}>우리 팀 {members.length}명</span>
    </a>
  );
}
