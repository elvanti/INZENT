# TASK-UX-01b 대비 검사 (기반 공사 ②)

## 결정
- 원천은 global.css의 OKLCH 유지(구조 변경 없음). 검사기에서 OKLCH->sRGB 변환(`scripts/oklch.mjs`)하고 `:root`·`[data-theme='dark']` 블록을 직접 파싱(다크는 라이트 상속, `var()` 해석).
- 새 `scripts/check-shadcn-contrast.mjs`가 설계안 1-5 쌍(라이트·다크 66쌍: foreground, muted-foreground, primary(/90 hover는 background 위 블렌드), accent, sidebar, destructive, 상태 subtle 4쌍, hero, input·ring 3.0)을 검사. `pnpm tokens:check`에 연결.
- 기존 hex `check-contrast.mjs`는 CSS Modules 전환기 호환 토큰(`--color-*`)용으로 유지.
- `check-font-input.mjs`: font.input 토큰을 "coarse 값 16px 이상"으로 재정의하고, `@media (pointer: coarse)` 안 입력류 font-size가 16px 미만이면 실패. 데스크톱 14px 허용.

## 토큰 조정
| 토큰 | 전 | 후 |
|---|---|---|
| (없음) | 66쌍 전부 AA 통과 | 변경 없음 |

다크 subtle 배경 근사값(0.2 L)도 통과(최저 destructive/muted 5.06, danger-subtle 6.34, input/muted 3.07).

## 남은 이슈
- `front/ui/src/shadcn/input.tsx`는 `text-base md:text-sm`(폭 기반)이라 coarse 기준이 아님. UX-01c/컴포넌트 TASK에서 coarse 기준으로 맞출 것.

## 검수 후속(조건부 PASS 반영)
- ring/primary 쌍을 검사 대상에 추가(3.0). 라이트 1.00·다크 1.56으로 미달이나 설계안 1-5가 "offset 필수" 제약쌍으로 정한 것이라 표시만 하고 실패로 치지 않는다(코드 주석 동일). 토큰 조정 없음.
- check-font-input: rem을 px로 환산, 선택자에 field·control 포함, input·textarea·select.tsx에서 `md:text-*` 금지와 `[@media(pointer:coarse)]:text-base` 필수를 검사.
- front/ui/src/shadcn/{input,textarea,select}.tsx: `text-base md:text-sm` -> `text-sm [@media(pointer:coarse)]:text-base`(select 트리거는 coarse 규칙 추가).
