# TASK-020 apps/web 실점검 (2026-11-12)

환경: Claude Chrome 확장 미연결 → 설치된 Chrome 헤드리스 + DevTools 프로토콜. dev 서버(5199), 기존 dist의 preview(5198). 둘 다 종료함.
스크립트: check.mjs(본 점검, 출력 run.log), extra.mjs(보충, extra.log). 스크린샷: `{360,430,1280}-{light,dark}-NN-*.png`.

## 결과
| 항목 | 결과 |
|---|---|
| 1 미인증 `/` -> `/login`, 가로 스크롤 없음, 입력 16px 이상, 버튼 높이 40px 이상 | 통과 (3개 뷰포트) |
| 2 로그인 후 홈/customers/claims/404, 헤더 링크 이동 | 통과 (가로 스크롤 없음) |
| 3 템플릿 4종 선택, 폼 렌더 | 통과 |
| 3 조건부 필드: insured_is_minor=true -> guardian_mode 등장(false 시 소멸), accident_detail_mode=직접 입력 -> accident_place/cause 등장·"첨부" 시 소멸 | 통과 |
| 3 필수 오류: "입력 확인" 후 role=alert 표시, 입력하면 해당 오류 사라짐 | 통과 |
| 3 민감 필드(pet diagnosis, treatment_detail) + "민감 · 저장 안 됨" 배지, 상단 "저장되지 않습니다" 안내 | 부분 통과(아래 B) |
| 4 콘솔 오류/경고, 4xx/실패 요청 | 없음 (dev, 3 뷰포트 x 2 스킴) |
| 4 manifest/SW (preview/dist) | 통과: manifest 200, link 있음, SW activated, SPA 폴백 OK, 콘솔 오류 없음 |
| 5 라이트/다크 대비 | 라이트 대비 미달 0건. 다크는 미구현(설계상 라이트 고정) |

## 발견 (모두 낮음~중간)
### debugger/coder용
- A (중간) `pnpm --filter @bozone/web preview` 실패: ERR_UNKNOWN_FILE_EXTENSION tokens.ts. 원인: package.json의 preview 스크립트에 `--configLoader runner`가 빠짐(dev/build엔 있음). 재현: 위 명령 실행. 수정안: preview도 `vite preview --configLoader runner`. (`pnpm exec vite preview --configLoader runner`로는 정상.)
- B (낮음) 민감 textarea(treatment_detail)는 마스킹되지 않음(textarea는 type=password 불가). 요구가 "입력 마스킹"이면 별도 처리 필요. 단일행 민감 input은 type=password라 마스킹됨(그러나 브라우저 비밀번호 관리자 오인 가능성, autoComplete=off는 있음).
- C (낮음) dev 서버는 manifest/SW를 서빙하지 않음(dev에서 `/manifest.webmanifest`가 index.html 폴백 200 text/html, link 없음). 정상 동작이나 dev에서 PWA 확인 불가. 인증은 메모리 상태라 URL 직접 이동/새로고침 시 로그인 초기화(의도된 틀).
- D (낮음) 컨텍스트 입력란이 자유 텍스트라 값 형식(true/false)을 알 수 없음. accident_type 값은 현 템플릿 조건에 쓰이지 않아 필드 변화 없음(정상으로 판단).

### designer/coder용
- E (낮음) 다크 스킴에서도 화면이 라이트 그대로(tokens.css 주석: MVP 라이트 고정, prefers-color-scheme 미생성). 스펙상 의도라면 불합격 아님. 다크 토큰은 정의만 있음.
- F (낮음) 360px /claims/new: 템플릿 select 문구가 길어 말줄임(예: "...(liability" 잘림), `컨텍스트` fieldset legend가 점선 테두리와 겹쳐 보임(360-dark-06-claims-new.png). 개발용 UI라 우선순위 낮음.

## 미검증
- Claude Chrome 확장 기반 실제 터치/실기기, iOS Safari 입력 확대 동작.
- 설치성(beforeinstallprompt), 오프라인 동작, 아이콘이 SVG 단일이라 PWA 설치 기준(192/512 PNG) 충족 여부(Chrome 설치 가능 조건은 PNG 권장; 미확인).
- dist는 기존 빌드를 사용(재빌드 안 함): 최신 소스와 일치 여부 미확인.
- design/DESIGN_SPEC.md 수치 대조(간격·색 토큰 일치)는 시각 확인만, 상세 대조 안 함.
- life/liability 템플릿의 조건부 필드는 non_life/pet만 점검.
