import type { ReactNode } from 'react';
import { Menu } from 'lucide-react';
import { useSidebar, SidebarTrigger } from '../../shadcn/sidebar';
import { Separator } from '../../shadcn/separator';

export type TopbarProps = {
  userName: string;
  orgName?: string;
  /** 왼쪽 breadcrumb 자리 */
  breadcrumb?: ReactNode;
  /** 오른쪽 상태 배지 등 */
  status?: ReactNode;
  /** 로그아웃 버튼 등 */
  logoutSlot?: ReactNode;
};

export function Topbar({ userName, orgName, breadcrumb, status, logoutSlot }: TopbarProps) {
  const { isMobile, setOpenMobile } = useSidebar();
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
      {isMobile ? (
        <button
          type="button"
          aria-label="메뉴 열기"
          onClick={() => setOpenMobile(true)}
          className="inline-flex size-10 items-center justify-center rounded-md hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <Menu className="size-4" aria-hidden="true" />
        </button>
      ) : (
        <SidebarTrigger aria-label="사이드바 접기/펼치기" />
      )}
      <Separator orientation="vertical" className="mx-1 h-4" />
      <div className="min-w-0 flex-1">{breadcrumb}</div>
      {status}
      <div className="flex items-center gap-2 text-sm" data-slot="topbar-user">
        <span className="truncate font-medium">{userName}</span>
        {orgName ? <span className="hidden truncate text-muted-foreground sm:inline">{orgName}</span> : null}
        {logoutSlot}
      </div>
    </header>
  );
}
