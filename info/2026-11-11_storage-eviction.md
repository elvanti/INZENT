# TASK-100 브라우저·웹뷰 저장소 퇴출 조사 (P-2)

확인일: 2026-11-11 / 작성: researcher / 표기: [확인]=1차 출처에서 직접 확인, [추정]=2차 자료·추론, [불명]=확인 못 함(실기기 PoC로 이관)

## 1. 목적
D-024(non-extractable 개인키를 IndexedDB에 보관)에서 키가 언제 사라지는지 정리하고, 키 보관 기기 권장 기준과 TASK-002b/034 PoC 우선순위를 도출한다. 중도 중단 후 재개해 일부 항목은 1차 출처 확인을 끝내지 못했다(§5).

## 2. 핵심 발견

### 2-1. Safari 7일 script-writable storage 삭제
- [확인] Safari 13.1(iOS/iPadOS 13.4)부터 ITP가 "사이트와 상호작용 없이 7일" 지나면 IndexedDB, LocalStorage, SessionStorage, Media keys, 서비스 워커 등록·캐시를 삭제. 서버 설정 쿠키는 별개. https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/ , https://webkit.org/tracking-prevention/
- [확인] 상호작용 = 클릭·탭·키보드 입력. 스크롤은 상호작용이 아님. https://webkit.org/tracking-prevention/ (Terminology)
- [확인] 일수 계산: WebKit 블로그는 "Safari를 사용한 날 기준 7일"로 서술(달력 일수 아님). MDN도 "7 days of browser use". 계산 세부(자정 기준 등)는 [불명]. 2020 블로그 vs tracking-prevention 문서가 표현이 다르다(후자는 "7 days of no user interaction"만 기재). https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria
- [확인] 홈 화면 웹앱: Safari와 별도 사용일 카운터, 실제 사용 시 리셋, 1st-party 데이터는 삭제 대상 제외, 삭제되면 "심각한 버그"로 간주(WebKit 블로그 문구). tracking-prevention 문서도 홈 화면 앱 1st-party 도메인은 ITP가 항상 건너뜀. 저장소는 Safari와 분리. 위 두 URL.
- [확인] MDN은 이 규칙이 "cross-site tracking prevention이 켜진 경우"에 적용된다고 표기(사용자가 끄면 비활성 가능). [불명] 사용자가 끈 경우의 정확한 동작은 1차 확인 못 함.
- [불명] iOS 17~26에서 7일 규칙 변경 여부: 공식 변경 공지를 찾지 못함. 2025-09 iOS 26 localStorage 읽기·쓰기 차단 버그는 "의도 아님"으로 수정(WebKit 301327@main, 2025-10-10)되어 7일 규칙과는 무관. https://bugs.webkit.org/show_bug.cgi?id=299531 . 2026년 사용자 보고(2차)는 7일 삭제가 최근 버전에서도 일관된다고 함 [추정].
- [확인] WebKit 저장소 정책(Safari 17+): origin 쿼터 브라우저 앱 60%·타 앱 15%, 전체 80%/20%. 퇴출은 origin 단위 LRU, "마지막 사용"=상호작용 또는 저장소 작업. 활성 페이지가 있거나 persistent 모드 origin은 보호. 기본은 best-effort. 홈 화면 웹앱은 브라우저와 같은 쿼터. https://webkit.org/blog/14403/updates-to-storage-policy/
- [확인, 문서 간 차이] 위 정책 글은 7일 상한을 언급하지 않는다. 퇴출 사유에 "ITP로 일정 기간 미사용"을 포함한다.
- [확인] 불안정 사례: iOS 17.4~18.0.1에서 IndexedDB "Connection to Indexed Database server lost"(키 로드 실패 가능, 재시작 필요 사례). 2025-10에도 재현 보고, 상태 RESOLVED(CONFIGURATION CHANGED). https://bugs.webkit.org/show_bug.cgi?id=273827 . macOS Safari 17.x에서 Web Inspector 열 때 LocalStorage·IndexedDB 일괄 삭제 버그(17.4 수정). https://bugs.webkit.org/show_bug.cgi?id=266559

### 2-2. navigator.storage.persist()
- [확인] Chrome·Edge·Safari는 프롬프트 없이 자동 판정, Firefox는 사용자 팝업. MDN 위 URL.
- [확인] Chrome 기준: 사이트 참여도, 설치·북마크 여부, 알림 권한. 거부 후 재시도 가능. persisted면 Cache/쿠키/LocalStorage/IndexedDB/SW 퇴출 안 됨, 사용자 삭제로만 제거. https://web.dev/articles/persistent-storage
- [확인] Safari 17+: StorageManager API 완전 지원, persist()는 휴리스틱(예: 홈 화면 웹앱 여부), 승인 보장 없음. https://webkit.org/blog/14403/updates-to-storage-policy/
- [확인] 퇴출 트리거 3종(저장 압박 LRU, 브라우저 최대치 초과, Safari 선제 7일 삭제) 중 persistent origin은 첫째에서 제외(MDN).
- [불명] persisted origin이 Safari 7일 삭제(트리거 3)에서도 면제되는지: MDN·WebKit 정책 글 모두 명시 없음. tracking-prevention 문서가 면제로 든 것은 홈 화면 웹앱뿐. 가정하지 말 것.
- [불명] macOS Safari 17에서 persist()가 항상 false라는 scope-draft의 보고는 이번에 재확인하지 못함.
- 본 저장소 PoC: 헤드리스 Chrome 157에서 persist()=false(일반 창과 다를 수 있음).

### 2-3. WKWebView(react-native-webview, Expo)
- [확인] ITP는 모든 WKWebView 앱에서 기본 활성. Info.plist `NSCrossWebsiteTrackingUsageDescription`으로 사용자가 끌 수 있게 할 수 있고, 앱 API로는 읽거나 바꿀 수 없음. https://webkit.org/blog/10882/app-bound-domains/
- [확인] App-Bound Domains: `WKAppBoundDomains`에 최대 10개 도메인. 키가 있으면 WKWebView는 기본적으로 JS 주입·쿠키 조작·메시지 핸들러 등이 제한되고, `limitsNavigationsToAppBoundDomains`로 해당 도메인에 한해 복원하되 다른 도메인 이동은 실패. 같은 글. 이 블로그는 7일 삭제와의 관계를 다루지 않는다.
- [추정] 7일 삭제가 앱 WKWebView에 적용되는가: 공식 문서 없음. 2차 자료(Ionic 2020, bugs.webkit.org 211775 목록의 개발자 글)는 앱 웹뷰는 영향 없다고 하나 근거가 약하다. WebKit 버그 211775 스레드에는 엔지니어 확인 없음. https://bugs.webkit.org/show_bug.cgi?id=211775 . "앱 웹뷰는 별도 프로세스라 사용일 카운터가 재시작마다 리셋"이라는 해석도 [추정]. App-Bound Domains 사용 시 삭제 보호라는 WebKit 버그 코멘트 인용도 2차 요약이다 [추정].
- [확인] Safari 17+ 쿼터에서 브라우저 아닌 앱(=앱 웹뷰)은 origin 15%·전체 20%(MDN, WebKit 블로그). 퇴출은 저장 압박 시 LRU 가능성이 있고, persist() 승인 여부는 [불명].
- [불명] 앱 업데이트·재설치·iCloud 백업/복원 후 IndexedDB·CryptoKey 운명: Apple 1차 문서 없음. 2차(Cordova 포럼)는 Library 하위(WebKit 폴더)가 기본 백업 대상이라고 하나 포럼 글이다 [추정]. 앱 삭제 시 컨테이너와 함께 삭제되는 것은 일반 iOS 동작 [추정, 이번 조사에서 1차 확인 없음]. 백업 복원본의 non-extractable 키가 새 기기에서 동작하는지 [불명].
- [확인] 일부 개발자 보고: iOS 14.6~14.7 Cordova 앱에서 일부 사용자 로컬 저장소 삭제(Apple 포럼, 2차).

### 2-4. Android
- [확인] Chrome 계열: 저장 압박 시 LRU origin 전체 삭제, persisted면 제외. 사용자 삭제는 막을 수 없음(web.dev, MDN). Chrome은 거의 자동 삭제하지 않는다고 서술.
- [불명] Android Chrome PWA(설치형)의 압박 퇴출 세부, Android WebView의 퇴출·쿼터 정책 1차 자료: 이번 조사에서 확인하지 못함.
- [확인] Auto Backup(API 23+ 앱 기본 사용, `allowBackup` 기본 true): sharedpref, `getFilesDir()`, `getDatabasePath()` 경로, 외부 `getExternalFilesDir()`가 기본 포함. cache·code_cache·no_backup 제외. 25MB 초과 시 백업 안 함. 약 24시간 간격·유휴·Wi-Fi 조건. 설치 시점에 복원(Play 설치·기기 설정·adb). Android 12+ 타깃은 `dataExtractionRules`로 cloud-backup·device-transfer를 따로 제어. Android 12+ 일부 제조사는 `allowBackup=false`여도 기기 간 전송은 유지. https://developer.android.com/identity/data/autobackup
- [추정] WebView 데이터는 앱 루트의 `app_webview/`에 있고 기본 규칙이 "대부분 디렉터리"를 포함하므로 포함될 가능성이 크다(예시 규칙에 `domain="root" path="./app_webview"`가 쓰이는 커뮤니티 사례). 1차 문서가 명시하지 않음. 25MB 한도와 IndexedDB 용량 영향도 [불명].
- [불명] 복원된 non-extractable CryptoKey 동작: Chromium 구현 세부(키 바이트가 IDB에 직렬화되는지, OS 키스토어 연동인지)를 1차로 확인하지 못함. 2012년 W3C 메일(Ryan Sleevi)은 "참조"라 서술하나 오래되어 현재 구현은 [불명]. 복원본이 동작하면 키가 클라우드 백업에 사본으로 남는 보안 문제, 동작하지 않으면 키 소실 문제가 된다. 어느 쪽이든 셸에서 제외 + 복원 후 키 부재를 PoC(P-6)로 확인해야 한다.

### 2-5. 사용자 삭제 경로
- [확인] 사이트 데이터 삭제는 best-effort·persistent 모두 지운다(MDN). 사용자 삭제가 persisted를 지우는 유일한 경로.
- [확인] 시크릿/Private: 세션 종료 시 삭제, 쿼터가 다를 수 있음(MDN).
- [불명] Safari "방문 기록 및 웹 사이트 데이터 지우기", Chrome "쿠키 및 기타 사이트 데이터" 항목별 정확한 영향, 홈 화면 앱이 Safari 삭제의 영향을 받는지는 Apple·Google 지원 문서를 확인하지 못했다. 추정: 방문 기록 삭제 시 IndexedDB 포함 전체 삭제.
- [불명] iOS 앱 "앱 오프로드"(앱 삭제, 데이터 보존)·iOS 저장 공간 부족 자동 오프로드 시 웹뷰 데이터 운명.

## 3. 설계 시사점
1. iOS Safari 탭: 7일 규칙이 확인된 1차 출처가 있어 '키 보관 기기' 비권장(키 없는 기기로 취급)에 동의. 근거 [확인].
2. iOS 홈 화면 웹앱: 1차 출처상 7일 제외·분리 저장소. 권장 후보. 단 제외 보장은 "버그로 간주"라는 문구 수준이므로 실기기 S3 필수.
3. iOS 앱 웹뷰(Expo): 7일 적용 여부 [불명], 15% 쿼터, 압박 시 퇴출 가능. 권장 여부는 실기기 결과가 나올 때까지 보류.
4. Android Chrome(persisted 승인 시)·설치 PWA: 압박 퇴출 완화 가능, 승인은 자동이라 보장 불가. 사용자 삭제는 막지 못한다.
5. Android 웹뷰: Auto Backup 경로 때문에 셸에서 백업 제외가 필요(P-6).
6. 다중 기기(N29)의 필요 근거: (a) 사용자 삭제·시크릿은 어떤 설정으로도 못 막음 [확인], (b) persist()는 자동 판정·보장 없음 [확인], (c) Safari 7일·iOS IndexedDB 연결 끊김 버그 등 비결정적 유실 사례 [확인], (d) 웹뷰 재설치=키 소실. 단일 기기 사용자 키 소실 가능성은 실재하므로 N29는 사실상 MVP 필수.
7. 앱 내 '열쇠 상태' 점검: 로그인 시마다 키 존재·복호화 검사, `persisted()` 기록, 시크릿 모드·IDB 오류 감지 시 등록 거부(제안).

## 4. 실기기 PoC 우선순위 (TASK-002b/034)
1. [최우선] iOS 홈 화면 PWA S3(8일 미사용 후 키 유지) + 탭에서 만든 키가 PWA에서 안 보이는지(분리 확인).
2. iOS Safari 탭 S3로 7일 삭제 재현(기준선), 이후 `persist()` 요청 후 S6로 면제 여부.
3. iOS 앱 웹뷰(Expo 개발 빌드) S3와 앱 업데이트(덮어 설치), 앱 재설치, 기기 재부팅·저장 공간 압박.
4. iCloud 백업→새 기기 복원 후 웹뷰 키 존재·동작(복원 시 키 복제 여부).
5. Android 웹뷰: Auto Backup 기본 상태에서 백업→삭제→복원 후 키 존재 여부와 동작(복원 시 동작하면 사본 문제), 제외 규칙 적용 후 재확인(P-6).
6. Android Chrome·PWA: persisted 값, 저장 공간 압박 후 퇴출, 사용자 사이트 데이터 삭제 경로별 영향.
7. 사용자 삭제 경로(방문 기록 삭제·사이트 데이터 삭제·시크릿)별 키 유무, "교차 사이트 추적 방지" 끈 상태에서의 Safari 동작.

## 5. 막힌 점
- 추가 검색 2건(Android WebView 퇴출, Apple 지원 문서)은 도구 사용 거부로 실행되지 않았다. 재개 지시에 따라 추가 검색은 하지 않았고 해당 항목은 [불명]으로 두었다. `info/blockers.md`에도 기록 필요 시 Master가 판단.
- Apple Developer 문서(WKWebsiteDataStore 등)는 이번 세션에서 열어 보지 않았다.

## 6. 권장 다음 조사
- Chromium 소스/design doc에서 CryptoKey IndexedDB 직렬화 방식 확인(복원 키 동작 판정).
- Apple 지원 문서(Safari 데이터 삭제, 앱 오프로드)와 Android WebView 저장소 정책.
- WebKit 소스에서 persisted origin의 ITP 7일 삭제 면제 여부(`WebsiteDataStore`, ResourceLoadStatistics).
