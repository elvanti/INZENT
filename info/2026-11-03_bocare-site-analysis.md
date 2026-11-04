# bocare 사이트 분석 (단일 원천 보고서)
확인일: 2026-11-03 / 대상: https://www.bocare.co.kr/ (운영 (주)에프피하우스, 보험설계사 영업관리 SaaS)
원칙: 로그인은 사용자가 직접 수행. 저장/제출/발송/결제/삭제 미실행. 개인정보 원문 미기록(필드명만). 요청/응답 본문은 도구 한계로 확인 불가(URL/메서드/상태만 관측, 전부 200) -> 필드 스키마는 DOM/정적 템플릿 기준 추정.

## 변경 이력
| 단계 | 내용 |
|---|---|
| 1단계 | 메인 구조, 로그인 진입점 |
| 2단계 | 로그인 상태 사이드메뉴 전 화면 얕은 탐색 (24개 화면) |
| 3단계 | 고객등록/상세/그룹, 웹매거진, 카톡대량발송, 자료/화법, 매뉴얼, findfp, 통합검색, 뉴스, 청구 V1, 보장제안서, 마이페이지 |
| 4단계 | 병렬 상세 탐색 4건 병합: 간단보험설계 계산단계/상담등록(A), 청구 V2·청구내역·병원예약·간병(B), 마이페이지 하위·문자발송 세부·증권등록·인근고객·기념일(C), 콜백자동문자·모바일명함(D). 정정 반영(아래 "4단계 정정") |

### 4단계 정정 사항 (이전 기록 대비)
- 청구내역 카드에 '진술확인' 버튼은 현재 없음. 버튼: 전송확인/전송취소/재청구/상세보기/파일삭제/메모/예상보험금.
- 병원예약·간병인: 핸들러 없는 '준비 중' 껍데기(클릭해도 변화/네트워크 없음).
- 콜백자동문자: 안드로이드 전용 alert("안드로이드 전용 기능입니다.")로 PC에서 렌더러 정지. 직접 URL /v2/views/crm/callback/ 은 PC에서 열림.
- 모바일명함: window.open('/bc/'+전화번호)로 팝업 차단 때문에 무반응이었음.
- 발신번호 등록 모달 "발신번호 등록하기" 클릭 시에도 렌더러 정지(네이티브 dialog 추정). 청구 V2 select "다음" 클릭도 동일 증상(1회).

## 목차 (화면 그룹별)
0. 공통/구조 (핵심 발견, 레이아웃, 사이드 메뉴, 로그인)
1. 고객관리: 고객조회, 고객등록, 고객상세, 그룹관리, 일정관리, 기념일·메모, 증권등록·보험내역, 인근고객찾기
2. 고객터치: 웹매거진, 웹매거진 문의, 모바일명함, 문자자동발송, 카톡대량발송, 콜백자동문자, 모닝뉴스
3. 고객상담: 간단보험설계, 상담현황·상담등록, 변액보험, 보장분석, 자료/화법, 보장제안서, 병원진료조회, 건강검진분석
4. 보상관리: 보험금청구 V1, 청구 V2 작성, 청구내역, 실비계산기, 교통사고분석, 약관/질병코드, 보상진료비, 독립손해사정사, AI놓친보험금진단
5. 보험사정보: 보험사전산계정, 보험사연락처
6. 프리미엄: 병원예약, 간병인
7. 기타: 메인 대시보드, 통합검색, 금융뉴스, 커뮤니티, 서비스매뉴얼, findfp, 마이페이지
8. 막힘/미탐색 (상세는 blockers.md)
9. 기능 후보 분류 초안 / 설계 영향 메모

---
## 0. 공통/구조
### 핵심 발견
- 메인 타이틀 "보케어 - 상위 1% 보험설계사 영업관리시스템". 상단 내비: 회사소개(/v2/views/main/introduce/introduce.html), B2B제휴(/v2/views/main/b2b/b2b.html), 제품구매(/v2/views/main/mypage/orderpay/payment/), 고객센터, 마이페이지.
- 3대 기능축: (1) 보험금 청구(최대 50장, 질병/사고/배상책임/펫) (2) 영업 솔루션(보험자료, 보장제안서, 건강검진분석, 병원진료조회) (3) 고객 관리(고객등록, 정기 고객터치, 일정관리).
- 부가 서비스: 신문기사 송출, 나만의 보상책, 전자명함, 병의원 키오스크, 인슈매거진. 고객센터 전화 1566-4875, 카카오톡 1:1. 설명회 신청(10인 이상), B2B 할인.
- 로그인: /v2/views/crm/login/ (아이디(이메일)/비밀번호, 네이버/카카오/Apple 소셜, 회원가입, 찾기). 로그아웃 /v2/views/crm/login/?process=logout (미실행). 앱 영역 /v2/views/crm/ 하위.
### 레이아웃/API 공통
- 베이스 /v2/restful/<도메인>/<Action>.php (PHP, 대부분 POST). 프론트: 서버 렌더 HTML 조각 include(side/header/footer/modal .html) + /dist/chunks/*.mjs(ESM) 혼합, bootstrap .modal + jQuery.
- 좌측 사이드메뉴(5그룹) + 상단바(보케어채널, 원격지원, 보험사 전산계정, 바로가기 다운로드, 덴티패스, 보케어스토어) + 우하단 AI 채팅.
- 공통 호출: POST today_contents_count/side_menu_badge.php, GET ai_chat/GetAiChatFeatureAccess.php?plannerSession=, POST loginout/LoginChecker.php. 잔여일/[결제] -> 결제 화면(미진입).
### 사이드 메뉴 트리
- 고객관리: 고객조회(/crm/customer/), 일정관리(/crm/sales/schedule/)
- 고객터치: 웹매거진(모달 #webzineMenuModal), 웹매거진 수정, 웹매거진 문의(/crm/insurance_inquiry/), 모바일명함, 문자자동발송(/crm/sms/), 카톡대량발송, 콜백자동문자, 모닝뉴스(/crm/morning_news/)
- 고객상담: 간단보험설계(/v2/views/insurance_price_compare/#/insuranceMain), 상담현황(/crm/sales/), 변액보험(/crm/variable_insurance/), 보장분석(/crm/insurance_check/select/), 자료/화법(/crm/insurance_compensation/compensation.html), 보장제안서(/crm/guaranteed_design/detail/), 병원진료조회(/crm/simpleMedicalLog/select/), 건강검진분석(/crm/nhis/health_checkup/regist/)
- 보상관리: 보험금청구(#, 모달/외부), 청구내역(/crm/insurance_request_v2/list/), 실비계산기(/crm/calculator/), 교통사고분석(/crm/traffic_accident_analysis/), 약관/질병코드(/crm/insurance_product_terms/), 보상진료비(/crm/disease/list/), 독립손해사정사(/crm/claims_adjuster/), AI놓친보험금진단(/crm/hidden-insurance-money/index.html)
- 보험사정보: 보험사전산계정(/crm/ga_account_management/), 보험사연락처(/crm/insurance_partner/)
- 프리미엄 전용: 병원예약서비스(/crm/hospital_reservation/), 간병인서비스(/crm/caregiver/)
- 대시보드 추가: 통합검색, 금융뉴스, 커뮤니티, 서비스매뉴얼, findfp, 보케어스토어(전자명함/보상책/마스터북/신문기사/AI건강예측/설명회, 회원 10% 할인; 외부 네이버 스마트스토어)

---
## 1. 고객관리
### 1-1. 고객조회 /crm/customer/
상단 집계(전체/관리/가망), 이름·연락처 검색, 필터, 버튼(고객삭제, 고객등록, 고객리스트, 개인정보동의, 그룹관리). 컬럼: 고객명, 고객구분(가망/관리), 연락처, 생년월일, 개인정보동의, 그룹관리, 정보. API: POST customer/GetCustomers.php, GetGroups.php.
### 1-2. 고객등록 (모달 #customerInsert)
- 4방식: 직접등록 / 연락처 동기화 / 엑셀(#execlUpload: file, 양식 다운로드) / 명함 스캔(#namecardUpload: namecardfile, 월 30회 제한).
- 직접등록 /v2/views/crm/customer/detail/?process=write (기존: ?customer_id=<id>). 3단 레이아웃 [기본정보][보험 및 기타정보(메모)][가족 및 일정] + 파일관리. "기본정보 저장" 후에만 추가정보 입력 가능.
| name | type | 필수 | 비고 |
|---|---|---|---|
| regist_type | radio | - | 관리고객/가망고객 |
| frm_cli_name | text | R | 이름 |
| driver_radio | radio | - | 운전 유/무 |
| job | select | R | 주부/학생/교직원/농업·광업·축산업/운송업/사무직/전문직/개인사업자/법인사업자/보험설계사/금융업/제조업/건설업/공무원/직접입력 |
| phone_input x3 | tel | R | 3/4/4자리 |
| regist_number x2 | tel | - | 주민번호 앞6/뒤1+마스킹(보험나이/상령일 자동 계산 표시) |
| real_birthday, real_birthday_type, convert_lunar_date_button, converted_date | date/select | - | 음력 변환, 생일 SMS(frm_birthday_sms) |
| frm_user_define_address / frm_cli_home_addr1,2 / frm_home_loc_lat,lng | text/hidden | - | 자택 주소(검색+좌표) |
| frm_cli_office_addr1,2 / frm_office_loc_lat,lng | text/hidden | - | 직장 주소 |
| customized_title | checkbox(최대 3) | - | 관심사항: 투자/저축/대출/부동산/세금/여행/독서/운동/건강/동물/창업/은퇴 |
- 메모: medical_contents(병력 등록설정, R)+medical_history(500자), diseaseSearchData, frm_proc_memo(특이사항 4,000자).
- 가족/일정: family_modal_search(다른 고객 연결), anni_name/month/day/memo(기념일), car_insurance_company/year/month/day/memo(자동차보험 만기; 보험사 select: AIG, DB, KB, NH농협, 라이나, 롯데, 메리츠, 삼성, 예별, 우체국, 하나, 한화, 현대해상, 흥국), fire_insurance_*(화재보험 만기), disclaimer_insurance_year/month/day/memo(면책/감액 종료일)+expired_calc_modify_start_date/expired_modify_day 계산 버튼, 파일 업로드.
- API(상세): POST customer/customer_detail_v2.php, customer_anni.php, customer_carInsurance.php, customer_fireInsurance.php, customer_disclaimerInsurance.php, guarantee/getItems.php.
### 1-3. 고객상세 /crm/customer/detail/?customer_id=
상단 "고객정보 내려받기"(엑셀). 3탭: 고객정보(위 폼) / 보험관리(보험목록) / 맞춤콘텐츠(병력·직업·운전·연령대·관심 별 추천 콘텐츠 건수). UI 보충: 가족(등록), 기념일(이름/월/일/등록), 자동차보험 만기(보험사/년/월/일/메모/등록), 병원내역 [+], 메모, 보험내역 [등록]. API: POST confirmation/getListByCustomer.php, customer/variable/SelectVariableInsurance.php, insurance_request_list/SelectCustomerInsuranceList.php, customer/customer_detail.php.
### 1-4. 그룹관리/고객 메뉴 (고객조회 모달)
#customer_menu_modal(전화, 템플릿 {{Name}},{{Phone}},{{Birthday}}), #customergroup_modal, #groupManagementModal(그룹 목록/생성), #group_edit_modal(groupName), #group_customer_edit_modal(customerGroupSearchData, unassigned/allCheck), #deleteCaution(삭제 전 checkAlert 체크 필수), #customer_excel, #memo_open, #certificate_open. 삭제는 체크 확인 단계 존재(미실행).
### 1-5. 일정관리 /crm/sales/schedule/
월간 캘린더, 일자별 항목(기념일/보험 등), 버튼 "만기/기념일 리스트", "상담현황". API: POST schedule/ScheduleSelect.php. 상담등록 건도 캘린더에 노출되는 것으로 보임.
### 1-6. 기념일·메모
- 기념일관리(#customer_anniversary_list): "기념일 등록 고객 선택" 모달(검색, [등록하기]) -> /crm/customer/detail/?customer_id=<id>&process=anniversary (고객상세 폼의 기념일 영역). 별도 모달 폼 없음.
- 메모등록(#customer_memo_list, #memo_modal): 고객 선택 후 customerMemoInput(4,000자), 삭제/수정. 기념일/증권/메모 모달은 모두 먼저 고객 선택(이름·연락처 검색).
### 1-7. 증권등록 / 보험내역
- 증권등록(#customer_certificate_list): 고객 선택 모달(검색 input#certificate_select_input, 목록 이름/전화/[증권보기], 페이저) -> [증권보기] -> "증권을 등록하세요" 모달(파일 업로드/닫기). API: POST customer/GetCustomers.php, customer/GetCertificate.php. 업로드 미실행.
- 보험내역(#customer_list) / 고객상세 [등록] -> /v2/views/crm/guarantee/write/?type=insert&customer_id=<id>&loc=customerList ("보장성보험 상세내역"): productName(상품명), price(tel, 원), contractDate(date), endDate(select, R: 1~30년/50~100세/종신/직접입력), paymentTerm(select, R: 일시납/전기납/1~30년/50~100세/직접입력), contractor, insuredPerson, policyNumber, "주요보장"(항목 추가), 취소/저장(#insertButton). API: POST guarantee/guaranteeDetail.php, guarantee/getItems.php, insurance_check/InsuranceCheckRequestList.php.
### 1-8. 인근고객찾기 (#nearbyCustomer)
모달: 검색(nearby_search_input, 이름/연락처), 표(이름/고객주소 "[주소 입력]" 또는 주소/조회 [선택]), 페이저, 뒤로가기(NearbyReloadButton), "상담장소로 찾기"(#goToSalesStatus -> 상담현황 연계 추정). 고객 선택 시 지도 반경 조회로 추정(주소·좌표 없는 고객은 "[주소 입력]"). 상담등록 폼의 "100m" 반경 표시와 연동 추정. API: POST customer/GetCustomersByPage.php. 선택 동작 미실행.

---
## 2. 고객터치
### 2-1. 웹매거진 (#webzineMenuModal)
모달: 웹매거진 보기 / 수정 / 문의 / 카톡 공유(+활용방법). 웹매거진 보기는 window.open("/v2/restful/planner/GoWebzine.php?planner_id=<id>").
수정 /v2/views/crm/webzine/webzine_modify/: 6탭, 설계사 개인 공개 웹페이지 편집기. 공유 URL 3종: 웹매거진(www.bocare.co.kr/w/<번호>), 모바일 명함(/bc/..), 보험금 청구(/v2/views/...).
1) 메인/URL: profileSharePreview, profileCheck, webzine-url/mobile-url/claim-url(읽기 복사), urlTextBox(R, 사용자 지정 주소 중복확인), profile-radio, profile(file), company/name/duty/greetings(R).
2) 명함프로필: profile(file), name/duty/company(R), phone_input, email(R), info, snsCheck+snsUrl(R), nameCardImageName, custom_button_title+active_custom_button.
3) 콘텐츠: displayContents + 카드뉴스 갤러리 활성/비활성 토글.
4) 이벤트: eventDisplayCheck, title(R), content(R), displayUploadImages, webzineTypeRadio.
5) 게시판: boardCheck, 글 등록, 페이저.
6) 기능설정 토글: 인슈매거진, 내진료정보, AI건강예측, 병원진료비조회, 보장분석, 오늘의 주요뉴스, 보상책.
API: POST webzine/webzin_modify.php(저장), webzine_body/SelectWebzineBodyByPlannerIdNew.php, webzin_product/getProfileDisplay.php, getProfileSharePreviewStatus.php, getMyTalkDisplay.php, getWebzineProductSelection.php, webzine_selected/getWebzineContents.php, getSelectedWebzineContents.php, GET webzine_event/getWebzineEvent.php, POST webzine_board/getMyTalkMain.php, getBoardNotice.php, getBoardContentCount.php, getBoardContent.php, GET insu_magazine/webzine/GetCurrentInsuMagazine.php.
### 2-2. 웹매거진 문의 /crm/insurance_inquiry/
고객이 웹매거진에서 남긴 문의 수신함(현재 없음), 검색, "웹매거진 발송". API: POST insurance_inquiry/GetList.php.
### 2-3. 모바일명함
- 사이드 링크 href 없음. 핸들러('sideMenu_business'): window.open("/bc/"+로그인 설계사 전화번호, "_blank", ...) -> 새 창으로 공개 전자명함. 이전 "무반응"은 팝업 차단 때문. /bc/ 페이지는 개인정보 때문에 열지 않음.
- 공개 URL이 전화번호 기반 -> 개인정보 노출 소지. 편집은 웹매거진수정 > 명함프로필 탭. 클릭 시도 0회로 탭 정지 없음.
### 2-4. 문자자동발송 /v2/views/crm/sms/
- 진입 시 "발신번호 변경 안내" 팝업. 헤더: 잔여 문자(매달 300건 무료), 문자 충전(#smsChargingModal), 전송 내역(/crm/sms/history/), 정기 예약 내역(/crm/sms/regularly/), 자주하는 질문(#sms_qna_Modal), 충전/사용 내역(#smsCountUseHistoryModal).
- 01 고객 선택: select#viewAllCustomer(전체/그룹없음/그룹), 전체선택, name_search_input, 행 checkbox(hidden customerID/group), 행별 호칭·문구(존대/반말), 그룹관리/호칭관리, 고객등록(#customerInsertModal).
- 02 내용 작성: 이달의 메시지(#monthly_sms, GET sms/getMonthDay.php), 나만의 메시지(#custom_sms_modal; custom_text_01~03), 발신번호 표시+등록(#phoneRegisterModalBtn)/본인인증(#phoneAuth), 문자유형(존대/반말, 각 "0건 차감"), textarea honorifics/talkdown/baseMessage, 이미지 MMS(mmsImageInput, JPG/300KB 이하/1500x1440 이하), 체크박스 allHonorificsCheck, addTitle, addSender+addSenderText(max20), addLink(웹매거진 URL); 예약/정기: reserveCheck 시 reserveType(1회 예약/웹진 정기/1·2·3·6개월 정기), month, day, hour(00-23), minute(5분 단위). "발송하기"(미실행). hidden: sendType, menuId, pageContent.
- 발신번호 등록: "구비서류 제출 가이드" 모달(LG U+ 메시징 허브 타인/타사번호 등록, 1~3일 소요, 가상번호 불가). 서류: 신분증 사본, 통신서비스 가입증명원(1개월 이내), 위임장, 위임수임 관계양식. #phoneRegisterModal: fileIdCard, fileTelecomCert, filePowerOfAttorney, fileDelegationRelation(각 Remove), downloadTemplateBtn, phoneRegisterSubmit. 가이드 모달의 "발신번호 등록하기" 클릭 시 렌더러 정지 -> 이후 등록 폼은 DOM으로만 수집.
- 문자 충전 #smsChargingModal: chargingRadioButton(3종), smsChargingPaymentWithPointButton/smsChargingPaymentButton, paymentRadioBox(card/transfer), 카드 입력(creditCardCompany, creditCardNumber 4칸, 유효년/월). 결제 미실행.
- 전송 내역: 기간+검색, 필터 전체/예약/보낸 문자. POST sms/SMSHistorySearchAdapter.php. 정기 예약 내역: 필터 전체/웹진 정기/1·2·3·6개월 정기, 월 2회 등 안내. POST sms/SMSRegularlyList.php.
- 진입 API: POST sms/getCustomSms.php, sms/getPhoneAuth.php, sms/smsCountUseHistory.php, webzine_transmission/sendWebzineMessageTypeCustomerLoader.php, webzine_transmission/group/selectCustomerGroups.php, webzine_transmission/webzineBaseMessageLoader.php, GET sms/getMonthDay.php.
### 2-5. 카톡대량발송 /v2/views/crm/webzine/webzine_transmission/katok/#step/1
진입 시 "프로그램 설치" 모달(데스크톱 매크로 프로그램 2.0.14, "다시 보지 않기") = 카카오톡 PC 자동화 의존(다운로드 미실행). 단계형: 01 카카오 친구 선택(groupSelect, allKakaoCheck, name_search_input, 친구 등록/엑셀, 호칭관리, 그룹관리), 속도(katok_speed), 메시지 작성(talkdown, attachRadio+attachmentFile/AnythingFile/CardNews, addTitleCheck, addLink, katokGreetingsSearch, custom_text_01~03, katokFlyerSearchData), 발송 대상/실패 재발송(allKakaoFailCheck), 발송 내역/오류해결. API: POST webzine_transmission/katok/SelectKakaoFriendsByPlannerId.php, SelectKakaoGroupByPlannerId.php; GET kakaotalk_macro_info/GetKakaotalkMacroInfo.php.
### 2-6. 콜백자동문자 (사이드 #callbackButton)
- 클릭 핸들러(소스 확인): (1) 안드로이드 아님 -> alert("안드로이드 전용 기능입니다.") 후 종료 = PC에서 렌더러 정지의 원인. (2) UA에 "bocarecallbackapp"(전용 앱 웹뷰) -> /v2/views/crm/callback/ 이동. (3) 그 외 안드로이드 -> confirm("보케어 콜백 어플 설치 안내 문자를 발송하시겠습니까?") 후 POST /v2/restful/sms/SMSCallbackGuide.php(planner_phone; 설치 안내 SMS). 실행 안 함.
- 직접 URL https://www.bocare.co.kr/v2/views/crm/callback/ 은 PC에서 열림(다이얼로그 없음). "콜백 설정" 탭 3개(메시지 설정 / 제외 연락처 설정 + 체크박스 발신 outboundCallbackCheck / 수신 inboundCallbackCheck / 부재중 missCallbackCheck), 저장(submitBtn, 미클릭).
- 설명: 통화 종료 후 미리 설정한 문자 자동 발송, 안드로이드 전용, 통신사 요금/제한 확인 필요. 권한: 통화 상태 모니터링, SMS 전송, 배터리 최적화 무시 -> 안드로이드 앱이 단말에서 직접 SMS 발송(서버 발송 아님). API: POST callback/getCallbackUseData.php(설정 조회); 저장 API 미관측.
### 2-7. 모닝뉴스 /crm/morning_news/
템플릿 4종 미리보기, 버튼(텍스트복사, 다운로드, 공유). GET morning_news/getMorningNews.php.

---
## 3. 고객상담
### 3-1. 간단보험설계 SPA /v2/views/insurance_price_compare/#/...
흐름 #/insuranceMain -> #/insuranceNextStep -> #/insuranceFinalStep. 고객 DB와 무관(연령/성별만). 검증은 가상값(40세/남/종합/상품 2개)만 사용.
- 단계 1+2 (insuranceMain): age(tel)+[연령계산](calcAgeModal, 미실행), plan_Gender(남/여), plan_Type select(종합, 325간편, 335간편, 355간편, 어린이, 치아, 치매(손보), 치매(생명), 종신(10년/7년/20년), 운전자, 실비, 암(생명), 유병자실비, 5.10.10 간편, 청소년). [상품조회] -> POST insurance_price_compare/insuranceData.php. 상품 카드 그리드(로고+상품명, checkbox productItem, 최대 6개, 카드별 [상품카드][가입제안서]), 상단 이달의소식지/보험상품요약, 하단 [보험료비교]. 종합 첫 화면: 메리츠, DB, KB, 롯데, 현대해상, 흥국, 한화, 삼성, NH농협 등(최신 26년 6~7월 버전명).
- 단계 3+4 (insuranceNextStep): paymentExpiration(20년납/30년납 x 90세/100세만기; 갱신 선택은 치아보험만), 특약 18개(체크박스 + specialOption 금액 select, 만원 단위): 급성심근경색증진단비, 뇌졸중진단비, 뇌혈관질환진단비, 허혈성질환진단비, 암진단비(유사암제외), 유사암진단비, 골절 진단비, 질병/상해/암 입원 일당, 질병/상해/암 수술비, 상해/질병 후유장해(3%이상), 뇌혈관질환수술비, 허혈성심장질환수술비, 표적항암치료(10년갱신). 금액 옵션 특약별 상이(진단비 100~3000, 입원일당 1~7, 후유장해 10~50 등). 버튼 이전/[조회]. API: renewalCycle.php, getrenewalCycleSelectProduct.php, specialInfoList.php, specialInterval.php.
- 단계 5 (insuranceFinalStep): 헤더 "나이 40세, 남자, 20년납 90세만기, 종합 플랜 기준", 안내 "예상값, 실제 설계와 다를 수 있음". 표: 상품명(보험사) x 선택 상품, 납기/만기/갱신, 보험료(특약 미선택 시 0원; 선택 시 산출 추정, 미검증). 버튼 이전/[다운로드]/[처음으로](미실행). API: displayAnalysisInsurance.php x2.
- 초기 로드 API: GET insurance_price_compare/getInsuranceAge.php, admin_insurance_price_compare_info/GetInsuracePriceCompareInfo.php, GetAllPlanList.php, insurancePlanOptions.php.
- 보험료 산출/요율표는 서버(PHP) 측, 클라이언트 비노출.
### 3-2. 상담현황 /crm/sales/ 및 상담등록
- 현황: 기간 검색, 7단계 집계(전화상담, 초회상담, 정보수집, 상품제안, 계약체결, 증권전달, 기타상담), 요약(상담 고객 수, 예정/완료 회), 목록(현재 비어 있음), 안내 "영업 7단계 프로세스 활용 및 인근고객찾기". 전용 API 관측 없음.
- 상담등록 /v2/views/crm/sales/schedule/write_consult.html:
| name | type | 필수 | 비고 |
|---|---|---|---|
| cli_name | text | R | 회원명 입력 시 자동 검색(돋보기 cli_search), 연락처 자동 채움 추정 |
| phone_input x3 | tel | - | 연락처 |
| setkind | select | R | 초회상담/정보수집/상품제안/계약체결/증권전달/기타상담 (6개, 전화상담 제외) |
| frm_proc_memo | textarea | - | 상담내용 |
| con_date | date | R | 상담일 |
| setNoon, setHour, setMinute | select | R | 오전/오후, 01~12, 00~55(5분) |
| frm_con_addr1/2 | text | - | 상담장소 주소검색+지도(100m 반경) |
  버튼 취소/저장(미클릭). 로드 API GET server/GetServerDateTime.php. 상태는 상담 건별 setkind 값이며 순차 전이 강제 로직 없음(자유 선택). 저장 API 미관측.
### 3-3. 변액보험 /crm/variable_insurance/
지수(다우/코스피/WTI/환율) 시황, 변액 펀드 3개월 수익률 상/하위 랭킹, 이달의 대표 펀드. POST variable_insurance/SelectVariableInsuranceMainInfo.php, GET VariableInsuranceFundRank.php.
### 3-4. 보장분석 /crm/insurance_check/select/
등록고객 목록(0명), "요청하기/보장분석 신청", "첫 신청 만들기". POST insurance_check/InsuranceCheckRequestList.php.
### 3-5. 자료/화법 /crm/insurance_compensation/compensation.html
영업 콘텐츠 라이브러리: 카테고리 탭(보험사/보험금/상식/전단/보험PT/보험이야기/보험상품/행사/인스타 등), 검색, 카드뉴스형(조회수/날짜), "화법 자료 이용안내". GET knowledge/SelectKnowledgeConversationAsset.php?plannerId=.
### 3-6. 보장제안서 /crm/guaranteed_design/detail/
4탭 위자드: 표지(이미지 선택, 미리보기) -> 보장설계(현재, 최대 8개 상품 추가) -> 보장설계(제안) -> 니즈환기자료(카테고리 칩 종합/실손/진단/골절/수술/상해 + 슬라이드 템플릿 갤러리). 하단 초기화/건너뛰기/다음, "확대 보기", 제안서 PDF 생성. 클라이언트 렌더링(guarantee/getItems.php 외 API 없음; 저장 시 호출 추정).
### 3-7. 병원진료조회 /crm/simpleMedicalLog/select/
기관 선택(건강보험공단/심사평가원), 고객목록·요청하기·조회하기. 간편인증 필요 추정(미제출).
### 3-8. 건강검진분석 /crm/nhis/health_checkup/regist/
3단계 위자드, 간편인증사(카카오/삼성패스/네이버/토스), 본인정보 입력, 약관동의. GET term_of_use_manage/SelectTermsMap.php. 개인정보 입력/제출 안 함.

---
## 4. 보상관리
### 4-1. 보험금청구 V1 /crm/insurance_request/select/ -> /write/
- 상단: "V2 버전으로 변환", 보험사별 청구 팩스, 이용방법, 청구서식, 설정(fax 발신번호), "청구링크 전송".
- select: 탭(손해/생명/펫/배상책임) -> 보험사 단일 선택(companyRadio, ★가상팩스번호/단체실손 표식). 하단 fax 발신번호 등록/인증: immediateClaimToggle, faxSenderNoticeAgreeCheck, faxSenderNumberInput, faxAuthCodeInput(6자리).
- write: 옵션(단체실손/상해질병치료지원금), 피보험자(fp_info_insuredPeronName/Number/Phone 필수), 계약자(partyCheck), 수익자(beneficiary+서명), 보험금 수령자(rewardRecipient+서명), 사고구분 accidentCategory(실비[공통/입원/통원], 진단금[공통/암/뇌질환/심질환], 골절·수술·깁스·치아, 태아, 장해, 사망), 첨부(attachedFile, 최대 50장). 숨은필드 insuranceName/Seq/Code, representativeFaxNumber, locationType. 최종 "청구" 미클릭.
- API: GET insurance/GetInsuranceCompany.php, insurance/GetClaimSettings.php?plannerId=, fax_sender_number/GetRegisteredFaxSenderNumber.php, GetValidUnverifiedFaxSenderNumber.php.
### 4-2. 보험금청구 V2 작성 /crm/insurance_request_v2/select/ -> /write/
- select 상단: V1버전으로 변경(SavePlannerInsuranceRequestVersion), 보험사별 청구 한도, 이용 방법, 청구 서식, 설정(claimSettingModalOpenButton), 청구링크 전송(kakao_share). 탭 손해/생명/펫/배상책임. 보험사 checkbox(companyRadio, company-selector) 복수 선택 최대 3사("(0/3)"). 표식: 가상팩스/단체실손/팩스미지원.
- 실행 결과: 삼성화재 선택 후 "다음" 클릭 시 렌더러 정지(1회, dialog 추정). navigate로 복구, 이후 재시도 안 함. 따라서 write의 실제 렌더/검증 메시지는 미확인이며 아래는 정적 템플릿(write/templates/{nonLife,life,pet,liability}Template.html) 분석.
- 공통 흐름: 청구서 작성 -> 피보험자 -> (미성년) 친권자 -> 계약자 -> 수익자 -> 보상안내 수신자 -> 사고정보 -> 계좌정보 -> 가상팩스 -> 서명 -> 첨부.
- 손해보험(nonLife) 필드(id):
  - 피보험자: insuredNameInput(30, 이름 검색), insuredRrnFront(6)/Back(7), insuredContact 3분할, insuredWorkPlace(100), insuredJobSelect(사무직/영업직/관리직/생산직/서비스직/자영업/전문직/공무원/군인/주부/학생/무직/기타), insuredAddress(200), partyInsuranceCheckbox(단체실손).
  - 친권자(미성년): guardianMode(공동/단독), guardianSingleRelation(아버지/어머니), 부/모 각각 Name/Rrn/Contact/Signature.
  - 계약자: contractorSame(예/아니오), Name/Rrn/Contact/Relation, contractorSignature. 수익자: beneficiarySame, Name/Rrn/Contact/WorkPlace/Job/Address/Relation, beneficiarySignature.
  - 보상안내 수신자: noticeRecipientRadio{Insured,Contractor,Beneficiary,Agent}.
  - 사고정보: diseaseAccident/injuryAccident/trafficAccident, accidentDate, accidentPlace·accidentCause(첨부/직접입력 모드, 직접 50자), autoInsuranceProcessed(예/아니오)+managerCompany/managerContact/carNumber.
  - 계좌: existingPayment(기지급)/general/autoTransfer, bankNameSelect, accountNumber, accountHolder, accountHolderRrnFront/Back, accountHolderRelation.
  - 가상팩스: virtualFaxInput(select). 서명: insuranceSignatureOntact(대면)/Untact(비대면), insuredSignatureInput, 대면서명 약관 전체동의.
  - 첨부: fileAttachment(PDF는 이미지로 변환), 팩스용 메모 첨부, 장수 "0장/50장"+용량, 원본/스캔 전환(imageModeToggle), 전체삭제.
  - 검증: 정적 템플릿에 required 없음(JS 검증 추정, 제출 단계 미확인). maxlength만 확인.
- 생명(life) 추가: 수익자 관계 radio(배우자/부모/부/모/자녀/형제자매/직접입력), 수익자 신분증 종류(주민등록증[발급기관·발급일]/운전면허[번호 4분할+일련번호+발급기관·발급일]), 청구자(claimant) 동일여부+동일 항목 일체. 계약자/단체실손 없음.
- 펫(pet) 추가: vetName/vetContact/vetSignature, claimType(신규/추가), 반려동물(petName, 성별, 중성화, 생년월일/나이, 품종, 털색), accidentType(질병/상해/재물/배상), accidentTime, 방문병원, 진단명, 진료일, 진료내용, claimCollateral(진료비/진단/수술/사망/양육/직접입력+배상책임 대인). 직업·친권자 없음.
- 배상책임(liability): 계약자 중심(세부 미추출).
- V1 대비:
| 항목 | V1 | V2 |
|---|---|---|
| URL | /crm/insurance_request/ | /crm/insurance_request_v2/ (select/write/list/detail/complete/estimate/untactSignature) |
| 보험사 | 단일 | 복수 최대 3사 |
| 작성 | 보험사 단위 단일 폼, 사고구분 radio | 4종 템플릿, 사고유형 질병/상해/교통, 계좌·가상팩스 선택, 서명 내장 |
| 서명 | 수익자/수령자 | 피보험자/친권자/계약자/수익자 + 비대면 서명 링크 |
| 후속 | 목록 단순 | 청구내역 3탭, 전송확인/취소, 메모·지급금액, 예상보험금, 웹진 승인/반려 |
| 전환 | "V2 버전으로 변환" | "V1버전으로 변경"(플래너별 버전 저장) |
- 전송은 팩스(가상팩스 번호)/비대면 링크 기반(추정).
### 4-3. 청구내역 /crm/insurance_request_v2/list/
- 안내 "청구건은 최근 3년 내만 확인 가능". 상단: 보험사 select(claimListSearchCompany, 약 60개), 키워드(claimListSearchKeyword), 검색, 청구내역 엑셀(downloadModalOpenButton), 발신팩스번호(faxNumberModal), 접수 안내, 집계(당월/전체 건수, 총 지급금액 "확인하기" = GetPaymentAmountComparison).
- 탭 3종: complete(청구 진행 완료), untact(비대면 청구 대기), webzine(웹진 청구 테스트, 재청구 불가, 허용 계정 전용 - 일반 계정 미노출). 화면에서 보이던 탭은 "청구 신청 완료/비대면 청구 대기".
- complete 카드: 출처 라벨(claim_source_label), #번호, 보험사, 접수일, 고객명/연락처(마스킹 필요), 버튼:
  - 전송확인(#show_status_<idx>): 팩스 전송 상태 조회, GetFaxStatus.php(추정)
  - 전송취소(#cancle_fax_<idx>): CancleFax.php(철자 그대로), 전송 대기/진행 상태에서만 의미(추정)
  - 메모 아이콘: 우측 drawer(completeMemoDrawer) 메모+지급금액 저장, GetMemoAndPayment/UpdateMemoAndPayment
  - 예상보험금 -> /insurance_request_v2/estimate/index.html (GetEstimateFeatureAccess, GetDiagnosisBenefitReferences)
  - 재청구(reclaimItem, data-idx, data-v2-idx): 기존 건 기반 새 청구(GetResumeRequestInfo 관련 추정)
  - 상세보기(detailItem): /insurance_request_v2/detail/ (GetInsuranceDetailInfo, GetInsuranceDetailDocumentResources, CheckInsuranceDetailAccessContext)
  - 파일삭제(deleteItem): DeleteInsuranceClaim.php (비가역)
  - "팩스 미지원 보험사" 라벨(시작일 이후 팩스 미지원).
  - 정정: '진술확인' 버튼은 현재 없음(이전 2단계 기록의 버튼 목록 '진술확인/수정'은 UI 변경 또는 오기록).
- untact 카드: 서명요청(untact_share; CreateClaimAccessTokens로 고객 서명 링크 토큰 발급 추정), 상세보기, 파일삭제. 비대면 = 고객이 링크로 서명/자료 제출(getUntactClaimInfo, /untactSignature/writeSignature/, /untactSignature/complete/?t=).
- webzine 카드: 상태라벨+거절사유(decisionReasonText), 상세보기, 삭제. ApproveWebzineClaim/RejectWebzineClaim(설계사 승인/반려 추정).
- 상태 흐름(추정): 작성/접수(CreateInsuranceClaimGroup) -> 팩스 발송(전송확인/전송취소) -> 완료 목록 -> 지급금액/메모 -> 재청구/파일삭제. 비대면: 청구링크 전송 -> 고객 서명·자료 제출 -> 비대면 대기(서명요청 재발송) -> 완료. 웹진: 고객 웹매거진 청구 -> 승인/반려.
- API(정적 코드 추출) insuranceV2/: common/{GetActivationStatus, CheckActivationAllowedAccount, CheckPageActivationStatus, CheckDebugPlannerAccess, Get/SavePlannerInsuranceRequestVersion}, select/GetInsuranceCompany, company/{GetInsuranceCompanyByIdxList, GetInsuranceCompanyPolicyByIdxList}, request/CreateInsuranceClaimGroup, access/{CreateClaimAccessTokens, GetCrmCompleteAccessContext}, list/complete/{GetCompleteList, GetInsuranceListExcelData, GetPaymentAmountComparison, GetMemoAndPayment, UpdateMemoAndPayment, GetFaxStatus, CancleFax}, list/untact/{GetUntactList, getUntactClaimInfo}, list/webzine/{GetWebzineReviewList, DeleteWebzineClaim}, list/DeleteInsuranceClaim, detail/*, webzine/{Approve,Reject}WebzineClaim, estimate/*, complete/GetClaimSummaryList, consent/GetConsentPolicies, resume/GetResumeRequestInfo, search/SearchCustomerInfoByName. 화면 로드 시 실관측: POST common/CheckActivationAllowedAccount, GET select/GetInsuranceCompany, GET estimate/GetEstimateFeatureAccess, POST list/complete/GetCompleteList.
### 4-4. 실비계산기 /crm/calculator/
총 병원비/총 보험금 지급 예상액, 가입 세대(1~4세대+), 급여/비급여 입력, 탭 병원비/일반. 클라이언트 계산(전용 API 없음).
### 4-5. 교통사고분석 /crm/traffic_accident_analysis/
진입 시 서비스 안내 팝업(과실비율 비교 등). 전용 API 없음.
### 4-6. 약관/질병코드 /crm/insurance_product_terms/
탭(약관조회/질병코드), 생명/손해 구분, 보험사 로고 그리드. GET insurance_products/insuranceProductTerms.php?plannerId=.
### 4-7. 보상진료비 /crm/disease/list/
질병/코드 검색, 인기 태그, 부위 필터, 질병 카드. GET disease/SelectMedicalExpenseCompensation.php.
### 4-8. 독립손해사정사 /crm/claims_adjuster/
안내 팝업(무료선임 간편신청 CTA, 미클릭), 지역/사례. GET claims_adjuster/SelectLocations.php, knowledge/SelectKnowledgeAsset.php?plannerId=, claims_adjuster/SelectCompensationCases.php.
### 4-9. AI놓친보험금진단 /crm/hidden-insurance-money/index.html
탭(연말정산 진단/청구내역 진단), 간편인증사 선택, 본인정보 입력, 카톡 신청/신청하기(미실행).

---
## 5. 보험사정보
- 보험사전산계정 /crm/ga_account_management/: 탭(소속보험사/상품보험사), ID/PW 등록 목록(비어 있음), "계정등록"(미실행; 보험사 계정 자격증명 저장 기능). POST ga_account_management/SelectGaAccountManagement.php.
- 보험사연락처 /crm/insurance_partner/: 4카드(보험사, 보험협회, 손해사정사, 건강협회) 연락처 리스트. 공통 API만.

## 6. 프리미엄 전용 (현재 '준비 중')
- 병원예약 /crm/hospital_reservation/ ("병원예약 대행 서비스"): 붉은 안내 "프리미엄 회원 전용, 신청 후 담당자가 확인하여 예약 진행". 3카드 #btnReservationRequest / #btnReservationHistory / #btnReservationGuide, 모두 href=javascript:void(0).
- 간병인 /crm/caregiver/ ("간병인 서비스"): 3카드 #btnCaregiverRequest / #btnCaregiverDiary(간병일지) / #btnCaregiverGuide. 동일 구조.
- 정정/결론: 핸들러 없는 '준비 중' 상태. 병원예약에서 이용 안내·예약 신청 각 1회 클릭해도 화면 변화/모달/네트워크 호출 없음. 전용 모달/폼/스크립트/API 없고 번들에 관련 문자열(hospital_reservation, caregiver, btnReservationRequest) 없음. 간병인 페이지는 클릭 없이 DOM만 확인. 신청 폼 필드 수집 불가(구현 전).

---
## 7. 기타
### 7-1. 메인 대시보드 /crm/main/
고객등록 카드(가망/관리/전체 수, 오늘의 일정, AI놓친보험금 카운트), 기념일관리/보험내역/메모등록/증권등록 진입점, 4개 카드 블록(고객터치/고객상담/보상관리 바로가기), 검색창, 인기검색어, 배너.
로딩 API: POST main/scheduleAlarm.php, banner_info/GetBannerInfo.php, namecard/namecard_register_log.php, main/financialNews.php, customer/GetCustomersCount.php, insuranceClass/SelectInsuranceClassThumbnail.php; GET admin_crm_main_modal/GetCrmMainModal.php, main/communityList.php, hidden_insurance_money/ActivateAnalysis.php, knowledge/SelectKnowledgeMain.php, reward_card/SelectRewardCardMain.php, flyer/SelectFlyerMain.php, business/ppt/SelectInsurancePptMain.php.
모달 id: customerInsert, customer_memo_list, memo_modal, customer_anniversary_list, customer_certificate_list, namecardUpload, execlUpload, webzineMenuModal, greetingCardModal, nearbyCustomer, customerAddrModal, compare_list, knowledge_modal, rewardCard, flyer_modal, ppt(_detail)_modal, healthCare_modal, products_modal.
### 7-2. 통합검색 /crm/integrated_search/?searchtype=total&searchdata=
결과: 고객(n명), 보험 이슈/뉴스 n건, 더보기. POST integrated_search/GetIntegratedSearch.php.
### 7-3. 금융/보험 뉴스 /crm/sales/financial_news/?group=1..9
카테고리별 기사 목록, 카톡공유, 앱 푸시 알림 스위치. POST business/financial_news/getCount.php, getItems.php, business/app_alarm/getCount.php, getAlarmStatus.php, updateAlarmSwitch.php.
### 7-4. 커뮤니티 /crm/community/
공지 글 카드 목록, 검색, 글쓰기(미실행). POST community/crm/getCommunityPostList.php.
### 7-5. 서비스매뉴얼 /crm/service_manual/
탭(서비스 매뉴얼/활용사례), 기능별 카드(고객등록, 문자발송, 변액보험관리, 보험금청구, 웹매거진수정 등) PDF/영상 링크. POST service_manual/SelectServiceManual.php.
### 7-6. 보험전문가등록(findfp) /crm/findfp_setup_page/
FINDFP(www.findfp.co.kr) 등록 안내(상담지역/전문분야 + 모바일 명함 노출), 외부 바로가기, 1:1 문의. 전용 폼 없음. POST webzine_body/SelectWebzineBodyByPlannerId.php.
### 7-7. 마이페이지 /v2/views/main/mypage/modify/infoModify.html
별도 레이아웃(상단 소개/B2B/제품구매/고객센터/마이페이지, 잔여일(60일)+[결제하기], "프로그램 시작하기"=앱 진입). 좌측 메뉴 6개(href 없는 JS 라우팅; include mypage_left_menu.html + chunk).
| 메뉴 | URL | 내용 |
|---|---|---|
| 회원정보확인/수정 | .../modify/infoModify.html | profilePhoto(file), fp_mem_phone(+본인인증), fp_mem_company, fp_mem_dept, fp_mem_duty, certificate[](자격증 추가/삭제), memberName/authedName/isAuthed/duplecheckp(hidden). 이메일(ID)·이름 읽기 전용. API mypage/getInfoModify.php, getLicText.php, loginout/LoginChecker.php |
| 비밀번호 변경 | .../password/changePassword.html | nw_mem_pw(현재), fp_mem_pw(새), re_mem_pw(확인) 모두 required password. 버튼 FPFormSubmitbtn. 소셜(네이버) 계정은 비밀번호 외부 소유(1:1문의 답변) |
| 포인트 | .../point/viewPoint.html | 현재 총 포인트, 사용내역(지난 6개월) 조회+페이저. POST sms/getPoint.php, mypage/getPointList.php |
| 구매내역 | .../recipt/reciptprint.html | "총 N개 주문내역 지난 6개월", 빈 목록 |
| 제품구매 | .../orderpay/payment/ | 결제 화면(미진입) |
| 1:1 문의내역 | .../qna.html | 문의(유형/제목/일시/내용)+관리자 답변 스레드, 읽기 전용. 신규 문의 /v2/views/main/service_center/service_center_02.html (미진입) |
| 앱 결제 구매내역 | .../iap/ | 메인 소개페이지로 렌더(미구현 추정) |

---
## 8. 막힘/미탐색 (상세 blockers.md)
- 의도적 미실행: 결제, 발송(문자/카톡/웹매거진/콜백), 청구 제출·재청구·파일삭제, 고객 등록/삭제, 간편인증 제출, 보험사 계정 등록, 손해사정사 신청, 커뮤니티 글쓰기, 로그아웃.
- 미탐색: 간단보험설계 특약 선택 후 보험료, 다른 플랜 필드 차이, 청구 V2 write 실제 렌더, 생명/배상 템플릿 세부, 발신번호 등록 이후, 신규 문의 폼, 상담등록 저장 후 화면.
- 도구 한계: API 요청·응답 본문 확보 불가.

---
## 9. 기능 후보 분류 (필수/후순위/불필요) 초안 -- 사용자 결정 전 초안
| 분류 | 후보 | 근거 |
|---|---|---|
| 필수 | 고객 등록/조회/상세(직접등록 필드, 그룹, 메모, 기념일, 보험 만기) | 모든 기능의 기반 데이터 |
| 필수 | 일정관리(만기/기념일/상담) | 고객터치의 트리거 |
| 필수 | 상담현황/상담등록(7단계 영업 프로세스) | 핵심 영업 관리 |
| 필수 | 보험내역(증권) 수동 입력 | 보장 정보의 원천 |
| 후순위 | 간단보험설계(보험료 비교) | 서버 계산 요율표 필요, 데이터 확보가 관건 |
| 후순위 | 문자 발송(예약/정기, 호칭 치환) | 발신번호 등록/통신 사업자 연동 필요 |
| 후순위 | 보험금 청구 V2(작성·팩스·비대면 서명·내역) | 팩스/서명/보험사 연동, 규모 큼 |
| 후순위 | 웹매거진/모바일명함(공개 페이지) | 공개 URL 설계 필요 |
| 후순위 | 인근고객찾기, 보장제안서, 자료/화법, 모닝뉴스, 금융뉴스, 실비계산기 | 콘텐츠/지도 의존 |
| 후순위 | 콜백자동문자 | 안드로이드 네이티브 앱 필요 |
| 불필요(후보) | 카톡대량발송(PC 매크로), 병원예약·간병(원본도 준비 중), 보케어스토어/결제, 커뮤니티, 보험사 전산계정 ID/PW 저장, 간편인증 계열(건강검진분석/병원진료조회/AI놓친보험금), 독립손해사정사 연결, findfp | 외부 의존·법적 리스크·원본 미구현 |

## 설계 영향 메모
- 서버 계산 보험료: 간단보험설계의 보험료 산출은 서버(PHP) 요율표 기반이며 클라이언트에 노출되지 않음. 동일 기능은 자체 요율 데이터 확보 또는 보험사 제공 API 필요. 특약 선택 후 실제 산출 결과는 미검증.
- 팩스 연동: 청구는 가상팩스번호/발신번호 등록(인증번호 6자리)/전송확인·전송취소/팩스 미지원 보험사 구분이 핵심. 팩스 사업자 연동 및 비대면 서명 링크(토큰) 발급이 필요하며 규모가 큼.
- 안드로이드 네이티브 필요 기능: 콜백자동문자(통화 상태 모니터링, SMS 전송, 배터리 최적화 무시 권한), 연락처 동기화. 웹/PWA만으로는 불가. 카톡대량발송도 데스크톱 매크로 의존.
- 공개 URL에 전화번호 사용: 모바일명함이 /bc/<전화번호>. 개인정보 노출·열거 공격 소지가 있으므로 신규 설계에서는 비식별 슬러그/토큰 사용 권장(웹매거진은 /w/<번호> 형태이나 사용자 지정 주소 기능 있음).
- 민감정보: 주민번호(앞6/뒤1+마스킹), 계좌, 병력, 서명 필드가 다수 -> 저장 시 암호화·마스킹·최소수집 및 개인정보 동의 관리 필요(고객 목록에 개인정보동의 컬럼 존재).
- 기타: 플래너별 V1/V2 버전 스위치와 허용 계정 전용 탭 등 기능 플래그 구조가 있음. 발송류 기능은 잔여 문자 건수/포인트/충전 모델과 결합.
