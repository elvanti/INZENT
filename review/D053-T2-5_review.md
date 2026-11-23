# D053-T2-5 검토 (eb9e54a, 기준 35c870d)

판정: **PASS (L/Info 권고만)**. C·H 없음. vitest delivery·claims-pdf·back delivery 3파일 31건 통과(--maxWorkers=2).

## 중점별 결과
1. 평문 누출: 복호 바이트는 withPdf 지역 변수 -> Blob(다운로드) 또는 File(공유)뿐. store·Query 캐시·storage·서버·console 사용 없음(grep 0). 파일 키는 sensitive keepUnusedDataFor 0 + subscribe:false, 암호문은 mutation track:false. revoke는 downloadPdf의 finally 안 setTimeout 10초라 click 예외 경로에서도 예약됨. 공유는 Blob URL을 만들지 않고, share 실패(AbortError 외)면 downloadPdf 폴백(역시 revoke 예약). 문제 없음.
2. 증빙: uploadEncryptedFile만 사용(담당 설계사 recipientKeys로 DEK 암호화·래핑, 키 없으면 throw). 평문 업로드 경로 없음. 같은 입력 재시도 시 fileId 재사용.
3. requestNo: sig(대상·결과·번호·메모·증빙 이름/크기) 동일 시 같은 키, 변경 시 새 키, 성공 후 초기화. dlv-+uuidV7(CSPRNG)로 형식·유일성·예측불가 충족.
4. documentFileId: 같은 tx(RLS 적용)의 상관 서브쿼리. claim_doc_live 부분 유일 인덱스(target,kind, superseded_by/invalidated_at NULL)로 최대 1행이라 스칼라 서브쿼리 오류 없음. 교체·무효화 문서 제외. claim_document RLS(tenant_isolation+via_claim_read)로 타 테넌트 불가. 키·본문은 기존 게이트(소유자 기기+MFA) 유지. operation 수 불변, 마이그레이션 없음.
5. 경계: claims/index.ts 공개 면 추가는 내부 import 금지 규칙에 부합. keystore uuidV7 재export는 crypto 격리 유지(eslint 통과 보고). 
6. claims-pdf 허용 목록: 추가 2건은 GET delivery·GET insurers?line=pet 읽기뿐, 정규식 앵커 고정. 원본(고객·계약 등) 조회 0 단언은 그대로라 약화 아님. 다만 패널이 조립 화면과 같은 페이지에 있어 허용 목록이 넓어지는 구조 자체는 Info.
7. 팩스 분기: customer_issued 우선, fixed는 faxAvailable && 스냅숏 번호, 그 외 unavailable(online_only 문구). 번호 검증 서버 규칙+8~15자리, customer_issued 성공만 필수. step-up은 claimStatus!=='sending'일 때만(전이 필요 시). 올바름.

## 발견
- L1 DeliveryPanel.tsx submit sig: 증빙을 name+size로만 식별. 같은 이름·크기의 다른 파일로 교체 후 재시도하면 이전 업로드 fileId가 재사용돼 잘못된 증빙이 연결될 수 있음(실패 후 재시도 한정). 권고: sig에 File.lastModified 추가하거나 파일 변경 시 req 초기화(onChange에서 req.current.fileId=null).
- L2 증빙 업로드 후 기록 영구 실패 시 고아 파일(보고서에 명시됨). 수명 정책 이관 확인만 필요.
- L3 복호 바이트가 slice().buffer로 한 번 더 복사되고 사용 후 fill(0) 안 함. 브라우저 GC 의존(허용 범위, 보안 강화 시 downloadPdf 후 bytes.fill(0) 고려).
- Info1 getClaimDelivery 호출 가능한 비담당자(같은 테넌트·claim 가시 범위)에게 documentFileId(uuid)가 노출되나 키/본문은 소유자 기기+MFA 게이트라 실질 위험 없음. UI도 isOwner만 버튼 노출.
- Info2 sharePdf: AbortError 외 오류(NotAllowedError 등)도 'unsupported'로 폴백해 자동 다운로드 시도. 의도된 동작이나 사용자 제스처 만료 시 다운로드가 막힐 수 있음(실기기 071b 확인).
- Info3 모바일 Blob 다운로드·Web Share 파일 실기기 미검증(보고서 한계와 동일).
