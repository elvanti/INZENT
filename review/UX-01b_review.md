# UX-01b 검수 (reviewer, 독립 판정)
판정: 조건부 PASS. `pnpm verify` exit 0, shadcn 66쌍 미달 0.

## 확인
1. OKLCH 변환: Ottosson 행렬, 선형->sRGB 감마, [0,1] 클램프 처리. 테스트는 흰색·검정·slate-900(#0F172B)만 사용. 채도 있는 색역 밖 값(클램프)과 var 체인은 테스트 없음(Low).
2. 파서: global.css에는 `:root`, `@media (pointer: coarse)`, `[data-theme='dark']`뿐이며 prefers-color-scheme 블록은 없다. 두 블록을 읽고 다크는 라이트를 상속한다. 토큰·블록이 없으면 throw로 실패한다(조용한 통과 없음). 단 블록이 없을 때 TypeError라 메시지가 불친절(Low). 나중에 prefers-color-scheme 다크가 추가되면 읽지 못하니 그때 파서를 확장해야 한다(Low).
3. 1-5 쌍: ring/primary 누락(Medium). 스펙 1-5는 ring을 background·card·primary로 열거하나 ring/background·card만 검사한다. 나머지 쌍(foreground, muted-foreground, primary/90, accent, sidebar, destructive, subtle 4쌍, success, hero, 링크 primary, input, destructive 3.0)은 모두 있다. 스펙 본문도 offset 때문에 background 기준으로 본다고 적어 영향은 작다. 추가하거나 제외 사유를 주석으로 남길 것.
4. font-input: coarse 미디어 블록 안의 입력류 선택자만 px 단위로 검사한다. 우회 구멍(Medium): rem/em 단위 font-size, `input|select|textarea` 단어가 없는 선택자(.field, [type=text]), 중첩 @media, Tailwind 클래스(`text-sm`)는 검출하지 못한다. `md:text-sm`인 input.tsx는 폭 기준이라 coarse 보장이 없으며 메모에 이미 이월되어 있다. 완화 자체는 데스크톱 허용이라 설계 의도에 맞다.
5. 실행: `pnpm verify` PASS.

## 조건
- ring/primary 추가 또는 제외 사유 명시.
- font-input 한계(rem, 클래스)를 주석이나 TASK에 기록하고, UX-01c/컴포넌트 TASK에서 input.tsx를 coarse 기준으로 맞춘다.
