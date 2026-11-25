# 인계: 청구 상세 화면이 가장 오래된 템플릿 버전을 쓴다 (osqtr → 협업자 Master)

- 발견: 2026-11-25, tester 세션 읽기 확인. 근거: review/cleanup/4-docs-data-claude.md T1
- 담당: 협업자 쪽(청구 feature, D-053 기능 트랙). osqtr 세션은 이 파일을 고치지 않는다.

## 현상
- `front/web/src/features/claims/.../ClaimDetail.tsx:56`이 `TEMPLATES.find(line)`으로 템플릿을 고른다.
- `TEMPLATES`는 id 문자열 순서다(`features/claims/templates.ts:29`). 그래서 업권별로 **가장 오래된 버전**이 선택된다(liability/v0, life/v1, pet/v1).
- 재현(추정): life 청구를 만든다(서버는 v2로 저장, `back/api/src/modules/claims/routes.ts:401`) → `/claims/:id`에 들어간다 → 필드 라벨이 v1 기준으로 나온다. v2에서 바뀐 key는 라벨 없이 key 그대로 보일 수 있다.
- 작성 화면(`ClaimEdit.tsx:37-38`)과 PDF 생성(`pdf/flow.ts:99-101`)은 최신 버전을 써서 영향이 없다.

## 고치는 방향
- 업권(line)이 아니라 청구에 저장된 `templateId`(버전 포함)로 템플릿을 고른다. 서버가 쓰는 방식과 같다.
- 회귀 테스트: 같은 업권에 v1과 v2가 있을 때, v2로 만든 청구의 상세 라벨이 v2 기준으로 나오는지 확인한다.

## 함께 볼 것
- 템플릿 JSON 7개가 모두 `status: draft`다. 실 PG `seed:import`는 파일 status를 그대로 넣으므로 운영·스테이징 DB에 게시본이 0개가 되고, 청구 생성이 400 `template_unavailable`로 실패한다(추정). 운영 승인 주체는 R48(D-045)에서 아직 정하지 않았다. 스테이징용 우회는 osqtr 세션이 R52·R55에서 다룬다(비운영 전용 `--publish-drafts` 안).

## 추가 인계: legal.test.tsx 경쟁 조건 (2026-11-25)
- 현상: `front/web/test/features/legal/legal.test.tsx` 「legalPending이면 앱 대신 동의 화면…」이 파일 전체 실행에서 실패했다(로컬, e207125에서도 재현). 그 테스트만 따로 돌리면 통과했고, 원격 CI도 통과했다.
- 원인: `LegalConsentGate`는 문서를 불러오는 동안("불러오는 중…", `LegalConsentGate.tsx:57`)에도 "동의하고 시작하기" 버튼(`:92`)을 먼저 그린다. 테스트는 버튼을 `findBy`로 찾은 뒤 체크박스를 `getBy`로 바로 찾았다(`:70`). 그래서 문서 응답이 늦으면 체크박스가 아직 없다.
- 조치: osqtr 세션이 테스트만 고쳤다(`:70`을 `await screen.findByRole('checkbox', …)`로 바꿈). 단언은 바꾸지 않았고 src도 고치지 않았다.
- 협업자 판단: 컴포넌트에서 로딩 중 버튼을 비활성으로 둘지 숨길지 정한다. 지금은 `disabled`(전부 체크 전)라 동작상 문제는 없다. 다만 로딩 중에 버튼만 보이는 화면이 자연스러운지 판단이 필요하다.
