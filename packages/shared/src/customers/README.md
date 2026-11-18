# 고객 엔진 (`packages/shared/src/customers`)

설계사가 고객을 등록·검색·수정할 때 쓰는 규칙 모음이다(F02·F03·F04, TASK-041·042·043·045의 공용 로직).
순수 TypeScript이고 외부 호출이 없다. 브라우저와 서버가 같은 규칙으로 검증한다.

- 평문 민감정보(주민번호 13자리·병력)는 다루지 않는다. 그 값은 브라우저에서 `crypto-core`로 암호화된 봉투(`EncBlob`)로만 오가고, 엔진은 자리만 둔다(D-024).
- 최종 강제는 DB(제약·RLS·트리거)가 한다. 이 엔진은 화면·API에서 같은 판단을 미리 하기 위한 것이다.

## 파일

| 파일 | 내용 | 근거 |
|---|---|---|
| `types.ts` | `Customer`(저장된 행), `CustomerInput`(정리 전 입력), `CustomerFields`(검증 후), `GENDERS`, `CUSTOMER_CREATED_VIA` | schema §app.customer |
| `normalize.ts` | 이름 공백, 전화번호 숫자만(+82→0)·표시 형식, 생년월일 `YYYY-MM-DD`, 주민번호 앞6+뒤1 → 생년월일·성별·외국인 여부 | schema `phone` 주석 |
| `validate.ts` | `validateCustomerInput`: 필드별 한글 오류를 한 번에 모은다. 주민번호와 생년월일·성별이 다르면 오류, 비어 있으면 주민번호 값으로 채운다 | schema CHECK |
| `mask.ts` | 주민번호 `900101-1******`, 전화 `010-****-5678` | TASK-046 마스킹 |
| `search.ts` | 이름 부분 일치·초성(`ㅎㄱㄷ`, `홍ㄱ동`), 숫자 3개 이상이면 전화번호 검색, 이름순(한국어 정렬)·최근 수정순, 삭제 고객 제외 | F02 |
| `dedup.ts` | 중복 키 = 이름+생년월일+성별+연락처. 네 값 중 하나라도 없으면 판별하지 않는다. 경고용(등록을 막지 않음) | scope-draft §5-6, schema `customer_dedup` |
| `access.ts` | 열람·수정·복호화 판단 | schema §7 RLS `owner_scope`, D-024 |
| `relations.ts` | 관계 코드, 반대 방향 관계, 추가 가능 여부(자기 자신·중복·다른 테넌트·삭제 고객) | schema `customer_relation`, §6 `relation` |
| `overview.ts` | `buildCustomerOverview`: 상세 화면 데이터(권한별 번호 표시, 만 나이, 가족 목록, 보험·병력·청구 자리). 병력은 복호화 권한이 없으면 `locked` | TASK-042 상세 |
| `import.ts` | `buildImportReport`: 엑셀 표(머리글+행) → 행별 검증·값 변환(성별·구분·운전)·빈 행 건너뜀·기존/파일 안 중복 경고. 주민번호 13자리 열은 앞6+뒤1만 떼고 열 번호(`rrnFullColumn`)를 알려 준다 | F04, TASK-045 |
| `update.ts` | `planCustomerUpdate`: 수정 입력 검증 → 바뀐 칸(`changes`, 화면 글자)·`patch`·`expectedVersion`(낙관적 잠금)·`rrnChanged` | TASK-041·042 수정 |

## 접근 규칙

| 보는 사람 | 열람(비민감) | 수정·삭제 [제안] | 민감정보 복호화 |
|---|---|---|---|
| 등록자 본인 | O | O | O |
| owner·admin | O | X | X |
| 배정된 assistant | O | O(대리 입력) | X |
| 다른 planner, 미배정 assistant | X | X | X |
| 다른 테넌트 | X | X | X |

## 팀이 정해야 할 것 ([제안])

- **수정 권한**: 문서에 없다(역할별 권한 매트릭스는 TASK-013). 위 표의 '수정' 열은 제안이다.
- **관계 코드 값**: schema §6 `relation`의 한글 원문(`본인·배우자·부·모·부모·자녀·형제자매·기타`)을 그대로 썼다. 영문 키로 바꾸면 `RELATION_CODES`만 고치면 된다. `codes.ts`는 영문 키가 정해진 코드만 두는 규칙이라 넣지 않았다.
- **이름 길이 상한**: 50자(`NAME_MAX_LENGTH`). 문서에 없다.
- **직업 코드(`job_customer`)**: 값 표기가 미정이라 형식 검사 없이 문자열로만 받는다.

## 다른 엔진과 합치기 (나중)

보험내역(`coverage-analysis`), 병력(`hira-disclosure`), 청구(`templates`)는 각자 따로 만들고 나중에 합친다.
`overview.ts`는 그 엔진들을 import 하지 않는다. 합칠 때 호출자가 각 엔진 결과를 `CustomerSection`(`not_connected` / `locked` / `loaded`)으로 넘기면 된다.

- **엑셀 머리글**: `IMPORT_COLUMN_ALIASES`는 [제안]이다. 양식이 정해지면 고친다. 행 상한 1000행(`IMPORT_MAX_ROWS`)도 [제안].
- **엑셀 주민번호 13자리**: 엔진은 앞6+뒤1만 쓰고 나머지는 버린다. 전체 값 암호화는 호출자(브라우저)가 `rrnFullColumn` 열로 한다.
- **연락처 표시**: 수정 권한이 있으면 전체 번호, 없으면(owner·admin) 가운데를 가린다. [제안]
