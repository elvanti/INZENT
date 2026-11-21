# 생명보험사 마스터·청구 팩스 조사 (D-051 ④ (자), (차) 포함, 확인일 2026-11-21)

## 1. 목적
D-051 ④: 생명보험협회 회원사 기준 생명보험사 마스터 시드(`data/insurers/<code>.json`, `lines[].line = 'life'`)와 개인 청구 팩스 수집. 팩스는 보험사 공식 페이지·공식 청구서에서 직접 읽은 것만 넣는다(날조 0). 같은 작업에서 (차) 시드 명칭 2건을 정정했다.

## 2. 핵심 발견
- 생명보험협회 회원사 안내(https://www.klia.or.kr/klia/company/member/list.do, 확인 2026-11-21, 정상 열림)의 **정회원 20곳**을 협회 표시 순서대로 id 101~120으로 시드화했다. 준회원 12곳은 제외.
- 팩스 채움 **7/20**: ABL, 흥국, iM, DB, 처브라이프, 카디프, NH농협(메트라이프는 독립 검수로 null 전환). 나머지 13곳은 null + 사유(`claimLimitNote`).
- 대형사(한화·교보·신한·하나)는 고정번호 없이 콜센터·ARS로 가상팩스를 발급하는 방식이라 null. 가상팩스는 번호가 있어야 `isVirtualFax`를 켤 수 있어 false로 두고 메모에 적었다.
- 읽기 한계: 공식 사이트 다수가 동적 렌더링이라 WebFetch로 본문이 비거나 깨졌다. 우회(UA 위장·헤드리스)는 하지 않았다. 흥국생명 청구서 PDF는 이미지라 Read 도구로 직접 눈으로 확인했다.
- 번호의 출처는 WebFetch로 공식 페이지에서 원문을 읽은 것, 또는 공식 PDF를 직접 본 것만이다. 검색 요약에서만 본 번호는 시드에 넣지 않았다.

## 3. (차) 명칭 정정
- `kakaopay_insurance` name → `(주)카카오페이손해보험`, `shinhan_ez` name → `신한EZ손해보험(주)`. id·code·shortName·lines 불변. `info/2026-11-21_nonlife-insurers.md` §9-4 ①의 "해소" 표기는 파일 영역 밖이라 하지 않았다(Master가 처리).

## 4. 회원사 대비 표 (협회 정회원 vs 시드)
| 협회 순번 | 협회 표기 | 시드 id | 비고 |
|---|---|---|---|
| 1 | 한화생명 | 101 | |
| 2 | ABL생명 | 102 | |
| 3 | 삼성생명 | 103 | |
| 4 | 흥국생명 | 104 | |
| 5 | 교보생명 | 105 | |
| 6 | iM라이프생명 | 106 | |
| 7 | 미래에셋생명 | 107 | |
| 8 | KDB생명 | 108 | |
| 9 | DB생명 | 109 | |
| 10 | 동양생명 | 110 | |
| 11 | 메트라이프생명 | 111 | |
| 12 | KB라이프생명 | 112 | |
| 13 | 신한라이프생명 | 113 | |
| 14 | 처브라이프생명 | 114 | |
| 15 | 하나생명 | 115 | |
| 16 | BNP파리바카디프생명 | 116 | |
| 17 | 푸본현대생명 | 117 | |
| 18 | 라이나생명 | 118 | |
| 19 | AIA생명 | 119 | |
| 20 | NH농협생명 | 120 | |

- 누락 0, 초과 0(시드 20 = 정회원 20). id는 협회 순번 + 100이다(제외 없이 연속).
- 제외(준회원 12곳): IBK연금보험, 교보라이프플래닛, 코리안리재보험(재보험사), RGA재보험 한국지점(재보험), 한화생명금융서비스·미래에셋금융서비스·한화라이프랩·KB라이프파트너스·동양생명금융서비스·HK금융파트너스·AIA프리미어파트너스·삼성생명금융서비스(모두 보험대리점·판매자회사). 근거: D-051 ④ "정회원 기준" 해석. 교보라이프플래닛(온라인 생보)과 IBK연금보험은 소비자 청구 대상이라 사람이 포함 여부를 정할 수 있다(§6). 추가 시 id는 121부터.
- name은 협회 페이지 표기 그대로다(예 `한화생명`). 정식 상호(예 `한화생명보험주식회사`)는 확인하지 못해 지어내지 않았다. 손해보험 시드는 정식 상호 형식이라 형식이 다르다(§6).

## 5. 보험사별 결과
| id | code | name | 개인 청구 팩스 | 출처(공식) | 비고 |
|---|---|---|---|---|---|
| 101 | hanwha_life | 한화생명 | null | http://www.hanwhalife.com/static/main/myPage/insurance/accident/MY_INAP000_P10000.htm | 원문 "콜센터 상담 후 안내 받은 Fax 번호로 구비서류 송부"(1588-6363). 고정번호 없음 |
| 102 | abl_life | ABL생명 | 02-3299-5544 | https://abllife.co.kr/st/custDesk/insSrvcGudn/acdtInsmClamGudn/acdtInsmClamGudn1?page=index | 100만원 이하. 모바일 청구FAX(300만원 이하)는 별도 번호 안내 없음 |
| 103 | samsung_life | 삼성생명 | null | - | 동적 페이지·PDF 텍스트 읽기 실패 |
| 104 | heungkuk_life | 흥국생명 | 050-4571-8400 | https://www.heungkuklife.co.kr/jsps/cyber/file/request_accept.pdf | 공식 청구서(문서번호 06101) 직접 확인. 지급 30만원 미만, 평일 09:00~17:00 |
| 105 | kyobo_life | 교보생명 | null | https://www.kyobo.com/dgt/web/customer/support/need-papers/list | 페이지에 팩스번호 없음. 상담센터 1588-1810 |
| 106 | im_life | iM라이프생명 | 05050835420(0505-083-5420) | https://www.imlifeins.co.kr/IAC/Iac030M01.do | 합계 50만원 이하. 한도 불일치 가능(§6) |
| 107 | miraeasset_life | 미래에셋생명 | null | - | 번호 읽지 못함 |
| 108 | kdb_life | KDB생명 | null | https://www.kdblife.co.kr/scrId/IISAI005M01P.do | 본문 깨짐 |
| 109 | db_life | DB생명 | 0505-129-3134 | https://www.idblife.com/support/guide/acbf_clm | "보험금 신청 전용", 200만원 이하 |
| 110 | dongyang_life | 동양생명 | null | - | 공식 페이지 401로 못 열었음 |
| 111 | metlife | 메트라이프생명 | null | https://cyber.metlife.co.kr/data/channel/common/attachingFiles/304 | 현행은 콜센터 1588-9600에서 웹팩스 번호 부여, 100만원 이하, 사망·장해·진단 불가. 02-3469-9428은 2015년 안내로 현행성 미확인 |
| 112 | kb_life | KB라이프생명 | null | https://www.kblife.co.kr/customer-center/benefitClaimMethod.do | 공식 페이지 "라이프파트너·Agency를 통해 확인". (구)KB생명 번호 후보는 미확인 |
| 113 | shinhan_life | 신한라이프생명 | null | https://www.shinhanlife.co.kr/hp/cdhf0020t01.do | 팩스번호 없음. 가상팩스는 검색 요약(미확인) |
| 114 | chubb_life | 처브라이프생명 | 02-3480-7801 | https://www.chubblife.co.kr/front/ctmcenter/insurance/list.do | 300만원 이하 |
| 115 | hana_life | 하나생명 | null | https://www.hanalife.co.kr/csc/accidentGuideRenew/accidentReceipt_3.do | 공식 원문: 가상팩스번호 발급(1577-1112 4번), 500만원 이하 |
| 116 | cardif_life | BNP파리바카디프생명 | 02-3788-8939 | https://www.cardif.co.kr/customer-center/hcwgi001.do | 100만원 이하, 사망·장해·진단 제외. 회사 대표 팩스(8889)와 다름(검색 요약) |
| 117 | fubonhyundai_life | 푸본현대생명 | null | https://www.fubonhyundai.com/ | 블로그 번호만 있어 미반영 |
| 118 | lina_life | 라이나생명 | null | https://www.lina.co.kr/upload/cms/wss/insrmoney_doc/1/A0124.pdf | 공식 청구서에 팩스 없음(우편·1588-0058). 후보 02-6944-1200은 미확인 |
| 119 | aia_life | AIA생명 | null | https://www.aia.co.kr/ko/customer-support/customer-guide/insurance-guide/personal-insurance.html | 팩스 신청 문구만, 번호 없음. 후보 02-2021-4540은 열람 시간 초과로 미확인 |
| 120 | nh_life | NH농협생명 | 02-6971-6040 | https://m.nhlife.co.kr/mo/cm/30/20/MOCM3020P00 | 사고보험금, 200만원 이하. 분할보험금 02-6971-6060은 노트에만 |

모든 줄 `lines: [{line: "life"}]` 1개, 확인일 2026-11-21. 업권 값은 `INSURANCE_LINES`(non_life·life·pet·liability) 중 `life`.

## 6. 사용자 확인 필요
1. 팩스를 채운 8곳은 협회 대조와 별개로 사람이 한 번 더 확인 권장. 특히 메트라이프(사례 페이지 인용), 카디프(대표 팩스와 다른 번호), iM(검색 요약상 300만원 기준과 50만원 기준 불일치), DB(안내문마다 한도 다름).
2. 후보 번호(검색 요약만, 시드 미반영): 라이나 02-6944-1200, AIA 02-2021-4540, (구)KB생명 (02)6220-9912, 하나 02-3709-8628, 푸본현대 0505-106-0311(블로그). 사람이 공식 페이지를 브라우저로 열어 확인하면 반영 가능.
3. 가상팩스·콜센터 발급 방식 업체(한화·교보·신한·하나): 고정번호 없음으로 둔다. 번호 없이 `isVirtualFax`를 켤 수 없는 스키마 제약 때문에 UX는 architect 판단.
4. name을 협회 표기로 둔 것의 정식 상호 통일 여부(손보는 정식 상호 형식).
5. 준회원 중 교보라이프플래닛·IBK연금보험의 시드 포함 여부(정회원 기준으로 제외).
6. 금액 상한(30만원~300만원)은 시드 노트에만 있고 스키마에 값이 없다(손보사와 같은 문제).

## 6-1. 독립 검수 결과
- PASS 5(ABL·흥국·DB·처브·NH), 조건부 2(iM·카디프), FAIL 1(메트라이프). 반영: 메트라이프 번호 null 전환(현행 방식 노트), iM 노트에 한도 50만원/300만원 병기(미확정), 카디프 노트에 8889(대표 연락처)와 8939(청구 안내문) 구분 보강. 팩스 채움 7/20. §6-1의 앞선 §6 항목 1의 메트라이프 언급은 이 검수로 해소됨.

## 7. 막힌 점
- 공식 사이트 다수가 동적·접속 제한(삼성·미래에셋·KDB 본문 깨짐, 동양 401, AIA 시간 초과, 라이나 PDF 이미지). 우회하지 않았다. 로그인·결제 필요 사례 없음(`info/blockers.md`에는 기록하지 않았다. 파일 영역 밖).

## 8. 검증
- 이 세션에 셸이 없어 `npx vitest run tooling/seed-validate`는 실행하지 못했다(미검증). 스키마(`packages/shared/src/seed/schemas.ts`)와 대조: schemaVersion 1, id 정수, code 소문자·숫자·_ 2~30자(파일명=code), 팩스는 숫자 8~12자리이며 sourceUrl·verifiedAt 동반, `isVirtualFax` 미사용. Master가 실행해 확인 필요.

## 9. 출처
- https://www.klia.or.kr/klia/company/member/list.do (확인 2026-11-21)
- 각 보험사 URL은 §5 표.
