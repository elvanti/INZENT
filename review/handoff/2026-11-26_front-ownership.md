# 협업자 인계: 프론트 화면 개편 담당 (2026-11-26)

osqtr 결정에 따라 **프론트 화면 개편(shadcn 전환)은 osqtr의 Master 세션이 맡는다.** 대상은 고객, 청구, 보장분석, 보안, 조직 화면과 신규 화면(실손 계산기, 고지의무 판정, 보험사 목록)이다.

## 협업자에게 부탁하는 것

- `front/web/src/features/{customers,claims,coverage-analysis,security,org}`와 `front/web/src/app`, `front/ui/src`는 개편 중이라 충돌이 나기 쉽다. 이 경로를 고쳐야 하면 먼저 osqtr에게 알린다(AGENTS.md §6.1 공유 파일 규칙과 같은 방식).
- 청구서 템플릿과 좌표 작업(TASK-051, `data/claim-templates`·`packages/shared`)은 지금처럼 계속한다. 화면 개편과 겹치지 않는다.
- 고객 등록 화면 커밋 `e5f14de`(생년월일 칸 삭제, 뒷자리 7자리, 휴대폰 하이픈, 관계)는 개편의 바탕으로 그대로 쓴다.
- 고객 화면은 디자인 변경을 요청하실 수 있다고 들어서, 이번에는 **가볍게만 바꾼다**(shadcn 부품 교체와 조밀화 정도). 원하는 디자인이 있으면 `review/handoff/`에 메모나 스크린샷을 남겨 주면 반영한다.

## 참고 문서

- 요구사항과 사용자 리뷰: `plan/log/2026-11-26_owner-review-1.md`
- 디자인 스펙: `design/DESIGN_SPEC_v2_shadcn.md`
- TASK 목록: `plan/tasks.md`의 UX 절(UX-01a~UX-90)
- 스테이징: `https://bozone.subpa.kr`. main CI가 초록이면 자동 배포된다(구성 중).
