# 보험사·공제 청구 팩스·고객센터 — 사용자 제공 원본 (2026-11-21)

> 출처: 사용자(설계사 실무 기준) 제공, 2026-11-21 Master 세션. 아래 표는 받은 그대로 옮긴 원본이다. 시드(`data/insurers/*.json`) 반영 규칙은 `plan/decisions.md` D-052를 따른다.
> 사용자 설명: "이거는 팩스번호이고, 팩스는 고객이 직접 받아야 하는 곳도 있다"(= 고정번호 없이 고객이 고객센터·웹에서 가상팩스 번호를 발급받는 회사). "준회원이든 뭐든 현재 있는 보험사는 다 넣어라."

## 손해보험사 (15)

| 보험사 | 팩스번호 (FAX) | 고객센터 |
| :--- | :--- | :--- |
| 삼성화재 | 0505-162-0872 | 1588-5114 |
| 현대해상 | 0507-774-6060 | 1588-5656 |
| DB손해보험 | 0505-181-4862 | 1588-0100 |
| KB손해보험 | 0505-136-6500 | 1544-0114 |
| 메리츠화재 | 보험금청구 FAX 클릭 (별도 문의) | 1566-7711 |
| 롯데손해보험 | 0507-333-9999 | 1588-3344 |
| 흥국화재 | 0504-800-0700 | 1688-1688 |
| 하나손해보험 | 0504-3764-0765 | 1566-3000 |
| NH농협손해보험 | 0505-060-7000 | 1644-9000 |
| 카카오페이손해보험 | 고객센터 문의 | 1544-0022 |
| 신한EZ손해보험 | 02-6712-3121 | 1544-2580 |
| 캐롯손해보험 (한화손해보험에 합병) | 고객센터 문의 | 1566-0300 |
| AIG손해보험 | 02-2011-4607 | 1544-2792 |
| 라이나손보 | 보험금청구 FAX 클릭 (별도 문의) | 1566-5800 |
| 한화손해보험 | 0502-779-1004 | 1566-8000 |

## 생명보험사 (20)

| 보험사 | 팩스번호 (FAX) | 고객센터 |
| :--- | :--- | :--- |
| 삼성생명 | 고객센터 문의 | 1588-3114 |
| 한화생명 | 고객센터 문의 | 1588-6363 |
| 교보생명 | 고객센터 문의 | 1588-1001 |
| 미래에셋생명 | 고객센터 문의 | 1588-0220 |
| KB라이프 | 02-390-4629 | 1588-3374 |
| 신한라이프 | 고객센터 문의 | 1588-5580 |
| NH농협생명 | 02-6971-6040 | 1544-4000 |
| 하나생명 | 고객센터 문의 | 1577-1112 |
| DB생명 | 0505-129-3134 | 1588-3131 |
| KDB생명 | 02-2669-6500 | 1588-4040 |
| ABL생명 | 02-3299-5544 | 1588-6500 |
| 흥국생명 | 고객센터 문의 | 1588-2288 |
| 메트라이프생명 | 고객센터 문의 | 1588-9600 |
| AIA생명 | 02-2021-4540 | 1588-9898 |
| IBK연금보험 | 02-2270-1577 | 1644-4117 |
| 처브라이프생명 (CHUBB) | 02-3480-7801 | 1599-4600 |
| 푸본현대생명 | 0505-106-0311 | 1577-3311 |
| 라이나생명 | 보험금청구 FAX 클릭 (별도 문의) | 1588-0058 |
| iM라이프 | 0505-083-5420 | 1588-4770 |
| 동양생명 | 모바일 청구 클릭 (별도 문의) | 1577-1004 |

## 공제회사 (6)

| 보험사 | 팩스번호 (FAX) | 고객센터 |
| :--- | :--- | :--- |
| 우체국 보험 | 고객센터 문의 | 1599-0100 |
| The-K | 02-3278-9696 | 1577-3993 |
| MG새마을금고 | 02-3016-7674 | 1599-9010 |
| 예별손해보험 (구 MG손해보험) | 0505-088-1646 | 1588-5959 |
| 수협 | 고객센터 문의 | 1588-4119 |
| 신협 | 고객센터 문의 | 1544-3030 |

## 같은 날 앞서 받은 고객센터 목록과 다른 값 (원본 보존)

앞 메시지의 고객센터 번호 중 위 표와 다른 것: 삼성생명 1588-3116(위 표 1588-3114), IBK연금보험 1577-4117(위 표 1644-4117), 라이나손해보험·MG손해보험은 앞 목록에서 손보로 분류. 반영 시 나중 표(위)를 우선하고 차이는 노트에 남긴다.


## 반영 결과

반영 규칙: `plan/decisions.md` D-052. 시드 스키마에 `callCenterPhone`·`kind`·`mergedInto`(보험사), `claimFaxMode`·`faxSource`(업권 줄)를 추가했고 DB·마이그레이션은 바꾸지 않았다. 총 45곳(손보 19 = 기존 14 + 신규 5, 생보 23 = 기존 20 + 신규 3, 공제 5). 이 중 재보험 kind 2곳(코리안리재보험·RGA재보험 한국지점)이 포함된다.

| id | code | 보험사 | 구분 | 팩스 모드 | 번호 출처 | 처리 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | meritz_fire | 메리츠화재 | 손보 | customer_issued | - |  |
| 2 | hanwha_general | 한화손해보험 | 손보 | fixed | user | 공식 null → 사용자 번호 채움 |
| 3 | lotte_insurance | 롯데손해보험 | 손보 | fixed | user | 공식 null → 사용자 번호 채움 |
| 4 | heungkuk_fire | 흥국화재 | 손보 | fixed | user | 공식 null → 사용자 번호 채움 |
| 5 | samsung_fire | 삼성화재 | 손보 | fixed | official | 충돌: 공식 번호 유지 |
| 6 | hyundai_marine | 현대해상 | 손보 | fixed | official | 공식=사용자 일치 |
| 7 | kb_insurance | KB손해보험 | 손보 | fixed | official | 공식=사용자 일치 |
| 8 | db_insurance | DB손해보험 | 손보 | fixed | official | 공식=사용자 일치 |
| 9 | axa_general | AXA손해보험 | 손보 | unknown | - | 사용자 표에 없음(고객센터 null) |
| 10 | aig_general | AIG손해보험 | 손보 | fixed | user | 공식 null → 사용자 번호 채움 |
| 11 | hana_insurance | 하나손해보험 | 손보 | fixed | user | 공식 null → 사용자 번호 채움 |
| 12 | nh_insurance | NH농협손해보험 | 손보 | fixed | user | 공식 null → 사용자 번호 채움 |
| 13 | kakaopay_insurance | 카카오페이손해보험 | 손보 | customer_issued | - |  |
| 14 | shinhan_ez | 신한EZ손해보험 | 손보 | fixed | user | 공식 null → 사용자 번호 채움 |
| 15 | korean_re | 코리안리재보험 | 재보험 | unknown | - | 신규 |
| 16 | seoul_guarantee | 서울보증보험 | 손보 | unknown | - | 신규 |
| 17 | lina_general | 라이나손해보험 | 손보 | customer_issued | - | 신규 |
| 18 | carrot_general | 캐롯손해보험 | 손보 | customer_issued | - | 신규 |
| 19 | yebyeol_general | 예별손해보험 | 손보 | fixed | user | 신규 |
| 101 | hanwha_life | 한화생명 | 생보 | customer_issued | - |  |
| 102 | abl_life | ABL생명 | 생보 | fixed | official | 공식=사용자 일치 |
| 103 | samsung_life | 삼성생명 | 생보 | customer_issued | - |  |
| 104 | heungkuk_life | 흥국생명 | 생보 | fixed | official | 충돌: 공식 번호 유지 |
| 105 | kyobo_life | 교보생명 | 생보 | customer_issued | - |  |
| 106 | im_life | iM라이프 | 생보 | fixed | official | 공식=사용자 일치 |
| 107 | miraeasset_life | 미래에셋생명 | 생보 | customer_issued | - |  |
| 108 | kdb_life | KDB생명 | 생보 | fixed | user | 공식 null → 사용자 번호 채움 |
| 109 | db_life | DB생명 | 생보 | fixed | official | 공식=사용자 일치 |
| 110 | dongyang_life | 동양생명 | 생보 | online_only | - |  |
| 111 | metlife | 메트라이프생명 | 생보 | customer_issued | - |  |
| 112 | kb_life | KB라이프 | 생보 | fixed | user | 공식 null → 사용자 번호 채움 |
| 113 | shinhan_life | 신한라이프 | 생보 | customer_issued | - |  |
| 114 | chubb_life | 처브라이프 | 생보 | fixed | official | 공식=사용자 일치 |
| 115 | hana_life | 하나생명 | 생보 | customer_issued | - |  |
| 116 | cardif_life | 카디프생명 | 생보 | fixed | official | 사용자 표에 없음(고객센터 null) |
| 117 | fubonhyundai_life | 푸본현대생명 | 생보 | fixed | user | 공식 null → 사용자 번호 채움 |
| 118 | lina_life | 라이나생명 | 생보 | customer_issued | - |  |
| 119 | aia_life | AIA생명 | 생보 | fixed | user | 공식 null → 사용자 번호 채움 |
| 120 | nh_life | NH농협생명 | 생보 | fixed | official | 공식=사용자 일치 |
| 121 | ibk_pension | IBK연금보험 | 생보 | fixed | user | 신규 |
| 122 | kyobo_lifeplanet | 교보라이프플래닛 | 생보 | unknown | - | 신규 |
| 123 | rga_re_korea | RGA재보험 | 재보험 | unknown | - | 신규 |
| 201 | post_office | 우체국보험 | 공제 | customer_issued | - | 신규 |
| 202 | thek_mutual | The-K | 공제 | fixed | user | 신규 |
| 203 | mg_saemaeul | MG새마을금고공제 | 공제 | fixed | user | 신규 |
| 204 | suhyup_mutual | 수협공제 | 공제 | customer_issued | - | 신규 |
| 205 | shinhyup_mutual | 신협공제 | 공제 | customer_issued | - | 신규 |

### 충돌·특이 처리
- 삼성화재: 공식 0505-161-1166 유지, 사용자 0505-162-0872는 노트에만 기록(확인 필요).
- 흥국생명: 공식 050-4571-8400 유지, 사용자 표는 "고객센터 문의"(확인 필요).
- 삼성생명 고객센터 1588-3114(이전 제공값 1588-3116), IBK연금보험 1644-4117(이전 제공값 1577-4117): 나중 표 값 사용, 노트에 이전 값 기록.
- 예별손해보험(구 MG손해보험): 사용자는 공제 표에 넣었으나 손해보험사라 kind insurer, non_life로 분류.
- 캐롯손해보험: active=false, mergedInto=hanwha_general.
- 판매 자회사(GA) 8곳(한화생명금융서비스·미래에셋금융서비스·한화라이프랩·KB라이프파트너스·동양생명금융서비스·HK금융파트너스·AIA프리미어파트너스·삼성생명금융서비스)은 보험사가 아니라 보험대리점이라 제외.
- 라이나손해보험: 기존 제외 목록의 에이스아메리칸화재해상보험(Chubb)과 같은 회사인지 공식 출처로 확인하지 못해 별도 항목(id 17)으로 두었다.
- 사용자 표에 없는 AXA손해보험·카디프생명은 고객센터 null. 코리안리재보험·서울보증보험·교보라이프플래닛생명·RGA재보험 한국지점도 사용자 표에 없어 고객센터·팩스 미확인(unknown).

### 사용자 확인 필요
1. 사용자 제공 팩스로 채운 11곳 + 신규 4곳(예별·IBK연금·The-K·MG새마을금고)의 공식 안내 일치 여부.
2. 삼성화재 0505-162-0872 vs 공식 0505-161-1166, 흥국생명 고정번호 유무.
3. 라이나손해보험과 에이스아메리칸(Chubb) 동일 회사 여부.
4. AXA·카디프·코리안리·서울보증·교보라이프플래닛·RGA의 고객센터 번호.
5. 공제 5곳의 정식 명칭(사용자 표기 사용).


## 공식 대조(2026-11-21 2차)

범위: D-052 사용자 확인 목록 중 공식 출처로 확인 가능한 것. 규칙: 제3자·블로그 근거 금지, 차단 우회 없음. '검색 발췌'는 웹 검색이 반환한 공식 도메인 페이지 발췌로, 원문을 직접 열람하지 못한 항목이다(표에 표시). 값 변경은 `data/insurers/*.json`에 반영했고 불일치·확인 불가는 사용자 값 유지 + 노트 기록.

### 1) 사용자 제공 팩스 15곳

| 보험사 | 항목 | 결과 | 근거 URL |
| :--- | :--- | :--- | :--- |
| 롯데손해보험 | 팩스 0507-333-9999 | 승격 보류(user 유지): 검색 발췌상 공식 안내와 일치하나 직접 열람 실패(차단) | https://www.lotteins.co.kr/web/C/D/C/cdc_claim_0502.jsp |
| 흥국화재 | 팩스 0504-800-0700 | 불일치: 공식에 없음. 공식 일반팩스 0504-800-0303(단체)·2202(기업)·0071(배상)은 개인 청구 불가, 질병·상해는 콜센터 1688-1688 가상팩스 발급. D-052 공식 우선에 따라 번호 null, claimFaxMode customer_issued, faxSource null로 변경 | https://www.heungkukfire.co.kr/FRW/compensation/accidentInfo.do |
| 하나손해보험 | 팩스 0504-3764-0765 | 확인 불가: 공식 보상서류안내에 번호 없음(이메일 접수 안내) | https://www.hanainsure.co.kr/w/claim/healthReward/rewardDocCarGuide |
| NH농협손해보험 | 팩스 0505-060-7000 | 승격 보류(user 유지): 검색 발췌상 공식 안내와 일치(대용량 청구서류용·청구서 양식 표기)하나 직접 열람 실패(시간 초과) | https://www.nhfire.co.kr/customer/guide/insuranceClaimGuide.nhfire |
| 신한EZ손해보험 | 팩스 02-6712-3121 | 확인 불가: 공식 청구 안내에 팩스 번호 없음(전화·우편·모바일) | https://www.shinhanez.co.kr/static/cus/CUS50000M01.html?docInfoYn=Y |
| AIG손해보험 | 팩스 02-2011-4607 | 공식 승격(일치, 1,000만원 이하 팩스 접수, 직접 열람) | https://m.aig.co.kr/wt/dpwtm025.html |
| 한화손해보험 | 팩스 0502-779-1004 | 확인 불가: 공식 안내에서 번호를 찾지 못함 | https://www.hwgeneralins.com/ |
| 예별손해보험 | 팩스 0505-088-1646 | 공식 승격(일치, 공식은 1646~9 대역, 실손 300만원 미만, 직접 열람) | https://www.yebyeol.co.kr/RW201020MM.scp |
| KB라이프 | 팩스 02-390-4629 | 확인 불가: 공식은 번호 비공개('담당 라이프파트너 및 소속 Agency를 통해 확인', 직접 열람) | https://www.kblife.co.kr/customer-center/benefitClaimMethod.do |
| KDB생명 | 팩스 02-2669-6500 | 확인 불가: 공식은 제출방법에 '콜센터(팩스)'만 안내, 번호 미게재(검색 발췌) | https://www.kdblife.co.kr/scrId/IISAI005M01P.do |
| AIA생명 | 팩스 02-2021-4540 | 승격 보류(user 유지): AIA+ 청구 방법 안내 검색 발췌상 일치하나 직접 열람 실패(시간 초과 2회, aia.co.kr 청구 페이지는 번호 없이 '팩스' 문구만) | https://aiaplus.aia.co.kr/ko/claims/guide/claimsMethod.html |
| 푸본현대생명 | 팩스 0505-106-0311 | 확인 불가: 공식 사이트에서 청구·팩스 안내 못 찾음(직접 열람 차단, 블로그는 근거 불인정) | https://www.fubonhyundai.com/ |
| IBK연금보험 | 팩스 02-2270-1577 | 불일치(용도): 공식 홈페이지에서 '민원 접수'용 FAX로 안내, 보험금 청구용 안내 없음. 오발송 방지로 번호 null, claimFaxMode unknown, faxSource null로 변경 | https://www.ibki.co.kr/process/HP_CSCETR_CVAP_APPL?TAB=04 |
| The-K | 팩스 02-3278-9696 | 확인 불가: 공식 보험 FAQ는 '팩스 접수 가능'만, 번호 없음(02-369-2579는 실손 중지·재개용) | https://www.ktcu.or.kr/PPW-CSD-300100 |
| MG새마을금고공제 | 팩스 02-3016-7674 | 확인 불가: 공제 홈페이지 공지 '생명공제 팩스(FAX) 보상접수 방법'(2023.08.01) 제목만 보이고 본문 열람 불가 | https://insu.kfcc.co.kr/not/not.do |

요약: 승격 기준은 공식 페이지·PDF 직접 열람뿐이다. 공식 승격 2(AIG·예별, faxSource official, sourceUrl 공식 URL, verifiedAt 2026-11-21), 승격 보류 3(롯데·NH·AIA: 검색 발췌상 일치하나 직접 열람 실패, faxSource user·원본 기록 URL 유지), 불일치 2(흥국화재·IBK연금: 번호 null 처리, 사용자 확인 대상), 확인 불가 8(하나·신한EZ·한화·KB라이프·KDB·푸본현대·The-K·MG새마을금고, 사용자 값 유지).

### 2) 삼성화재·흥국생명

| 보험사 | 항목 | 결과 | 근거 URL |
| :--- | :--- | :--- | :--- |
| 삼성화재 | 사용자 0505-162-0872 용도 | 공식 페이지에서 찾지 못함. 장기보험 접수처는 0505-161-1166만, 다이렉트 모바일 보상청구는 0505-162-0777(수신확인 1588-5114)만 있음. 0872는 오기이거나 다른 상품 용도일 가능성(추정, 확인 불가). 공식 번호 유지 | https://direct.samsungfire.com/claim/healthreward/health_desk.html , https://d.samsungfire.com/m/claim/MP040304_001.html |
| 흥국생명 | 가상팩스·고객센터 발급 방식 | 공식 청구서·안내 검색 발췌에서 확인되지 않음(고정 팩스 050-4571-8400, 평일 09:00~17:00, 30만원 미만). 공식 번호 유지 | https://www.heungkuklife.co.kr/jsps/cyber/file/request_accept.pdf |

### 3) 라이나손해보험 = 에이스아메리칸화재해상보험

| 보험사 | 항목 | 결과 | 근거 URL |
| :--- | :--- | :--- | :--- |
| 라이나손해보험(id 17) | 동일 회사 여부 | 같은 회사. 2024.06 브랜드명 변경(구 에이스손해보험). 법인 정식 상호는 에이스아메리칸화재해상보험주식회사 그대로(1999.11 변경 이후 이력 없음). 손해보험협회 회원사 목록에는 이 상호(준회원)만 있고 라이나손해보험은 없음. 금감원 공시는 직접 확인하지 못함. name을 정식 상호로 변경, shortName은 브랜드명 유지(요청의 '구 에이스아메리칸' 표기는 상호가 바뀐 것이 아니어서 쓰지 않음) | https://www.chubb.com/kr-kr/about-chubb/history.html , https://www.knia.or.kr/about/partner/partner01 , https://www.chubb.com/content/dam/chubb-sites/chubb-com/kr-kr/disclosure/regular-disclosure/documents/pdf/financial-report_2025-by-q4.pdf |

### 4) 고객센터 번호 보충

| 보험사 | 채운 값 | 결과 | 근거 URL |
| :--- | :--- | :--- | :--- |
| AXA손해보험 | 1566-1566 | 공식 콜센터 안내 직접 열람. 단 공식 메인이 031-8002-8000을 대표로 표기한다는 검색 발췌가 있어 불일치(확인 필요) | https://www.axa.co.kr/cms/benefit/cyms0304/cyms030401/CMKBEI01M01_CMS001.html |
| 카디프생명 | 1688-1118 | 공식 직접 열람 | https://www.cardif.co.kr/customer-center/hcwgi002.do |
| 코리안리재보험 | 02-3702-6000 | 소비자 고객센터 없음, 대표전화(직접 열람) | https://www.koreanre.co.kr/about/about_07.asp |
| 서울보증보험 | 1670-7000 | 검색 발췌 기준으로만 확인(직접 열람 미확인, 본문 번호 추출 안 됨). 노트에 명시 | https://m.sgic.co.kr/mocha/resources/v2/html/mc/cstm/MCSTM101M0.html |
| 교보라이프플래닛 | 1566-0999 | 공식 직접 열람 | https://www.lifeplanet.co.kr/contact/ct/HPCT000S1.dev |
| RGA재보험 한국지점 | 02-6730-1350 | 소비자 고객센터 없음, 서울 지점 대표전화(직접 열람) | https://www.rgare.com/global-presence/asia-pacific/south-korea |

### 5) 공제 5곳 명칭(name 변경, shortName 유지)

| 보험사 | name 변경 | 결과·근거 URL |
| :--- | :--- | :--- |
| 우체국보험 | 우체국보험 → 우체국보험(우정사업본부) | 우정사업본부 운영 국영보험(우체국예금보험에 관한 법률), 검색 발췌 https://www.koreapost.go.kr/kpost/index.do |
| The-K | 변경 없음(한국교직원공제회) | 공식 명칭 'The-K 한국교직원공제회', 법인명 한국교직원공제회(2004.1 대한교원공제회에서 변경), 검색 발췌 https://www.ktcu.or.kr/IN/IPW-IND-200101 |
| MG새마을금고공제 | MG새마을금고공제 → 새마을금고공제 | 새마을금고중앙회 공제사업, 공식 페이지 표기 '새마을금고공제'(직접 열람) https://www.kfcc.co.kr/goods/goods05_main.do |
| 수협공제 | 수협공제 → 수협중앙회 공제보험사업 | 공식 페이지 '수협중앙회의 공제보험사업'(직접 열람) https://www.suhyup.co.kr/suhyup/235/subview.do |
| 신협공제 | 신협공제 → 신협중앙회 신협공제 | 신협중앙회가 개발·운영(검색 발췌) https://www.cu.co.kr/product/cm/cntnts/cntntsView.do?mi=100183&cntntsId=1235 |

주의: 새마을금고·수협·신협·우체국은 법적 정식 명칭을 명시한 공식 문서를 찾지 못해 공식 페이지에 쓰인 사업 주체·사업명 표기를 따랐다(확인 필요).

### 남은 확인(사용자)
- 흥국화재: 공식 가상팩스 방식에 맞춰 null·customer_issued로 변경함. 사용자 번호 0504-800-0700의 용도 확인.
- IBK연금보험: 02-2270-1577이 민원용 팩스라 null·unknown으로 변경함. 청구용 번호 재확인.
- 롯데·NH·AIA: 검색 발췌상 일치하나 직접 열람 후 승격 가능.
- 삼성화재 0505-162-0872, 흥국생명 사용자 '고객센터 문의', 확인 불가 8곳 번호.
- AXA 대표 고객센터(1566-1566 vs 031-8002-8000).
