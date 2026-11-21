# 청구 템플릿 조사: 생명 → 펫 → 배상책임 (D-053 T3-2 1단계)

확인일: 2026-11-21 / 작성: researcher / 대상: `data/claim-templates/{life,pet,liability}`

## 1. 목적
D-053 T3-2(N7 순서 생명→펫→배상책임) 1단계. 공식 청구서 PDF를 직접 열어 필드를 대조하고, `packages/shared/src/templates/dsl.ts`(TemplateSchema) 형식의 템플릿 필드 목록을 제안한다.

## 2. 형식 기준 (기존 자산 확인 결과)
- 템플릿에 두지 않는 값(고정 컬럼): 청구인·피보험자 성명/주민번호/연락처/주소, 지급계좌(`payment_type`·`bank_code`·`account_enc`), 사고구분 `accident_type`(disease/injury/traffic). 근거: `packages/shared/src/templates/README.md` §7.
- `sensitive:true`는 기존에 pet의 `diagnosis`·`treatment_detail`(건강정보)에만 사용. rrn 타입은 자동 민감. non_life에는 sensitive 필드 없음.
- 당사자 역할은 `PARTY_ROLES`(insured, guardian_father/mother, contractor, beneficiary, reward_recipient, claimant, account_holder, vet) 안에서만 사용.
- 동의서(고유식별·민감·개인신용정보 수집/제공/조회)는 조사한 6개 업체 양식 모두 별지로 존재하나, 기존 템플릿에는 동의 필드가 없다. 템플릿 필드로 둘지 별도 동의 흐름(`consent_evidence`)으로 둘지는 Master 결정 필요(아래 §7).
- 새 템플릿 파일 추가 시 `packages/shared` 템플릿 테스트 상단 `FILES` 맵에 import 추가 필요(README §6). 내 영역 밖이라 하지 않았다.

## 3. 조사 문서 수 (직접 열람 = PDF를 열어 화면으로 확인)
| 업권 | 직접 열람한 양식 | 보조(안내문·구비서류) | 못 연 곳 |
|---|---|---|---|
| 생명 | 카디프생명 청구서+상세동의서 v3.0(3p, 2023-12 제작), 흥국생명 청구서+동의서+안내(3p, PDF 메타 2015-08 제작, 현행 여부 미확인) = 2곳 | 교보라이프플래닛 사고보험금 청구서류 안내장(9p), ABL생명 사고유형별 구비서류(3p), 교보생명 필요서류 웹페이지 | 삼성·한화·신한라이프·NH농협·교보(양식 PDF 직접 URL 미확보, 아래 막힌 점) |
| 펫 | 삼성화재 펫 청구서(`claim_pet.pdf`, 상병코드표 포함 9p), 처브(라이나손보) 펫 청구서(3p) = 2곳 | KB손보 청구서류 안내 웹페이지(양식은 JS 팝업이라 미열람, 본문 해독도 깨져 신뢰도 낮음) | 메리츠·현대해상·DB·NH 펫 양식(검색에 안 나옴) |
| 배상 | 삼성화재 재물/배상 청구서(3p), 메리츠화재 재물/배상 청구서(3p), 처브(라이나손보) 재물/배상 청구서(2p) = 3곳 | - | 현대해상·DB·KB 별도 양식 미확보 |

주의: 요구는 업권별 3곳 이상이었으나 생명(2곳)·펫(2곳)은 미달. 배상만 충족.

## 4. 생명보험 공통 필드 (카디프 C, 흥국 H)
| 필드 | C | H | 비고 / 제안 |
|---|---|---|---|
| 피보험자 성명·주민번호·연락처 | O | O | 고정 컬럼 |
| 피보험자 직장명·하시는 일·자택/직장 전화·이메일 | - | O | 직업은 H만. 템플릿화 보류 |
| 수익자(청구인) 성명·주민번호·연락처·주소 | O | O | 고정 컬럼 |
| 피보험자와의 관계 | O | O | 수익자 관계. bocare의 radio(배우자/부모/자녀/…)와 호환. 제안: `beneficiary_relation` radio |
| 지급계좌 은행·계좌번호·예금주 | O | O | 고정 컬럼 |
| 사고 구분 질병/재해 | O | O(질병/재해/교통재해/기타) | `accident_type`(disease/injury/traffic)로 포괄 |
| 청구 사유 | 입원·수술·진단·장해·사망·골절·기타( ) | 일반사망·재해사망·장해·진단·입원수술·실손의료비·기타( ) | 합집합 multi_select 제안(§6) |
| 청구 범위 | 모든 유지계약 심사 / 일부만 지급 요청(기재) | - | C만. `claim_scope` radio 후보 |
| 사고(재해) 일시·장소·경위 | 발생시간(분 단위)·장소·경위 | 사고일자(시)·장소·경위 | 기존 `accident_place`·`accident_cause`(직접입력 분기)와 대응 |
| 재해유형 | 교통·작업·운동·물건이동·추락낙상·폭행·기타 | - | C만 |
| 실손 타사 가입(병명, 예/아니오, 보험사, 건수) | - | O | H만. 실손 청구 시 |
| 안내방법 | SMS·우편·FAX(번호)·유선·신청안함 | 청구진행 문자 동의/미동의, 지급내역 문자/우편/E-mail/미신청, 설계사 문자 동의/미동의 | 회사별 상이 |
| 확인·서명 | 청구단계 설명 확인(확인일·확인자 인) | 수익자(청구인) 서명 | 서명자 수익자 중심 |
| 동의서 서명 | (동의 항목별 체크) | 피보험자·수익자·친권자(후견인)·청구자(대리인) 서명 | H는 동의서 서명 4역할 |
| 동의 항목 | 고유식별·민감·개인신용 각각 수집이용/제공 + 국외 민감 | 수집이용·조회·제공·민감/고유식별 처리 | 전 사 공통 존재 |
| 보험사기 경고문, 지급기한(3영업일/조사 10영업일) | O | O | 고정 문구 |
공통(양사 모두): 피보험자·수익자 인적사항, 관계, 계좌, 질병/재해, 청구사유, 사고 일시·장소·경위, 개인신용정보 동의, 서명 = 약 9그룹. 필드 단위 공통 수(템플릿에 둘 후보): 약 6개(청구사유, 사고일, 장소, 경위/원인, 수익자관계, 안내방법).

생명 구비서류(보조 근거): 교보라이프플래닛·ABL 모두 기본 = 청구서+개인신용정보동의서+수익자 신분증(+사전 미등록 계좌 시 통장 사본). 추가 = 수익자 미성년 시 친권 확인 기본증명서·가족관계증명서, 대리청구 시 위임장+인감증명서(또는 본인서명사실확인서)+대리인 신분증, 재해 시 사고 입증서류(교통: 사고사실확인원/공제·보험 처리 결의서, 산재: 처리내역서, 군·공무원: 공무상병인증서, 판결문, 변사 사실확인원 등). 교보생명 웹: 대리인 청구 시 500만원 이하는 위임장 등 생략 가능, 디지털 접수 1,000만원 이하.

## 5. 펫보험 (삼성화재 S, 처브 C, KB 참고)
| 필드 | S | C | 비고 |
|---|---|---|---|
| 계약번호 | O | (증권) | 고정 컬럼 후보 |
| 반려동물 이름 | O | O | 기존 `pet_name` |
| 품종 | O | O(상세품종) | 기존 `pet_breed` |
| 생년월일 / 나이 | 생년월일 | 애견연령 | 기존 `pet_birth_date`. 연령 입력 대안은 C |
| 성별 | 성별/모색 | 성별 | 기존 `pet_sex`, `pet_coat_color`(S의 모색) |
| 동물등록번호 | O | - | 기존 템플릿에 없음. KB도 필수로 안내(저신뢰). 제안 `pet_registration_no` |
| 중성화 | - | - | 두 공식 양식에 없음. 기존 `pet_neutered`는 bocare만 근거 |
| 피보험자(보호자) 성명·주민·전화 / 청구자 | O | O(청구자 별도, 피보험자 주소·직업) | 고정 컬럼 |
| 지급계좌 | O | O(예금주 주민번호) | 고정 컬럼. 타인계좌는 위임장+인감증명서 |
| 안내방법 | 문자·e-mail·팩스·유선·우편 | SMS·e-mail·유선·우편·안내거부 | |
| 청구 담보 | 의료비·진단비·수술비·사망·양육자금·기타(요청담보) | 사고유형: 의료비/배상책임 | 기존 `claim_collateral`이 S와 거의 일치. 라벨 "진료비"→"의료비", "양육"→"양육자금" 정정 제안 |
| 접수 유형 신규/추가 | - | O | 기존 `claim_type`과 일치 |
| 타사 계약 유무·보험사 | - | O | 배상 양식과 동일 구조 |
| 사고일(발병일)·시각 | 일자 | 일시(시:분) | 기존 `accident_time`, 사고일 필드는 없음. 제안 `accident_date` |
| 사고 장소 | O | O | 제안 `accident_place` |
| 사고경위(내원경위) | O | 사고내용 | 제안 `accident_description` |
| 치료사항 표(상병코드, 치료일자·상병명·치료내용, 치료비 금액) | O(복수 행) | - | 기존 `diagnosis`, `treatment_date`, `treatment_detail`에 상병코드·치료비 금액 추가 필요. DSL에 반복행 없음 → 단일 행 필드 또는 DSL 확장 결정 필요 |
| 동물병원명·연락처·수의사·사업자등록번호 | O | - | 기존 `hospital_name`, vet 당사자. 연락처·사업자번호 필드 추가 제안 |
| 배상(피해자·연락처·피해정도) | - | O | 펫 배상 담보 청구 시 |
| 동의서 | 상세동의서. 애견보험은 민감정보 처리 부분 미작성 | 상세동의서 | S 양식 문구 근거 |
| 서명 | 피보험자 | (서명란 없음, QR 비대면 청구 안내) | vet 서명은 두 양식에 없음 |
S는 펫 상병명 코드표(대분류 20개, 소분류 코드 약 600개, 예 RE011 비염, SK151 십자인대손상/파열)를 제공 → codeGroup `pet_disease_code`(ref.code) 후보. 코드는 S 양식 부속이므로 타사 공용 여부는 미확인.

## 6. 배상책임 (삼성화재 S, 메리츠 M, 처브 C 재물/배상 겸용)
| 필드 | S | M | C | 비고 |
|---|---|---|---|---|
| 보험종목/상품명·증권번호·접수번호 | O | O | (사고유형만) | 고정 컬럼 |
| 계약자·피보험자 인적(주민/사업자번호, 연락처) | O | O | O(청구자 별도) | 고정 컬럼. 법인이면 업무담당자 성명·연락처 기재란(S, M) |
| 사고 유형 재물/배상/기타 | O | 재물/배상(1개) | 재물손해/배상책임 | 배상 템플릿은 배상으로 고정 |
| 접수 구분(신규/추가) | 추가접수 여부+번호 | 추가접수(사고번호) | 신규/추가 | `receipt_type`+`additional_claim_no` |
| 타사 계약(해당 있음/없음/모름, 보험사 목록) | - | O | O | `other_insurer_*` |
| 사고 일시·장소 | O | O | O(시:분) | `accident_date/time/place` |
| 사고경위(사고내용) | O | O | O | `accident_description` |
| 손해내역(피해정도) | O | (일부청구란) | O | `damage_detail` |
| 피해자 성명·연락처 | O | O(+주민/사업자번호) | O | `victim_*` |
| 일부 청구 항목 | 손해내역에 별도 기재 | 일부청구란 | - | 보류(M만) |
| 수령계좌 + 타 입금처 구분 | 피해자·공업사·병원·기타 | 피해자·수리업체·질권자·기타 | 위임 시 위임장·인감 | `payee_type` |
| 보상 안내 방법 | 문자·e-mail·팩스·유선·우편 | e-mail·FAX·유선, 안내거부 | SMS·e-mail·유선·우편·안내거부 | `notice_methods` |
| 서명 | 피보험자(미성년은 친권자, 공동 시 부모 모두) | 작성자(법정대리인) | 서명란 미확인 | insured + 친권자 |
| 동의서 | O | O | O | §2 |
공통(3사 모두): 사고일, 사고장소, 사고경위, 피해자 성명·연락처, 수령계좌, 안내방법 = 6필드. 공통 + 2사 이상: 접수구분, 타사계약(M·C), 손해내역(S·C), 입금처 구분(S·M) 포함 시 약 10필드.
일상생활배상 전용 양식은 3사 모두 없음(재물/배상 겸용 양식 하나). 따라서 "일상생활배상책임" 별도 템플릿이 아니라 `liability` 업권 하나로 충분(추정).

## 7. 템플릿 필드 제안 (DSL 형식)
### liability v1 — 초안 작성함
`data/claim-templates/liability/v1.json` (status draft). 필드 20개, 당사자 4(insured 서명, guardian_father/mother 조건부, contractor 동일). 모든 필드는 §6 표의 S·M·C 근거에서 도출. `victim_id_no`만 sensitive:true(M 양식에 주민/사업자번호 칸, 타인 개인정보). 기존 `v0.json`은 그대로 둠(버전 병존, 시드 UNIQUE(line,version) 충돌 없음). 단 shared 템플릿 테스트 FILES 맵 추가는 Master/coder 몫.
### life v1 — 초안 미작성, 변경안만 제안 (기존 life/v1.json은 bocare 기반이라 덮어쓰지 않음)
추가 제안 필드(출처 C=카디프, H=흥국):
- `claim_reasons` multi_select: hospitalization, surgery, diagnosis, disability, death_general, death_accident, fracture, medical_expense, other (C·H 합집합) + `claim_reason_other`(has other)
- `claim_scope` radio(all_policies / partial) + `claim_scope_note`(C)
- `beneficiary_relation` radio (C·H 공통, 값은 bocare 옵션 사용 가능)
- `accident_date`, `accident_time`(C·H), `accident_narrative` textarea(C·H)
- `injury_kind` radio(교통·작업·운동·물건이동·추락낙상·폭행·기타, C, visible_when accident_type=injury)
- `disease_name` text sensitive:true, `other_insurer_indemnity` boolean + 보험사·건수(H, 실손 청구 시)
- `notice_methods` multi_select (회사별 선택지 차이 큼, 합집합)
- parties: 기존 insured/beneficiary/claimant 유지 + guardian_father/mother(미성년) 추가, H 동의서 서명 4역할(피보험자·수익자·친권자·청구자 대리인)과 대응
- recommendedDocs: 수익자 신분증, 통장 사본(사전 미등록 시), 진단서, 진료비 계산서·세부내역, 대리 시 위임장+인감증명서, 재해 시 사고 입증서류(교보라이프플래닛·ABL 안내)
### pet v1 — 초안 미작성, 변경안만 제안
추가: `pet_registration_no`(S), `accident_date`·`accident_place`·`accident_description`(S·C), `diagnosis_code`(S, codeGroup 후보), `treatment_cost` number(S), `hospital_phone`·`vet_name`·`vet_business_no`(S), `receipt_type`(기존 claim_type 사용), `other_insurer_*`(C), `victim_*`(C, 배상 담보). 수정: `claim_collateral` 라벨 "진료비"→"의료비", "양육"→"양육자금", `death`/`nursing` 값은 유지. 확인 필요: `pet_neutered`는 공식 양식 근거 없음(bocare만), 삭제 여부 Master 판단. 치료사항 표는 S에서 복수 행인데 DSL에 반복 구조가 없다.

## 8. 출처 (모두 2026-11-21 열람, 직접 열람은 PDF 렌더 확인)
- 카디프생명 청구서·동의서 v3.0: https://www.cardif.co.kr/cmsHtml/customer-center/HCWGI001M/(9-01) 보험금 청구서 및 상세 동의서_v3.0.pdf (단체용 (9-02)는 본문 미열람)
- 흥국생명 청구서: https://www.heungkuklife.co.kr/jsps/cyber/file/request_accept.pdf
- 교보라이프플래닛 안내장: https://m.lifeplanet.co.kr:444/commons/slink/myApplyManual/accdPrnDemDocInfo.pdf
- ABL생명 구비서류: https://www.abllife.co.kr/cms//adm/attach/attach03/attach032/attach0322/attach03223/사고유형별구비서류안내.pdf
- 교보생명 필요서류 안내(웹): https://www.kyobo.com/dgt/web/customer/support/need-papers/list
- 한화생명 서식 안내(웹, 링크가 `#`라 PDF 없음): https://www.hanwhalife.com/static/main/myPage/insurance/accident/document/MY_INAPADC_T10000.jsp
- 삼성화재 펫: https://samsungfire.com/download/claim/claim_pet.pdf
- 삼성화재 재물/배상: https://samsungfire.com/download/claim/claim_new_property.pdf
- 메리츠화재 재물/배상: https://cmdown.meritzfire.com/manager/cm/document/meritzfire_claim_prop.pdf
- 처브(라이나손보) 펫: https://www.chubb.com/content/dam/chubb-sites/chubb-com/kr-kr/claims/individual-insurance/documents/pdf/claims-form-pet-insurance-202603.pdf
- 처브(라이나손보) 재물/배상: https://www.chubb.com/content/dam/chubb-sites/chubb-com/kr-kr/claims/individual-insurance/documents/pdf/claims-form-property-insurance-202603.pdf
- 처브 양식 목록: https://www.chubb.com/kr-kr/claims/individual-insurance.html
- KB손보 안내(저신뢰): https://www.kbinsure.co.kr/pop/CG205020010.ec

## 9. 막힌 점 (blockers.md에도 누적)
- 삼성생명·한화생명·신한라이프·NH농협생명·교보생명 청구서 PDF: 사이트가 동적 페이지(링크 `#`/JS)이거나 검색에 직접 URL이 나오지 않음. 제3자 블로그(elivo 등)가 교보 PDF를 재게시했으나 공식 출처가 아니라 근거에서 제외. 우회 시도 안 함.
- 펫: 메리츠(펫퍼민트)·현대해상·DB·NH 전용 양식 미확보. KB는 양식이 JS 팝업(`viewPdf('7')`)이고 OZ Viewer 필요.
- 배상: 현대해상·DB·KB 별도 양식 미확보. NH농협손보 `청구서작성예시_V04.pdf`는 타임아웃.
- 흥국생명 PDF는 메타 2015-08 생성본이라 현행 양식과 다를 수 있음(소멸시효 2년 표기가 보험계약에 따라 3년 이후 개정과 다를 수 있음, 추정).

## 10. 권장 다음 조사
1. 사람이 브라우저로 삼성·한화·신한라이프·NH·교보 청구서 PDF를 내려받아 `data/claim-forms` 후보로 전달(생명 3곳 이상 충족).
2. 메리츠·현대·DB·KB 펫 양식 확보(고객센터/홈페이지 사람 다운로드).
3. 결정 필요: 동의서를 템플릿 필드로 둘지, 반복 행(펫 치료사항 표) DSL 확장 여부, 직업(하시는 일)을 고정 컬럼으로 둘지.

## 11. 검증·마무리 (2026-11-22, D-053 T3-2 마무리)
- 갱신: §7의 "life v1·pet v1 초안 미작성"은 이후 `life/v2.json`(21필드), `pet/v2.json`(32필드), `liability/v1.json`(20필드)로 작성됨(모두 status draft, v1·v0 보존).
- 출처 대조: 모든 필드가 §4(생명 C·H), §5(펫 S·C), §6(배상 S·M·C) 표의 필드에서 도출됨. 표에 직접 행이 없는 파생 필드의 근거는 다음과 같다.
  - `accident_detail_mode`·`guardian_mode`·`guardian_single_relation`: 기존 non_life v1의 분기 패턴 재사용. 근거 양식 행은 생명 H 동의서 서명(친권자)·배상 S 서명(미성년은 친권자, 공동 시 부모 모두).
  - `disease_name`(생명): H 실손 청구 시 병명 칸(§4 "실손 타사 가입(병명…)") 및 C·H 질병 청구. sensitive.
  - `treatment_note`(펫): S 치료사항 표가 복수 행인데 DSL에 반복 구조가 없어 둔 임시 자유서술(§5, §7). DSL 반복행 확장 시 대체.
  - `other_insurers`·`other_insurer_status/name`(배상·펫): M·C 타사 계약 목록(§6, §5).
- 출처 없는 필드 제거: `pet/v2.json`의 `pet_neutered`(두 공식 양식에 없음, §5·§7이 삭제 여부를 Master 판단으로 남김) 삭제. `pet/v1.json`은 bocare 기반이라 그대로 둠.
- seed-validate: 템플릿 3종 통과. `data/claim-forms/_base/inventory.json`은 시드가 아닌 원본 PDF 목록이라 "알 수 없는 시드 경로" 오류를 내서 `inventory.data`로 이름을 바꿈(내용 동일, 코드 참조 없음).

### 결정 사항(§7 미결정)
- 추천 채택(사용자 위임): 동의서(고유식별·민감·개인신용정보)는 템플릿 필드가 아니라 별도 consent_evidence 흐름으로 둔다(기존 non_life와 일관, 템플릿에 동의 필드 없음).
- 추천 채택(사용자 위임): `pet_neutered`는 공식 양식 근거가 없어 pet/v2에서 삭제한다(v1은 보존).
- 추천 채택(사용자 위임): 펫 치료사항 표 반복행은 DSL을 확장하지 않고 단일 행 필드 + `treatment_note` 자유서술로 두고, 반복행 DSL 확장은 후속 과제로 미룬다.
- 추천 채택(사용자 위임): 직업(하시는 일, 흥국 H만)은 고정 컬럼으로 두지 않고 템플릿에도 넣지 않는다(1개 업체 근거).
- 추천 채택(사용자 위임): 생명·펫의 근거 양식 수 미달(각 2곳)은 draft 유지로 감수하고, published 승격은 §10 추가 양식 확보 후로 미룬다.
- 일상생활배상 별도 템플릿은 두지 않고 `liability` 하나(§6 추정 채택).
