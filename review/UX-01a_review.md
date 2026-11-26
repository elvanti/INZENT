# UX-01a 검수 (reviewer, 2026-11-26)

판정: 조건부 PASS (필수 수정 3건)

## 실행 결과
- pnpm verify: 통과 / web build: 성공 / csp-check: 통과(104개 파일)

## 필수 수정
1. front/ui/package.json: `"cn": "^0.5.2"` 제거. 코드에서 import 하지 않음(utils.ts의 cn과 무관), 버전 미고정, 이름 혼동 공급망 위험.
2. lucide-react 1.80.0은 2026-11-25 게시(1일 전) -> 2주 규칙 위반. 2주 이상 지난 직전 버전으로 고정(ui·web 양쪽).
3. 중복·미사용: web/package.json의 react-hook-form·@hookform/resolvers·lucide-react는 web/src에서 쓰지 않고 ui가 이미 가짐. web에서 제거(9-7 결정 전이면 ui에만 둔다). zod는 pre-existing.

## 지적(비차단)
- global.css @theme inline에 --color-sidebar* 8줄 중복(복붙). 정리 권장.
- 스크롤 잠금: body[data-scroll-locked] 규칙은 overflow만 덮는다. react-remove-scroll은 여전히 런타임 <style>을 주입하려 하므로(Popover·Select·Sheet·DropdownMenu의 Radix 모달) 콘솔 CSP 위반은 남을 수 있다 -> UX-01c 실측 대상. csp-check는 정적 검사라 이를 못 잡는다.
- sonner·vaul·ScrollArea·chart 잔재 없음(Dialog.tsx 주석 제외). 상대 import, `@/` 잔재 없음. exports `./shadcn`과 index.ts 일치(sidebar·sheet·tabs 등 포함).
- 토큰: shadcn 변수(--primary 등)와 기존 --color-*는 이름이 달라 충돌 없음, 다크 블록 있음. 새 토큰 대비 검사는 UX-01b 예정(범위 일치). 다크 *-subtle 값은 추정치라 01b에서 확인.
- date-picker: PopoverAnchor를 입력 래퍼에 걸어 달력이 입력칸 바로 아래 열림 -> R1-11 해결 구조 적절. 테스트 3건(열어 선택·직접 입력 유효성·왕복)은 의미 있으나 실제 위치(앵커)는 jsdom으로 검증 불가 -> UX-01c 실점검.
- @tanstack/react-query·zustand 미사용(R71 미결).
