# 2026-11-24 Master 세션 로그 (11-24 앞부분은 2026-11-22 파일 끝에 있음)

- push 3a75584..35c870d(M3 5커밋 + 기능정의서 v1.5·로그) 2045 통과, 새 훅 build·csp 실행·통과(12파일), CI 5잡 성공. main 트리 ff, 끝난 worktree 4개 정리(백그라운드).
- 다음 파동(추천 채택, 사용자 위임):
  - T2-5 수동 발송 화면(FN-065·041) → coder(sonnet, 격리 worktree). 선행 T2-2·T2-3·T2-4 완료.
  - D053-M3a 증인 재래핑 + M3 후속 Low(폐기 안내)·Ia(openSealed 구분)·Ib(witness_proof_invalid) → coder(opus, 격리 worktree), 이후 암호 반박 검토.
- T2-5 완료(coder sonnet 약 25만, eb9e54a): features/delivery(model·flows·browser·DeliveryPanel)+ClaimDetailPage, PDF 받기 Blob URL만(10초 revoke)·Web Share 폴백, 팩스 모드 분기(customer_issued 우선 → fixed 스냅숏 → 불가/online_only), 결과 기록 transition → record, requestNo dlv-+uuidV7(keystore 재export), 증빙 claim_attachment 암호화 업로드. back: getClaimDelivery target documentFileId(서브쿼리, op 불변). claims-pdf 허용 목록에 GET /delivery·/insurers 추가. 439 중 438+재실행 통과, typecheck·eslint·prettier·build·csp(13) 통과, 헤드리스 생성→서명→PDF→다운로드(%PDF 9.8KB)→기록(sent/delivered) console 0. 남은: fixed·customer_issued 화면은 컴포넌트 테스트만(dev 시드 unknown), 임시 글꼴, 모바일 실측(071b), 증빙 고아 파일.
  - G1 검토(code-reviewer sonnet) 진행: 평문 누출·증빙 암호화·requestNo·documentFileId RLS·경계·허용 목록.
- T2-5 G1 검토 PASS(code-reviewer sonnet 약 4만, 31 통과): 평문 누출 0(Blob/File만, finally revoke), 증빙 uploadEncryptedFile만, requestNo CSPRNG·멱등, documentFileId RLS·claim_doc_live 1행, 경계·허용 목록 정상. L1 증빙 sig 이름+크기만 → 교체 파일에 옛 fileId 재사용, L2 고아 파일, L3 복호 바이트 zeroize 없음, Info1~3(비담당자 uuid 열람, share 오류 폴백, 모바일 실측).
  - 추천 채택(사용자 위임): L1 지금 수정(onChange 초기화 + lastModified), 나머지는 보고서 남은 이슈 기록. 원 coder 재개.
- T2-5 L1 반영(원 coder, 88d5aa9): onChange fileId 초기화 + sig lastModified, 회귀 1, 22 통과. push worktree에 f3aefb9·bc5a54f cherry-pick. 기능정의서 v1.5 제자리 갱신(doc): FN-065 진행중 → 완료, FN-041 보류 유지(N19), 집계 완료46·진행19·대기13·보류4.
- D053-M3a 완료(coder opus 약 23만, b957391): 0026 device_enroll_witness_rewrap(대상 = 승인 기기 unopenable 알림 DEK만, 증인 래핑본 필수, DB 지문 대조 409 fingerprint_mismatch, 멱등 skipped, 세대 → 등록), witness_items 교체, POST /devices/enrollments/witness/rewrap(op 99), GET witness newDevice, 감사 device_witness_rewrap. front 증인 지문 16묶음+체크 게이트·배치 재대조. Low 폐기 안내 최후 수단, Ia UNWRAP_FAILED/CONTEXT_MISMATCH, Ib witness_proof_invalid. 1081 통과(워커 타임아웃 1 단독 재실행 통과), typecheck·eslint·prettier·openapi·ERD·build·csp 통과, 헤드리스 3컨텍스트 교착 해소→B k1·k2 복호화 console 0.
  - 암호 반박 검토(M3 검토자 재개, code-reviewer opus) 진행. 머지 순서: T2-5 push 후 M3a rebase(op 상수 충돌 가능 — T2-5는 op 불변).
- M3a 암호 반박 PASS(조건부, M3 검토자 약 4.5만, 탐침 18·회귀 131): C/H/M 0. B 범위 확대·공개키 바꿔치기·증인 c 재사용·DEFINER·안전망 충돌·Ia 오라클·Ib 분기 누락 모두 문제 없음, H1·X1~X5 회귀 없음. L1 A 장악 시 C만 여는 키도 B로(방어=C 화면 지문 대조), L2 지문 불일치 롤백으로 감사 없음, I1~I5.
  - 추천 채택(사용자 위임): 미push라 L1(D-055 한계 + 기기 이름 표시 약화)·L2(별도 트랜잭션 감사) 지금 반영, I1·I3~I5 기록. 원 coder 재개.
- push 35c870d..ba3e7aa(T2-5 2커밋 + spec·로그) 2056 통과, 훅 build·csp 통과, CI 5잡 성공.
- 07시경 5시간 한도 → 10:20 리셋, 10:36 자동 점검으로 재개. M3a 반박 반영 coder는 변경 전 중단 → SendMessage로 재개.
- 다음(추천 채택): FN-058(P1) 청구 작성 화면 values_enc 연결 → coder(opus, 격리 worktree), 이후 G1 반박 검토. 파일 영역 features/claims(M3a devices와 분리).
- M3a 반박 반영(원 coder 약 4만, d711cc8): L2 지문 불일치 별도 트랜잭션 감사(device_witness_rewrap outcome fingerprint_mismatch, confirm 동형) — Master diff 확인으로 범위 재검토 갈음(감사 추가만, 암호 경로 불변). L1 D-055 한계 + ReportedDeviceName 보조 표시. 108 통과, build·csp 통과.
- push worktree: ba3e7aa 위 3403b66·3ad5b67 cherry-pick 충돌 0, openapi:write·codegen 재생성 바이트 동일(documentFileId·submitWitnessRewrap 공존). 기능정의서 v1.5 M3a 반영(doc) 후 push.
