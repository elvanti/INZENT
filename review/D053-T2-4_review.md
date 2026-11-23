# D053-T2-4 반박(적대적) 검토 — 브라우저 청구 PDF 조립(FN-040)

- 일자: 2026-11-23 / 검토: code-reviewer(G1 반박, 독립 판정) / 대상: 커밋 `39da939`(부모 `dbe6900`), `code/D053-T2-4.md`
- 기준: `plan/decisions.md` D-053 T2-4 행 done_when(골든 렌더, 서버 요청에 평문 PDF·값 0, 50장 데스크톱 Chrome 시간 기록, fax_bundle 없는 대상 document_ready 거부), D-054 보완(스냅숏만 읽기), D-024·G5, G3, 0008·0023, 0024(머지 예정, worktree `agent-affc6b81a3e966d45`의 `5f09b63`)

## 판정: PASS(조건부) — Medium 1, Low 6, Info 6

G5 평문 누출 경로, 비대면 commitment 중단, DEK 래핑, document-ready 순서·거부, 평문 업로드 거부, G3에서는 차단 결함을 찾지 못했다. 조건은 두 가지다.
1. **M1을 고친다.** 흐름이 화면 캐시의 청구(비민감 값·대상·signMode)를 다시 받지 않고 그대로 써서, 새로 받은 서명·민감 값과 섞인 PDF를 만들 수 있다. 수정은 흐름 국소이고 테스트 1건이면 된다.
2. **done_when "50장 첨부 데스크톱 Chrome 성공 시간 기록"을 채운다**(L5). 지금 기록은 태블릿 PRoot의 헤드리스 Chromium 수치뿐이다. 측정 후 기록만 추가하면 되며, Master가 다른 TASK(071b)로 넘긴다고 명시해도 된다.

## 실행 결과(검토자가 직접 실행)

| 명령 | 결과 |
|---|---|
| `npx vitest run back/api front/web front/pdf --testTimeout=60000 --hookTimeout=180000 --maxWorkers=2` (worktree) | 86 files: 82 통과, 4 skip / 628 tests: 618 통과, 10 skip, **실패 0** (1139s) |
| 임시 탐침 `front/web/test/zz-probe-t24.test.tsx`(6건, 실행 후 삭제) | 6/6. 결과는 아래 항목별 재현에 적었다 |
| 임시 탐침 Node 스크립트(pdf-lib copyPages, 실행 후 삭제) | 첨부 PDF 쪽의 `/AA` JavaScript와 Link 주석이 결과 PDF에 남는다(L1) |
| `git diff --stat dbe6900 39da939 -- back/api/test/characterize back/db` | 0 (G3, 마이그레이션 변경 없음) |

- 프로세스: 띄운 서버가 없다(API 테스트는 inject + PGlite). 실행 뒤 이 worktree 경로의 node/vitest 프로세스는 0이다. 로컬 PostgreSQL은 쓰지 않았다. `git status` 깨끗하다(이 파일만 추가, 커밋하지 않음).

## 공격 관점별 점검

### 1) G5 평문 누출 — 누출 경로를 찾지 못했다
- **서버 요청 본문**: 흐름이 보내는 쓰기 요청은 `registerClaimDocuments`(JSON: dataKey, 크기, 해시, 쪽 수), `uploadFileBytes`(암호문), `claimDocumentReady` 세 가지다. `claims-pdf.test.tsx` 첫 케이스가 fetch 앞단에서 원문 바이트를 모아 민감 값, `%PDF`, PNG 머리가 0임을 단언한다. 서버 쪽 ②는 평문 본문을 `bad_envelope`로 거부한다.
- **RTK, store**
  - `getClaimSensitiveValues`와 `getFileKey`는 `SENSITIVE_ENDPOINTS`(keepUnusedDataFor 0)에 들어 있다. 둘 다 `subscribe:false, forceRefetch:true`로 부르고, 응답은 암호문과 래핑본뿐이다.
  - `fetchFileCipher`는 mutation + `track:false`라 mutations에 남지 않는다. 담는 것도 암호문 base64url이다.
  - 평문은 thunk 지역 변수(`openFile` 반환, `bundles`)에만 있다. 결과 객체(`ClaimDocumentsResult`)와 패널 상태(`done`)에는 쪽 수, 크기, 시간만 들어간다.
  - 테스트가 store 덤프에 평문과 `JVBERi0`가 0임을 단언한다.
- **로그, IndexedDB, Blob URL**: `features/claims/pdf/**`와 `front/pdf/src`에 `console.*`, `localStorage`, `indexedDB`, `createObjectURL`이 0건이다(grep). keystore는 키만 다루고 이번 흐름은 IDB에 쓰지 않는다.
- **오류 문구**: 칸 넘침 오류는 항목 이름(label)만 나열하고 값은 넣지 않는다. 서명 칸 label에는 서명자 이름이 들어가는데, 서명자 이름은 서버가 이미 아는 평문 메타(listSignatures)다.
- **PDF 메타**: 제목은 `청구 N번`, 날짜는 고정 날짜(FIXED_DATE)다. PII가 없다.
- **fetchFileCipher 주입 경계**: 같은 baseQuery(인증 헤더)를 쓰고 평문을 다루지 않는다. 오류 응답은 JSON으로 읽는다. 위험은 Info I5에 적었다.

### 2) commitment 대조
- **우회 시도(탐침으로 확인)**: 비대면 청구에서 아래 경우 모두 서버 요청 0으로 중단했다.
  - `signatures: []`
  - `commitmentSha256: null`이면서 valuesEnc가 있음
  - 서명 2개 중 1개만 불일치
  - 대문자 hex
- **DB 이중 방어**: 서버가 조작한 응답으로 브라우저 검사를 통과시키더라도 0008이 비대면 문서에 `commitment_verified IS TRUE`를 요구한다. 브라우저가 false를 보내면 DB가 거부한다. 캐시된 `claim.signMode`가 틀려 대조를 건너뛰는 경우도 같은 이유로 막힌다.
- **근본 한계**: 서버가 valuesEnc와 commitment를 둘 다 공급하므로, 이 대조는 정직한 서버를 전제로 한 일관성 검사다(I1).
- **대면 청구에서 대조 생략**: 0008 정의(untact만 필수)와 맞다. 다만 0023 트리거 때문에 정직한 서버에서는 불일치가 생길 수 없으므로, 대면에서 불일치는 이상 징후다. 지금은 경고 없이 `commitmentVerified:false` 문서를 만든다. 탐침 결과 `[false,false]`로 업로드까지 완료했다(L3).
- **sensitive-values 응답 확장**
  - 게이트(기기, claim.read, 5분 MFA, crypto 컨텍스트 RLS, 404)는 diff상 바뀌지 않았다.
  - 추가된 정보는 살아 있는 서명의 id와 commitment다. commitment는 같은 응답에 이미 있는 valuesEnc 암호문의 sha256이다. 서명 id는 listSignatures로 이미 공개된다. 새로 노출되는 정보는 없다.
  - 정렬(`signed_at, id`)이 결정적이다.

### 3) DEK·래핑
- 새 DEK는 `encryptBytesForRecipients` 1회로 만들고 `finally`에서 폐기한다. 래핑 대상은 `recipientKeys(ownerUserId)`가 준 키 전부다.
- 서버에서는 `insertDataKey`와 DB 트리거(0003/0005의 `wrap target`, `not wrapped`)가 "소유자의 현재 세대 active 기기 전부, 그 밖은 거부"를 강제한다. `registerClaimDocuments`는 `owner_user_id = a.sub`(요청자 본인 청구)를 확인한다.
- **서버가 공개키를 끼워 넣는 공격**: 클라이언트에는 키 고정(pinning)이나 투명성 검증이 없다. 다만 기존 D-024 신뢰 모델과 같고, 다른 쓰기 경로(첨부·민감 값)도 같은 방식이다. 이번 TASK에서 생긴 문제가 아니다(I2).

### 4) pdfSha256·순서·거부
- **pdfSha256**: 암호화한 바로 그 평문 PDF의 sha256이다. 테스트가 업로드 암호문을 복호화해 해시, 크기, `%PDF-`를 대조한다. 보험사마다 수신처 표시가 달라 해시도 다르다.
- **평문 해시로 내용을 맞혀 보는 공격**: PDF는 결정적이지만 서명 PNG와 첨부의 엔트로피 때문에 실익이 없다(I3).
- **순서**: register → 전부 업로드 → document-ready 순이다. 서버는 superseded·invalidated가 아닌 문서의 객체가 모두 있는지 확인한다(`documents_not_uploaded`). 부분 실패 뒤 다시 누르면 새 등록이 옛 문서를 대체한다.
- **fax_bundle 없는 대상**: `claim-pdf-documents.test.ts` ①에서 409 `documents_missing`, 상태 유지를 확인한다. 채우면 통과한다.
- **평문 업로드**: ②에서 400 `bad_envelope`, 이어서 document-ready 409를 확인한다. 봉투 머리를 위조한 평문은 서버가 원리상 구분할 수 없다. 이는 D-024의 클라이언트 신뢰 경계다.

### 5) 0024 상호작용 — 문제 없음
- 0024 트리거의 조건은 다음과 같다.
  - `claim_after_content`: `OLD.status='draft' AND NEW.status='draft'`일 때
  - `claim_target_after_content`: status 열 변경은 제외
  - `claim_attachment`: 행 변경
- 조립 흐름이 쓰는 것은 `claim_document`·`file_object` INSERT와 `claim_target.status` UPDATE, 그리고 claim `signed→document_ready`다. 따라서 어느 트리거도 발동하지 않는다.
- 첨부 행과 청구 내용 행은 쓰지 않는다. 고객·계약·관계·동의는 조회하지 않는다(테스트의 허용 목록으로 고정).
- 다만 "스냅숏을 읽는다"는 요건을 **화면 캐시로 충족하고 있어** M1이 생긴다.

### 6) 입력 검증
- **칸 넘침**: 넘치면 중단하고 항목 이름을 알린다. 조용히 자르지 않는다.
- **상한**: 200쪽 상한과 20MB 상한이 서버(`max(200)`, `20*1024*1024`)와 같은 값이다.
- **사전 검사가 없다**: 첨부를 전부 복호화하고 조립한 뒤에야 판정한다. 악성 첨부 처리와 메모리 고갈은 L1, L2에 적었다.

### 7) G3
- characterize와 마이그레이션 diff는 0이다.
- `claims-sensitive.test.ts:215`는 `toEqual({valuesEnc:null, wraps:[]})`에서 `{…, signatures: []}`로 바뀌었다. 약화가 아니라 강화다.
  - toEqual이라 새 필드까지 정확히 단언한다.
  - 직전 단계에서 서명이 무효화(`live = 0`)된 상태이므로, 무효화된 서명이 응답에서 빠지는 것까지 고정한다.
  - 이 테스트는 characterize가 아닌 T2-1 API 테스트다.

## 지적 사항

### Medium

**M1. 생성 흐름이 화면 캐시의 청구 객체를 그대로 써서, 서명 당시와 다른 내용으로 PDF를 만들 수 있다**
- 위치
  - `front/web/src/features/claims/pdf/flow.ts:68-118`: `claim` 인자의 `values`, `targets`, `insuredName`, `accidentType`, `accidentDate`, `signMode`, `status`
  - `components/ClaimDetail.tsx:117`: `useGetClaimQuery` 캐시를 그대로 넘긴다
- **문제**: 흐름은 서명 목록, 민감 값, 첨부는 `forceRefetch`로 새로 받는다. 그런데 비민감 내용과 대상(수신 보험사)은 다시 받지 않는다. store에는 `refetchOnFocus`나 폴링이 없다(grep 0). 그래서 상세 화면을 열어 둔 사이 아래 일이 생기면 화면 캐시는 옛 내용으로 남는다.
  1. 다른 기기나 대리 작성 assistant가 `signed → draft`(0007에서 허용)로 되돌린다.
  2. 내용이나 대상 보험사를 바꾼다.
  3. 다시 서명받아 signed가 된다.
- 이 상태에서 누르면 다음이 섞인 PDF가 **fax_bundle로 저장되고 document_ready가 된다.**
  - 새 서명 이미지 + 새 민감 값(commitment 일치, verified=true)
  - 옛 비민감 값, 옛 피보험자 이름, 옛 보험사 이름
- 0024가 서버 쪽에서 "서명 = 내용"을 묶는 목적과 정면으로 어긋난다. 같은 순번(seq)의 보험사가 바뀌면 `bad_target`도 나지 않는다.
- **재현**(탐침, 삭제함)
  1. `claims-pdf.test.tsx`의 `server()`에서 페이지 로드 후 `GET /v1/claims/:id` 응답을 `insuredName:'김새값', version:9, targets[0].insurerName:'바뀐보험'`으로 바꾼다.
  2. 버튼을 누른다.
  3. 결과: 생성은 성공한다. 클릭부터 문서 등록 사이의 `GET /v1/claims/:id` 호출은 `[]`(0회)다. PDF 수신처는 캐시의 '가나손해보험'이 된다.
- **개선안**
  1. 흐름 첫머리에서 `getClaim`을 `forceRefetch`로 다시 받아 그 값으로 조립한다.
  2. 인자의 `version`(또는 `updatedAt`)과 다르거나 status가 signed가 아니면 "청구가 바뀌었습니다. 다시 확인해 주세요"로 중단한다.
  3. 테스트 1건을 추가한다(위 재현을 기대 실패로).
  4. (후속, 서버) `registerClaimDocuments`나 `document-ready`가 기대 version을 받아 대조하면 남은 TOCTOU 창도 닫힌다. 이는 TASK-072 API 변경이므로 Master 판단 사항이다.

### Low

**L1. 첨부 PDF의 능동 콘텐츠가 전송 묶음에 그대로 복사된다**
- 위치: `front/pdf/src/bundle.ts:66-72`(`copyPages`, 69행)
- **재현**(Node 탐침, 삭제함)
  1. pdf-lib로 1쪽 PDF를 만든다. 쪽에 `/AA {O: JavaScript app.alert}`와 Link 주석(`URI http://evil.example/`)을 넣는다.
  2. `PDFDocument.load` → `copyPages`로 옮겨 저장한다.
  3. 결과: `JS survives: true, URI link survives: true`.
- **영향**: 첨부는 설계사나 assistant가 올리므로 외부 공격면은 작다. 그러나 T2-5에서 다운로드·공유하면 수신자 뷰어에서 실행되거나 링크가 노출될 수 있다.
- **개선**: 복사 후 각 쪽의 `/AA`와 `/Annots`(최소 Link·Widget의 `/A`)를 제거한다. 팩스용이므로 정보 손실은 없다.

**L2. 쪽 수·크기 사전 검사가 없어 비신뢰 이미지와 큰 PDF로 메모리를 고갈시킬 수 있다**
- 위치: `flow.ts:98-131`, `bundle.ts:79-90`(82행 `imagesToPdf`), `model.ts:218`
- **문제**
  - 첨부를 전부 복호화하고 보험사마다 조립한 뒤에야 200쪽과 20MB를 판정한다. `attList.totalPages`를 이미 갖고 있는데 쓰지 않는다.
  - 비대면 서명 PNG는 고객이 올린다. 치수가 큰 PNG(작은 파일이 수 GB로 풀림)를 `embedPng`가 풀면 설계사 탭이 멈출 수 있다.
  - `imagesToPdf` 오류는 `append`의 try 밖에서 나므로 pdf-lib 원문(영문) 오류가 화면에 뜬다.
  - "첨부 N쪽" 표시는 업로드 때 신고한 `pageCount`를 쓰므로, PDF 첨부의 실제 쪽 수와 다를 수 있다.
  - 메모리: 보험사 3곳 × 20MB면 평문 묶음, base64 문자열(UTF-16), 암호문, `sha256Hex`의 `slice()` 사본이 동시에 존재한다. 메모의 2곳 측정에서 heap 202MB였으므로, 3곳이면 모바일에서 위험하다.
- **재현**: 코드 확인. PNG 폭탄은 `IHDR 30000×30000` 1장을 서명 이미지로 넣으면 된다.
- **개선**
  - 조립 전에 `attList.totalPages + 서식 쪽 > 200`이면 중단한다.
  - 서명 PNG는 `pngSize`로 IHDR 치수 상한(예: 4096²)을 검사한다.
  - `imagesToPdf`를 try 안으로 옮긴다.
  - 첨부 쪽 수는 조립 결과(`pageCount - layout.pages`)로 표시한다.
  - 보험사별로 조립 → 암호화 → 평문 참조 해제 순서로 처리한다.

**L3. 대면 청구의 불일치를 경고 없이 넘기고, 대조한 서명과 PDF에 넣는 서명이 다른 출처다**
- 위치: `flow.ts:86-97`, `flows.ts:155-157`
- **문제 1**: 0023 트리거 때문에 정직한 서버에서 살아 있는 서명의 commitment는 항상 현재 values_enc와 같다. 그러므로 대면에서 false가 나오면 이상 징후(서명 0건 또는 서버 불일치)인데, 조용히 `commitmentVerified:false` 문서를 만든다.
- **문제 2**: 대조는 sensitive-values 응답의 `signatures`로 하고, PDF 서명 이미지는 별도 요청 `listSignatures`에서 가져온다. 두 집합의 id가 같은지 확인하지 않는다.
- **재현**(탐침): `signMode:'in_person'`, commitment `'ab'*32` → 생성 성공, `commitmentVerified [false,false]`.
- **개선**
  - 모드와 관계없이 false면 중단하거나, 최소한 확인 대화를 띄운다.
  - `listSignatures`의 살아 있는 id 집합이 `sensitive.signatures` id 집합과 같은지 검사한다.

**L4. 테스트 공백**
- 다음이 회귀 테스트로 고정되어 있지 않다(이번 탐침 6건이 통과한 동작이다).
  - 비대면에서 `signatures:[]`, `null` commitment, 다중 서명 중 일부 불일치
  - 칸 넘침 중단 경로(`r.overflow.length`)
  - 200쪽 중단, 20MB 중단
- **개선**: `claims-pdf.test.tsx`에 table 케이스로 추가한다. 탐침 코드는 `server()`에 `sigs` 옵션을 더하는 정도면 된다.

**L5. done_when "50장 첨부 데스크톱 Chrome 성공 시간 기록" 미충족**
- 메모의 31.2초는 arm64 PRoot 헤드리스 Chromium 141에서 API, preview와 CPU를 나눠 쓴 수치다. 메모 스스로도 "데스크톱 Chrome 실측이 아니다"라고 적었다.
- **개선**: 데스크톱 Chrome에서 1회 측정해 기록한다. 또는 Master가 071b로 넘긴다고 plan에 명시한다.

**L6. 운영 글꼴이 없어 배포 직후에는 기능이 동작하지 않는다**
- 위치: `font.ts:3`
- **문제**: `/fonts/claim-ko.ttf`가 저장소와 빌드 어디에도 없다(`front/web/public`에는 `icon.svg`뿐). 그래서 배포 즉시 "글꼴을 불러오지 못했습니다"가 뜬다. CFF OTF를 넣으면 TypeError가 난다는 제약은 메모에만 있다.
- **개선**: plan의 후속 TASK(N28·071b)에 "TrueType 정적본, 경로, 무결성(sha256) 고정"을 항목으로 등록한다. 같은 출처라 SRI는 없지만, 글꼴이 바뀌면 pdfSha256 결정성도 바뀐다는 점을 함께 적는다.

### Info

- **I1**: commitment 대조는 서버가 valuesEnc와 commitment를 함께 주므로 악의적 서버에는 효과가 없다. 정직한 서버와 DB 0023 불변식을 다시 확인하는 일관성 검사다. `flows.ts` 주석이나 문서에 이 전제를 한 줄 적으면 오해를 막을 수 있다.
- **I2**: recipient-keys는 서버를 신뢰한다(키 고정 없음). 이는 D-024의 기존 모델이다. DB가 래핑 대상과 완전성을 강제하고, 테스트는 래핑 1개 = 수신자 1명을 확인한다.
- **I3**: 결정적 PDF의 평문 해시(`pdfSha256`)를 서버가 안다. 서명 이미지와 첨부의 엔트로피 때문에 추측 확인 공격은 비현실적이다.
- **I4**: `getClaimSensitiveValues` 확장은 게이트를 바꾸지 않았고 새로 노출하는 정보도 없다(위 2).
- **I5**: `fetchFileCipher`는 `SENSITIVE_ENDPOINTS` 밖의 mutation이다. 나중에 `track:false` 없이 부르면 mutations에 암호문이 남는다(평문은 아님). 주석이 요건을 적고 있다.
- **I6**: 0024와의 상호작용은 안전하다(위 5). 0024가 머지된 뒤에는 commitment 정의가 그대로이므로 `readClaimSensitiveForDocument`를 바꿀 필요가 없다. 0024는 values_enc 경로를 0023에 맡긴다.
