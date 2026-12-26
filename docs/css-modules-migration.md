# Tailwind·shadcn → CSS Modules 정리 계획

2026-12-02 결정: Figma 시안을 아토믹 디자인 단위로 React에 옮기고, 스타일은 CSS Modules로 통일한다. 규칙은 `AGENTS.md` §9. 이 문서는 정리 범위와 단계를 적는다.

## 원칙

- 옛 shadcn 모양을 CSS Modules로 1:1 옮기지 않는다. Figma 기준으로 아토믹 아래층부터 새로 만들고, 바꿀 때마다 그 부품의 shadcn 버전을 지운다.
- Tailwind는 마지막에 한 번에 걷는다. `global.css`에서 Tailwind는 `@layer` 안, CSS Modules는 레이어 밖이라 모듈 CSS가 항상 이긴다. 그래서 부품 단위로 바꿔도 화면이 꼬이지 않는다.
- 단계마다 별도 PR, `pnpm verify` 통과.

## 정리 범위(2026-12-02 main 266d07f 기준)

| 대상 | 규모 |
|---|---|
| `front/ui/src/shadcn/` | 31개 파일, `front/ui/components.json` |
| shadcn을 쓰는 `front/ui` 조립 컴포넌트 | 12개: app-shell(AppShell·AppSidebar·Topbar, shadcn `sidebar`), customer-combobox, file-dropzone, toggle-badge-group, status-badge, empty-state, date-picker, description-list, step-dialog, inline-notice. page-header는 Tailwind 클래스만 |
| shadcn·Tailwind를 쓰는 웹 파일 | 0개. 7개 모두 전환(파일럿 InsurersPage, 나머지 6개는 2026-12-03 `refactor/css-shared`) |
| 토큰 | 두 벌: 옛 `--color-*`(`tokens.json` 생성, 188곳 사용), shadcn 변수 `--background` 등(`global.css`에 직접 작성, 64곳 사용) |
| 설정·검사 | `front/web/vite.config.ts`(Tailwind 플러그인), `global.css`, `front/design-tokens/scripts/check-shadcn-contrast.mjs`(global.css 읽음), `check-font-input.mjs`(`ui/src/shadcn` 읽음) — 지우는 PR에서 같이 고쳐야 verify가 통과한다 |
| 제거할 의존성 | `tailwindcss`, `@tailwindcss/vite`, `tw-animate-css`, `tailwind-merge`. Radix, `cmdk`, `react-day-picker`, `lucide-react`, `class-variance-authority`는 남긴다 |

## 단계

| 단계 | 내용 | 확인 | 상태 |
|---|---|---|---|
| 0. 규칙 | `AGENTS.md` §9 스타일 규칙, 이 계획 문서 | 문서 | 완료 |
| 0.5 파일럿 | `front/ui/src`를 atoms·molecules·templates·styles 폴더로 재배치(웹은 `@yuzu/ui`로만 가져와 영향 없음), 계층 방향 검사(`front/ui/test/layers.test.ts`), 보험사 목록 화면을 shadcn·Tailwind 없이 전환(`features/insurers/components/InsurerCard.tsx`·`insurers.module.css`) | `pnpm verify`, 웹 빌드·CSP 검사, 화면 확인 | 완료 |
| 1. 토큰 통일 | Figma Variables 기준으로 `tokens.json` 재정의(색·간격·글꼴·모서리·그림자). 옛 `--color-*`·shadcn 변수를 새 이름으로 옮기고, 옮기는 동안만 별칭을 둔다. `check-shadcn-contrast.mjs`를 tokens 기준 대비 검사로 교체 | `pnpm verify:tokens`, 대비 검사 | 대기(Figma Variables) |
| 2. atoms | Button, TextField·Input, Label, Textarea, Badge, Checkbox, Radio, Separator, Progress를 Figma 기준으로. `front/ui`의 기존 CSS Modules 버전을 고쳐 shadcn 중복을 합친다 | `front/ui/test`(axe 포함) | 대기 |
| 3. molecules | Popover, Dialog, Command, Calendar·DatePicker, ToggleGroup, Alert와 조립 컴포넌트 9개. page-header는 완료, Panel 추가. toggle-badge-group은 Radix ToggleGroup + 모듈 CSS로 옮김(2026-12-26, 고객 등록 시안 08). Tooltip·메뉴(DropdownMenu)·Table은 CSS Modules 버전이 없어 화면 전환 때 select·안내 문구·공용 table 클래스로 대신했다 | 컴포넌트 테스트 | 일부 완료 |
| 4. template | AppShell·Sidebar·Topbar에서 shadcn `sidebar` 제거(모바일 시트, 접기 상태, `use-mobile` 재구현). 가장 큰 단계 | `app-shell.test.tsx`, 웹 테스트 | 완료(2026-12-21, Figma B01 시안 기준: 맨 위 로고·프로필 메뉴, 왼쪽 메뉴 펼침 240·접힘 72, 휴대폰은 `Dialog` 시트. `shadcn/sidebar`·`use-mobile` 삭제. `global.css`의 `--sidebar*` 변수는 6단계에서 대비 검사와 같이 지운다) |
| 5. 화면 | 위 웹 파일 7개 전환, feature마다 복사돼 있던 공용 클래스를 `@yuzu/ui/styles/page.module.css`·`Panel`·`PageHeader`로 합침. 나머지는 Figma 시안 순서대로 다시 칠한다 | 웹 테스트, 계산된 스타일 전후 비교 | 공용화·전환 완료(`refactor/css-shared`), 시안 반영 대기 |
| 6. 제거 | `shadcn/`, `components.json`, `cn` 삭제, 의존성 4개·Vite 플러그인 제거, Tailwind preflight를 자체 리셋으로 교체, ESLint로 `tailwindcss`·`@yuzu/ui/shadcn` import 금지 | `pnpm verify`, 웹 빌드·CSP 검사, Tailwind 클래스 잔재 검색 | 대기 |

## 미결

- Figma Variables 이름 규칙(1단계가 기다린다)
- 다크 모드 유지 여부(`global.css`에 다크 테마가 있다)
- (해결) 증권 바인더 렌더러의 Tailwind 클래스는 화면을 만들 때 `front/web/src/features/binder/components/BinderSheet.module.css`(쓰는 클래스만 뽑은 정적 CSS, `.sheet` 범위)로 옮겼다. Tailwind를 걷어도 남는다. 인라인 style은 `data-style` + CSSOM
- 2~3단계 순서: 먼저 나오는 Figma 시안 화면이 쓰는 부품부터
