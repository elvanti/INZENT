import { NavLink, Outlet } from 'react-router';
import { useListClaimsPageQuery } from '../../features/claims';
import { useAppSelector } from '../../state/store';
import {
  BellIcon,
  CalendarFillIcon,
  CalendarIcon,
  ChartFillIcon,
  ChartIcon,
  ChatFillIcon,
  ChatIcon,
  DocFillIcon,
  DocIcon,
  HomeFillIcon,
  HomeIcon,
  PlusIcon,
  UserFillIcon,
  UserIcon,
} from '../ui/icons';
import { Mark } from '../ui/Mark';
import { SearchBox } from './SearchBox';
import s from './Shell.module.css';

const TABS = [
  { to: '/', label: '홈', Line: HomeIcon, Fill: HomeFillIcon, end: true },
  { to: '/customers', label: '고객', Line: UserIcon, Fill: UserFillIcon },
  { to: '/claims', label: '청구', Line: DocIcon, Fill: DocFillIcon, todo: true },
  { to: '/schedule', label: '일정', Line: CalendarIcon, Fill: CalendarFillIcon },
  { to: '/consultations', label: '상담', Line: ChatIcon, Fill: ChatFillIcon },
  { to: '/performance', label: '실적', Line: ChartIcon, Fill: ChartFillIcon },
] as const;

/** 화면 틀(규정 "화면 틀·메뉴"): 묶지 않은 맨 위 줄 + 위쪽 폴더 탭 + 본문 판 */
export function Shell() {
  const me = useAppSelector((st) => st.session.me);
  const name = me?.user.name.trim() ?? '';
  // 할 일 수 = 서명 대기 + 전송 실패(목록 1건만 받아 탭별 건수만 쓴다)
  const counts = useListClaimsPageQuery({ tab: 'all', limit: 1, offset: 0 }).data?.tabCounts;
  const todo = counts ? counts.untact + counts.failed : 0;

  return (
    <div className={s.frame}>
      <header className={s.top}>
        <NavLink to="/" end className={s.brand} aria-label="yuzu 홈">
          <span className={s.mark}>
            <Mark size={22} />
          </span>
          <b>yuzu</b>
        </NavLink>
        <span className={s.spacer} />
        <SearchBox />
        <a className={s.primary} href="/claims/new">
          <PlusIcon size={20} />새 청구서
        </a>
        <a className={s.round} href="/my" aria-label="알림·일정">
          <BellIcon size={20} />
          {todo > 0 && <span className={s.pip} />}
        </a>
        <a className={s.avatar} href="/security" aria-label={`${name || '내'} 계정·보안`}>
          {name.slice(0, 1) || '나'}
        </a>
      </header>

      <nav className={s.tabs} aria-label="메뉴">
        {TABS.map((t) => (
          <NavLink key={t.to} to={t.to} end={'end' in t} className={s.tab}>
            <t.Line size={18} className={s.l} />
            <t.Fill size={18} className={s.f} />
            <span className={s.t} data-t={t.label}>
              {t.label}
            </span>
            {'todo' in t && todo > 0 && <span className={s.cnt}>{todo}</span>}
          </NavLink>
        ))}
      </nav>
      <main className={s.panel}>
        <Outlet />
      </main>
    </div>
  );
}
