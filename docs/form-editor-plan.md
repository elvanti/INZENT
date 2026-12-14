# 양식 데이터 분리(R2)·태그 정리·내부 작업자 도구 계획

2026-12-03 결정. 상태: 1~4단계 완료, 5·6단계 코드 완료(브랜치 `feat/form-editor-5a`, 배포 전).

## 0. 범위

**지금 다루는 것**

- 스테이징 서버의 백엔드(api·jobs 컨테이너)
- R2
- 새로 만드는 내부 작업자용 Vercel 프로젝트

**나중으로 미루는 것**

- 도메인 `inzent.co.kr` 연결(구입 완료, 나중에 Cloudflare로 올린다)
- Cloudflare Access·Tunnel
- 운영 환경

그때까지 내부 도구는 다음으로 막는다.

- Vercel 배포 보호
- 운영자 계정 로그인(TOTP)
- API CORS: Vercel 운영 주소 하나만 허용(`*.vercel.app` 와일드카드 금지)

## 1. 결정

- 보험사 원본 양식 PDF는 **R2**에 둔다. 컨테이너 이미지와 git에 넣지 않는다.
- 양식(원본 PDF·배치)은 DB에서 **태그**로 분류한다.
- 내부 작업자 도구는 단계적으로 늘린다.
  - 처음: **읽기 전용 미리보기**(양식 묶음의 규정과 입력 매핑을 보는 화면)
  - 그다음: 업로드·태그 편집
  - 마지막: 좌표 편집기
- 좌표 정본은 편집기가 생기는 단계에서 DB로 넘긴다. 그 전까지는 지금처럼 git JSON → `seed:import`.

## 2. R2 이전 영향(2026-12-03 코드 조사)

### 현재 흐름

```
git data/claim-forms/_base/**.pdf (72개, 43MB)
  → back/Dockerfile 이 api 이미지 /app/forms 에 복사 (BZ_FORMS_DIR=/app/forms)
  → api form-pdfs.ts 가 첫 요청 때 폴더를 훑어 sha256 → 파일 색인
  → GET /v1/claim-form-layouts/:id      basePdfAvailable
    GET /v1/claim-form-layouts/:id/pdf  PDF 바이트(API가 직접 내려줌)
  → 웹 claims/pdf/flow.ts 가 받아 브라우저에서 오버레이
DB ref.claim_form_layout 에는 base_pdf_key(이름표)·base_pdf_sha256 만 있다
```

### 바뀌는 곳

| 구분 | 파일 | 변경 |
|---|---|---|
| 백엔드 코드 | `back/api/src/form-pdfs.ts` | 폴더 색인 대신 객체 저장소에서 `<sha256>.pdf`를 읽는다. 받은 바이트의 해시를 다시 검증한다. 메모리 캐시를 둔다. 약 40줄 |
| | `back/api/src/config.ts` | 양식 버킷 설정(`BZ_FORMS_S3_BUCKET` 등, 읽기 전용 키는 비밀 파일). 개발용 `BZ_FORMS_DIR`는 남긴다 |
| | `back/api/src/server.ts` | `formPdfSource(...)` 연결 한 줄. 이미 있는 `S3ObjectStore`·`FsObjectStore` 어댑터를 쓴다 |
| | `back/api/src/modules/insurers/routes.ts` | `basePdfAvailable`을 구하려고 **PDF 전체를 내려받는다**(103행). R2에서는 매번 내려받게 되므로 "있는지만" 묻는 함수로 바꾼다 |
| | `back/api/src/tools/forms-upload.ts`(`pnpm --filter @inzent/api forms:upload <폴더>`) | 폴더의 PDF를 `pdf/<sha256>` 키로 R2에 올린다(이미 있으면 건너뜀). 처음 한 번 72개를 올린다. jobs에는 S3 의존성이 없어서 S3 어댑터가 있는 api 패키지의 일회성 도구로 둔다 |
| 이미지 | `back/Dockerfile` | `cp -R data/claim-forms/_base`와 `BZ_FORMS_DIR` 기본값 삭제(3줄). api 이미지가 약 43MB 줄어든다 |
| 저장소 | `data/claim-forms/_base/**.pdf`, `.gitignore`, `README.md` | PDF 72개를 지우고 다시 무시 목록에 넣는다. 개발 안내를 고친다. 과거 커밋의 43MB는 그대로 남는다(강제 push 금지) |
| 스테이징 서버 | `~/inzent-deploy/compose.env`, `compose.staging.yml`, 비밀 폴더 | `BZ_FORMS_S3_BUCKET=inzent-forms-staging-2`, api에 `BZ_FORMS_S3_ACCESS_KEY_ID_FILE`·`BZ_FORMS_S3_SECRET_ACCESS_KEY_FILE`과 secrets 선언(키 파일이 없는 환경의 배포를 막지 않도록 공통 compose가 아니라 환경별 파일에 둔다) |
| 테스트 | `back/api/test/form-pdfs.test.ts` | 폴더 대신 객체 저장소 소스로 다시 쓴다 |

### 바뀌지 않는 곳

| 대상 | 이유 |
|---|---|
| 웹 프런트(`claims/pdf/flow.ts`·`api.ts`·`generated.ts`)와 그 테스트 | API 주소와 응답 형식이 같다 |
| `openapi.json` | 응답 스키마가 같다 |
| DB 마이그레이션 | 칼럼(`base_pdf_key`·`base_pdf_sha256`)이 그대로다. R2 이전만으로는 필요 없다 |
| `seed:import`와 시드 검증 | JSON의 `basePdf.{key, sha256}`만 읽는다. PDF 파일은 읽지 않는다 |
| `insurers.test.ts`·`server.test.ts`·`claims-pdf.test.tsx` | `formPdf`를 가짜 함수로 주입하거나 PDF 없음을 기대한다 |
| CI 워크플로 | 양식 폴더를 쓰지 않는다 |
| 청구 기록 | `claim_document.form_layout_id`·`pdf_sha256`으로 그대로 남는다 |

**합계:** 백엔드 코드 4개 파일 + jobs 작업 1개 + 테스트 1개 + Dockerfile + 서버 설정. 프런트·DB·API 계약은 바뀌지 않는다. 작업 크기는 PR 하나(1단계)다.

### 함께 알게 된 것

- `캐롯손해보험.pdf`(general)는 어느 배치도 쓰지 않는다. 캐롯은 치과 배치만 있다. 올릴 때 태그 `미사용`으로 표시한다.
- 72개 중 71개가 배치 71개와 1:1이다. 배치 하나가 여러 PDF를 쓰거나 PDF 하나를 여러 배치가 같이 쓰는 경우는 없다.
- 배치 항목 출처: `field.*` 1916, `party.*` 938, `claim.*` 321.

## 3. 태그·양식 등록부(DB)

원본 PDF가 R2로 가면, "R2에 어떤 PDF가 있는지"를 DB가 알아야 한다. 아직 배치가 없는 PDF(캐롯처럼)도 목록에 보여야 하기 때문이다. 그래서 PDF 등록부와 태그를 같이 만든다.

```sql
-- 원본 양식 파일(R2 객체 하나 = 한 행). 내용이 바뀌면 sha 가 바뀌므로 새 행이다 (0043)
ref.form_document (sha256 bytea PK, title text, insurer_id smallint NULL, byte_size int NULL, created_at)
-- 태그 사전. grp 으로 묶는다(line·doc·insurer_kind·state)
ref.form_tag (id smallint PK, grp text, key text, label text, UNIQUE (grp, key))
ref.form_document_tag (sha256 → form_document ON DELETE CASCADE, tag_id → form_tag, PK (sha256, tag_id))
-- 배치의 원본 PDF 는 등록부에 있어야 한다
ref.claim_form_layout.base_pdf_sha256 → ref.form_document(sha256)
```

- 정본(5단계 전까지): `data/claim-forms/documents.json`(태그 사전 + 문서 72개: sha256·제목·보험사 code·용량·원래 파일 이름·태그). `seed:import`가 배치보다 먼저 넣는다. 파일에 있는 문서는 제목·보험사·용량·태그 집합을 파일대로 맞추고, 파일에 없는 DB 행은 그대로 둔다.
- `forms:upload --manifest data/claim-forms/documents.json`: 등록부에 없는 PDF를 제목 = 파일 이름으로 덧붙인다(사람이 고쳐 커밋).
- 쪽수는 넣지 않았다(미리보기가 PDF를 열면 알 수 있다).

### 정한 것

- **태그는 PDF(`form_document`)에 단다.** 배치 행은 게시하면 고정(`freeze_published`)되므로, 태그를 배치에 달면 고칠 수 없게 된다. 배치의 분류는 연결된 PDF의 태그와 템플릿 라인으로 정해진다.
- `ref.claim_form_layout.base_pdf_sha256` → `ref.form_document(sha256)` 외래 키를 추가한다. 기존 71개는 마이그레이션에서 등록부로 채운다. 제목·보험사는 배치 JSON에서 가져온다.
- 처음 태그는 지금 있는 정보로 자동으로 채운다.
  - `line`: 배치의 템플릿 라인
  - `doc`: `_base/general` → 청구서, `_base/dental` → 치과치료확인서
  - `insurer_kind`: 보험사 이름의 생명·손해
  - `state`: 배치가 없으면 미사용
- 권한: `bz_app`은 SELECT만(사용자 서비스는 고치지 않는다). 쓰기는 내부 도구 API 역할(`bz_operator`)만 한다(5단계).

## 4. 양식 묶음 미리보기 페이지(내부 도구 첫 화면)

**양식 묶음** = 청구 템플릿 하나(규정) + 그 템플릿에 딸린 보험사별 배치(입력 매핑)와 원본 PDF. 예: `non_life v1` 묶음은 손해보험 청구서 규정과 15개 보험사 배치로 이루어진다.

### 화면

1. **목록**
   - 묶음(템플릿 라인 × 버전)과 태그 필터
   - 양식마다 보험사, 상태(초안·게시·폐기), 쪽수, 배치 항목 수
2. **규정 보기**(템플릿)
   - 섹션·필드·선택지
   - `visible_when`·`required_when` 조건을 사람이 읽는 문장으로("피보험자가 미성년이면 필수")
3. **매핑 보기**(배치)
   - 원본 PDF 위에 배치 칸을 겹쳐 그린다(종류별 색: 글자·체크·서명·표·숫자칸).
   - 칸을 누르면 `source` → 규정의 어느 필드인지와 조건이 같이 보인다.
   - 반대 방향도 된다: 규정의 필드를 누르면 그 필드가 찍히는 칸이 강조된다.
   - 어느 배치도 쓰지 않는 필드, 규정에 없는 `source`를 경고로 보여 준다.
4. **샘플 채우기**
   - 가짜 값으로 `renderOverlay`를 돌린 결과 PDF
   - 칸을 넘는 항목 표시

데이터 출처는 같은 DB(`ref.claim_template`·`ref.claim_form_layout`·`ref.form_document`·태그)와 R2(PDF)다. 읽기만 한다.

## 5. 구성(지금 단계)

```
[작업자 브라우저]
   │ Vercel 배포 보호(팀 계정)
   ▼
inzent-internal (Vercel, 정적 React — front/admin)
   │ 운영자 로그인(app.operator_account + TOTP), access 토큰은 메모리만
   ▼
스테이징 서버 admin-api 컨테이너 (back/admin-api)
   │ 지금은 nginx 하위 경로 bozone.subpa.kr/internal-api/ 로 노출(접두사는 nginx 가 뗀다), CORS = Vercel 운영 주소 하나
   │ DB 역할 bz_operator   R2 키: 양식 버킷 읽기(1~4단계) → 읽기·쓰기(5단계~)
   ▼
PostgreSQL(스테이징) / R2 inzent-forms-staging-2 버킷

사용자 서비스 api → R2 inzent-forms-staging-2 읽기 전용 키
```

- 내부 도구 API는 사용자 API(`back/api`)와 **다른 앱·다른 컨테이너**다. 사용자 API에는 내부 경로를 두지 않는다.
- DB 역할은 `bz_operator`(이미 있는 역할, "고객·청구 테이블 권한 없음")다. 계정은 사용자 계정과 섞지 않고 새 표 `app.operator_account`(0044)에 둔다. 비밀번호·TOTP·토큰 키가 사용자 쪽과 모두 따로다(`app.platform_staff`는 사용자 계정을 가리키는 옛 설계라 쓰지 않는다).
- 공용 코드(토큰·JWT·TOTP·객체 저장소·원본 PDF·비밀 파일)는 `back/server-core`에 두고 api·jobs·admin-api가 같이 쓴다.
- 앱은 경로 접두사를 모른다. 나중에 서브도메인(예: `internal-api.inzent.co.kr`)으로 옮길 때는 nginx(또는 Tunnel) 라우팅만 바꾼다.
- 도메인과 Cloudflare가 준비되면 Access·Tunnel을 앞에 붙이고 임시 노출을 닫는다.

## 6. 단계

각 단계는 브랜치 → PR → CI → 병합, 스테이징 배포로 확인한다.

| 단계 | 내용 | 확인 |
|---|---|---|
| **1. 원본 PDF R2 이전** | 2절 표 그대로. R2 버킷 `inzent-forms-staging-2`(2026-12-03 생성), 읽기 전용 키, `forms:upload`로 72개 업로드, `form-pdfs.ts` R2 읽기, 존재 확인 함수, Dockerfile·git에서 PDF 제거 | 스테이징에서 원본 양식 청구서 PDF 생성, 이미지 크기 감소, 키를 빼면 자체 서식으로 대체 |
| **2. 등록부·태그** | 마이그레이션 0043: `form_document`·`form_tag`·`form_document_tag`, 배치 외래 키, 기존 배치의 원본 PDF로 채우기. `documents.json`(72개, 자동 태그) → `seed:import`. `forms:upload --manifest` | DB 테스트(PGlite·CI postgres), 등록부 72행, 외래 키 위반 0 |
| **3. 내부 도구 API(읽기)** | `back/admin-api` 새 앱. 운영자 로그인·TOTP, 묶음·규정·배치·등록부·태그 조회, PDF 내려받기. 감사 기록. compose에 컨테이너 추가 | `bz_operator`로 고객·청구 테이블 읽기 거절, 사용자 API에 내부 경로 없음, CORS 다른 출처 거절 |
| **4. 미리보기 페이지** | `front/admin`(Vite + React, `@inzent/ui`·`@inzent/pdf`, CSS Modules). Vercel 프로젝트 생성·배포 보호. 4절 화면 1~4 | 스테이징 데이터로 묶음 하나의 규정·매핑·샘플 채우기 확인 |
| 5. 업로드·태그 편집 | 내부 도구에서 PDF 업로드(해시 계산, 크기·시그니처 검사), 등록부 제목·보험사·태그 편집. R2 쓰기 키는 admin-api에만. 재인증 | 업로드 → 목록에 나타남 → 사용자 서비스에는 배치가 생기기 전까지 영향 없음 |
| 6. 좌표 편집기 | 새 버전 초안 → 칸 편집 → 미리보기 → 게시. 좌표 정본을 DB로 넘기고 `deploy.sh`의 배치 덮어쓰기 시드 제거 | v2 게시 뒤 새 청구가 v2로 만들어짐, 배포해도 편집이 유지됨 |
| 7. 도메인·Access | `inzent.co.kr` Cloudflare, Access·Tunnel, 임시 노출 닫기 | Access 없이 직접 호출하면 거절 |

## 6-1. 5·6단계 세부(2026-12-03 결정)

사용자 결정: 룰셋은 **배치와 템플릿 둘 다** 내부 도구에서 바꾼다. **화면 편집기**까지 만든다. 정본은 **DB**(+ R2)다. 교체는 **새 버전 초안 → 운영자가 바로 게시**, 이전 게시본은 폐기 상태가 되고 이미 만든 청구는 이전 버전을 그대로 쓴다.

### 정본 이동

- 배포의 `seed:import` 는 양식(템플릿·배치·등록부·태그)을 **없는 것만 넣는다**(`--forms-insert-only`). 있는 행은 고치지 않는다. `--overwrite-published` 는 배포에서 뺀다.
- git 의 `data/claim-templates`·`data/claim-forms` JSON 은 빈 DB 를 처음 채우는 용도로만 남는다.

### 버전 규칙

- 템플릿 새 버전 초안을 만들면, 원본 템플릿의 보험사별 최신 게시 배치를 **새 템플릿 밑의 배치 초안으로 복사**한다(배치가 템플릿 id 에 묶여 있어서다).
- 템플릿 게시 = 한 트랜잭션에서 템플릿 게시 + 그 밑 배치 초안 모두 게시 + 같은 라인의 이전 게시 템플릿 폐기. 배치 하나라도 검증에 걸리면 게시하지 않는다.
- 배치만 바꿀 때: 같은 (템플릿, 보험사)의 새 버전 초안 → 게시 → 이전 게시 배치 폐기. 템플릿이 게시 상태여야 한다.
- 초안만 고치고 지울 수 있다(게시·폐기본은 DB 트리거가 막는다). 운영자는 게시본을 직접 넣지 못한다(초안으로만 넣는다).
- 게시는 인증 코드(TOTP)를 한 번 더 받는다.

### PR 나눔

| PR | 내용 |
|---|---|
| 5a | 0045(bz_operator 쓰기 권한·트리거), seed `--forms-insert-only`, 배치↔템플릿 검증 함수 공용화, admin-api 쓰기 API(PDF 업로드·등록부·태그·템플릿/배치 초안·게시·삭제), R2 쓰기 키 |
| 5b | 내부 도구 화면: PDF 업로드, 제목·보험사·태그 편집, 템플릿·배치 버전 목록과 초안 만들기·게시·삭제 |
| 6a | 배치 화면 편집기: PDF 위에서 칸 추가·이동·크기, 속성 패널(출처·종류·값·칸 수·표) |
| 6b | 템플릿 편집기: 섹션·필드·선택지·당사자·조건 |

### 편집기 규칙(6a·6b)

- 고친 내용은 저장 전까지 화면에만 있다. 저장은 초안 행을 덮어쓰고, 응답으로 문제 목록을 받는다(게시 때 같은 검사로 막는다).
- 배치 편집기가 고르게 하는 값 출처·칸 종류는 템플릿에서 만든다(서명 대상 당사자가 없으면 서명 칸 없음, 사고 유형은 체크 칸에만). 실제 템플릿으로 편집기가 만드는 칸이 서버 검사를 통과하는지 테스트가 확인한다.
- 템플릿 편집기는 서버와 같은 `parseTemplate` 을 화면에서 돌린다. 템플릿 자체에 문제가 있으면 서버는 배치 대조를 하지 않는다(올바른 템플릿이 있어야 대조할 수 있다).
- 이전 게시본에 있던 항목 key 는 잠근다(배치·청구 값이 key 를 쓴다). 받지 않을 항목은 지우지 말고 `deprecated` 를 쓴다. 항목·구역 key, 당사자 역할을 바꾸면 조건식·`same_as` 참조도 같이 바꾼다.
- 더 새 버전이 이미 게시된 옛 초안은 게시하지 않는다(`stale_draft`). 옛 초안을 게시하면 새 게시본이 폐기되기 때문이다.


## 7. 남은 질문

- (결정 2026-12-03) 3~4단계 임시 노출은 하위 경로 `bozone.subpa.kr/internal-api/`. 서브도메인 이전은 라우팅 변경만으로 한다.
- (결정 2026-12-03) 운영자 계정 발급·비활성화는 jobs CLI(`operator:add`·`operator:disable`)만. admin-api 에는 가입·초대가 없다.
- (결정 2026-12-14) `doc` 태그 종류는 청구서·치과치료확인서 두 가지만 둔다. 위임장·개인정보 동의서 같은 양식은 넣지 않는다.
- 펫·배상책임 양식은 보류 상태라 다루지 않는다(AGENTS.md §1).
