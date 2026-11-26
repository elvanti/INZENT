# UX-10~16 공통 부품 검수 (reviewer, 2026-11-26)

판정: **조건부 PASS** (필수 수정 2건)

## 실행 결과
- `pnpm verify` 통과(스펙 변수·ERD·nginx 헤더·openapi·codegen 일치), `@bozone/web build` 성공, csp-check 통과(104개 파일).

## 점검 결과
1. 경계: ui 소스에 react-router·@bozone/shared·앱 상태 import 없음. 외부 import는 react-day-picker/locale뿐. AppSidebar는 renderLink 주입 방식. PASS.
2. CSP: `<style>` 주입 없음(input-otp 제거, 6칸 자체 구현). QrCode는 data URL을 img src로 사용. 인라인 style은 `style={undefined}` 한 곳뿐이고 의미가 없다(제거 권장, 낮음). PASS.
3. RrnInput: 뒷자리는 기본 type=password, aria-label·로그에 값 없음, autoComplete off. analyzeRrn/deriveFromRrn 판정(9·0=1800, 1·2·5·6=1900, 3·4·7·8=2000, 홀수 남, 외국인 5~8)과 체크섬 가중치는 정확.
4. 접근성: 그룹·라벨·aria-pressed·aria-current·aria-invalid, OTP 화살표·백스페이스·붙여넣기 지원. 대체로 PASS.

## 필수 수정
- **M1 (RrnInput.tsx onBlur, 중)**: Safari(macOS/iOS)는 버튼 클릭 시 포커스를 주지 않아 relatedTarget이 null이다. 보기 상태에서 "가리기"를 누르면 blur가 먼저 재가림하고 click이 다시 토글해 다시 보이는 상태가 된다(보안 의도 반대). 수정: 토글 버튼에 onMouseDown preventDefault, 또는 blur 시 setTimeout/pointerdown 구분. 이 경우를 덮는 테스트 추가.
- **M2 (테스트 부족, 중)**: UX-10~16 완료 조건은 키보드·aria 중심 상호작용 테스트인데, OtpInput은 붙여넣기 1건만 있다. Backspace 이전 칸 이동, 숫자 외 입력 거부, 부분 입력 시 onComplete 미호출을 추가한다. RrnInput은 6자리 입력 시 뒤 칸 포커스 이동과 값이 aria·속성에 없음을 확인하는 테스트가 없다. 현재 테스트는 구현 흐름을 그대로 따라 쓴 성격이 강하다(RrnInput 1건, QrCode 1건).

## 권고(비필수)
- OtpInput.set: `value.length < OTP_LENGTH` 조건 때문에 6자리가 찬 상태에서 붙여넣기로 교체하면 onComplete가 호출되지 않는다.
- 이름: 태스크 표는 `notice/`, 실제는 `inline-notice/`. tasks.md 또는 폴더명 정합.
- QrCode 로딩 div의 `style={undefined}` 제거.
- 360/1280 폭 점검과 스테이징 실점검은 이번 검수에 포함하지 않음(미검증).
