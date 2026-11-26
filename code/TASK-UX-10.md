# TASK-UX-10 AppShell·PageHeader

변경: `front/ui/src/app-shell/{nav.ts,AppSidebar.tsx,Topbar.tsx,AppShell.tsx,index.ts}`, `front/ui/src/page-header/{PageHeader.tsx,index.ts}`, `front/ui/test/app-shell.test.tsx`.

결정
- 링크는 `renderLink({href, children, className?, 'aria-current'?})`로 주입. SidebarMenuButton asChild가 반환 요소에 스타일을 병합한다. 호스트는 받은 props를 요소에 펼쳐야 한다.
- 역할 필터: `NavItem.roles`(없으면 전체)와 `visibleNavItems(items, role)`. 기본 `navItems` 9개(조직은 owner·admin만). 역할 문자열 값은 호스트(UX-20)가 맞춘다.
- 모바일: Topbar 메뉴 버튼이 `setOpenMobile(true)`, shadcn Sidebar가 Sheet로 렌더. 접힘은 UX-01a SidebarProvider의 localStorage.
- 라우터 import 없음. 활성 판정은 `activeHref` prop(접두 일치).

export해야 할 이름(front/ui/src/index.ts, 충돌 없음)
`AppShell, AppSidebar, Topbar, navItems, visibleNavItems, PageHeader` 및 타입 `AppShellProps, AppSidebarProps, TopbarProps, NavItem, NavGroup, RenderLink, PageHeaderProps`

남은 이슈: Topbar 사용자 메뉴는 슬롯(logoutSlot, status, breadcrumb)만 제공. DropdownMenu 구성은 UX-20.
